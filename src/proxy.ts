import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import * as jose from 'jose';
import { recordApiHit } from '@/lib/system-monitor-core';
import { matchIpAgainstList, ProxyMode, resolveClientIpFromHeaders } from '@/lib/ip-access/ip-matcher';

const JWT_SECRET = process.env.JWT_SECRET || 'secret-key-change-me-in-prod';

interface ProxyIpPolicy {
    enabled: boolean;
    proxyMode: ProxyMode;
    customHeaderName: string;
    trustedProxies: string[];
    bypassRoles: string[];
    bypassUserIds: string[];
    allowShareRoutes: boolean;
    allowedIps: string[];
    envBypassIps: string[];
}

export async function proxy(request: NextRequest) {
    // 1. Check if route is protected
    // Protected routes: /kiem-tra-loi-bhxh/*, /admin/*
    // Public routes: /login, /api/auth/*, /_next/*, /favicon.ico, /images/*

    let path = request.nextUrl.pathname;
    let targetPathForRewrite: string | null = null;
    const bp = request.nextUrl.basePath || '';

    // Helper function for internal fetches to bypass NAT hairpinning / SSL errors
    async function fetchInternal(apiPath: string, noStore = false) {
        const fetchOptions: RequestInit = noStore ? { cache: 'no-store' } : { next: { revalidate: 60 } };
        try {
            const url = new URL(`${bp}${apiPath}`, request.url);
            const res = await fetch(url, fetchOptions);
            if (res.ok) return await res.json();
        } catch (e) {
            try {
                const port = process.env.PORT || 3000;
                const localUrl = new URL(`${bp}${apiPath}`, `http://127.0.0.1:${port}`);
                const res = await fetch(localUrl, fetchOptions);
                if (res.ok) return await res.json();
            } catch (fallbackError) {
                console.error(`Internal fetch failed for ${apiPath}:`, fallbackError);
            }
        }
        return null;
    }

    // --- IP ACCESS RESTRICTION CHECK (Mặc định TẮT; chỉ chạy khi Admin bật cấu hình) ---
    const isIpStaticAsset =
        path.startsWith('/_next') ||
        path.startsWith('/images') ||
        path.startsWith('/uploads') ||
        ['/favicon.ico', '/logo.png', '/logo.ico', '/logo-badge.ico', '/logo-emblem.ico', '/app-icon.png', '/icon-badge.png', '/icon-emblem.png', '/manifest.json', '/sw.js', '/icon.svg', '/icon.png'].includes(path);

    const isIpControlSystemRoute =
        path === '/blocked-ip' ||
        path.startsWith('/blocked-ip/') ||
        path.startsWith('/api/ip-access/');

    const isShareRoute =
        path.startsWith('/error-management/it-requests/share') ||
        path.startsWith('/api/error-management/it-requests/share') ||
        path.startsWith('/error-management/vendor-tasks/share') ||
        path.startsWith('/api/error-management/vendor-tasks/share');

    let ipPolicyCacheForRole: ProxyIpPolicy | null = null;
    if (!isIpStaticAsset && !isIpControlSystemRoute) {
        const ipPolicy = (await fetchInternal('/api/ip-access/policy', true)) as ProxyIpPolicy | null;
        ipPolicyCacheForRole = ipPolicy;
        if (ipPolicy && ipPolicy.enabled) {
            const allowBecauseShare = ipPolicy.allowShareRoutes && isShareRoute;
            if (!allowBecauseShare) {
                const clientIp = resolveClientIpFromHeaders(request.headers, {
                    proxyMode: ipPolicy.proxyMode,
                    customHeaderName: ipPolicy.customHeaderName,
                    trustedProxies: ipPolicy.trustedProxies,
                });

                const whitelist = [...(ipPolicy.allowedIps || []), ...(ipPolicy.envBypassIps || [])];
                const isWhitelisted = matchIpAgainstList(clientIp, whitelist);

                if (!isWhitelisted) {
                    let isBypassUser = false;
                    const authCookie = request.cookies.get('auth_token')?.value;
                    if (authCookie) {
                        try {
                            const secret = new TextEncoder().encode(JWT_SECRET);
                            const { payload } = await jose.jwtVerify(authCookie, secret);
                            const roleUpper = String(payload.role || '').toUpperCase();
                            const userId = String(payload.id || '');
                            if (
                                roleUpper === 'ADMIN' ||
                                (ipPolicy.bypassRoles || []).includes(roleUpper) ||
                                (ipPolicy.bypassUserIds || []).includes(userId)
                            ) {
                                isBypassUser = true;
                            }
                        } catch {
                            isBypassUser = false;
                        }
                    }

                    if (!isBypassUser) {
                        if (path.startsWith('/api/')) {
                            return NextResponse.json(
                                {
                                    error: 'IP_NOT_ALLOWED',
                                    message: 'Địa chỉ IP của bạn không nằm trong danh sách được phép truy cập.',
                                    ip: clientIp,
                                },
                                { status: 403 }
                            );
                        }
                        return NextResponse.redirect(new URL(`${bp}/blocked-ip`, request.url));
                    }
                }
            }
        }
    }
    // --- END IP ACCESS RESTRICTION CHECK ---

    // Tự động ghi nhận lưu lượng API và chuyển tiếp ngay lập tức
    if (path.startsWith('/api/')) {
        if (!path.startsWith('/api/admin/system-health')) {
            try {
                const forwarded = request.headers.get('x-forwarded-for');
                const ip = forwarded ? forwarded.split(',')[0].trim() : (request.headers.get('x-real-ip') || '127.0.0.1');
                recordApiHit({
                    method: request.method,
                    path: path,
                    status: 200,
                    durationMs: 10,
                    ip,
                    userAgent: request.headers.get('user-agent') || ''
                });
            } catch (e) {}
        }
        return NextResponse.next();
    }

    // 1. Resolve Alias if any
    const aliases = await fetchInternal('/api/menus/aliases');
    if (aliases && aliases[path]) {
        if (aliases[path] !== path) {
            targetPathForRewrite = aliases[path];
        }
        path = aliases[path] as string; // Use target path for Auth checks
    }

    // Define strictly public routes that don't need DB checks
    const isPublic = ['/login', '/maintenance', '/blocked-ip', '/favicon.ico', '/logo.png', '/logo.ico', '/logo-badge.ico', '/logo-emblem.ico', '/app-icon.png', '/icon-badge.png', '/icon-emblem.png', '/manifest.json', '/sw.js', '/icon.svg', '/icon.png'].includes(path) || 
        path.startsWith('/_next') || 
        path.startsWith('/images') || 
        path.startsWith('/uploads') || 
        path.startsWith('/api/menus/aliases') || 
        path.startsWith('/api/upload-image') || 
        path.startsWith('/api/auth/') ||
        path.startsWith('/error-management/it-requests/share') ||
        path.startsWith('/api/error-management/it-requests/share') ||
        path.startsWith('/error-management/vendor-tasks/share') ||
        path.startsWith('/api/error-management/vendor-tasks/share');

    const token = request.cookies.get('auth_token')?.value;

    // --- MAINTENANCE MODE CHECK ---
    if (path !== '/maintenance' && path !== '/login' && !path.endsWith('.ico') && !path.endsWith('.png') && path !== '/manifest.json' && !path.startsWith('/api/') && !path.startsWith('/_next') && !path.startsWith('/images') && !path.startsWith('/uploads')) {
        let isMaintenance = process.env.MAINTENANCE_MODE === 'true';
        if (!isMaintenance) {
            const maintenanceConfig = await fetchInternal('/api/configs/maintenance');
            if (maintenanceConfig && maintenanceConfig.isMaintenance) {
                isMaintenance = true;
            }
        }

        if (isMaintenance) {
            let isAdmin = false;
            if (token) {
                try {
                    const secret = new TextEncoder().encode(JWT_SECRET);
                    const { payload } = await jose.jwtVerify(token, secret);
                    if (payload.role === 'ADMIN') isAdmin = true;
                } catch (e) {}
            }
            if (!isAdmin) {
                return NextResponse.redirect(new URL(`${bp}/maintenance`, request.url));
            }
        }
    }
    // --- END MAINTENANCE MODE CHECK ---

    if (isPublic) {
        if (targetPathForRewrite) return NextResponse.rewrite(new URL(`${bp}${targetPathForRewrite}`, request.url));
        return NextResponse.next();
    }

    // Dynamic guest paths
    let roleManagedPublicPaths = ['/doc-file-excel', '/pttt-excel', '/chuyen-de', '/icd10'];
    const dynamicGuestPaths = await fetchInternal('/api/menus/guest-paths');
    if (Array.isArray(dynamicGuestPaths)) {
        roleManagedPublicPaths = [...roleManagedPublicPaths, ...dynamicGuestPaths];
    }

    const isRoleManagedPublic = roleManagedPublicPaths.some(p => path.startsWith(p));

    if (!token) {
        if (isRoleManagedPublic) {
            if (targetPathForRewrite) return NextResponse.rewrite(new URL(`${bp}${targetPathForRewrite}`, request.url));
            return NextResponse.next();
        }
        const returnUrl = encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search);
        return NextResponse.redirect(new URL(`${bp}/login?returnUrl=${returnUrl}`, request.url));
    }

    // We have a token, verify it
    try {
        const secret = new TextEncoder().encode(JWT_SECRET);
        const { payload } = await jose.jwtVerify(token, secret);
        
        // 1. Admin-Only Routes
        let adminOnlyPaths: string[] = [];
        const dynamicAdminPaths = await fetchInternal('/api/admin/paths-config');
        if (Array.isArray(dynamicAdminPaths)) {
            adminOnlyPaths = dynamicAdminPaths;
        }
        
        const tccbPaths = ['/staff', '/departments', '/practicing-certificates'];
        
        const isAdminRoute = adminOnlyPaths.some((p: string) => path.startsWith(p));
        const isTccbRoute = tccbPaths.some((p: string) => path.startsWith(p));
        
        const isIpAdminPage = path.startsWith('/admin/ip-access');
        const canAccessIpAdmin =
            payload.role === 'ADMIN' ||
            ['ADMIN', 'CNTT'].includes(String(payload.role || '').toUpperCase()) ||
            Boolean(ipPolicyCacheForRole && (ipPolicyCacheForRole.bypassRoles || []).includes(String(payload.role || '').toUpperCase()));

        if (isAdminRoute && payload.role !== 'ADMIN' && !(isIpAdminPage && canAccessIpAdmin)) {
            return NextResponse.redirect(new URL(`${bp}/?error=unauthorized`, request.url));
        }

        if (isTccbRoute && !['ADMIN', 'TCCB', 'PTCCB', 'CNTT', 'KHOA_PHONG', 'KHOA'].includes(payload.role as string)) {
            return NextResponse.redirect(new URL(`${bp}/?error=unauthorized`, request.url));
        }

        if (targetPathForRewrite) return NextResponse.rewrite(new URL(`${bp}${targetPathForRewrite}`, request.url));
        return NextResponse.next();
    } catch (error) {
        // Token is invalid/expired
        if (isRoleManagedPublic) {
            if (targetPathForRewrite) return NextResponse.rewrite(new URL(`${bp}${targetPathForRewrite}`, request.url));
            return NextResponse.next();
        }
        const returnUrl = encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search);
        return NextResponse.redirect(new URL(`${bp}/login?returnUrl=${returnUrl}`, request.url));
    }
}

export const config = {
    matcher: [
        /*
         * Bắt tất cả request (bao gồm /api/* để theo dõi lưu lượng)
         * Loại trừ các file tĩnh: _next/static, _next/image, favicon.ico
         */
        '/((?!_next/static|_next/image|favicon.ico).*)',
    ],
};
