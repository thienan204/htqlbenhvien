import type { Ticket } from '../types';

export type FocusLocationType = 'AT_OFFICE' | 'ON_SITE';

export interface FocusTaskDisplayMeta {
    focusType: FocusLocationType;
    isAtOffice: boolean;
    label: string;
    compactLabel: string;
    tooltip: string;
    tagColor: 'orange' | 'purple';
    tagClassName: string;
    deptName: string | null;
}

const INTERNAL_IT_DEPT_CODES = new Set(['CNTT', 'VTYT', 'HCQT', 'KP046', 'KP038', 'KP040']);

/**
 * Chuẩn hóa thông tin hiển thị cho phiếu đang bật chế độ tập trung / đi khoa phòng.
 */
export function getFocusTaskDisplayMeta(ticket: Ticket, departments: any[] = []): FocusTaskDisplayMeta | null {
    if (!ticket?.isFocusTask) return null;

    const df = ticket.dynamicFields && typeof ticket.dynamicFields === 'object'
        ? (ticket.dynamicFields as Record<string, unknown>)
        : {};

    const rawFocusType = typeof df.focusType === 'string' ? df.focusType : undefined;
    const isManualFocusPlan = Boolean(
        String(df['Loại yêu cầu'] || '').toLowerCase().includes('tập trung') ||
        df['Lý do tập trung']
    );

    const explicitDeptName = typeof df['Khoa phòng đi'] === 'string' ? df['Khoa phòng đi'].trim() : '';
    const resolvedTicketDeptName =
        ticket.ma_khoa && !INTERNAL_IT_DEPT_CODES.has(ticket.ma_khoa)
            ? (
                departments.find((d) => d?.ma_khoa === ticket.ma_khoa)?.ten_khoa ||
                ticket.ten_khoa ||
                ticket.ma_khoa
            )
            : '';

    const deptName = explicitDeptName || resolvedTicketDeptName || null;

    if (rawFocusType === 'AT_OFFICE') {
        return {
            focusType: 'AT_OFFICE',
            isAtOffice: true,
            label: '🎯 Tập trung tại phòng',
            compactLabel: '🎯 Tại phòng',
            tooltip: 'Công việc tập trung tại phòng (Tạm ngưng nhận chia việc tự động)',
            tagColor: 'orange',
            tagClassName: 'm-0 font-bold border-amber-300 bg-amber-50 text-amber-700 shadow-2xs inline-flex items-center gap-1 cursor-default shrink-0',
            deptName: null
        };
    }

    if (rawFocusType === 'ON_SITE') {
        return {
            focusType: 'ON_SITE',
            isAtOffice: false,
            label: deptName ? `🚶 Đi khoa phòng: ${deptName}` : '🚶 Đi khoa phòng',
            compactLabel: deptName ? `🚶 ${deptName}` : '🚶 Đi khoa phòng',
            tooltip: deptName
                ? `Đi khoa phòng (${deptName}) — Tạm ngưng nhận chia việc tự động`
                : 'Đi khoa phòng — Tạm ngưng nhận chia việc tự động',
            tagColor: 'purple',
            tagClassName: 'm-0 font-bold border-purple-300 bg-purple-50 text-purple-700 shadow-2xs inline-flex items-center gap-1 cursor-default shrink-0',
            deptName
        };
    }

    // Dữ liệu cũ hoặc ticket do nhân viên khoa phòng gửi lên rồi KTV bật "Đi khoa phòng / Kéo dài"
    if (!isManualFocusPlan) {
        return {
            focusType: 'ON_SITE',
            isAtOffice: false,
            label: deptName ? `🚶 Đi khoa phòng: ${deptName}` : '🚶 Đi khoa phòng / Kéo dài',
            compactLabel: deptName ? `🚶 ${deptName}` : '🚶 Đi khoa',
            tooltip: deptName
                ? `Việc xử lý tại ${deptName} / kéo dài (Kỹ thuật viên đang tạm ngưng nhận chia việc tự động)`
                : 'Việc xử lý tại khoa phòng / kéo dài (Kỹ thuật viên đang tạm ngưng nhận chia việc tự động)',
            tagColor: 'purple',
            tagClassName: 'm-0 font-bold border-purple-300 bg-purple-50 text-purple-700 shadow-2xs inline-flex items-center gap-1 cursor-default shrink-0',
            deptName
        };
    }

    // Phiếu tập trung tạo trước đây khi chưa lưu focusType
    return {
        focusType: deptName ? 'ON_SITE' : 'AT_OFFICE',
        isAtOffice: !deptName,
        label: deptName ? `🚶 Đi khoa phòng: ${deptName}` : '🎯 Tập trung tại phòng',
        compactLabel: deptName ? `🚶 ${deptName}` : '🎯 Tập trung',
        tooltip: deptName
            ? `Đi khoa phòng (${deptName}) — Tạm ngưng nhận chia việc tự động`
            : 'Công việc tập trung tại phòng (Tạm ngưng nhận chia việc tự động)',
        tagColor: deptName ? 'purple' : 'orange',
        tagClassName: deptName
            ? 'm-0 font-bold border-purple-300 bg-purple-50 text-purple-700 shadow-2xs inline-flex items-center gap-1 cursor-default shrink-0'
            : 'm-0 font-bold border-amber-300 bg-amber-50 text-amber-700 shadow-2xs inline-flex items-center gap-1 cursor-default shrink-0',
        deptName
    };
}

