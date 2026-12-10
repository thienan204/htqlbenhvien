import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/actions/auth';
import { sendPushNotification } from '@/lib/firebase-admin';
import { emitEvent } from '@/lib/notificationService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const HOSPITAL_SUPPORT_ROLES = ['ADMIN', 'CNTT', 'VTYT', 'HCQT'];

export async function GET(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        if (!id) {
            return NextResponse.json({ error: 'Thiếu ID yêu cầu' }, { status: 400 });
        }

        const ticket = await prisma.iTRequest.findUnique({
            where: { id },
            select: {
                id: true,
                ma_khoa: true,
                vendorName: true
            }
        });
        if (!ticket) {
            return NextResponse.json({ error: 'Không tìm thấy phiếu yêu cầu' }, { status: 404 });
        }

        const currentUser = await getCurrentUser().catch(() => null);

        // Chỉ lấy kênh VENDOR để bảo mật tuyệt đối tin nhắn nội bộ (INTERNAL)
        const messages = await prisma.requestMessage.findMany({
            where: {
                itRequestId: id,
                channel: 'VENDOR'
            },
            orderBy: { createdAt: 'asc' }
        });

        // Nếu người xem đang đăng nhập tài khoản bệnh viện -> đánh dấu đã đọc các tin nhắn kênh VENDOR
        if (currentUser?.id) {
            try {
                await prisma.$executeRawUnsafe(
                    `
                    UPDATE "RequestMessage"
                    SET "readBy" = array_append("readBy", $1)
                    WHERE "itRequestId" = $2 AND "channel" = 'VENDOR' AND NOT ($1 = ANY("readBy"))
                    `,
                    currentUser.id,
                    id
                );
            } catch (e) {
                console.error('Lỗi đánh dấu đã đọc kênh VENDOR trên link share:', e);
            }
        }

        // Lấy thông tin người gửi thuộc hệ thống bệnh viện (bỏ qua ID khách ngoài)
        const internalSenderIds = Array.from(
            new Set(
                messages
                    .map(m => m.senderId)
                    .filter(sid => sid && !sid.startsWith('EXTERNAL_VENDOR'))
            )
        );

        const senders = internalSenderIds.length > 0
            ? await prisma.user.findMany({
                where: { id: { in: internalSenderIds } },
                select: { id: true, name: true, username: true, role: true, ma_khoa: true }
            })
            : [];
        const senderMap = new Map(senders.map(s => [s.id, s]));

        const enrichedMessages = messages.map(msg => {
            const sender = senderMap.get(msg.senderId);
            const role = sender?.role || (msg.senderId.startsWith('EXTERNAL_VENDOR') ? 'VENDOR' : '');
            const isHospitalStaff = Boolean(sender && HOSPITAL_SUPPORT_ROLES.includes(sender.role));

            let senderDepartment = '';
            if (msg.isSystem) {
                senderDepartment = 'Hệ thống';
            } else if (isHospitalStaff) {
                if (sender?.role === 'VTYT') senderDepartment = 'Phòng Vật tư Y tế';
                else if (sender?.role === 'HCQT') senderDepartment = 'Phòng Hành chính Quản trị';
                else senderDepartment = 'Phòng CNTT Bệnh viện';
            } else {
                const vName = msg.vendorName || ticket.vendorName;
                senderDepartment = vName ? `Đối tác ${vName}` : 'Đối tác ngoài';
            }

            return {
                ...msg,
                senderRole: role,
                senderDepartment,
                isHospitalStaff
            };
        });

        return NextResponse.json(
            {
                messages: enrichedMessages,
                currentUser: currentUser
                    ? {
                        id: currentUser.id,
                        name: currentUser.name || currentUser.username,
                        role: currentUser.role
                    }
                    : null
            },
            {
                headers: {
                    'Cache-Control': 'no-store, no-cache, must-revalidate',
                    'Pragma': 'no-cache'
                }
            }
        );
    } catch (error) {
        console.error('Lỗi GET messages kênh đối tác trên link share:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ' }, { status: 500 });
    }
}

export async function POST(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        if (!id) {
            return NextResponse.json({ error: 'Thiếu ID yêu cầu' }, { status: 400 });
        }

        const ticket = await prisma.iTRequest.findUnique({
            where: { id }
        });
        if (!ticket) {
            return NextResponse.json({ error: 'Không tìm thấy phiếu yêu cầu' }, { status: 404 });
        }

        const body = await request.json();
        const content = typeof body.content === 'string' ? body.content.trim() : '';
        const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : null;
        const guestName = typeof body.senderName === 'string' ? body.senderName.trim() : '';

        if (!content && !imageUrl) {
            return NextResponse.json({ error: 'Vui lòng nhập nội dung hoặc đính kèm hình ảnh' }, { status: 400 });
        }

        const currentUser = await getCurrentUser().catch(() => null);
        const isHospitalUser = Boolean(currentUser && HOSPITAL_SUPPORT_ROLES.includes(currentUser.role));

        const senderId = currentUser?.id || 'EXTERNAL_VENDOR';
        const senderDisplayName = isHospitalUser
            ? (currentUser!.name || currentUser!.username)
            : (guestName || (currentUser?.role === 'VENDOR' ? (currentUser.name || currentUser.username) : '') || ticket.vendorName || 'Kỹ thuật viên Đối tác');

        const msgVendorName = isHospitalUser ? null : (ticket.vendorName || 'Đối tác ngoài');

        const newMessage = await prisma.requestMessage.create({
            data: {
                itRequestId: id,
                senderId,
                senderName: senderDisplayName,
                content,
                imageUrl: imageUrl || null,
                channel: 'VENDOR',
                vendorName: msgVendorName,
                readBy: currentUser?.id ? [currentUser.id] : []
            }
        });

        // Gửi thông báo real-time & Push Notification về Bệnh viện khi Đối tác nhắn tin
        if (!isHospitalUser) {
            let notifyUserIds: string[] = [];
            if (ticket.assigneeId) {
                notifyUserIds = [ticket.assigneeId];
            } else {
                try {
                    const deptRole = ticket.targetDepartment || 'CNTT';
                    const staffUsers = await prisma.user.findMany({
                        where: { role: { in: [deptRole, 'ADMIN'] }, isActive: true },
                        select: { id: true }
                    });
                    notifyUserIds = staffUsers.map(u => u.id);
                } catch (err) {
                    console.error('Lỗi tìm nhân sự nhận thông báo tin nhắn đối tác:', err);
                }
            }

            if (notifyUserIds.length > 0) {
                const snippet = content
                    ? (content.length > 60 ? `${content.slice(0, 60)}...` : content)
                    : '[Hình ảnh]';
                await sendPushNotification(
                    notifyUserIds,
                    `🏢 Phản hồi mới từ ${ticket.vendorName || 'Đối tác ngoài'}`,
                    `${senderDisplayName}: ${snippet}`,
                    `/error-management/it-requests?highlight=${ticket.id}`
                ).catch(() => {});
            }
        }

        emitEvent('NEW_IT_REQUEST_MESSAGE', {
            ticketId: ticket.id,
            senderId,
            senderName: senderDisplayName,
            content: newMessage.content,
            channel: 'VENDOR',
            vendorName: msgVendorName,
            ma_ba: ticket.ma_ba,
            ten_loi: ticket.ten_loi,
            ma_khoa: ticket.ma_khoa
        });

        const senderDepartment = isHospitalUser
            ? (currentUser?.role === 'VTYT'
                ? 'Phòng Vật tư Y tế'
                : currentUser?.role === 'HCQT'
                ? 'Phòng Hành chính Quản trị'
                : 'Phòng CNTT Bệnh viện')
            : (ticket.vendorName ? `Đối tác ${ticket.vendorName}` : 'Đối tác ngoài');

        return NextResponse.json({
            ...newMessage,
            senderRole: isHospitalUser ? currentUser!.role : 'VENDOR',
            senderDepartment,
            isHospitalStaff: isHospitalUser
        });
    } catch (error) {
        console.error('Lỗi POST messages kênh đối tác trên link share:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi gửi tin nhắn' }, { status: 500 });
    }
}

