import { getCurrentUser, UserPayload } from '@/actions/auth';
import prisma from '@/lib/prisma';
import { PROCUREMENT_DOMAIN_CONFIG } from './domain-config';
import type { ProcurementDomain, ProcurementUserContextDTO } from './types';

export interface ProcurementUserContext extends ProcurementUserContextDTO {
    user: UserPayload | null;
}

export async function getProcurementUserContext(): Promise<ProcurementUserContext> {
    const user = await getCurrentUser();
    if (!user) {
        return {
            user: null,
            authenticated: false,
            userId: null,
            username: null,
            name: 'Khách',
            role: null,
            ma_khoa: null,
            ten_khoa: null,
            isGlobalAdmin: false,
            adminDomains: [],
        };
    }

    const perms = Array.isArray(user.permissions) ? user.permissions : [];
    const isGlobalAdmin =
        user.role === 'ADMIN' ||
        user.isDirector === true ||
        perms.includes('*') ||
        perms.includes('/annual-procurement:admin');

    let ten_khoa = user.ten_khoa || null;
    if (!ten_khoa && user.ma_khoa) {
        const dept = await prisma.department.findUnique({
            where: { ma_khoa: user.ma_khoa },
            select: { ten_khoa: true },
        });
        ten_khoa = dept?.ten_khoa || null;
    }

    const adminDomains: ProcurementDomain[] = [];
    const domains: ProcurementDomain[] = ['CNTT', 'VTYT', 'HANH_CHINH', 'KHAC'];

    for (const domain of domains) {
        const meta = PROCUREMENT_DOMAIN_CONFIG[domain];
        const hasRole = meta.adminRoles.includes(user.role || '');
        const hasPerm = perms.includes(`/annual-procurement:${domain}:admin`);
        const isLeadDept = !!user.ma_khoa && user.ma_khoa === meta.leadDeptCode && user.role !== 'KHOA' && user.role !== 'USER';
        if (isGlobalAdmin || hasRole || hasPerm || isLeadDept) {
            adminDomains.push(domain);
        }
    }

    return {
        user,
        authenticated: true,
        userId: user.id || null,
        username: user.username || null,
        name: user.name || user.username || 'Người dùng',
        role: user.role || null,
        ma_khoa: user.ma_khoa || null,
        ten_khoa,
        isGlobalAdmin,
        adminDomains,
    };
}

export function isDomainAdmin(ctx: ProcurementUserContext, domain: ProcurementDomain): boolean {
    if (!ctx.user) return false;
    return ctx.isGlobalAdmin || ctx.adminDomains.includes(domain);
}

export function canAccessDepartmentRequest(
    ctx: ProcurementUserContext,
    domain: ProcurementDomain,
    targetMaKhoa: string
): boolean {
    if (!ctx.user) return false;
    if (isDomainAdmin(ctx, domain)) return true;
    return !!ctx.ma_khoa && ctx.ma_khoa === targetMaKhoa;
}

