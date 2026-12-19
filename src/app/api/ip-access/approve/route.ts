import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashApprovalToken } from '@/lib/ip-access/auth-helper';
import { getIpAccessPolicy, invalidateIpAccessPolicyCache } from '@/lib/ip-access/policy-service';

function renderHtmlPage(title: string, message: string, color: string, adminUrl: string, detail?: string): NextResponse {
    const safeTitle = title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeMsg = message.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeDetail = detail ? detail.replace(/</g, '&lt;').replace(/>/g, '&gt;') : '';

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    body { font-family: Arial, sans-serif; background: #f1f5f9; margin: 0; padding: 32px 16px; color: #0f172a; }
    .card { max-width: 520px; margin: 40px auto; background: #fff; border-radius: 12px; box-shadow: 0 10px 25px rgba(15,23,42,0.08); overflow: hidden; }
    .header { background: ${color}; color: #fff; padding: 20px 24px; }
    .header h1 { margin: 0; font-size: 20px; }
    .body { padding: 24px; line-height: 1.6; font-size: 15px; }
    .detail { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; margin-top: 14px; font-size: 13px; color: #475569; }
    .btn { display: inline-block; margin-top: 20px; background: #0f172a; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header"><h1>${safeTitle}</h1></div>
    <div class="body">
      <p>${safeMsg}</p>
      ${safeDetail ? `<div class="detail">${safeDetail}</div>` : ''}
      <a class="btn" href="${adminUrl}">Mở trang Quản trị IP</a>
    </div>
  </div>
</body>
</html>`;

    return new NextResponse(html, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
}

export async function GET(request: NextRequest) {
    const bp = request.nextUrl.basePath || '';
    const adminUrl = `${bp}/admin/ip-access`;
    try {
        const rawToken = request.nextUrl.searchParams.get('token') || '';
        const action = request.nextUrl.searchParams.get('action') || '';

        if (!rawToken || !['approve_temp', 'approve_perm', 'reject'].includes(action)) {
            return renderHtmlPage(
                'Liên kết không hợp lệ',
                'Tham số xác nhận phê duyệt IP không đúng hoặc bị thiếu.',
                '#dc2626',
                adminUrl
            );
        }

        const tokenHash = hashApprovalToken(rawToken);
        const reqRecord = await prisma.ipAccessRequest.findUnique({
            where: { approvalTokenHash: tokenHash },
        });

        if (!reqRecord) {
            return renderHtmlPage(
                'Liên kết đã sử dụng hoặc không tồn tại',
                'Yêu cầu phê duyệt IP này đã được xử lý trước đó hoặc liên kết không hợp lệ.',
                '#d97706',
                adminUrl
            );
        }

        if (reqRecord.status !== 'PENDING') {
            return renderHtmlPage(
                'Yêu cầu đã được xử lý',
                `Yêu cầu cho IP ${reqRecord.ipAddress} đã ở trạng thái ${reqRecord.status}.`,
                '#d97706',
                adminUrl
            );
        }

        if (reqRecord.tokenExpiresAt && reqRecord.tokenExpiresAt < new Date()) {
            return renderHtmlPage(
                'Liên kết đã hết hạn',
                `Liên kết duyệt cho IP ${reqRecord.ipAddress} đã quá hạn sử dụng (2 giờ). Vui lòng vào trang Quản trị IP để xử lý.`,
                '#dc2626',
                adminUrl
            );
        }

        const policy = await getIpAccessPolicy();

        if (action === 'reject') {
            await prisma.ipAccessRequest.update({
                where: { id: reqRecord.id },
                data: {
                    status: 'REJECTED',
                    approvalTokenHash: null,
                    reviewedBy: 'EMAIL_LINK',
                    reviewedAt: new Date(),
                    reviewNote: 'Từ chối qua liên kết Email',
                },
            });

            await prisma.ipBlockLog.create({
                data: {
                    ipAddress: reqRecord.ipAddress,
                    path: '/api/ip-access/approve',
                    method: 'GET',
                    eventType: 'APPROVAL_ACTION',
                    detail: `Từ chối yêu cầu của ${reqRecord.requesterName} qua Email.`,
                },
            });

            return renderHtmlPage(
                'Đã từ chối yêu cầu truy cập',
                `Địa chỉ IP ${reqRecord.ipAddress} (${reqRecord.requesterName}) đã bị từ chối truy cập.`,
                '#dc2626',
                adminUrl
            );
        }

        const isPerm = action === 'approve_perm';
        const expiresAt = isPerm
            ? null
            : new Date(Date.now() + policy.tempDurationHours * 60 * 60 * 1000);

        await prisma.$transaction([
            prisma.allowedIpRule.create({
                data: {
                    ipOrCidr: reqRecord.ipAddress,
                    label: `${reqRecord.requesterName}${reqRecord.username ? ` (${reqRecord.username})` : ''}`,
                    ruleType: isPerm ? 'PERMANENT' : 'TEMPORARY',
                    expiresAt,
                    isActive: true,
                    note: `Duyệt qua Email - Lý do: ${reqRecord.reason}`,
                    createdBy: 'EMAIL_LINK',
                },
            }),
            prisma.ipAccessRequest.update({
                where: { id: reqRecord.id },
                data: {
                    status: isPerm ? 'APPROVED_PERM' : 'APPROVED_TEMP',
                    approvalTokenHash: null,
                    reviewedBy: 'EMAIL_LINK',
                    reviewedAt: new Date(),
                    reviewNote: isPerm
                        ? 'Thêm vào IP tĩnh vĩnh viễn qua Email'
                        : `Duyệt tạm ${policy.tempDurationHours} giờ qua Email`,
                },
            }),
            prisma.ipBlockLog.create({
                data: {
                    ipAddress: reqRecord.ipAddress,
                    path: '/api/ip-access/approve',
                    method: 'GET',
                    eventType: 'APPROVAL_ACTION',
                    detail: isPerm
                        ? `Duyệt vĩnh viễn IP ${reqRecord.ipAddress} cho ${reqRecord.requesterName} qua Email.`
                        : `Duyệt tạm ${policy.tempDurationHours} giờ IP ${reqRecord.ipAddress} cho ${reqRecord.requesterName} qua Email.`,
                },
            }),
        ]);

        invalidateIpAccessPolicyCache();

        return renderHtmlPage(
            isPerm ? 'Đã cấp quyền IP tĩnh vĩnh viễn' : `Đã duyệt tạm thời ${policy.tempDurationHours} giờ`,
            `Địa chỉ IP ${reqRecord.ipAddress} (${reqRecord.requesterName}) đã được phép truy cập hệ thống.`,
            isPerm ? '#16a34a' : '#2563eb',
            adminUrl,
            expiresAt
                ? `Hết hạn lúc: ${expiresAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`
                : 'Loại cấp phép: IP tĩnh vĩnh viễn'
        );
    } catch (error) {
        console.error('[IpAccess] Lỗi xử lý duyệt từ Email:', error);
        return renderHtmlPage('Lỗi hệ thống', 'Không thể xử lý yêu cầu phê duyệt vào lúc này.', '#dc2626', adminUrl);
    }
}

