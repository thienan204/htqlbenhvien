import { getBasePath } from '@/utils/config';
import { Ticket } from '../types';

export type TicketSourceGroup = 'KHOA' | 'KE_HOACH' | 'XML';

export interface XmlInAppTabTarget {
    key: string;
    title: string;
    sourceType: 'XML' | 'CHUYEN_DE';
    xmlErrorIds: string[];
    ticketIds: string[];
    maLk?: string;
}

export function isUnfinishedTicket(t: Ticket): boolean {
    return !['RESOLVED', 'CLOSED'].includes(t.status);
}

export function isXmlTicket(t: Ticket): boolean {
    if (t.isXmlGroupRow) return true;
    const df = (t.dynamicFields || {}) as Record<string, unknown>;
    const loaiLoi = String(df['Loại lỗi'] || '');
    return Boolean(
        t.ten_loi?.includes('[Hỗ trợ Lỗi Hồ sơ]') ||
            t.ten_loi?.includes('[Khoa tự xử lý - Duyệt lại BA]') ||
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

export function isRunningInStandaloneApp(): boolean {
    if (typeof window === 'undefined') return false;
    const nav = window.navigator as Navigator & { standalone?: boolean };
    return Boolean(
        window.matchMedia('(display-mode: standalone)').matches || nav.standalone
    );
}

function resolveXmlSourceType(ticket: Ticket): 'XML' | 'CHUYEN_DE' {
    const df = (ticket.dynamicFields || {}) as Record<string, unknown>;
    const loaiLoi = String(df['Loại lỗi'] || '');
    return loaiLoi.includes('Chuyên đề') ? 'CHUYEN_DE' : 'XML';
}

export function buildXmlErrorPageUrl(ticket: Ticket): string {
    const df = (ticket.dynamicFields || {}) as Record<string, unknown>;
    const params = new URLSearchParams();
    params.set('sourceType', resolveXmlSourceType(ticket));

    const xmlErrorId = String(ticket.xmlErrorId || df['xmlErrorId'] || '').trim();
    if (xmlErrorId) {
        params.set('xmlErrorId', xmlErrorId);
    } else if (ticket.id && !ticket.isXmlGroupRow) {
        params.set('ticketId', ticket.id);
    } else {
        const maLk = String(df['Mã LK'] || ticket.ma_ba || '').trim();
        if (maLk) {
            params.set('ma_lk', maLk);
        } else {
            const detail = String(df['Chi tiết vi phạm'] || '').trim();
            if (detail) {
                params.set('detail', detail.slice(0, 60));
            }
        }
    }

    return `${getBasePath()}/error-management/xml-errors?${params.toString()}`;
}

export function buildXmlErrorBatchUrl(tickets: Ticket[]): string {
    if (tickets.length === 0) {
        return `${getBasePath()}/error-management/xml-errors`;
    }
    if (tickets.length === 1) {
        return buildXmlErrorPageUrl(tickets[0]);
    }
    const params = new URLSearchParams();
    params.set('sourceType', resolveXmlSourceType(tickets[0]));

    const xmlIds = tickets
        .map((t) => String(t.xmlErrorId || (t.dynamicFields as Record<string, unknown>)?.['xmlErrorId'] || '').trim())
        .filter(Boolean);
    const ticketIds = tickets.map((t) => t.id).filter(Boolean);

    if (xmlIds.length > 0) {
        params.set('xmlErrorIds', xmlIds.join(','));
    } else if (ticketIds.length > 0) {
        params.set('ticketIds', ticketIds.join(','));
    }

    return `${getBasePath()}/error-management/xml-errors?${params.toString()}`;
}

export function createXmlTabTarget(targetTickets: Ticket[]): XmlInAppTabTarget {
    if (targetTickets.length === 0) {
        return {
            key: 'xml-all',
            title: 'Danh sách lỗi XML',
            sourceType: 'XML',
            xmlErrorIds: [],
            ticketIds: [],
        };
    }

    const first = targetTickets[0];
    const df = (first.dynamicFields || {}) as Record<string, unknown>;
    const xmlIds = targetTickets
        .map((t) => String(t.xmlErrorId || (t.dynamicFields as Record<string, unknown>)?.['xmlErrorId'] || '').trim())
        .filter(Boolean);
    const ticketIds = targetTickets.map((t) => t.id).filter(Boolean);
    const maLk = String(df['Mã LK'] || first.ma_ba || '').trim();

    const key =
        targetTickets.length === 1
            ? `xml-ticket-${xmlIds[0] || ticketIds[0]}`
            : `xml-batch-${first.assigneeId || 'all'}-${ticketIds.length}`;

    const title =
        targetTickets.length === 1
            ? `Lỗi XML${maLk ? `: ${maLk}` : ''}`
            : `Lỗi XML (${targetTickets.length} hồ sơ)`;

    return {
        key,
        title,
        sourceType: resolveXmlSourceType(first),
        xmlErrorIds: xmlIds,
        ticketIds,
        maLk: targetTickets.length === 1 ? maLk : undefined,
    };
}

/**
 * Mở trang chi tiết lỗi XML đúng ngữ cảnh:
 * - Nếu đang ở App PWA (standalone): mở tab ngay bên cạnh tab chính trong App.
 * - Nếu đang ở Trình duyệt: mở tab mới ngay cạnh tab chính trong Trình duyệt (giữ opener để tránh PWA link capturing).
 */
export function openXmlErrorDestination(
    targetTickets: Ticket[],
    onOpenInAppTab?: (tab: XmlInAppTabTarget) => void
) {
    if (typeof window === 'undefined') return;
    if (isRunningInStandaloneApp() && onOpenInAppTab) {
        onOpenInAppTab(createXmlTabTarget(targetTickets));
        return;
    }
    const url =
        targetTickets.length <= 1
            ? targetTickets[0]
                ? buildXmlErrorPageUrl(targetTickets[0])
                : `${getBasePath()}/error-management/xml-errors`
            : buildXmlErrorBatchUrl(targetTickets);
    window.open(url, '_blank');
}
