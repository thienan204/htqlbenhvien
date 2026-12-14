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
    totalInWeekRelated: number;
    completedInWeek: BriefingTicketItem[];
    completedFromBacklogCount: number;
    unfinishedTasks: BriefingTicketItem[];      // Chưa xong phát sinh TRONG tuần
    vendorTasks: BriefingTicketItem[];          // Gửi ngoài phát sinh / gửi đi / xong TRONG tuần
    focusTasks: BriefingTicketItem[];           // Tập trung tạo / thực hiện / xong TRONG tuần
    backlogBeforeWeek: BriefingTicketItem[];    // Tồn đọng từ CÁC TUẦN TRƯỚC (< 07:00 T2 đầu tuần) chưa xong
    backlogInternalCount: number;
    backlogVendorCount: number;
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
            seenBacklog: Set<string>;
            seenInWeekAll: Set<string>;
            completedInWeek: BriefingTicketItem[];
            unfinishedTasks: BriefingTicketItem[];
            vendorTasks: BriefingTicketItem[];
            focusTasks: BriefingTicketItem[];
            backlogBeforeWeek: BriefingTicketItem[];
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
                seenBacklog: new Set(),
                seenInWeekAll: new Set(),
                completedInWeek: [],
                unfinishedTasks: [],
                vendorTasks: [],
                focusTasks: [],
                backlogBeforeWeek: [],
            });
        }
        return buckets.get(id)!;
    };

    staffUsers.forEach((u) => {
        ensureBucket(u.id, u.name || u.username || 'Nhân viên', Boolean(u.isLeader), Boolean(u.isTeamLeader));
    });

    const UNFINISHED_INTERNAL_STATUSES = new Set(['PENDING', 'IN_PROGRESS', 'PAUSED', 'TRANSFERRING']);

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
        const createdInWeek = createdMs >= startMs && createdMs < endMs;
        const createdBeforeWeek = createdMs < startMs;
        const vendorSentInWeek = isTimestampInWeek(ticket.vendorSentAt, range);
        const isCurrentlyUnresolved = ticket.status !== 'RESOLVED' && ticket.status !== 'CLOSED';

        // 1. Hoàn thành TRONG tuần (gồm cả việc tuần trước nhưng xử lý xong trong tuần này)
        if (completedThisWeek && !bucket.seenCompleted.has(ticket.id)) {
            bucket.seenCompleted.add(ticket.id);
            bucket.seenInWeekAll.add(ticket.id);
            bucket.completedInWeek.push(ticket);
        }

        // 2. Chưa hoàn thành phát sinh TRONG tuần (không tính gửi ngoài)
        if (UNFINISHED_INTERNAL_STATUSES.has(ticket.status) && createdInWeek && !bucket.seenUnfinished.has(ticket.id)) {
            bucket.seenUnfinished.add(ticket.id);
            bucket.seenInWeekAll.add(ticket.id);
            bucket.unfinishedTasks.push(ticket);
        }

        // 3. Việc gửi đối tác ngoài phát sinh / gửi đi / hoàn thành TRONG tuần
        const includeVendorInWeek =
            isTicketVendorRelated(ticket) && (createdInWeek || vendorSentInWeek || completedThisWeek);

        if (includeVendorInWeek && !bucket.seenVendor.has(ticket.id)) {
            bucket.seenVendor.add(ticket.id);
            bucket.seenInWeekAll.add(ticket.id);
            bucket.vendorTasks.push(ticket);
        }

        // 4. Nhiệm vụ tập trung tạo / bắt đầu / hoàn thành TRONG tuần
        const focusHappenedInWeek =
            createdInWeek || isTimestampInWeek(ticket.startedAt, range) || completedThisWeek;

        if (ticket.isFocusTask && focusHappenedInWeek && !bucket.seenFocus.has(ticket.id)) {
            bucket.seenFocus.add(ticket.id);
            bucket.seenInWeekAll.add(ticket.id);
            bucket.focusTasks.push(ticket);
        }

        // 5. Tồn đọng TỪ CÁC TUẦN TRƯỚC (< 07:00 Thứ Hai đầu tuần) hiện vẫn chưa hoàn thành
        if (createdBeforeWeek && isCurrentlyUnresolved && !bucket.seenBacklog.has(ticket.id)) {
            bucket.seenBacklog.add(ticket.id);
            bucket.backlogBeforeWeek.push(ticket);
        }
    });

    const summaries: StaffWeeklyReportSummary[] = [];

    buckets.forEach((b) => {
        if (b.staffId === 'UNASSIGNED' && b.seenInWeekAll.size === 0 && b.backlogBeforeWeek.length === 0) return;

        let totalMins = 0;
        let resolvedCalcCount = 0;
        let completedFromBacklogCount = 0;

        b.completedInWeek.forEach((t) => {
            if (dayjs(t.createdAt).valueOf() < startMs) {
                completedFromBacklogCount += 1;
            }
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
        const weekTicketIds = new Set<string>();
        let softwareCount = 0;
        let hardwareCount = 0;

        [...b.completedInWeek, ...b.unfinishedTasks, ...b.vendorTasks, ...b.focusTasks].forEach((t) => {
            if (weekTicketIds.has(t.id)) return;
            weekTicketIds.add(t.id);
            if (t.category === 'HARDWARE') hardwareCount += 1;
            else softwareCount += 1;
        });

        const waitingVendor = b.vendorTasks.filter((t) => t.status === 'WAITING_VENDOR');
        const vendorOverdueCount = waitingVendor.filter((t) => isTicketVendorOverdue(t)).length;
        const vendorDoneReportedCount = waitingVendor.filter((t) => getVendorStatusMeta(t).isDone).length;

        const backlogVendorCount = b.backlogBeforeWeek.filter((t) => t.status === 'WAITING_VENDOR').length;
        const backlogInternalCount = b.backlogBeforeWeek.length - backlogVendorCount;

        // Sắp xếp tồn đọng theo ngày cũ nhất lên trước để dễ rà soát
        b.backlogBeforeWeek.sort((x, y) => dayjs(x.createdAt).valueOf() - dayjs(y.createdAt).valueOf());

        summaries.push({
            staffId: b.staffId,
            staffName: b.staffName,
            isLeader: b.isLeader,
            isTeamLeader: b.isTeamLeader,
            totalInWeekRelated: b.seenInWeekAll.size,
            completedInWeek: b.completedInWeek,
            completedFromBacklogCount,
            unfinishedTasks: b.unfinishedTasks,
            vendorTasks: b.vendorTasks,
            focusTasks: b.focusTasks,
            backlogBeforeWeek: b.backlogBeforeWeek,
            backlogInternalCount,
            backlogVendorCount,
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
        if (b.totalInWeekRelated !== a.totalInWeekRelated) {
            return b.totalInWeekRelated - a.totalInWeekRelated;
        }
        return b.backlogBeforeWeek.length - a.backlogBeforeWeek.length;
    });
}

export function buildStaffBriefingText(
    summary: StaffWeeklyReportSummary,
    range: HospitalWeekRange,
    deptMap: Map<string, string>
): string {
    const resolveDept = (maKhoa: string) => deptMap.get(maKhoa) || maKhoa;
    const backlogClearedNote =
        summary.completedFromBacklogCount > 0
            ? ` — trong đó giải quyết xong ${summary.completedFromBacklogCount} việc tồn cũ`
            : '';
    const startLabel = range.start.format('DD/MM');
    const prevWeekStart = range.start.subtract(7, 'day');
    const unfinishedTitle =
        range.weekOffset === -1
            ? `2️⃣ TỒN TUẦN VỪA XONG (${startLabel} - ${range.endExclusive.format('DD/MM')})`
            : `2️⃣ CHƯA XONG PHÁT SINH TRONG TUẦN`;

    const lines: string[] = [
        `📊 BÁO CÁO GIAO BAN TUẦN — ${summary.staffName.toUpperCase()}`,
        `🕒 Kỳ báo cáo: ${range.label}`,
        `════════════════════════════`,
        `1️⃣ HOÀN THÀNH TRONG TUẦN: ${summary.completedInWeek.length} việc${summary.avgProcessDisplay !== 'N/A' ? ` (TB: ${summary.avgProcessDisplay}/việc)` : ''}${backlogClearedNote}`,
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
    lines.push(`${unfinishedTitle}: ${summary.unfinishedTasks.length} việc`);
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
        `3️⃣ GỬI ĐỐI TÁC NGOÀI TRONG TUẦN: ${summary.vendorTasks.length} việc` +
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
    lines.push(`4️⃣ NHIỆM VỤ TẬP TRUNG TRONG TUẦN: ${summary.focusTasks.length} việc`);
    if (summary.focusTasks.length === 0) {
        lines.push('   (Không có)');
    } else {
        summary.focusTasks.forEach((t, idx) => {
            const st = t.status === 'RESOLVED' ? 'Đã xong' : 'Đang thực hiện';
            lines.push(`   ${idx + 1}. [${st}] ${t.ten_loi}`);
        });
    }

    lines.push(``);
    lines.push(
        `5️⃣ TỒN CÒN LẠI (TRƯỚC ${startLabel}): ${summary.backlogBeforeWeek.length} việc` +
            (summary.backlogVendorCount > 0 ? ` (Gửi ngoài: ${summary.backlogVendorCount}, Nội bộ: ${summary.backlogInternalCount})` : '')
    );
    if (summary.backlogBeforeWeek.length === 0) {
        lines.push('   (Không có việc tồn còn lại)');
    } else {
        summary.backlogBeforeWeek.slice(0, 15).forEach((t, idx) => {
            const createdMs = dayjs(t.createdAt).valueOf();
            const days = Math.max(1, dayjs().diff(dayjs(t.createdAt), 'day'));
            const originTag =
                range.weekOffset === 0 && createdMs >= prevWeekStart.valueOf()
                    ? 'Tồn tuần vừa xong'
                    : `Tồn ${days} ngày`;
            const st = t.status === 'WAITING_VENDOR' ? `Gửi ${t.vendorName || 'đối tác'}` : t.status;
            lines.push(`   ${idx + 1}. [${originTag} - ${st}] ${t.ten_loi} (${resolveDept(t.ma_khoa)})`);
        });
        if (summary.backlogBeforeWeek.length > 15) {
            lines.push(`   ... và ${summary.backlogBeforeWeek.length - 15} việc tồn còn lại khác.`);
        }
    }

    return lines.join('\n');
}

export function exportWeeklyBriefingExcel(
    summaries: StaffWeeklyReportSummary[],
    range: HospitalWeekRange,
    deptMap: Map<string, string>,
    targetDepartment: string = 'CNTT'
): void {
    const startLabel = range.start.format('DD/MM');
    const unfinishedColName = range.weekOffset === -1 ? 'Tồn tuần vừa xong' : 'Chưa xong (Trong tuần)';
    const backlogColName = `Tồn còn lại (trước ${startLabel})`;

    const summaryRows = summaries.map((s, index) => ({
        STT: index + 1,
        'Nhân viên': s.staffName,
        'Chức vụ': s.isLeader ? 'Lãnh đạo' : s.isTeamLeader ? 'Tổ trưởng' : 'Kỹ thuật viên',
        'Hoàn thành (Tuần)': s.completedInWeek.length,
        [unfinishedColName]: s.unfinishedTasks.length,
        'Gửi ngoài (Trong tuần)': s.vendorTasks.length,
        'Tập trung (Trong tuần)': s.focusTasks.length,
        [backlogColName]: s.backlogBeforeWeek.length,
        'Tồn nội bộ cũ': s.backlogInternalCount,
        'Tồn gửi ngoài cũ': s.backlogVendorCount,
        'Đối tác báo xong': s.vendorDoneReportedCount,
        'Gửi ngoài quá hạn': s.vendorOverdueCount,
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
                'Số ngày tồn': t.status !== 'RESOLVED' ? Math.max(0, dayjs().diff(dayjs(t.createdAt), 'day')) : 0,
                'Thời gian hoàn thành': resolvedAt ? dayjs(resolvedAt).format('DD/MM/YYYY HH:mm') : '',
                'Ghi chú CNTT': t.it_note || '',
            });
        };

        s.completedInWeek.forEach((t) => pushRow('1. Hoàn thành trong tuần', t));
        s.unfinishedTasks.forEach((t) => pushRow(`2. ${unfinishedColName}`, t));
        s.vendorTasks.forEach((t) => pushRow('3. Gửi đối tác ngoài (Trong tuần)', t));
        s.focusTasks.forEach((t) => pushRow('4. Nhiệm vụ tập trung (Trong tuần)', t));
        s.backlogBeforeWeek.forEach((t) => pushRow(`5. ${backlogColName}`, t));
    });

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    const wsDetail = XLSX.utils.json_to_sheet(detailRows);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'TongHopNhanVien');
    XLSX.utils.book_append_sheet(wb, wsDetail, 'ChiTietGiaoBan');
    XLSX.writeFile(wb, `GiaoBan_${targetDepartment}_${range.start.format('YYYYMMDD')}_${range.endExclusive.format('YYYYMMDD')}.xlsx`);
}
