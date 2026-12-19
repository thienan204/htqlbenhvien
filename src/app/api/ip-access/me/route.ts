import { NextRequest, NextResponse } from 'next/server';
import { getIpAccessPolicy } from '@/lib/ip-access/policy-service';
import { matchIpAgainstList, resolveClientIpFromHeaders } from '@/lib/ip-access/ip-matcher';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    const policy = await getIpAccessPolicy();
    const clientIp = resolveClientIpFromHeaders(request.headers, {
        proxyMode: policy.proxyMode,
        customHeaderName: policy.customHeaderName,
        trustedProxies: policy.trustedProxies,
    });

    const isAllowedIp =
        !policy.enabled ||
        matchIpAgainstList(clientIp, [...policy.allowedIps, ...policy.envBypassIps]);

    return NextResponse.json({
        ip: clientIp,
        enabled: policy.enabled,
        isAllowedIp,
        requireEmailOtp: policy.requireEmailOtp,
        tempDurationHours: policy.tempDurationHours,
        bypassRoles: policy.bypassRoles,
        requestAuthMode: policy.requestAuthMode,
    });
}

