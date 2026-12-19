import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireIpApproverUser } from '@/lib/ip-access/auth-helper';
import { getIpAccessPolicy, invalidateIpAccessPolicyCache } from '@/lib/ip-access/policy-service';

export async function GET() {
    const auth = await requireIpApproverUser();
    if (!auth.authorized) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    const requests = await prisma.ipAccessRequest.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
    });

    return NextResponse.json({ requests });
}

export async function POST(request: NextRequest) {
    const auth = await requireIpApproverUser();
    if (!auth.authorized || !auth.user) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    try {
        const body = await request.json();
        const requestId = typeof body?.requestId === 'string' ? body.requestId : '';
        const action = typeof body?.action === 'string' ? body.action : '';
        const reviewNote = typeof body?.reviewNote === 'string' ? body.reviewNote.trim() : '';
        const customHours = Number(body?.hours);

        if (!requestId || !['approve_temp', 'approve_perm', 'reject'].includes(action)) {
            return NextResponse.json({ error: 'Tham số xử lý yêu cầu không hợp lệ.' }, { status: 400 });
        }

        const reqRecord = await prisma.ipAccessRequest.findUnique({ where: { id: requestId } });
        if (!reqRecord) {
            return NextResponse.json({ error: 'Không tìm thấy yêu cầu xin duyệt IP.' }, { status: 404 });
        }

        if (reqRecord.status !== 'PENDING') {
            return NextResponse.json({ error: 'Yêu cầu này đã được xử lý trước đó.' }, { status: 400 });
        }

        const policy = await getIpAccessPolicy();
        const hours = Number.isFinite(customHours) && customHours > 0 ? customHours : policy.tempDurationHours;

        if (action === 'reject') {
            const updated = await prisma.ipAccessRequest.update({
                where: { id: requestId },
                data: {
                    status: 'REJECTED',
                    approvalTokenHash: null,
                    reviewedBy: auth.user.username,
                    reviewedAt: new Date(),
                    reviewNote: reviewNote || 'Từ chối trên trang Quản trị',
                },
            });

            await prisma.ipBlockLog.create({
                data: {
                    ipAddress: reqRecord.ipAddress,
                    path: '/api/admin/ip-access/requests',
                    method: 'POST',
                    eventType: 'APPROVAL_ACTION',
                    username: auth.user.username,
                    userRole: auth.user.role,
                    detail: `Từ chối yêu cầu IP ${reqRecord.ipAddress} của ${reqRecord.requesterName}.`,
                },
            });

            return NextResponse.json({ request: updated });
        }

        const isPerm = action === 'approve_perm';
        const expiresAt = isPerm ? null : new Date(Date.now() + hours * 60 * 60 * 1000);

        const [, updatedReq] = await prisma.$transaction([
            prisma.allowedIpRule.create({
                data: {
                    ipOrCidr: reqRecord.ipAddress,
                    label: `${reqRecord.requesterName}${reqRecord.username ? ` (${reqRecord.username})` : ''}`,
                    ruleType: isPerm ? 'PERMANENT' : 'TEMPORARY',
                    expiresAt,
                    isActive: true,
                    note: reviewNote || `Duyệt trực tiếp trên web - Lý do: ${reqRecord.reason}`,
                    createdBy: auth.user.username,
                },
            }),
            prisma.ipAccessRequest.update({
                where: { id: requestId },
                data: {
                    status: isPerm ? 'APPROVED_PERM' : 'APPROVED_TEMP',
                    approvalTokenHash: null,
                    reviewedBy: auth.user.username,
                    reviewedAt: new Date(),
                    reviewNote: reviewNote || (isPerm ? 'Duyệt vĩnh viễn trên trang Quản trị' : `Duyệt tạm ${hours} giờ trên trang Quản trị`),
                },
            }),
            prisma.ipBlockLog.create({
                data: {
                    ipAddress: reqRecord.ipAddress,
                    path: '/api/admin/ip-access/requests',
                    method: 'POST',
                    eventType: 'APPROVAL_ACTION',
                    username: auth.user.username,
                    userRole: auth.user.role,
                    detail: isPerm
                        ? `Duyệt vĩnh viễn IP ${reqRecord.ipAddress} của ${reqRecord.requesterName}.`
                        : `Duyệt tạm ${hours} giờ IP ${reqRecord.ipAddress} của ${reqRecord.requesterName}.`,
                },
            }),
        ]);

        invalidateIpAccessPolicyCache();
        return NextResponse.json({ request: updatedReq });
    } catch (error) {
        console.error('[IpAccessAdmin] Lỗi xử lý yêu cầu duyệt IP:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi xử lý yêu cầu.' }, { status: 500 });
    }
}

