import prisma from '@/lib/prisma';
import dayjs from 'dayjs';

export type AssignmentType = 'DAY_ATTENDANCE' | 'DUTY_ONLY' | 'FULL_SECONDMENT';
export type SessionScope = 'FULL_DAY' | 'MORNING' | 'AFTERNOON' | 'DUTY';
export type AssignmentStatus = 'DRAFT' | 'ACTIVE' | 'CANCELLED';
export type MatrixSheetTab = 'ATTENDANCE' | 'DUTY' | 'OVERTIME' | 'HAZARD' | 'COMPENSATORY';
export type CellScope = 'ATTENDANCE' | 'DUTY' | 'OVERTIME' | 'HAZARD';

export interface AttendanceUserPermissions {
    isSuperAdmin: boolean;
    isTCCB: boolean;
    isDirector: boolean;
    isDeptLeader: boolean;
    isLeader: boolean;
    userMaKhoa: string | null;
}

export interface ResolvedMemberWindow {
    memberId: string;
    decisionId: string;
    decisionNumber: string;
    title: string;
    issuedDate: string | null;
    assignmentType: AssignmentType;
    sessionScope: SessionScope;
    targetDeptCode: string;
    targetDeptName: string;
    homeDeptCode: string;
    homeDeptName: string;
    staffId: string;
    staffName: string;
    staffCode: string;
    startDate: string; // YYYY-MM-DD
    endDate: string;   // YYYY-MM-DD
    applicableMonths: string[] | null; // VD: ['2026-01','2026-03'] nếu chỉ định từng tháng
    dutyStation: string | null;       // Phòng khám / Vị trí phân công
    startTime: string | null;
    endTime: string | null;
    daysOfWeek: number[] | null;
    attachmentUrl: string | null;
    attachmentName: string | null;
    homeDeptAckAt: string | null;
    homeDeptAckBy: string | null;
    note: string | null;
}

export interface CellOwnershipResult {
    ownerDeptCode: string;
    ownerDeptName: string;
    isTransferred: boolean;
    window: ResolvedMemberWindow | null;
}

export function getAttendanceUserPermissions(user: any): AttendanceUserPermissions {
    const userMaKhoa = user?.ma_khoa || null;
    const isSuperAdmin = user?.role === 'ADMIN';
    const isTCCB = Boolean(
        user?.role === 'TCCB' ||
        (userMaKhoa && ['TCCB', 'TC_CB', 'P02'].includes(String(userMaKhoa).toUpperCase()))
    );
    const isDirector = Boolean(user?.userLevel === 'LEVEL_1_BGD' || user?.isDirector);
    const cv = String(user?.chuc_vu || user?.chuc_vu_code || '').toLowerCase();
    const isDeptLeaderByPosition =
        cv.includes('trưởng') ||
        cv.includes('phó') ||
        cv.includes('phụ trách') ||
        cv.includes('tổ trưởng');
    const isDeptLeader = Boolean(
        user?.userLevel === 'LEVEL_2_LEADER' ||
        user?.isDeptLeader ||
        user?.isManager ||
        isDeptLeaderByPosition
    );
    const isLeader = isSuperAdmin || isTCCB || isDirector || isDeptLeader;

    return {
        isSuperAdmin,
        isTCCB,
        isDirector,
        isDeptLeader,
        isLeader,
        userMaKhoa,
    };
}

export function canUserManageAssignmentsForDept(perms: AttendanceUserPermissions, targetDeptCode: string): boolean {
    if (!perms.isLeader) return false;
    if (perms.isSuperAdmin || perms.isTCCB) return true;
    return Boolean(perms.userMaKhoa && perms.userMaKhoa === targetDeptCode);
}

export function parseDaysOfWeek(raw?: string | null): number[] | null {
    if (!raw || !raw.trim()) return null;
    const trimmed = raw.trim();
    try {
        if (trimmed.startsWith('[')) {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
                const nums = parsed.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6);
                return nums.length > 0 ? nums : null;
            }
        }
    } catch {
        // Fallback sang CSV
    }
    const nums = trimmed
        .split(',')
        .map(s => Number(s.trim()))
        .filter(n => Number.isInteger(n) && n >= 0 && n <= 6);
    return nums.length > 0 ? nums : null;
}

export function getDayOfWeekSafe(dateStr: string): number {
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) {
        return dayjs(dateStr).day();
    }
    return new Date(parts[0], parts[1] - 1, parts[2]).getDay();
}

export function isDateStrValid(dateStr?: string | null): dateStr is string {
    return Boolean(dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim()));
}

export function parseApplicableMonths(raw: unknown): string[] | null {
    if (!raw) return null;
    let arr: unknown[] = [];
    if (Array.isArray(raw)) {
        arr = raw;
    } else if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        try {
            const parsed = JSON.parse(trimmed);
            arr = Array.isArray(parsed) ? parsed : trimmed.split(',');
        } catch {
            arr = trimmed.split(',');
        }
    }
    const cleaned = Array.from(
        new Set(arr.map(v => String(v || '').trim()).filter(v => /^\d{4}-\d{2}$/.test(v)))
    ).sort();
    return cleaned.length > 0 ? cleaned : null;
}

export function formatShortMonthsLabel(months: string[] | null | undefined): string {
    if (!months || months.length === 0) return '';
    const years = new Set(months.map(m => m.slice(0, 4)));
    if (years.size === 1) {
        return `Tháng ${months.map(m => parseInt(m.slice(5, 7), 10)).join(', ')}`;
    }
    return months.map(m => `T${parseInt(m.slice(5, 7), 10)}/${m.slice(0, 4)}`).join(', ');
}

export function enumerateMonthsInRange(startDate: string, endDate: string): string[] {
    if (!isDateStrValid(startDate) || !isDateStrValid(endDate) || startDate > endDate) return [];
    const [sy, sm] = startDate.split('-').map(Number);
    const [ey, em] = endDate.split('-').map(Number);
    const out: string[] = [];
    let y = sy;
    let m = sm;
    while (y < ey || (y === ey && m <= em)) {
        out.push(`${y}-${String(m).padStart(2, '0')}`);
        m++;
        if (m > 12) {
            m = 1;
            y++;
        }
    }
    return out;
}

export function doesWindowOverlapRange(win: ResolvedMemberWindow, rangeStart: string, rangeEnd: string): boolean {
    if (win.startDate > rangeEnd || win.endDate < rangeStart) return false;
    if (win.applicableMonths && win.applicableMonths.length > 0) {
        const ovStart = win.startDate > rangeStart ? win.startDate : rangeStart;
        const ovEnd = win.endDate < rangeEnd ? win.endDate : rangeEnd;
        if (ovStart > ovEnd) return false;
        const ovMonths = enumerateMonthsInRange(ovStart, ovEnd);
        return ovMonths.some(ym => win.applicableMonths!.includes(ym));
    }
    return true;
}

export function isDateMatchedByWindow(dateStr: string, win: ResolvedMemberWindow): boolean {
    if (!win.startDate || !win.endDate) return false;
    if (dateStr < win.startDate || dateStr > win.endDate) return false;
    if (win.applicableMonths && win.applicableMonths.length > 0) {
        if (!win.applicableMonths.includes(dateStr.slice(0, 7))) return false;
    }
    if (win.daysOfWeek && win.daysOfWeek.length > 0) {
        return win.daysOfWeek.includes(getDayOfWeekSafe(dateStr));
    }
    return true;
}

export function doesAssignmentAffectScope(assignmentType: AssignmentType, scope: CellScope | MatrixSheetTab): boolean {
    if (assignmentType === 'FULL_SECONDMENT') return true;
    if (assignmentType === 'DAY_ATTENDANCE') {
        return scope === 'ATTENDANCE' || scope === 'OVERTIME' || scope === 'HAZARD';
    }
    if (assignmentType === 'DUTY_ONLY') {
        return scope === 'DUTY' || scope === 'COMPENSATORY';
    }
    return false;
}

export function getAssignmentTypeLabel(type: string): string {
    switch (type) {
        case 'DAY_ATTENDANCE':
            return 'Giờ hành chính (Khám / Công tác)';
        case 'DUTY_ONLY':
            return 'Trực tăng cường';
        case 'FULL_SECONDMENT':
            return 'Biệt phái toàn phần (Công & Trực)';
        default:
            return type;
    }
}

function mapRowToResolvedWindow(row: any): ResolvedMemberWindow | null {
    const dec = row.decision;
    if (!dec || dec.status !== 'ACTIVE') return null;

    const effStart = (row.startDate || dec.startDate || '').trim();
    const effEnd = (row.endDate || dec.endDate || '').trim();
    // CHỈ KÍCH HOẠT HIỂN THỊ KHI ĐÃ NHẬP ĐỦ THỜI GIAN (Từ ngày - Đến ngày)
    if (!isDateStrValid(effStart) || !isDateStrValid(effEnd) || effStart > effEnd) {
        return null;
    }

    return {
        memberId: row.id,
        decisionId: dec.id,
        decisionNumber: dec.decisionNumber,
        title: dec.title,
        issuedDate: dec.issuedDate || null,
        assignmentType: (dec.assignmentType || 'DAY_ATTENDANCE') as AssignmentType,
        sessionScope: ((row.sessionScope || dec.sessionScope || 'FULL_DAY') as SessionScope),
        targetDeptCode: dec.targetDeptCode,
        targetDeptName: dec.targetDept?.ten_khoa || dec.targetDeptCode,
        homeDeptCode: row.homeDeptCode || row.staff?.ma_khoa || '',
        homeDeptName: row.homeDept?.ten_khoa || row.staff?.department?.ten_khoa || row.homeDeptCode || '',
        staffId: row.staffId,
        staffName: row.staff?.ho_ten || '',
        staffCode: row.staff?.ma_nv || '',
        startDate: effStart,
        endDate: effEnd,
        applicableMonths: parseApplicableMonths(row.applicableMonths),
        dutyStation: row.dutyStation || null,
        startTime: row.startTime || dec.startTime || null,
        endTime: row.endTime || dec.endTime || null,
        daysOfWeek: parseDaysOfWeek(dec.daysOfWeek),
        attachmentUrl: dec.attachmentUrl || null,
        attachmentName: dec.attachmentName || null,
        homeDeptAckAt: row.homeDeptAckAt ? new Date(row.homeDeptAckAt).toISOString() : null,
        homeDeptAckBy: row.homeDeptAckBy || null,
        note: row.note || dec.note || null,
    };
}

/**
 * Lấy toàn bộ cửa sổ Quyết định ĐANG HIỆU LỰC (có ngày bắt đầu & kết thúc giao với khoảng rangeStart..rangeEnd)
 * liên quan đến 1 khoa phòng (bao gồm cả Inbound đến khoa và Outbound đi khỏi khoa).
 */
export async function getActiveDeptAssignmentWindows(options: {
    ma_khoa: string;
    rangeStart: string;
    rangeEnd: string;
}): Promise<{
    inboundWindows: ResolvedMemberWindow[];
    outboundWindows: ResolvedMemberWindow[];
    allRelevantWindows: ResolvedMemberWindow[];
}> {
    const { ma_khoa, rangeStart, rangeEnd } = options;
    const db = prisma as any;

    const rawRows = await db.staffAssignmentMember.findMany({
        where: {
            decision: {
                status: 'ACTIVE',
            },
            OR: [
                { decision: { targetDeptCode: ma_khoa } },
                { homeDeptCode: ma_khoa },
                { staff: { ma_khoa } },
            ],
        },
        include: {
            decision: {
                include: {
                    targetDept: { select: { ma_khoa: true, ten_khoa: true } },
                },
            },
            homeDept: { select: { ma_khoa: true, ten_khoa: true } },
            staff: {
                select: {
                    id: true,
                    ma_nv: true,
                    ho_ten: true,
                    ma_khoa: true,
                    department: { select: { ma_khoa: true, ten_khoa: true } },
                },
            },
        },
        orderBy: [{ createdAt: 'desc' }],
    });

    const inboundWindows: ResolvedMemberWindow[] = [];
    const outboundWindows: ResolvedMemberWindow[] = [];
    const allRelevantWindows: ResolvedMemberWindow[] = [];

    for (const row of rawRows) {
        const win = mapRowToResolvedWindow(row);
        if (!win) continue;
        // Khoảng ngày và tháng chỉ định phải giao với [rangeStart..rangeEnd]
        if (!doesWindowOverlapRange(win, rangeStart, rangeEnd)) continue;

        allRelevantWindows.push(win);
        if (win.targetDeptCode === ma_khoa && win.homeDeptCode !== ma_khoa) {
            inboundWindows.push(win);
        }
        if (win.homeDeptCode === ma_khoa && win.targetDeptCode !== ma_khoa) {
            outboundWindows.push(win);
        }
    }

    return { inboundWindows, outboundWindows, allRelevantWindows };
}

/**
 * Lấy toàn bộ cửa sổ Quyết định hiệu lực cho 1 cán bộ trong khoảng ngày [rangeStart..rangeEnd]
 */
export async function getActiveStaffAssignmentWindows(options: {
    staffId: string;
    rangeStart: string;
    rangeEnd: string;
}): Promise<ResolvedMemberWindow[]> {
    const { staffId, rangeStart, rangeEnd } = options;
    const db = prisma as any;

    const rawRows = await db.staffAssignmentMember.findMany({
        where: {
            staffId,
            decision: { status: 'ACTIVE' },
        },
        include: {
            decision: {
                include: {
                    targetDept: { select: { ma_khoa: true, ten_khoa: true } },
                },
            },
            homeDept: { select: { ma_khoa: true, ten_khoa: true } },
            staff: {
                select: {
                    id: true,
                    ma_nv: true,
                    ho_ten: true,
                    ma_khoa: true,
                    department: { select: { ma_khoa: true, ten_khoa: true } },
                },
            },
        },
    });

    const windows: ResolvedMemberWindow[] = [];
    for (const row of rawRows) {
        const win = mapRowToResolvedWindow(row);
        if (!win) continue;
        if (!doesWindowOverlapRange(win, rangeStart, rangeEnd)) continue;
        windows.push(win);
    }
    return windows;
}

/**
 * Xác định khoa nào đang nắm quyền chấm ô (staffId, dateStr, scope)
 */
export function resolveStaffDayOwnership(options: {
    staffId: string;
    homeDeptCode: string;
    homeDeptName?: string;
    dateStr: string;
    scope: CellScope;
    windows: ResolvedMemberWindow[];
}): CellOwnershipResult {
    const { staffId, homeDeptCode, homeDeptName, dateStr, scope, windows } = options;

    for (const win of windows) {
        if (win.staffId !== staffId) continue;
        if (!doesAssignmentAffectScope(win.assignmentType, scope)) continue;
        if (!isDateMatchedByWindow(dateStr, win)) continue;

        return {
            ownerDeptCode: win.targetDeptCode,
            ownerDeptName: win.targetDeptName,
            isTransferred: win.targetDeptCode !== homeDeptCode,
            window: win,
        };
    }

    return {
        ownerDeptCode: homeDeptCode,
        ownerDeptName: homeDeptName || homeDeptCode,
        isTransferred: false,
        window: null,
    };
}

/**
 * Kiểm tra toàn diện quyền chấm công / trực / thêm giờ / độc hại của user tại actingDeptCode
 */
export async function checkCellAssignmentAndLockPermission(options: {
    user: any;
    actingDeptCode: string;
    staffId: string;
    dateStr: string;
    scope: CellScope;
}): Promise<
    | {
          allowed: true;
          ownerDeptCode: string;
          assignmentDecisionId: string | null;
          staffHomeDeptCode: string;
      }
    | {
          allowed: false;
          status: number;
          error: string;
      }
> {
    const { user, actingDeptCode, staffId, dateStr, scope } = options;
    const perms = getAttendanceUserPermissions(user);

    if (!perms.isLeader) {
        return {
            allowed: false,
            status: 403,
            error: 'Chỉ lãnh đạo khoa/phòng mới có quyền chấm công, chấm trực!',
        };
    }

    const staff = await prisma.staff.findUnique({
        where: { id: staffId },
        select: {
            id: true,
            ho_ten: true,
            ma_khoa: true,
            department: { select: { ten_khoa: true } },
        },
    });

    if (!staff) {
        return { allowed: false, status: 404, error: 'Không tìm thấy thông tin cán bộ!' };
    }

    const staffWindows = await getActiveStaffAssignmentWindows({
        staffId,
        rangeStart: dateStr,
        rangeEnd: dateStr,
    });

    const verifyDeptRoleAndLock = async (
        deptCode: string,
        decisionId: string | null
    ): Promise<
        | { allowed: true; ownerDeptCode: string; assignmentDecisionId: string | null; staffHomeDeptCode: string }
        | { allowed: false; status: number; error: string }
    > => {
        if (!perms.isSuperAdmin && !perms.isTCCB && perms.userMaKhoa !== deptCode) {
            return {
                allowed: false,
                status: 403,
                error: `Bạn chỉ có quyền chấm cho khoa "${perms.userMaKhoa || 'của mình'}", không thể thao tác cho khoa "${deptCode}"!`,
            };
        }
        const monthYearStr = dateStr.substring(0, 7);
        const lockSheetType =
            scope === 'DUTY' ? 'CHAM_TRUC' : scope === 'HAZARD' ? 'CHAM_DOC_HAI' : 'CHAM_CONG';
        const lock = await prisma.staffMonthlyLock.findFirst({
            where: { ma_khoa: deptCode, monthYear: monthYearStr, sheetType: lockSheetType, isLocked: true },
        });
        if (lock) {
            return {
                allowed: false,
                status: 403,
                error: `Bảng tháng ${monthYearStr} của khoa đã bị khóa sổ bởi ${lock.lockedBy || 'quản trị viên'}!`,
            };
        }
        return {
            allowed: true,
            ownerDeptCode: deptCode,
            assignmentDecisionId: decisionId,
            staffHomeDeptCode: staff.ma_khoa,
        };
    };

    // Kiểm tra quyền chấm ô ngày cho phép (bao gồm trường hợp DUTY_ONLY linh hoạt ngày chưa biết trước)
    if (scope === 'DUTY') {
        const dutyWin = staffWindows.find(
            w => w.assignmentType === 'DUTY_ONLY' && isDateMatchedByWindow(dateStr, w)
        );
        if (dutyWin) {
            const existingDuty = await prisma.staffDutyRecord.findUnique({
                where: { staffId_dutyDate: { staffId, dutyDate: dateStr } },
                select: { ma_khoa: true },
            });

            if (actingDeptCode === dutyWin.targetDeptCode) {
                if (existingDuty && existingDuty.ma_khoa !== actingDeptCode) {
                    return {
                        allowed: false,
                        status: 403,
                        error: `Ngày ${dateStr}, cán bộ ${staff.ho_ten} đã có lịch trực tại khoa khác (${existingDuty.ma_khoa}). Không thể chấm trùng ca trực!`,
                    };
                }
                return verifyDeptRoleAndLock(actingDeptCode, dutyWin.decisionId);
            }

            if (actingDeptCode === staff.ma_khoa) {
                if (existingDuty && existingDuty.ma_khoa === dutyWin.targetDeptCode) {
                    return {
                        allowed: false,
                        status: 403,
                        error: `Ngày ${dateStr}, cán bộ ${staff.ho_ten} đã được phân trực tăng cường tại "${dutyWin.targetDeptName}" theo QĐ ${dutyWin.decisionNumber}. Không thể chấm trực trùng tại khoa gốc!`,
                    };
                }
                return verifyDeptRoleAndLock(actingDeptCode, null);
            }
        }
    }

    // Cho phép khoa tiếp nhận DUTY_ONLY chấm Độc hại ngày trực nếu cán bộ đang trực tại khoa đó ngày này
    if (scope === 'HAZARD') {
        const dutyWin = staffWindows.find(
            w => w.assignmentType === 'DUTY_ONLY' && isDateMatchedByWindow(dateStr, w)
        );
        if (dutyWin && actingDeptCode === dutyWin.targetDeptCode) {
            const dutyOnDay = await prisma.staffDutyRecord.findUnique({
                where: { staffId_dutyDate: { staffId, dutyDate: dateStr } },
                select: { ma_khoa: true },
            });
            if (dutyOnDay && dutyOnDay.ma_khoa === dutyWin.targetDeptCode) {
                return verifyDeptRoleAndLock(actingDeptCode, dutyWin.decisionId);
            }
        }
    }

    const ownership = resolveStaffDayOwnership({
        staffId,
        homeDeptCode: staff.ma_khoa,
        homeDeptName: staff.department?.ten_khoa,
        dateStr,
        scope,
        windows: staffWindows,
    });

    // Chặn nếu khoa đang thao tác KHÔNG phải khoa sở hữu ô ngày này
    if (ownership.ownerDeptCode !== actingDeptCode) {
        if (ownership.window && actingDeptCode === staff.ma_khoa) {
            return {
                allowed: false,
                status: 403,
                error: `Ngày ${dateStr}, cán bộ ${staff.ho_ten} đang thực hiện ${getAssignmentTypeLabel(
                    ownership.window.assignmentType
                )} tại "${ownership.ownerDeptName}" theo QĐ ${ownership.window.decisionNumber} (${ownership.window.startDate} → ${ownership.window.endDate}). Không thể chấm trùng tại khoa gốc!`,
            };
        }

        const deptName = ownership.ownerDeptName || ownership.ownerDeptCode;
        return {
            allowed: false,
            status: 403,
            error: `Ngày ${dateStr} của cán bộ ${staff.ho_ten} thuộc quyền chấm của "${deptName}" (không nằm trong thời gian hoặc phạm vi Quyết định tại khoa ${actingDeptCode}).`,
        };
    }

    return verifyDeptRoleAndLock(actingDeptCode, ownership.window?.decisionId || null);
}

/**
 * Định tuyến ma_khoa cho đồng bộ ZKTeco vân tay và Check-in Web
 */
export async function resolveEffectiveAttendanceDeptForCheckIn(options: {
    staffId: string;
    homeDeptCode: string;
    dateStr: string;
}): Promise<{ ma_khoa: string; assignmentDecisionId: string | null }> {
    const { staffId, homeDeptCode, dateStr } = options;
    const windows = await getActiveStaffAssignmentWindows({
        staffId,
        rangeStart: dateStr,
        rangeEnd: dateStr,
    });

    const ownership = resolveStaffDayOwnership({
        staffId,
        homeDeptCode,
        dateStr,
        scope: 'ATTENDANCE',
        windows,
    });
    return {
        ma_khoa: ownership.ownerDeptCode,
        assignmentDecisionId: ownership.window?.decisionId || null,
    };
}

/**
 * Kiểm tra chồng chéo Quyết định khi tạo mới hoặc cập nhật
 */
export async function validateAssignmentMembers(options: {
    membersInput: Array<{
        staffId: string;
        startDate?: string | null;
        endDate?: string | null;
        applicableMonths?: string[] | null;
    }>;
    assignmentType: AssignmentType;
    status: AssignmentStatus;
    defaultStartDate?: string | null;
    defaultEndDate?: string | null;
    targetDeptCode: string;
    excludeDecisionId?: string;
}): Promise<{
    valid: boolean;
    error?: string;
    staffDeptMap: Record<string, string>;
}> {
    const {
        membersInput,
        assignmentType,
        status,
        defaultStartDate,
        defaultEndDate,
        targetDeptCode,
        excludeDecisionId,
    } = options;

    const staffIds = Array.from(new Set(membersInput.map(m => m.staffId).filter(Boolean)));
    if (staffIds.length === 0) {
        return { valid: false, error: 'Danh sách cán bộ trong Quyết định không được để trống!', staffDeptMap: {} };
    }

    const staffRows = await prisma.staff.findMany({
        where: { id: { in: staffIds } },
        select: {
            id: true,
            ho_ten: true,
            ma_nv: true,
            ma_khoa: true,
        },
    });

    const staffMap = new Map(staffRows.map(s => [s.id, s]));
    const staffDeptMap: Record<string, string> = {};

    for (const sid of staffIds) {
        const st = staffMap.get(sid);
        if (!st) {
            return { valid: false, error: `Không tìm thấy hồ sơ nhân sự (ID: ${sid})`, staffDeptMap: {} };
        }
        if (st.ma_khoa === targetDeptCode) {
            return {
                valid: false,
                error: `Cán bộ ${st.ho_ten} (${st.ma_nv}) đã thuộc biên chế khoa tiếp nhận, không cần thêm vào danh sách tăng cường!`,
                staffDeptMap: {},
            };
        }
        staffDeptMap[sid] = st.ma_khoa;
    }

    // Nếu là DRAFT hoặc chưa nhập thời gian thì chưa kích hoạt nên không chặn trùng ngày
    if (status !== 'ACTIVE') {
        return { valid: true, staffDeptMap };
    }

    const db = prisma as any;
    const existingRows = await db.staffAssignmentMember.findMany({
        where: {
            staffId: { in: staffIds },
            decision: {
                status: 'ACTIVE',
                ...(excludeDecisionId ? { id: { not: excludeDecisionId } } : {}),
            },
        },
        include: {
            decision: {
                include: {
                    targetDept: { select: { ten_khoa: true } },
                },
            },
            staff: { select: { ho_ten: true, ma_nv: true } },
        },
    });

    const affectsAttendance = doesAssignmentAffectScope(assignmentType, 'ATTENDANCE');
    const affectsDuty = doesAssignmentAffectScope(assignmentType, 'DUTY');

    for (const m of membersInput) {
        const sDate = (m.startDate || defaultStartDate || '').trim();
        const eDate = (m.endDate || defaultEndDate || '').trim();
        if (!isDateStrValid(sDate) || !isDateStrValid(eDate)) {
            const st = staffMap.get(m.staffId);
            return {
                valid: false,
                error: `Vui lòng nhập đầy đủ Từ ngày - Đến ngày để kích hoạt cho cán bộ ${st?.ho_ten || m.staffId} (hoặc lưu ở trạng thái Nháp).`,
                staffDeptMap,
            };
        }
        if (sDate > eDate) {
            const st = staffMap.get(m.staffId);
            return {
                valid: false,
                error: `Khoảng thời gian của cán bộ ${st?.ho_ten || m.staffId} không hợp lệ (Từ ngày lớn hơn Đến ngày).`,
                staffDeptMap,
            };
        }

        for (const ex of existingRows) {
            if (ex.staffId !== m.staffId) continue;
            const exWin = mapRowToResolvedWindow(ex);
            if (!exWin) continue;

            const exAtt = doesAssignmentAffectScope(exWin.assignmentType, 'ATTENDANCE');
            const exDuty = doesAssignmentAffectScope(exWin.assignmentType, 'DUTY');
            const sameDimension = (affectsAttendance && exAtt) || (affectsDuty && exDuty);

            if (!sameDimension) continue;
            if (sDate <= exWin.endDate && eDate >= exWin.startDate) {
                const mMonths = parseApplicableMonths(m.applicableMonths);
                const ovStart = sDate > exWin.startDate ? sDate : exWin.startDate;
                const ovEnd = eDate < exWin.endDate ? eDate : exWin.endDate;
                const ovMonths = enumerateMonthsInRange(ovStart, ovEnd).filter(ym => {
                    if (mMonths && !mMonths.includes(ym)) return false;
                    if (exWin.applicableMonths && !exWin.applicableMonths.includes(ym)) return false;
                    return true;
                });
                if (ovMonths.length === 0) continue;

                return {
                    valid: false,
                    error: `Cán bộ ${ex.staff?.ho_ten} (${ex.staff?.ma_nv}) bị trùng thời gian (${formatShortMonthsLabel(ovMonths)}) cùng loại nhiệm vụ với QĐ ${exWin.decisionNumber} tại "${exWin.targetDeptName}".`,
                    staffDeptMap,
                };
            }
        }
    }

    return { valid: true, staffDeptMap };
}

/**
 * Quét xung đột dữ liệu đã chấm trước tại khoa gốc/khoa khác trong phạm vi hiệu lực của QĐ
 */
export async function scanDecisionConflicts(decisionId: string): Promise<{
    attendanceConflictsCount: number;
    dutyConflictsCount: number;
    lockedSkippedCount: number;
    sampleDates: string[];
}> {
    const db = prisma as any;
    const dec = await db.staffAssignmentDecision.findUnique({
        where: { id: decisionId },
        include: { members: true },
    });
    if (!dec || dec.status !== 'ACTIVE') {
        return { attendanceConflictsCount: 0, dutyConflictsCount: 0, lockedSkippedCount: 0, sampleDates: [] };
    }

    const type = (dec.assignmentType || 'DAY_ATTENDANCE') as AssignmentType;
    const checkAttendance = doesAssignmentAffectScope(type, 'ATTENDANCE');
    const checkDuty = doesAssignmentAffectScope(type, 'DUTY');

    let attendanceConflictsCount = 0;
    let dutyConflictsCount = 0;
    let lockedSkippedCount = 0;
    const sampleDateSet = new Set<string>();

    // Cache trạng thái khóa sổ theo (ma_khoa, monthYear, sheetType)
    const lockCache = new Map<string, boolean>();
    const isDeptMonthLocked = async (dept: string, monthYear: string, sheetType: string): Promise<boolean> => {
        const key = `${dept}_${monthYear}_${sheetType}`;
        if (lockCache.has(key)) return lockCache.get(key)!;
        const found = await prisma.staffMonthlyLock.findFirst({
            where: { ma_khoa: dept, monthYear, sheetType, isLocked: true },
        });
        const val = Boolean(found);
        lockCache.set(key, val);
        return val;
    };

    for (const m of dec.members) {
        const sDate = (m.startDate || dec.startDate || '').trim();
        const eDate = (m.endDate || dec.endDate || '').trim();
        if (!isDateStrValid(sDate) || !isDateStrValid(eDate) || sDate > eDate) continue;
        const mMonths = parseApplicableMonths(m.applicableMonths);

        if (checkAttendance) {
            const attRows = await prisma.staffAttendanceRecord.findMany({
                where: {
                    staffId: m.staffId,
                    ma_khoa: { not: dec.targetDeptCode },
                    workDate: { gte: sDate, lte: eDate },
                },
                select: { id: true, ma_khoa: true, workDate: true, code: true },
            });
            for (const r of attRows) {
                if (mMonths && !mMonths.includes(r.workDate.slice(0, 7))) continue;
                const lockedSource = await isDeptMonthLocked(r.ma_khoa, r.workDate.slice(0, 7), 'CHAM_CONG');
                const lockedTarget = await isDeptMonthLocked(dec.targetDeptCode, r.workDate.slice(0, 7), 'CHAM_CONG');
                if (lockedSource || lockedTarget) {
                    lockedSkippedCount++;
                } else {
                    attendanceConflictsCount++;
                    if (sampleDateSet.size < 8) sampleDateSet.add(r.workDate);
                }
            }
        }

        if (checkDuty) {
            const dutyRows = await prisma.staffDutyRecord.findMany({
                where: {
                    staffId: m.staffId,
                    ma_khoa: { not: dec.targetDeptCode },
                    dutyDate: { gte: sDate, lte: eDate },
                },
                include: { compensations: { select: { id: true } } },
            });
            for (const d of dutyRows) {
                if (mMonths && !mMonths.includes(d.dutyDate.slice(0, 7))) continue;
                const lockedSource = await isDeptMonthLocked(d.ma_khoa, d.dutyDate.slice(0, 7), 'CHAM_TRUC');
                const lockedTarget = await isDeptMonthLocked(dec.targetDeptCode, d.dutyDate.slice(0, 7), 'CHAM_TRUC');
                if (lockedSource || lockedTarget || (d.compensations && d.compensations.length > 0)) {
                    lockedSkippedCount++;
                } else {
                    dutyConflictsCount++;
                    if (sampleDateSet.size < 8) sampleDateSet.add(d.dutyDate);
                }
            }
        }
    }

    return {
        attendanceConflictsCount,
        dutyConflictsCount,
        lockedSkippedCount,
        sampleDates: Array.from(sampleDateSet).sort(),
    };
}

export interface StaffDayLockMeta {
    attBlockedBy?: string;
    attBlockedDept?: string;
    attBlockedDecisionNumber?: string;
    attBlockedType?: string;
    dutyBlockedBy?: string;
    dutyBlockedDept?: string;
    dutyBlockedDecisionNumber?: string;
    outsideAttInbound?: boolean;
    outsideDutyInbound?: boolean;
}

export interface StaffShowOnTabs {
    ATTENDANCE: boolean;
    DUTY: boolean;
    COMPENSATORY: boolean;
    OVERTIME: boolean;
    HAZARD: boolean;
}

export function sortStaffByLeadershipRank(list: any[]): any[] {
    const getRank = (st: any) => {
        const cv = (st.chuc_vu_ref?.name || '').toLowerCase();
        if (cv.includes('trưởng phòng') || cv.includes('trưởng khoa') || cv.includes('phụ trách')) return 1;
        if (cv.includes('phó')) return 2;
        if (cv.includes('điều dưỡng trưởng') || cv.includes('kỹ thuật viên trưởng')) return 3;
        if ((st.ho_ten || '').includes('Biên') || (st.ho_ten || '').includes('Hướng')) return 1;
        return 4;
    };
    return [...list].sort((a, b) => getRank(a) - getRank(b));
}

/**
 * Truy vấn đầy đủ nhân sự biên chế + nhân sự tăng cường (Inbound) hiệu lực trong tháng của khoa
 */
export async function loadDeptStaffPoolWithAssignments(options: {
    ma_khoa: string;
    startDateStr: string;
    endDateStr: string;
    isLeader: boolean;
    user: any;
}) {
    const { ma_khoa, startDateStr, endDateStr, isLeader, user } = options;

    const rawHomeStaff = await prisma.staff.findMany({
        where: { ma_khoa },
        include: {
            department: { select: { ma_khoa: true, ten_khoa: true } },
            chuc_vu_ref: true,
            chuc_danh_ref: true,
            bac_luong_ref: true,
            he_so_luong_ref: true,
            trang_thai_ref: true,
            user: {
                select: {
                    id: true,
                    username: true,
                    isAvailable: true,
                    autoAssignDisabled: true,
                },
            },
        },
        orderBy: [{ ma_nv: 'asc' }],
    });

    const { inboundWindows, outboundWindows } = await getActiveDeptAssignmentWindows({
        ma_khoa,
        rangeStart: startDateStr,
        rangeEnd: endDateStr,
    });

    const homeIds = new Set(rawHomeStaff.map(s => s.id));
    const inboundStaffIds = Array.from(
        new Set(inboundWindows.map(w => w.staffId).filter(id => !homeIds.has(id)))
    );

    let rawInboundStaff: any[] = [];
    if (inboundStaffIds.length > 0 && isLeader) {
        rawInboundStaff = await prisma.staff.findMany({
            where: { id: { in: inboundStaffIds } },
            include: {
                department: { select: { ma_khoa: true, ten_khoa: true } },
                chuc_vu_ref: true,
                chuc_danh_ref: true,
                bac_luong_ref: true,
                he_so_luong_ref: true,
                trang_thai_ref: true,
                user: {
                    select: {
                        id: true,
                        username: true,
                        isAvailable: true,
                        autoAssignDisabled: true,
                    },
                },
            },
            orderBy: [{ ma_khoa: 'asc' }, { ma_nv: 'asc' }],
        });
    }

    let homeStaffList = sortStaffByLeadershipRank(rawHomeStaff);
    if (!isLeader) {
        homeStaffList = homeStaffList.filter(
            s =>
                s.id === user.staffId ||
                (user.ma_nv && s.ma_nv === user.ma_nv) ||
                (user.cccd && s.cccd === user.cccd) ||
                s.user?.id === user.id ||
                s.ma_nv === user.username
        );
    }

    const inboundStaffList = rawInboundStaff.map(s => ({ ...s, __isInbound: true }));
    const combinedStaffList = [
        ...homeStaffList.map(s => ({ ...s, __isInbound: false })),
        ...inboundStaffList,
    ];

    return {
        combinedStaffList,
        homeStaffList,
        inboundStaffList,
        inboundWindows,
        outboundWindows,
    };
}

/**
 * Tính metadata khóa ô theo ngày, quyền hiển thị từng Tab và ghi chú QĐ cho 1 cán bộ trong tháng
 */
export function computeStaffMonthAssignmentMeta(options: {
    staffId: string;
    homeDeptCode: string;
    homeDeptName: string;
    isInbound: boolean;
    year: number;
    month: number;
    daysInMonth: number;
    ma_khoa: string;
    inboundWindows: ResolvedMemberWindow[];
    outboundWindows: ResolvedMemberWindow[];
    allDutyRecordsForStaff: any[];
    hasAnyAttInDept?: boolean;
    hasAnyDutyInDept?: boolean;
    hasAnyOtInDept?: boolean;
    hasAnyHazardInDept?: boolean;
    deptNameMap?: Map<string, string>;
}): {
    inboundForStaff: ResolvedMemberWindow[];
    outboundForStaff: ResolvedMemberWindow[];
    showOnTabs: StaffShowOnTabs;
    dayLocks: Record<number, StaffDayLockMeta>;
    autoAssignmentNote: string;
} {
    const {
        staffId,
        isInbound,
        year,
        month,
        daysInMonth,
        ma_khoa,
        inboundWindows,
        outboundWindows,
        allDutyRecordsForStaff,
        hasAnyAttInDept = false,
        hasAnyDutyInDept = false,
        hasAnyOtInDept = false,
        hasAnyHazardInDept = false,
        deptNameMap,
    } = options;

    const inboundForStaff = inboundWindows.filter(w => w.staffId === staffId);
    const outboundForStaff = outboundWindows.filter(w => w.staffId === staffId);

    const showOnTabs: StaffShowOnTabs = !isInbound
        ? { ATTENDANCE: true, DUTY: true, COMPENSATORY: true, OVERTIME: true, HAZARD: true }
        : {
              ATTENDANCE:
                  inboundForStaff.some(w => doesAssignmentAffectScope(w.assignmentType, 'ATTENDANCE')) ||
                  hasAnyAttInDept,
              DUTY:
                  inboundForStaff.some(w => doesAssignmentAffectScope(w.assignmentType, 'DUTY')) ||
                  hasAnyDutyInDept,
              COMPENSATORY:
                  inboundForStaff.some(w => doesAssignmentAffectScope(w.assignmentType, 'COMPENSATORY')) ||
                  hasAnyDutyInDept,
              OVERTIME:
                  inboundForStaff.some(w => doesAssignmentAffectScope(w.assignmentType, 'OVERTIME')) ||
                  hasAnyOtInDept,
              HAZARD:
                  inboundForStaff.some(w => doesAssignmentAffectScope(w.assignmentType, 'HAZARD')) ||
                  hasAnyHazardInDept,
          };

    const dutyByDate = new Map<string, any>();
    for (const dr of allDutyRecordsForStaff) {
        dutyByDate.set(dr.dutyDate, dr);
    }

    const dayLocks: Record<number, StaffDayLockMeta> = {};
    const mStr = String(month).padStart(2, '0');

    for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = `${year}-${mStr}-${String(d).padStart(2, '0')}`;
        const lock: StaffDayLockMeta = {};
        const dutyOnDay = dutyByDate.get(dateStr);

        if (!isInbound) {
            for (const w of outboundForStaff) {
                if (!isDateMatchedByWindow(dateStr, w)) continue;
                if (doesAssignmentAffectScope(w.assignmentType, 'ATTENDANCE')) {
                    lock.attBlockedBy = w.targetDeptName;
                    lock.attBlockedDept = w.targetDeptCode;
                    lock.attBlockedDecisionNumber = w.decisionNumber;
                    lock.attBlockedType = w.assignmentType;
                }
                if (w.assignmentType === 'FULL_SECONDMENT') {
                    lock.dutyBlockedBy = w.targetDeptName;
                    lock.dutyBlockedDept = w.targetDeptCode;
                    lock.dutyBlockedDecisionNumber = w.decisionNumber;
                }
            }
            if (!lock.dutyBlockedBy && dutyOnDay && dutyOnDay.ma_khoa !== ma_khoa) {
                lock.dutyBlockedDept = dutyOnDay.ma_khoa;
                lock.dutyBlockedBy = deptNameMap?.get(dutyOnDay.ma_khoa) || dutyOnDay.ma_khoa;
            }
        } else {
            const hasActiveAtt = inboundForStaff.some(
                w => doesAssignmentAffectScope(w.assignmentType, 'ATTENDANCE') && isDateMatchedByWindow(dateStr, w)
            );
            const hasActiveDuty = inboundForStaff.some(
                w => doesAssignmentAffectScope(w.assignmentType, 'DUTY') && isDateMatchedByWindow(dateStr, w)
            );

            lock.outsideAttInbound = !hasActiveAtt;
            lock.outsideDutyInbound = !hasActiveDuty;

            if (hasActiveDuty && dutyOnDay && dutyOnDay.ma_khoa !== ma_khoa) {
                lock.dutyBlockedDept = dutyOnDay.ma_khoa;
                lock.dutyBlockedBy = deptNameMap?.get(dutyOnDay.ma_khoa) || dutyOnDay.ma_khoa;
            }
        }

        dayLocks[d] = lock;
    }

    const formatShortRange = (s: string, e: string) => {
        const sp = s.split('-');
        const ep = e.split('-');
        return `${sp[2]}/${sp[1]}-${ep[2]}/${ep[1]}`;
    };

    const formatWindowTime = (w: ResolvedMemberWindow) => {
        const monthText = w.applicableMonths ? formatShortMonthsLabel(w.applicableMonths) : formatShortRange(w.startDate, w.endDate);
        const stationText = w.dutyStation ? `, PK: ${w.dutyStation}` : '';
        return `${monthText}${stationText}`;
    };

    let autoAssignmentNote = '';
    if (isInbound && inboundForStaff.length > 0) {
        autoAssignmentNote = inboundForStaff
            .map(
                w =>
                    `Tăng cường từ ${w.homeDeptName} (${getAssignmentTypeLabel(w.assignmentType)}, QĐ ${w.decisionNumber}: ${formatWindowTime(w)})`
            )
            .join('; ');
    } else if (!isInbound && outboundForStaff.length > 0) {
        autoAssignmentNote = outboundForStaff
            .map(
                w =>
                    `Đi ${w.targetDeptName} (${getAssignmentTypeLabel(w.assignmentType)}, QĐ ${w.decisionNumber}: ${formatWindowTime(w)})`
            )
            .join('; ');
    }

    return {
        inboundForStaff,
        outboundForStaff,
        showOnTabs,
        dayLocks,
        autoAssignmentNote,
    };
}
