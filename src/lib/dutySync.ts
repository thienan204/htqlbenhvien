import prisma from '@/lib/prisma';
import {
    computeStaffAvailabilityStatus,
    getActiveDutyDate,
    getCurrentHospitalShift,
    getVietnamTimeParts,
    HospitalShiftConfig,
    ShiftInfo,
} from '@/lib/shiftUtils';

export interface StaffPositionRef {
    level?: string | null;
    code?: string | null;
    name?: string | null;
}

export interface SyncableStaffUser {
    id: string;
    role: string;
    ma_khoa?: string | null;
    staffId?: string | null;
    isAvailable: boolean;
    staff?: {
        ma_khoa?: string | null;
        chuc_vu_ref?: StaffPositionRef | null;
    } | null;
}

const SUPPORT_DEPT_CODES = ['KP046', 'KP038', 'KP040'];
const SUPPORT_ROLES = ['CNTT', 'VTYT', 'HCQT'];

export function getRequestConfigSlug(targetDepartment: string): string {
    if (targetDepartment === 'VTYT') return 'vtyt-request-fields-config';
    if (targetDepartment === 'HCQT') return 'hcqt-request-fields-config';
    return 'it-request-fields-config';
}

export function detectStaffLeadershipRole(chucVuRef?: StaffPositionRef | null): {
    isLeader: boolean;
    isTeamLeader: boolean;
} {
    const explicitLevel = chucVuRef?.level || '';
    const cvCode = (chucVuRef?.code || '').toUpperCase();
    const cvName = (chucVuRef?.name || '').toLowerCase();

    const isTeamLeader = Boolean(
        explicitLevel === 'LEVEL_2_1_TEAM_LEADER' ||
            explicitLevel === 'LEVEL_2.1' ||
            cvCode === 'TO_TRUONG' ||
            cvCode.includes('TO_TRUONG') ||
            cvName.includes('tổ trưởng')
    );

    const isLeader =
        !isTeamLeader &&
        Boolean(
            explicitLevel === 'LEVEL_1_BGD' ||
                explicitLevel === 'LEVEL_2_LEADER' ||
                cvCode.includes('TRUONG_PHONG') ||
                cvCode.includes('PHO_TRUONG_PHONG') ||
                cvCode.includes('TRUONG_KHOA') ||
                cvCode.includes('PHO_TRUONG_KHOA') ||
                cvName.includes('trưởng phòng') ||
                cvName.includes('phó trưởng phòng') ||
                cvName.includes('trưởng khoa') ||
                cvName.includes('phó trưởng khoa')
        );

    return { isLeader, isTeamLeader };
}

function normalizeDateList(items: unknown): string[] {
    if (!Array.isArray(items)) return [];
    return items
        .map((item) => (typeof item === 'string' ? item : (item as { date?: string } | null)?.date))
        .filter((d): d is string => Boolean(d));
}

export function buildDepartmentShiftConfig(
    itConfig: Record<string, any> = {},
    hospitalConfig: Record<string, any> = {}
): HospitalShiftConfig {
    const workHours = hospitalConfig.workHours || {};
    const hospitalHolidays = normalizeDateList(hospitalConfig.holidays);
    const itHolidays = normalizeDateList(itConfig.holidays);
    const hospitalMakeup = normalizeDateList(hospitalConfig.makeupWorkdays);
    const itMakeup = normalizeDateList(itConfig.makeupWorkdays);

    return {
        morningStart: itConfig.morningStartTime || workHours.morningStart || '07:00',
        morningEnd: itConfig.morningEndTime || workHours.morningEnd || '11:30',
        afternoonStart: itConfig.afternoonStartTime || workHours.afternoonStart || '13:30',
        afternoonEnd: itConfig.afternoonEndTime || itConfig.officeEndTime || workHours.afternoonEnd || '17:00',
        holidays: hospitalHolidays.length > 0 ? hospitalHolidays : itHolidays,
        makeupWorkdays: hospitalMakeup.length > 0 ? hospitalMakeup : itMakeup,
    };
}

export async function loadDepartmentShiftContext(targetDepartment: string): Promise<{
    itConfig: Record<string, any>;
    hospitalConfig: Record<string, any>;
    shiftConfig: HospitalShiftConfig;
    shiftInfo: ShiftInfo;
    syncAttendanceEnabled: boolean;
    applyForLeaders: boolean;
    autoDisableOnLeave: boolean;
}> {
    const slug = getRequestConfigSlug(targetDepartment);
    const [configRule, hospitalConfigRule] = await Promise.all([
        prisma.specializedRule.findUnique({ where: { slug } }),
        prisma.specializedRule.findUnique({ where: { slug: 'hospital-attendance-config' } }),
    ]);

    const rawIt = configRule?.logicConfig;
    const itConfig: Record<string, any> =
        rawIt && typeof rawIt === 'object' && !Array.isArray(rawIt) ? (rawIt as Record<string, any>) : {};

    const rawHospital = hospitalConfigRule?.logicConfig;
    const hospitalConfig: Record<string, any> =
        rawHospital && typeof rawHospital === 'object' && !Array.isArray(rawHospital)
            ? (rawHospital as Record<string, any>)
            : {};

    const shiftConfig = buildDepartmentShiftConfig(itConfig, hospitalConfig);
    const shiftInfo = getCurrentHospitalShift(shiftConfig);

    return {
        itConfig,
        hospitalConfig,
        shiftConfig,
        shiftInfo,
        syncAttendanceEnabled: itConfig.syncAttendanceEnabled !== false,
        applyForLeaders: itConfig.applyForLeaders === true,
        autoDisableOnLeave: itConfig.autoDisableOnLeave !== false,
    };
}

/**
 * Đồng bộ trạng thái nhận việc (User.isAvailable) của nhân sự phòng hỗ trợ
 * theo ca hành chính / ca trực 24h, bảng chấm công và lịch trực hiện tại.
 */
export async function syncDepartmentStaffAvailability(params: {
    targetDepartment: string;
    deptCode?: string;
    users?: SyncableStaffUser[];
    itConfig?: Record<string, any>;
    hospitalConfig?: Record<string, any>;
}): Promise<{
    shiftConfig: HospitalShiftConfig;
    shiftInfo: ShiftInfo;
    syncAttendanceEnabled: boolean;
    updatedCount: number;
}> {
    const { targetDepartment, deptCode } = params;

    let itConfig = params.itConfig;
    let hospitalConfig = params.hospitalConfig;
    if (!itConfig || !hospitalConfig) {
        const ctx = await loadDepartmentShiftContext(targetDepartment);
        itConfig = itConfig || ctx.itConfig;
        hospitalConfig = hospitalConfig || ctx.hospitalConfig;
    }

    const syncAttendanceEnabled = itConfig.syncAttendanceEnabled !== false;
    const applyForLeaders = itConfig.applyForLeaders === true;
    const autoDisableOnLeave = itConfig.autoDisableOnLeave !== false;

    const shiftConfig = buildDepartmentShiftConfig(itConfig, hospitalConfig);
    const shiftInfo = getCurrentHospitalShift(shiftConfig);

    if (!syncAttendanceEnabled) {
        return { shiftConfig, shiftInfo, syncAttendanceEnabled, updatedCount: 0 };
    }

    const users =
        params.users ||
        (await prisma.user.findMany({
            where: {
                role: targetDepartment,
                staffId: { not: null },
            },
            select: {
                id: true,
                role: true,
                ma_khoa: true,
                staffId: true,
                isAvailable: true,
                staff: {
                    select: {
                        ma_khoa: true,
                        chuc_vu_ref: {
                            select: {
                                level: true,
                                code: true,
                                name: true,
                            },
                        },
                    },
                },
            },
        }));

    const eligibleUsers = users.filter((u) => {
        if (!u.staffId) return false;
        const userDept = u.ma_khoa || u.staff?.ma_khoa || '';
        return (
            (Boolean(deptCode) && userDept === deptCode) ||
            SUPPORT_DEPT_CODES.includes(userDept) ||
            SUPPORT_ROLES.includes(u.role)
        );
    });

    const staffIds = eligibleUsers.map((u) => u.staffId).filter((id): id is string => Boolean(id));
    if (staffIds.length === 0) {
        return { shiftConfig, shiftInfo, syncAttendanceEnabled, updatedCount: 0 };
    }

    const todayStr = getVietnamTimeParts().dateStr;
    const activeDutyDate = getActiveDutyDate(new Date(), shiftConfig.morningStart || '07:00');

    const [attendanceRecords, dutyRecords] = await Promise.all([
        prisma.staffAttendanceRecord.findMany({
            where: {
                staffId: { in: staffIds },
                workDate: todayStr,
            },
            select: {
                staffId: true,
                code: true,
                session: true,
            },
        }),
        prisma.staffDutyRecord.findMany({
            where: {
                staffId: { in: staffIds },
                dutyDate: activeDutyDate,
            },
            select: {
                staffId: true,
                dutyCode: true,
                dutyType: true,
            },
        }),
    ]);

    const attMap = new Map(attendanceRecords.map((r) => [r.staffId, r]));
    const dutyMap = new Map(dutyRecords.map((r) => [r.staffId, r]));

    let updatedCount = 0;
    const updatePromises: Promise<unknown>[] = [];

    for (const u of eligibleUsers) {
        if (!u.staffId) continue;
        const todayAtt = attMap.get(u.staffId) || null;
        const activeDuty = dutyMap.get(u.staffId) || null;
        const { isLeader, isTeamLeader } = detectStaffLeadershipRole(u.staff?.chuc_vu_ref);

        const nextIsAvailable = computeStaffAvailabilityStatus({
            isLeader,
            isTeamLeader,
            todayAtt,
            activeDuty,
            shiftInfo,
            applyForLeaders,
            autoDisableOnLeave,
            currentIsAvailable: u.isAvailable,
        });

        if (u.isAvailable !== nextIsAvailable) {
            u.isAvailable = nextIsAvailable;
            updatedCount += 1;
            updatePromises.push(
                prisma.user.update({
                    where: { id: u.id },
                    data: { isAvailable: nextIsAvailable },
                })
            );
        }
    }

    if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
    }

    return { shiftConfig, shiftInfo, syncAttendanceEnabled, updatedCount };
}

