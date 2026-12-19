import prisma from '@/lib/prisma';
import { getSystemConfig } from '@/lib/systemConfig';
import { ProxyMode } from './ip-matcher';

export type RequestAuthMode = 'REQUIRE_ACCOUNT_AND_EMAIL' | 'OPEN_FORM';

export interface IpAccessPolicy {
    enabled: boolean;
    emergencyDisabled: boolean;
    proxyMode: ProxyMode;
    customHeaderName: string;
    trustedProxies: string[];
    bypassRoles: string[];
    approverRoles: string[];
    bypassUserIds: string[];
    requireEmailOtp: boolean;
    allowShareRoutes: boolean;
    tempDurationHours: number;
    fallbackEmails: string[];
    requestAuthMode: RequestAuthMode;
    allowedIps: string[];
    envBypassIps: string[];
    fetchedAt: number;
}

const CACHE_TTL_MS = 30_000;

const globalForIpPolicy = globalThis as unknown as {
    __ipAccessPolicyCache?: IpAccessPolicy | null;
};

export function invalidateIpAccessPolicyCache(): void {
    globalForIpPolicy.__ipAccessPolicyCache = null;
}

function parseCsvList(raw: string | null | undefined): string[] {
    if (!raw) return [];
    return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}

/**
 * Tải chính sách kiểm soát IP hiện tại (có RAM cache ngắn hạn và tự làm mới khi cấu hình/rule thay đổi).
 */
export async function getIpAccessPolicy(forceRefresh = false): Promise<IpAccessPolicy> {
    const emergencyDisabled = process.env.IP_ACCESS_EMERGENCY_DISABLE === 'true';

    if (!forceRefresh && globalForIpPolicy.__ipAccessPolicyCache) {
        const cached = globalForIpPolicy.__ipAccessPolicyCache;
        if (Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
            return {
                ...cached,
                emergencyDisabled,
                enabled: emergencyDisabled ? false : cached.enabled,
            };
        }
    }

    try {
        const [
            enabledStr,
            proxyModeStr,
            customHeaderName,
            trustedProxiesStr,
            bypassRolesStr,
            approverRolesStr,
            requireOtpStr,
            allowShareStr,
            tempHoursStr,
            fallbackEmailsStr,
            requestAuthModeStr,
            activeRules,
            bypassUsers,
        ] = await Promise.all([
            getSystemConfig('IP_ACCESS_RESTRICTION_ENABLED', 'false'),
            getSystemConfig('IP_ACCESS_PROXY_MODE', 'NGINX'),
            getSystemConfig('IP_ACCESS_CUSTOM_HEADER_NAME', 'x-forwarded-for'),
            getSystemConfig('IP_ACCESS_TRUSTED_PROXIES', '127.0.0.1,::1'),
            getSystemConfig('IP_ACCESS_BYPASS_ROLES', 'ADMIN,CNTT'),
            getSystemConfig('IP_ACCESS_APPROVER_ROLES', 'ADMIN,CNTT'),
            getSystemConfig('IP_ACCESS_ADMIN_REQUIRE_EMAIL_OTP', 'false'),
            getSystemConfig('IP_ACCESS_ALLOW_SHARE_ROUTES', 'true'),
            getSystemConfig('IP_ACCESS_TEMP_DURATION_HOURS', '24'),
            getSystemConfig('IP_ACCESS_FALLBACK_EMAILS', ''),
            getSystemConfig('IP_ACCESS_REQUEST_AUTH_MODE', 'REQUIRE_ACCOUNT_AND_EMAIL'),
            prisma.allowedIpRule.findMany({
                where: {
                    isActive: true,
                    OR: [
                        { expiresAt: null },
                        { expiresAt: { gt: new Date() } },
                    ],
                },
                select: { ipOrCidr: true },
            }),
            prisma.user.findMany({
                where: {
                    isActive: true,
                    bypassIpRestriction: true,
                },
                select: { id: true },
            }),
        ]);

        const envBypassIps = parseCsvList(process.env.IP_ACCESS_BYPASS_IPS);
        const proxyMode = (['NGINX', 'CLOUDFLARE', 'CUSTOM_HEADER', 'DIRECT'].includes(proxyModeStr)
            ? proxyModeStr
            : 'NGINX') as ProxyMode;

        const parsedTempHours = Number(tempHoursStr);
        const tempDurationHours = Number.isFinite(parsedTempHours) && parsedTempHours > 0 ? parsedTempHours : 24;

        const rawEnabled = enabledStr === 'true' || enabledStr === '1';
        const requestAuthMode: RequestAuthMode =
            requestAuthModeStr === 'OPEN_FORM' ? 'OPEN_FORM' : 'REQUIRE_ACCOUNT_AND_EMAIL';

        const policy: IpAccessPolicy = {
            enabled: emergencyDisabled ? false : rawEnabled,
            emergencyDisabled,
            proxyMode,
            customHeaderName: customHeaderName || 'x-forwarded-for',
            trustedProxies: parseCsvList(trustedProxiesStr),
            bypassRoles: parseCsvList(bypassRolesStr).map((r) => r.toUpperCase()),
            approverRoles: parseCsvList(approverRolesStr).map((r) => r.toUpperCase()),
            bypassUserIds: bypassUsers.map((u) => u.id),
            requireEmailOtp: requireOtpStr === 'true' || requireOtpStr === '1',
            allowShareRoutes: allowShareStr === 'true' || allowShareStr === '1',
            tempDurationHours,
            fallbackEmails: parseCsvList(fallbackEmailsStr),
            requestAuthMode,
            allowedIps: activeRules.map((r) => r.ipOrCidr),
            envBypassIps,
            fetchedAt: Date.now(),
        };

        globalForIpPolicy.__ipAccessPolicyCache = policy;
        return policy;
    } catch (error) {
        console.error('[IpAccess] Lỗi đọc chính sách IP:', error);
        // Fail-open an toàn nếu DB tạm thời lỗi để không làm sập toàn viện khi chưa load được rule
        return {
            enabled: false,
            emergencyDisabled,
            proxyMode: 'NGINX',
            customHeaderName: 'x-forwarded-for',
            trustedProxies: ['127.0.0.1', '::1'],
            bypassRoles: ['ADMIN', 'CNTT'],
            approverRoles: ['ADMIN', 'CNTT'],
            bypassUserIds: [],
            requireEmailOtp: false,
            allowShareRoutes: true,
            tempDurationHours: 24,
            fallbackEmails: [],
            requestAuthMode: 'REQUIRE_ACCOUNT_AND_EMAIL',
            allowedIps: [],
            envBypassIps: parseCsvList(process.env.IP_ACCESS_BYPASS_IPS),
            fetchedAt: Date.now(),
        };
    }
}

