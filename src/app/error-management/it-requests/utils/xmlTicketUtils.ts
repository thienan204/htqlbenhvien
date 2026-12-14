import { getBasePath } from '@/utils/config';
import { Ticket } from '../types';

export type TicketSourceGroup = 'KHOA' | 'KE_HOACH' | 'XML';

export function isUnfinishedTicket(t: Ticket): boolean {
    return !['RESOLVED', 'CLOSED'].includes(t.status);
}

export function isXmlTicket(t: Ticket): boolean {
    if (t.isXmlGroupRow) return true;
    const df = (t.dynamicFields || {}) as Record<string, unknown>;
    const loaiLoi = String(df['Loại lỗi'] || '');
    return Boolean(
        t.ten_loi?.includes('[Hỗ trợ Lỗi Hồ sơ]') ||
            loaiLoi.includes('Lỗi XML') ||
            loaiLoi.includes('Lỗi Chuyên đề') ||
            df['Mã LK'] ||
            df['Nguồn tạo'] === 'CNTT_BULK_XML'
    );
}

export function getTicketSourceGroup(t: Ticket): TicketSourceGroup {
    if (isXmlTicket(t)) return 'XML';
    const df = (t.dynamicFields || {}) as Record<string, unknown>;
    const loaiYeuCau = String(df['Loại yêu cầu'] || '').toLowerCase();
    const isKeHoach = Boolean(
        t.isFocusTask ||
            df['scheduledAt'] ||
            df['Thời gian thực hiện'] ||
            loaiYeuCau.includes('kế hoạch') ||
            loaiYeuCau.includes('tập trung')
    );
    return isKeHoach ? 'KE_HOACH' : 'KHOA';
}

export function buildXmlErrorPageUrl(ticket: Ticket): string {
    const df = (ticket.dynamicFields || {}) as Record<string, unknown>;
    const loaiLoi = String(df['Loại lỗi'] || '');
    const params = new URLSearchParams();
    if (loaiLoi.includes('Chuyên đề')) {
        params.set('sourceType', 'CHUYEN_DE');
    } else {
        params.set('sourceType', 'XML');
    }
    const maLk = String(df['Mã LK'] || ticket.ma_ba || '').trim();
    if (maLk) {
        params.set('ma_lk', maLk);
    } else {
        const detail = String(df['Chi tiết vi phạm'] || '').trim();
        if (detail) {
            params.set('detail', detail.slice(0, 60));
        }
    }
    return `${getBasePath()}/error-management/xml-errors?${params.toString()}`;
}

