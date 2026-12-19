import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { PREDEFINED_CONFIGS } from '@/lib/systemConfig';
import { requireIpApproverUser } from '@/lib/ip-access/auth-helper';
import { getIpAccessPolicy, invalidateIpAccessPolicyCache } from '@/lib/ip-access/policy-service';
import { getApproverRecipients, getSmtpStatus, sendTestIpConfigEmail } from '@/lib/ip-access/mailer';
import { resolveClientIpFromHeaders } from '@/lib/ip-access/ip-matcher';

const MANAGED_KEYS = [
    'IP_ACCESS_RESTRICTION_ENABLED',
    'IP_ACCESS_PROXY_MODE',
    'IP_ACCESS_CUSTOM_HEADER_NAME',
    'IP_ACCESS_TRUSTED_PROXIES',
    'IP_ACCESS_BYPASS_ROLES',
    'IP_ACCESS_APPROVER_ROLES',
    'IP_ACCESS_ADMIN_REQUIRE_EMAIL_OTP',
    'IP_ACCESS_ALLOW_SHARE_ROUTES',
    'IP_ACCESS_TEMP_DURATION_HOURS',
    'IP_ACCESS_FALLBACK_EMAILS',
    'IP_ACCESS_REQUEST_AUTH_MODE',
] as const;

export async function GET(request: NextRequest) {
    const auth = await requireIpApproverUser();
    if (!auth.authorized) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    const [policy, roles, recipientsInfo] = await Promise.all([
        getIpAccessPolicy(true),
        prisma.role.findMany({
            select: { code: true, name: true },
            orderBy: { code: 'asc' },
        }),
        getApproverRecipients(),
    ]);

    const currentIp = resolveClientIpFromHeaders(request.headers, {
        proxyMode: policy.proxyMode,
        customHeaderName: policy.customHeaderName,
        trustedProxies: policy.trustedProxies,
    });

    return NextResponse.json({
        policy,
        currentIp,
        smtp: getSmtpStatus(),
        roles,
        approverRecipients: recipientsInfo,
    });
}

export async function POST(request: NextRequest) {
    const auth = await requireIpApproverUser();
    if (!auth.authorized) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    try {
        const body = await request.json();

        // Chế độ test gửi email SMTP
        if (body?.action === 'test_email') {
            const toEmail = typeof body?.toEmail === 'string' ? body.toEmail.trim() : '';
            if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
                return NextResponse.json({ error: 'Vui lòng nhập địa chỉ Email nhận thử hợp lệ.' }, { status: 400 });
            }
            const res = await sendTestIpConfigEmail(toEmail);
            if (!res.sent) {
                return NextResponse.json({ error: res.error || 'Gửi email thất bại' }, { status: 400 });
            }
            return NextResponse.json({ success: true, message: `Đã gửi Email kiểm tra tới ${toEmail}.` });
        }

        const updates = body?.configs as Record<string, unknown> | undefined;
        if (!updates || typeof updates !== 'object') {
            return NextResponse.json({ error: 'Dữ liệu cấu hình không hợp lệ.' }, { status: 400 });
        }

        // Nếu đang bật IP_ACCESS_RESTRICTION_ENABLED = true, kiểm tra đã có ít nhất 1 IP rule hay chưa để cảnh báo
        const willEnable =
            updates.IP_ACCESS_RESTRICTION_ENABLED === true ||
            updates.IP_ACCESS_RESTRICTION_ENABLED === 'true';

        if (willEnable) {
            const activeRulesCount = await prisma.allowedIpRule.count({
                where: {
                    isActive: true,
                    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
                },
            });
            const envIps = (process.env.IP_ACCESS_BYPASS_IPS || '').trim();
            if (activeRulesCount === 0 && !envIps) {
                return NextResponse.json(
                    { error: 'Chưa có địa chỉ IP tĩnh nào trong danh sách cho phép. Vui lòng thêm ít nhất 1 IP tĩnh (ví dụ IP hiện tại của bạn) trước khi bật khóa IP.' },
                    { status: 400 }
                );
            }
        }

        for (const key of MANAGED_KEYS) {
            if (updates[key] === undefined) continue;
            const rawVal = updates[key];
            const valStr = Array.isArray(rawVal)
                ? rawVal.map((v) => String(v).trim()).filter(Boolean).join(',')
                : String(rawVal ?? '').trim();

            const def = PREDEFINED_CONFIGS.find((c) => c.key === key);
            await prisma.systemConfig.upsert({
                where: { key },
                update: { value: valStr },
                create: {
                    key,
                    value: valStr,
                    title: def?.title,
                    description: def?.description,
                    category: def?.category || 'SYSTEM',
                    module: def?.module || 'BAO_MAT_HA_TANG',
                    route: def?.route || '/admin/ip-access',
                    dataType: def?.dataType || 'STRING',
                    options: def?.options ? JSON.stringify(def.options) : null,
                    defaultValue: def?.defaultValue || valStr,
                    order: def?.order ?? 0,
                },
            });
        }

        invalidateIpAccessPolicyCache();
        const freshPolicy = await getIpAccessPolicy(true);
        return NextResponse.json({ success: true, policy: freshPolicy });
    } catch (error) {
        console.error('[IpAccessAdmin] Lỗi lưu cấu hình IP:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi lưu cấu hình.' }, { status: 500 });
    }
}

