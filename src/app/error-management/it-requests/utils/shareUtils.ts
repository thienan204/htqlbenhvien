import { message } from 'antd';
import dayjs from 'dayjs';
import { getBasePath } from '@/utils/config';

export interface VendorSendLogItem {
    attempt: number;
    sentAt: string;
    sentById?: string;
    sentByName: string;
    vendorId?: string | null;
    vendorName?: string | null;
    channel?: 'ZALO_SHARE' | 'STATUS_UPDATE' | 'LINK_SHARE' | string;
    note?: string | null;
}

export function getVendorSendHistory(ticket: any): VendorSendLogItem[] {
    if (!ticket) return [];
    const raw = ticket.dynamicFields?.vendorSendHistory;
    if (Array.isArray(raw) && raw.length > 0) {
        return raw;
    }
    if (ticket.status === 'WAITING_VENDOR' || ticket.vendorSentAt || ticket.vendorName || ticket.vendorId) {
        return [
            {
                attempt: 1,
                sentAt: ticket.vendorSentAt || ticket.updatedAt || ticket.createdAt,
                sentByName: ticket.assigneeName || 'Kỹ thuật CNTT',
                vendorId: ticket.vendorId || null,
                vendorName: ticket.vendorName || 'Đối tác ngoài',
                channel: 'STATUS_UPDATE',
                note: ticket.it_note || null
            }
        ];
    }
    return [];
}

export function getTicketShareUrl(ticketId: string): string {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}${getBasePath()}/error-management/it-requests/share/${ticketId}`;
}

export function getVendorTasksShareUrl(
    vendorId: string,
    options?: { status?: string; targetDepartment?: string }
): string {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams();
    if (options?.status && options.status !== 'ALL') {
        params.set('status', options.status);
    }
    if (options?.targetDepartment && options.targetDepartment !== 'ALL') {
        params.set('targetDepartment', options.targetDepartment);
    }
    const query = params.toString();
    return `${window.location.origin}${getBasePath()}/error-management/vendor-tasks/share/${vendorId}${query ? `?${query}` : ''}`;
}

export function copyVendorTasksShareLink(
    vendorId: string,
    vendorName?: string,
    options?: { status?: string; targetDepartment?: string }
) {
    if (!vendorId) return;
    const url = getVendorTasksShareUrl(vendorId, options);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(url)
            .then(() => message.success(`Đã sao chép Link danh sách công việc${vendorName ? ` của ${vendorName}` : ''}!`))
            .catch(() => message.error('Không thể sao chép liên kết'));
    }
}

export function copyVendorTasksZaloSummary(
    vendor: { id: string; name: string },
    stats: { waiting: number; overdue: number; resolved: number },
    options?: { status?: string; targetDepartment?: string }
) {
    if (!vendor?.id) return;
    const url = getVendorTasksShareUrl(vendor.id, options);
    const lines = [
        `🏥 [BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN]`,
        `📋 DANH SÁCH CÔNG VIỆC KỸ THUẬT GỬI ĐỐI TÁC`,
        `----------------------------------------`,
        `🏢 Đơn vị tiếp nhận: ${vendor.name}`,
        `⏳ Đang chờ xử lý: ${stats.waiting} việc${stats.overdue > 0 ? ` (⚠️ Quá hạn: ${stats.overdue} việc)` : ''}`,
        `✅ Đã hoàn thành: ${stats.resolved} việc`,
        `🔗 Link theo dõi danh sách & lọc trạng thái: ${url}`,
        `----------------------------------------`,
        `Kính đề nghị Quý đơn vị kiểm tra, cập nhật tiến độ xử lý các yêu cầu còn tồn đọng. Trân trọng!`
    ].join('\n');

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(lines)
            .then(() => message.success(`Đã sao chép tin nhắn Zalo kèm Link danh sách cho ${vendor.name}!`))
            .catch(() => message.error('Không thể sao chép tin nhắn'));
    }
}

export function copyTicketShareLink(ticketId: string) {
    if (!ticketId) return;
    const url = getTicketShareUrl(ticketId);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(url)
            .then(() => message.success('Đã sao chép liên kết phiếu gửi đối tác!'))
            .catch(() => message.error('Không thể sao chép liên kết'));
    }
}

export function copyTicketZaloMessage(
    ticket: any,
    options?: {
        deptName?: string;
        attempt?: number;
        history?: VendorSendLogItem[];
    }
) {
    if (!ticket) return;
    const shareUrl = getTicketShareUrl(ticket.id);
    const dept = options?.deptName || ticket.ten_khoa || ticket.ma_khoa || '';
    const nguoiBao = ticket.dynamicFields?.['Người báo'] || ticket.nguoi_bao || '';
    const sdt = ticket.dynamicFields?.['SĐT'] || ticket.sdt || '';
    const historyList = options?.history || getVendorSendHistory(ticket);
    const attemptNumber = options?.attempt ?? (historyList.length > 0 ? historyList.length : 1);

    const headerTitle = attemptNumber >= 2
        ? `🔔 YÊU CẦU HỖ TRỢ KỸ THUẬT GỬI ĐỐI TÁC - GỬI NHẮC LẦN ${attemptNumber}`
        : `📋 YÊU CẦU HỖ TRỢ KỸ THUẬT GỬI ĐỐI TÁC (LẦN 1)`;

    const historyLine = historyList.length > 0 && attemptNumber >= 2
        ? `🕒 Lịch sử các lần gửi trước: ${historyList.map(h => `Lần ${h.attempt} (${dayjs(h.sentAt).format('DD/MM HH:mm')})`).join(' → ')} → Lần ${attemptNumber} (${dayjs().format('DD/MM HH:mm')})`
        : null;

    const lines = [
        `🏥 [BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN]`,
        headerTitle,
        `----------------------------------------`,
        `🏢 Đơn vị phụ trách: ${ticket.vendorName || 'Đối tác ngoài'}`,
        `📌 Sự cố: ${ticket.ten_loi || 'Hỗ trợ kỹ thuật'}`,
        ticket.ma_ba ? `📄 Mã Bệnh Án: ${ticket.ma_ba}` : null,
        dept ? `🏥 Khoa/Phòng yêu cầu: ${dept}` : null,
        nguoiBao ? `👤 Người báo: ${nguoiBao} ${sdt ? `(SĐT: ${sdt})` : ''}` : null,
        ticket.assigneeName ? `👨‍💻 Kỹ thuật CNTT phụ trách: ${ticket.assigneeName} ${ticket.assigneePhone ? `(SĐT: ${ticket.assigneePhone})` : ''}` : null,
        ticket.it_note ? `⚙️ Yêu cầu kỹ thuật & Kế hoạch: ${ticket.it_note}` : null,
        ticket.vendorExpectedReturnAt ? `⏰ Hạn hoàn thành: ${dayjs(ticket.vendorExpectedReturnAt).format('DD/MM/YYYY')}` : null,
        ticket.vendorTicketCode ? `🎫 Mã ticket hãng: ${ticket.vendorTicketCode}` : null,
        ticket.vendorResponse ? `💬 Ý kiến / Phản hồi từ đối tác: ${ticket.vendorResponse}` : null,
        historyLine,
        `🔗 Link xem chi tiết & tệp đính kèm: ${shareUrl}`,
        `----------------------------------------`
    ].filter(Boolean).join('\n');

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(lines)
            .then(() => message.success(`Đã sao chép tin nhắn Zalo (Lần ${attemptNumber}) kèm liên kết!`))
            .catch(() => message.error('Không thể sao chép tin nhắn'));
    }
}

export async function shareTicketToVendorZalo(
    ticket: any,
    options?: {
        deptName?: string;
        onLogged?: (result?: any) => void;
    }
) {
    if (!ticket?.id) return;
    const currentHistory = getVendorSendHistory(ticket);
    const nextAttempt = currentHistory.length + 1;

    // 1. Copy ngay lập tức vào clipboard khi user click để tránh bị trình duyệt chặn
    copyTicketZaloMessage(ticket, {
        deptName: options?.deptName,
        attempt: nextAttempt,
        history: currentHistory
    });

    // 2. Ghi nhận lần gửi vào hệ thống (Async)
    try {
        const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: ticket.id,
                action: 'LOG_VENDOR_SEND',
                channel: 'ZALO_SHARE',
                vendorId: ticket.vendorId || null,
                vendorName: ticket.vendorName || null,
                note: ticket.it_note || null
            })
        });
        if (res.ok) {
            const updated = await res.json().catch(() => null);
            options?.onLogged?.(updated);
        }
    } catch (err) {
        console.error('Lỗi ghi nhận lịch sử gửi Zalo đối tác:', err);
    }
}
