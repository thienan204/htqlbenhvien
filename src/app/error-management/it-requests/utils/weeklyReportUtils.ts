import dayjs, { Dayjs } from 'dayjs';
import * as XLSX from 'xlsx';
import { getVendorStatusMeta } from '@/lib/vendorStatus';
import { getVendorSendHistory } from './shareUtils';

export interface BriefingTicketItem {
    id: string;
    ma_ba?: string | null;
    category: string;
    ten_loi: string;
    ma_khoa: string;
    ten_khoa?: string | null;
    assigneeId?: string | null;
    assigneeName?: string | null;
    transferToId?: string | null;
    status: string;
    isFocusTask?: boolean;
    vendorId?: string | null;
    vendorName?: string | null;
    vendorTicketCode?: string | null;
    vendorSentAt?: string | null;
    vendorExpectedReturnAt?: string | null;
    vendorResponse?: string | null;
    vendorStatus?: string | null;
    it_note?: string | null;
    startedAt?: string | null;
    resolvedAt?: string | null;
    createdAt: string;
    updatedAt: string;
    dynamicFields?: Record<string, any> | null;
}

export interface HospitalWeekRange {
    weekOffset: number;
    start: Dayjs;          // 07:00 Thứ Hai
    endExclusive: Dayjs;   // 07:00 Thứ Hai kế tiếp (mốc cắt < 07:00)
    pickerEnd: Dayjs;      // 06:59 Thứ Hai kế tiếp (hiển thị trong RangePicker)
    label: string;         // VD: "07/12/2026 07:00 → < 14/12/2026 07:00"
    shortTitle: string;    // VD: "Tuần trước (07/12 - 14/12)"
}

export interface StaffBriefingSeedUser {
    id: string;
    name?: string | null;
    username?: string | null;
    isLeader?: boolean;
    isTeamLeader?: boolean;
}

export interface DepartmentItem {
    ma_khoa: string;
    ten_khoa: string;
}

export interface StaffWeeklyReportSummary {
    staffId: string;
    staffName: string;
    isLeader: boolean;
    isTeamLeader: boolean;
    totalRelated: number;
    completedInWeek: BriefingTicketItem[];
    unfinishedTasks: BriefingTicketItem[];
    vendorTasks: BriefingTicketItem[];
    focusTasks: BriefingTicketItem[];
    vendorWaitingCount: number;
    vendorOverdueCount: number;
    vendorDoneReportedCount: number;
    softwareCount: number;
    hardwareCount: number;
    avgProcessMinutes: number;
    avgProcessDisplay: string;
}

function parseShiftMorningHourMinute(morningStartTime?: string): { hour: number; minute: number } {
    if (!morningStartTime) return { hour: 7, minute: 0 };
    const parts = morningStartTime.trim().split(':');
    if (parts.length < 2) return { hour: 7, minute: 0 };
    const hour = parseInt(parts[0], 10);
    const minute = parseInt(parts[1], 10);
    return {
        hour: Number.isFinite(hour) ? hour : 7,
        minute: Number.isFinite(minute) ? minute : 0,
    };
}

/**
 * Tính khung tuần giao ban Bệnh viện:
 * Từ 07:00 Thứ Hai đến trước 07:00 Thứ Hai tuần kế tiếp.
 * weekOffset = -1 là Tuần trước (mặc định họp giao ban sáng Thứ Hai).
 */
export function getHospitalWeekRange(
    weekOffset: number = -1,
    morningStartTime: string = '07:00',
    referenceDate?: Dayjs
): HospitalWeekRange {
    const now = referenceDate ? referenceDate.clone() : dayjs();
    const hm = parseShiftMorningHourMinute(morningStartTime);

    // dayjs().day(): 0 = CN, 1 = T2 ... 6 = T7 -> số ngày cách Thứ Hai tuần này
    const daysFromMonday = (now.day() + 6) % 7;
    const thisWeekMonday = now
        .subtract(daysFromMonday, 'day')
        .hour(hm.hour)
        .minute(hm.minute)
        .second(0)
        .millisecond(0);

    const start = thisWeekMonday.add(weekOffset * 7, 'day');
    const endExclusive = start.add(7, 'day');
    const pickerEnd = endExclusive.subtract(1, 'minute');

    const timeLabel = `${String(hm.hour).padStart(2, '0')}:${String(hm.minute).padStart(2, '0')}`;
    const label = `${start.format('DD/MM/YYYY')} ${timeLabel} → trước ${endExclusive.format('DD/MM/YYYY')} ${timeLabel}`;

    const prefix =
        weekOffset === -1
            ? 'Tuần trước'
            : weekOffset === 0
              ? 'Tuần này'
              : `Cách ${Math.abs(weekOffset)} tuần`;

    const shortTitle = `${prefix} (${start.format('DD/MM')} - ${endExclusive.format('DD/MM')})`;

    return {
        weekOffset,
        start,
        endExclusive,
        pickerEnd,
        label,
        shortTitle,
    };
}

export function isTimestampInWeek(ts: string | null | undefined, range: HospitalWeekRange): boolean {
    if (!ts) return false;
    const ms = dayjs(ts).valueOf();
    return ms >= range.start.valueOf() && ms < range.endExclusive.valueOf();
}

export function formatDurationMinutes(totalMins: number): string {
    if (!Number.isFinite(totalMins) || totalMins <= 0) return 'N/A';
    const rounded = Math.round(totalMins);
    if (rounded < 60) return `${rounded} phút`;
    const hours = Math.floor(rounded / 60);
    const mins = rounded % 60;
    return mins > 0 ? `${hours}h ${mins}p` : `${hours} giờ`;
}

export function getTicketResolvedTime(ticket: BriefingTicketItem): string | null {
    if (ticket.resolvedAt) return ticket.resolvedAt;
    if (ticket.status === 'RESOLVED') return ticket.updatedAt;
    return null;
}

export function isTicketVendorRelated(ticket: BriefingTicketItem): boolean {
    return (
        ticket.status === 'WAITING_VENDOR' ||
        Boolean(ticket.vendorId || ticket.vendorName || ticket.vendorSentAt)
    );
}

export function isTicketVendorOverdue(ticket: BriefingTicketItem, refTime: Dayjs = dayjs()): boolean {
    if (ticket.status !== 'WAITING_VENDOR' || !ticket.vendorExpectedReturnAt) return false;
    return refTime.isAfter(dayjs(ticket.vendorExpectedReturnAt).endOf('day'));
}

export function computeWeeklyBriefingSummaries(
    tickets: BriefingTicketItem[],
    staffUsers: StaffBriefingSeedUser[],
    range: HospitalWeekRange
): StaffWeeklyReportSummary[] {
    const startMs = range.start.valueOf();
    const endMs = range.endExclusive.valueOf();

    const buckets = new Map<
        string,
        {
            staffId: string;
            staffName: string;
            isLeader: boolean;
            isTeamLeader: boolean;
            seenCompleted: Set<string>;
            seenUnfinished: Set<string>;
            seenVendor: Set<string>;
            seenFocus: Set<string>;
            seenAll: Set<string>;
            completedInWeek: BriefingTicketItem[];
            unfinishedTasks: BriefingTicketItem[];
            vendorTasks: BriefingTicketItem[];
            focusTasks: BriefingTicketItem[];
        }
    >();

    const ensureBucket = (id: string, name: string, isLeader = false, isTeamLeader = false) => {
        if (!buckets.has(id)) {
            buckets.set(id, {
                staffId: id,
                staffName: name,
                isLeader,
                isTeamLeader,
                seenCompleted: new Set(),
                seenUnfinished: new Set(),
                seenVendor: new Set(),
                seenFocus: new Set(),
                seenAll: new Set(),
                completedInWeek: [],
                unfinishedTasks: [],
                vendorTasks: [],
                focusTasks: [],
            });
        }
        return buckets.get(id)!;
    };

    staffUsers.forEach((u) => {
        ensureBucket(u.id, u.name || u.username || 'Nhân viên', Boolean(u.isLeader), Boolean(u.isTeamLeader));
    });

    const UNFINISHED_STATUSES = new Set(['PENDING', 'IN_PROGRESS', 'PAUSED', 'TRANSFERRING']);

    tickets.forEach((ticket) => {
        const createdMs = dayjs(ticket.createdAt).valueOf();
        const ownerId = ticket.assigneeId || ticket.transferToId || 'UNASSIGNED';
        const ownerName =
            ownerId === 'UNASSIGNED'
                ? 'Chưa phân công'
                : ticket.assigneeName || 'Kỹ thuật viên';

        const bucket = ensureBucket(ownerId, ownerName);

        const resolvedTime = getTicketResolvedTime(ticket);
        const completedThisWeek = ticket.status === 'RESOLVED' && isTimestampInWeek(resolvedTime, range);
        const createdBeforeWeekEnd = createdMs < endMs;
        const createdInWeek = createdMs >= startMs && createdMs < endMs;
        const vendorSentInWeek = isTimestampInWeek(ticket.vendorSentAt, range);

        if (completedThisWeek && !bucket.seenCompleted.has(ticket.id)) {
            bucket.seenCompleted.add(ticket.id);
            bucket.seenAll.add(ticket.id);
            bucket.completedInWeek.push(ticket);
        }

        if (UNFINISHED_STATUSES.has(ticket.status) && createdBeforeWeekEnd && !bucket.seenUnfinished.has(ticket.id)) {
            bucket.seenUnfinished.add(ticket.id);
            bucket.seenAll.add(ticket.id);
            bucket.unfinishedTasks.push(ticket);
        }

        const includeVendorTask =
            (ticket.status === 'WAITING_VENDOR' && createdBeforeWeekEnd) ||
            (isTicketVendorRelated(ticket) && (createdInWeek || vendorSentInWeek || completedThisWeek));

        if (includeVendorTask && !bucket.seenVendor.has(ticket.id)) {
            bucket.seenVendor.add(ticket.id);
            bucket.seenAll.add(ticket.id);
            bucket.vendorTasks.push(ticket);
        }

        const focusHappenedInWeek =
            completedThisWeek ||
            createdInWeek ||
            isTimestampInWeek(ticket.startedAt, range) ||
            (UNFINISHED_STATUSES.has(ticket.status) && createdBeforeWeekEnd) ||
            (ticket.status === 'WAITING_VENDOR' && createdBeforeWeekEnd);

        if (ticket.isFocusTask && focusHappenedInWeek && !bucket.seenFocus.has(ticket.id)) {
            bucket.seenFocus.add(ticket.id);
            bucket.seenAll.add(ticket.id);
            bucket.focusTasks.push(ticket);
        }
    });

    const summaries: StaffWeeklyReportSummary[] = [];

    buckets.forEach((b) => {
        if (b.staffId === 'UNASSIGNED' && b.seenAll.size === 0) return;

        let totalMins = 0;
        let resolvedCalcCount = 0;
        b.completedInWeek.forEach((t) => {
            const resolvedAt = getTicketResolvedTime(t);
            if (!resolvedAt) return;
            const startCalc = dayjs(t.startedAt || t.createdAt);
            const diff = dayjs(resolvedAt).diff(startCalc, 'minute');
            if (diff >= 0) {
                totalMins += diff;
                resolvedCalcCount += 1;
            }
        });

        const avgMins = resolvedCalcCount > 0 ? Math.round(totalMins / resolvedCalcCount) : 0;
        const allTicketIds = new Set<string>();
        let softwareCount = 0;
        let hardwareCount = 0;

        [...b.completedInWeek, ...b.unfinishedTasks, ...b.vendorTasks, ...b.focusTasks].forEach((t) => {
            if (allTicketIds.has(t.id)) return;
            allTicketIds.add(t.id);
            if (t.category === 'HARDWARE') hardwareCount += 1;
            else softwareCount += 1;
        });

        const waitingVendor = b.vendorTasks.filter((t) => t.status === 'WAITING_VENDOR');
        const vendorOverdueCount = waitingVendor.filter((t) => isTicketVendorOverdue(t)).length;
        const vendorDoneReportedCount = waitingVendor.filter((t) => getVendorStatusMeta(t).isDone).length;

        summaries.push({
            staffId: b.staffId,
            staffName: b.staffName,
            isLeader: b.isLeader,
            isTeamLeader: b.isTeamLeader,
            totalRelated: b.seenAll.size,
            completedInWeek: b.completedInWeek,
            unfinishedTasks: b.unfinishedTasks,
            vendorTasks: b.vendorTasks,
            focusTasks: b.focusTasks,
            vendorWaitingCount: waitingVendor.length,
            vendorOverdueCount,
            vendorDoneReportedCount,
            softwareCount,
            hardwareCount,
            avgProcessMinutes: avgMins,
            avgProcessDisplay: avgMins > 0 ? formatDurationMinutes(avgMins) : 'N/A',
        });
    });

    return summaries.sort((a, b) => {
        if (a.staffId === 'UNASSIGNED') return 1;
        if (b.staffId === 'UNASSIGNED') return -1;
        if (b.completedInWeek.length !== a.completedInWeek.length) {
            return b.completedInWeek.length - a.completedInWeek.length;
        }
        return b.totalRelated - a.totalRelated;
    });
}

export function buildStaffBriefingText(
    summary: StaffWeeklyReportSummary,
    range: HospitalWeekRange,
    deptMap: Map<string, string>
): string {
    const resolveDept = (maKhoa: string) => deptMap.get(maKhoa) || maKhoa;
    const lines: string[] = [
        `📊 BÁO CÁO GIAO BAN TUẦN — ${summary.staffName.toUpperCase()}`,
        `🕒 Kỳ báo cáo: ${range.label}`,
        `════════════════════════════`,
        `1️⃣ VIỆC ĐÃ HOÀN THÀNH TRONG TUẦN: ${summary.completedInWeek.length} việc${summary.avgProcessDisplay !== 'N/A' ? ` (TB: ${summary.avgProcessDisplay}/việc)` : ''}`,
    ];

    if (summary.completedInWeek.length === 0) {
        lines.push('   (Không có)');
    } else {
        summary.completedInWeek.slice(0, 20).forEach((t, idx) => {
            const tag = t.isFocusTask ? '[Tập trung] ' : '';
            lines.push(`   ${idx + 1}. ${tag}${t.ten_loi} (${resolveDept(t.ma_khoa)})`);
        });
        if (summary.completedInWeek.length > 20) {
            lines.push(`   ... và ${summary.completedInWeek.length - 20} việc khác.`);
        }
    }

    lines.push(``);
    lines.push(`2️⃣ VIỆC CHƯA HOÀN THÀNH / TỒN ĐỌNG: ${summary.unfinishedTasks.length} việc`);
    if (summary.unfinishedTasks.length === 0) {
        lines.push('   (Không có)');
    } else {
        summary.unfinishedTasks.forEach((t, idx) => {
            const st = t.status === 'IN_PROGRESS' ? 'Đang XL' : t.status === 'PAUSED' ? 'Tạm dừng' : 'Chờ XL';
            lines.push(`   ${idx + 1}. [${st}] ${t.ten_loi} (${resolveDept(t.ma_khoa)})`);
        });
    }

    lines.push(``);
    lines.push(
        `3️⃣ VIỆC GỬI ĐỐI TÁC NGOÀI: ${summary.vendorTasks.length} việc` +
            (summary.vendorDoneReportedCount > 0 ? ` (✅ Đối tác báo xong: ${summary.vendorDoneReportedCount})` : '') +
            (summary.vendorOverdueCount > 0 ? ` (⚠️ Quá hạn: ${summary.vendorOverdueCount})` : '')
    );
    if (summary.vendorTasks.length === 0) {
        lines.push('   (Không có)');
    } else {
        summary.vendorTasks.forEach((t, idx) => {
            const vMeta = getVendorStatusMeta(t);
            const st =
                t.status === 'RESOLVED'
                    ? 'BV đã nghiệm thu xong'
                    : vMeta.isDone
                      ? '✅ Đối tác báo đã xong'
                      : isTicketVendorOverdue(t)
                        ? '⚠️ Quá hạn hẹn'
                        : 'Đang chờ đối tác';
            lines.push(`   ${idx + 1}. [${t.vendorName || 'Đối tác'} - ${st}] ${t.ten_loi} (${resolveDept(t.ma_khoa)})`);
        });
    }

    lines.push(``);
    lines.push(`4️⃣ NHIỆM VỤ TẬP TRUNG / ĐI KHOA PHÒNG: ${summary.focusTasks.length} việc`);
    if (summary.focusTasks.length === 0) {
        lines.push('   (Không có)');
    } else {
        summary.focusTasks.forEach((t, idx) => {
            const st = t.status === 'RESOLVED' ? 'Đã xong' : 'Đang thực hiện';
            lines.push(`   ${idx + 1}. [${st}] ${t.ten_loi}`);
        });
    }

    return lines.join('\n');
}

export function exportWeeklyBriefingExcel(
    summaries: StaffWeeklyReportSummary[],
    range: HospitalWeekRange,
    deptMap: Map<string, string>,
    targetDepartment: string = 'CNTT'
): void {
    const summaryRows = summaries.map((s, index) => ({
        STT: index + 1,
        'Nhân viên': s.staffName,
        'Chức vụ': s.isLeader ? 'Lãnh đạo' : s.isTeamLeader ? 'Tổ trưởng' : 'Kỹ thuật viên',
        'Tổng việc liên quan': s.totalRelated,
        'Đã hoàn thành (Tuần)': s.completedInWeek.length,
        'Chưa hoàn thành': s.unfinishedTasks.length,
        'Gửi đối tác ngoài': s.vendorTasks.length,
        'Đối tác báo đã xong': s.vendorDoneReportedCount,
        'Gửi ngoài quá hạn': s.vendorOverdueCount,
        'Việc Tập trung / Đi khoa': s.focusTasks.length,
        'Phần mềm': s.softwareCount,
        'Phần cứng': s.hardwareCount,
        'TG xử lý TB': s.avgProcessDisplay,
    }));

    const detailRows: Record<string, string | number>[] = [];
    summaries.forEach((s) => {
        const pushRow = (groupName: string, t: BriefingTicketItem) => {
            const vMeta = getVendorStatusMeta(t);
            const vResp = t.vendorResponse || t.dynamicFields?.vendorResponse || t.dynamicFields?.['Phản hồi của đối tác'] || '';
            const resolvedAt = getTicketResolvedTime(t);
            detailRows.push({
                'Nhân viên': s.staffName,
                'Nhóm báo cáo': groupName,
                'Loại': t.category === 'HARDWARE' ? 'Phần cứng' : 'Phần mềm',
                'Mã BA': t.ma_ba || '',
                'Khoa/Phòng': deptMap.get(t.ma_khoa) || t.ma_khoa,
                'Nội dung sự cố / Công việc': t.ten_loi,
                'Trạng thái nội bộ': t.status,
                'Đối tác ngoài': t.vendorName || '',
                'Trạng thái bên ngoài': t.status === 'WAITING_VENDOR' ? vMeta.label : '',
                'Phản hồi đối tác': vResp,
                'Thời gian tạo': dayjs(t.createdAt).format('DD/MM/YYYY HH:mm'),
                'Thời gian hoàn thành': resolvedAt ? dayjs(resolvedAt).format('DD/MM/YYYY HH:mm') : '',
                'Ghi chú CNTT': t.it_note || '',
            });
        };

        s.completedInWeek.forEach((t) => pushRow('1. Hoàn thành trong tuần', t));
        s.unfinishedTasks.forEach((t) => pushRow('2. Chưa hoàn thành', t));
        s.vendorTasks.forEach((t) => pushRow('3. Việc gửi đối tác ngoài', t));
        s.focusTasks.forEach((t) => pushRow('4. Nhiệm vụ tập trung', t));
    });

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    const wsDetail = XLSX.utils.json_to_sheet(detailRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'TongHopNhanVien');
    XLSX.utils.book_append_sheet(wb, wsDetail, 'ChiTietGiaoBan');
    XLSX.writeFile(wb, `GiaoBan_${targetDepartment}_${range.start.format('YYYYMMDD')}_${range.endExclusive.format('YYYYMMDD')}.xlsx`);
}

