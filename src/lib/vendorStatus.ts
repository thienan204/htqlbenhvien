export type ExternalVendorStatus = 'IN_PROCESSING' | 'VENDOR_DONE' | string;

export interface VendorStatusMeta {
    code: string;
    label: string;
    shortLabel: string;
    color: string;
    emoji: string;
    isDone: boolean;
}

/**
 * Danh mục trạng thái xử lý phía đơn vị đối tác ngoài.
 * Thiết kế dạng bảng cấu hình mở rộng để dễ bổ sung thêm các bước trung gian sau này.
 */
export const VENDOR_STATUS_META: Record<string, VendorStatusMeta> = {
    IN_PROCESSING: {
        code: 'IN_PROCESSING',
        label: 'Đang chờ đối tác xử lý',
        shortLabel: 'Chờ đối tác xử lý',
        color: 'orange',
        emoji: '⏳',
        isDone: false,
    },
    VENDOR_DONE: {
        code: 'VENDOR_DONE',
        label: 'Đối tác báo đã xử lý xong (Chờ BV kiểm tra)',
        shortLabel: 'Đối tác báo đã xong',
        color: 'success',
        emoji: '✅',
        isDone: true,
    },
};

export function getVendorStatusMeta(ticket: any): VendorStatusMeta & {
    updatedAt?: string | null;
    updatedBy?: string | null;
} {
    const dyn = (ticket?.dynamicFields as Record<string, any>) || {};
    const code = ticket?.vendorStatus || dyn.vendorStatus || 'IN_PROCESSING';
    const meta = VENDOR_STATUS_META[code] || VENDOR_STATUS_META.IN_PROCESSING;
    return {
        ...meta,
        updatedAt: ticket?.vendorStatusUpdatedAt || dyn.vendorStatusUpdatedAt || null,
        updatedBy: ticket?.vendorStatusUpdatedBy || dyn.vendorStatusUpdatedBy || null,
    };
}

