import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/actions/auth';
import { VENDOR_STATUS_META } from '@/lib/vendorStatus';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        if (!id) {
            return NextResponse.json({ error: 'Thiếu ID yêu cầu' }, { status: 400 });
        }

        const ticket = await prisma.iTRequest.findUnique({
            where: { id }
        });

        if (!ticket) {
            return NextResponse.json({ error: 'Không tìm thấy phiếu yêu cầu' }, { status: 404 });
        }

        // Lấy tên khoa phòng
        let deptName = ticket.ma_khoa;
        if (ticket.ma_khoa) {
            const dept = await prisma.department.findFirst({
                where: { ma_khoa: ticket.ma_khoa },
                select: { ten_khoa: true }
            });
            if (dept) deptName = dept.ten_khoa;
        }

        // Lấy thông tin kỹ thuật viên phụ trách
        let assigneeName = 'Chưa phân công';
        let assigneePhone = null;
        if (ticket.assigneeId) {
            const assignee = await prisma.user.findUnique({
                where: { id: ticket.assigneeId },
                select: {
                    name: true,
                    username: true,
                    staff: {
                        select: { so_dien_thoai: true }
                    }
                }
            });
            if (assignee) {
                assigneeName = assignee.name || assignee.username;
                assigneePhone = assignee.staff?.so_dien_thoai || null;
            }
        }

        const dynamic = (ticket.dynamicFields as any) || {};
        const nguoiBao = dynamic['Người báo'] || null;
        const sdt = dynamic['SĐT'] || null;
        const dynamicFiles = Array.isArray(dynamic['Tệp đính kèm']) 
            ? dynamic['Tệp đính kèm'] 
            : (Array.isArray(dynamic['Hình ảnh đính kèm']) ? dynamic['Hình ảnh đính kèm'] : []);
        const itImages = Array.isArray(ticket.it_images) ? ticket.it_images : [];

        return NextResponse.json({
            id: ticket.id,
            ten_loi: ticket.ten_loi,
            ma_ba: ticket.ma_ba,
            category: ticket.category,
            status: ticket.status,
            ma_khoa: ticket.ma_khoa,
            ten_khoa: deptName,
            nguoi_bao: nguoiBao,
            sdt: sdt,
            assigneeName,
            assigneePhone,
            vendorName: ticket.vendorName,
            vendorTicketCode: ticket.vendorTicketCode,
            vendorSentAt: ticket.vendorSentAt,
            vendorExpectedReturnAt: ticket.vendorExpectedReturnAt,
            vendorResponse: dynamic.vendorResponse || dynamic['Phản hồi của đối tác'] || null,
            vendorStatus: dynamic.vendorStatus || 'IN_PROCESSING',
            vendorStatusUpdatedAt: dynamic.vendorStatusUpdatedAt || null,
            vendorStatusUpdatedBy: dynamic.vendorStatusUpdatedBy || null,
            it_note: ticket.it_note,
            dynamicFiles,
            it_images: itImages,
            createdAt: ticket.createdAt,
            updatedAt: ticket.updatedAt
        }, {
            headers: {
                'Cache-Control': 'no-store, no-cache, must-revalidate',
                'Pragma': 'no-cache'
            }
        });
    } catch (error: any) {
        console.error('Lỗi lấy thông tin phiếu chia sẻ:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ' }, { status: 500 });
    }
}

export async function PATCH(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        if (!id) {
            return NextResponse.json({ error: 'Thiếu ID yêu cầu' }, { status: 400 });
        }

        const ticket = await prisma.iTRequest.findUnique({ where: { id } });
        if (!ticket) {
            return NextResponse.json({ error: 'Không tìm thấy phiếu yêu cầu' }, { status: 404 });
        }

        if (ticket.status === 'RESOLVED') {
            return NextResponse.json({ error: 'Phiếu này đã được Bệnh viện xác nhận hoàn thành' }, { status: 400 });
        }

        const body = await request.json().catch(() => ({}));
        const requestedStatus = typeof body.vendorStatus === 'string' && body.vendorStatus.trim()
            ? body.vendorStatus.trim()
            : 'VENDOR_DONE';

        const statusMeta = VENDOR_STATUS_META[requestedStatus];
        if (!statusMeta) {
            return NextResponse.json({ error: 'Trạng thái xử lý bên ngoài không hợp lệ' }, { status: 400 });
        }

        const currentUser = await getCurrentUser().catch(() => null);
        const rawUpdatedBy = typeof body.updatedBy === 'string' ? body.updatedBy.trim() : '';
        const cleanResponse = typeof body.vendorResponse === 'string' ? body.vendorResponse.trim() : '';

        const actorName =
            rawUpdatedBy ||
            (currentUser ? currentUser.name || currentUser.username : '') ||
            ticket.vendorName ||
            'Đối tác ngoài';

        const nowIso = new Date().toISOString();
        const existingDyn = (ticket.dynamicFields as Record<string, any>) || {};
        const nextResponse = cleanResponse || existingDyn.vendorResponse || existingDyn['Phản hồi của đối tác'] || null;

        const nextDynamicFields: Record<string, any> = {
            ...existingDyn,
            vendorStatus: statusMeta.code,
            vendorStatusUpdatedAt: nowIso,
            vendorStatusUpdatedBy: actorName,
            ...(nextResponse
                ? {
                    vendorResponse: nextResponse,
                    'Phản hồi của đối tác': nextResponse,
                }
                : {}),
        };

        await prisma.iTRequest.update({
            where: { id },
            data: {
                dynamicFields: nextDynamicFields,
            },
        });

        try {
            const noteLine = cleanResponse ? `\n- Phản hồi xử lý: ${cleanResponse}` : '';
            await prisma.requestMessage.create({
                data: {
                    itRequestId: id,
                    senderId: currentUser?.id || 'EXTERNAL_VENDOR',
                    senderName: actorName,
                    content: `${statusMeta.emoji} [ĐỐI TÁC CẬP NHẬT: ${statusMeta.shortLabel.toUpperCase()}]: ${actorName} đã xác nhận "${statusMeta.label}".${noteLine}`,
                    channel: 'VENDOR',
                    vendorName: ticket.vendorName || 'Đối tác ngoài',
                    isSystem: true,
                    readBy: currentUser?.id ? [currentUser.id] : [],
                },
            });
        } catch (msgErr) {
            console.error('Lỗi ghi tin nhắn cập nhật trạng thái đối tác:', msgErr);
        }

        return NextResponse.json({
            success: true,
            id,
            vendorStatus: statusMeta.code,
            vendorResponse: nextResponse,
            vendorStatusUpdatedAt: nowIso,
            vendorStatusUpdatedBy: actorName,
        });
    } catch (error: any) {
        console.error('Lỗi cập nhật trạng thái đối tác trên link share:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi cập nhật trạng thái' }, { status: 500 });
    }
}
