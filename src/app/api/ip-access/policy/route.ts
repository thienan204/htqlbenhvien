import { NextResponse } from 'next/server';
import { getIpAccessPolicy } from '@/lib/ip-access/policy-service';

export const dynamic = 'force-dynamic';

/**
 * Endpoint nội bộ phục vụ src/proxy.ts đọc chính sách kiểm soát IP nhanh từ cache RAM.
 */
export async function GET() {
    const policy = await getIpAccessPolicy();
    return NextResponse.json({
        enabled: policy.enabled,
        proxyMode: policy.proxyMode,
        customHeaderName: policy.customHeaderName,
        trustedProxies: policy.trustedProxies,
        bypassRoles: policy.bypassRoles,
        bypassUserIds: policy.bypassUserIds,
        allowShareRoutes: policy.allowShareRoutes,
        allowedIps: policy.allowedIps,
        envBypassIps: policy.envBypassIps,
    });
}

