import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUserFromRequest } from '@/actions/auth';
import { checkStaffAttendanceEligibility } from '@/lib/attendanceStaffFilter';
import { SOLAR_HOLIDAYS, getHospitalHolidayConfig } from '../attendanceHelper';
import {
    computeStaffMonthAssignmentMeta,
    loadDeptStaffPoolWithAssignments,
} from '../assignmentHelper';

export async function GET(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { searchParams } = new URL(request.url);
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = String(now.getMonth() + 1).padStart(2, '0');
        const defaultMonthYear = `${currentYear}-${currentMonth}`;

        const monthYear = searchParams.get('monthYear') || defaultMonthYear;

        const isSuperAdmin = user.role === 'ADMIN';
        const isTCCB = user.role === 'TCCB' || (user.ma_khoa && ['TCCB', 'TC_CB', 'P02'].includes(user.ma_khoa.toUpperCase()));
        const isDirector = user.userLevel === 'LEVEL_1_BGD' || user.isDirector;
        const isDeptLeader = Boolean(
            user.userLevel === 'LEVEL_2_LEADER' || 
            user.isDeptLeader || 
            user.isManager
        );
        const isLeader = isSuperAdmin || isTCCB || isDirector || isDeptLeader;

        let ma_khoa = searchParams.get('ma_khoa');
        if (!isSuperAdmin && !isTCCB && !isDirector) {
            ma_khoa = user.ma_khoa || ma_khoa || 'KP046';
        } else {
            ma_khoa = ma_khoa || user.ma_khoa || 'KP046';
        }

        const [yearStr, monthStr] = monthYear.split('-');
        const year = parseInt(yearStr, 10);
        const month = parseInt(monthStr, 10);

        if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
            return NextResponse.json({ error: 'Tháng năm không hợp lệ (định dạng YYYY-MM)' }, { status: 400 });
        }

        const daysInMonth = new Date(year, month, 0).getDate();
        const daysInfo: any[] = [];

        // Lấy cấu hình ngày Lễ & Ngày làm bù toàn viện
        const { holidays: configHolidays, makeupWorkdays: configMakeupWorkdays } = await getHospitalHolidayConfig();

        for (let d = 1; d <= daysInMonth; d++) {
            const dateObj = new Date(year, month - 1, d);
            const dayOfWeek = dateObj.getDay();
            const monthDayStr = `${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const dateStr = `${year}-${monthDayStr}`;

            const configuredHoliday = configHolidays.find((h: any) => h.date === dateStr);
            const configuredMakeup = configMakeupWorkdays.find((m: any) => m.date === dateStr);
            const isConfiguredHoliday = Boolean(configuredHoliday);
            const isConfiguredMakeup = Boolean(configuredMakeup);

            const holidayName = configuredHoliday?.name || SOLAR_HOLIDAYS[monthDayStr] || null;
            const isHoliday = isConfiguredHoliday || Boolean(SOLAR_HOLIDAYS[monthDayStr]);
            const isActualWeekend = (dayOfWeek === 0 || dayOfWeek === 6) && !isConfiguredMakeup;

            daysInfo.push({
                day: d,
                dateStr,
                dayOfWeek,
                isWeekend: isActualWeekend,
                isSaturday: dayOfWeek === 6,
                isSunday: dayOfWeek === 0,
                isHoliday,
                holidayName,
                isMakeupWorkday: isConfiguredMakeup,
                makeupDescription: configuredMakeup?.description || null
            });
        }

        const startDateStr = `${year}-${String(month).padStart(2, '0')}-01`;
        const endDateStr = `${year}-${String(month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

        // Lấy danh sách khoa phòng để map tên khoa
        const allDepartments = await prisma.department.findMany({
            select: { ma_khoa: true, ten_khoa: true }
        });
        const deptNameMap = new Map(allDepartments.map(d => [d.ma_khoa, d.ten_khoa]));

        // Lấy danh sách nhân sự của khoa phòng + nhân sự tăng cường hiệu lực trong tháng
        const {
            combinedStaffList: staffList,
            inboundWindows,
            outboundWindows
        } = await loadDeptStaffPoolWithAssignments({
            ma_khoa,
            startDateStr,
            endDateStr,
            isLeader,
            user
        });

        const staffIds = staffList.map(s => s.id);

        // Lấy bản ghi chấm độc hại (thuộc khoa đang xem)
        const allHazardRecords = await prisma.staffHazardRecord.findMany({
            where: {
                staffId: { in: staffIds },
                workDate: {
                    gte: startDateStr,
                    lte: endDateStr
                }
            }
        });
        const hazardRecords = allHazardRecords.filter(h => h.ma_khoa === ma_khoa);

        // Lấy bản ghi chấm công hành chính của khoa để hỗ trợ tham chiếu gợi ý
        const attendanceRecords = await prisma.staffAttendanceRecord.findMany({
            where: {
                staffId: { in: staffIds },
                ma_khoa,
                workDate: {
                    gte: startDateStr,
                    lte: endDateStr
                }
            },
            select: {
                staffId: true,
                workDate: true,
                code: true,
                session: true
            }
        });

        // Lấy ca trực để tham chiếu khóa ngày và trực tăng cường Cấp cứu
        const allDutyRecords = await prisma.staffDutyRecord.findMany({
            where: {
                staffId: { in: staffIds },
                dutyDate: {
                    gte: startDateStr,
                    lte: endDateStr
                }
            },
            select: {
                staffId: true,
                ma_khoa: true,
                dutyDate: true,
                dutyCode: true
            }
        });
        const dutyByStaff: Record<string, any[]> = {};
        allDutyRecords.forEach(d => {
            if (!dutyByStaff[d.staffId]) dutyByStaff[d.staffId] = [];
            dutyByStaff[d.staffId].push(d);
        });

        // Lấy trạng thái khóa sổ tháng
        const monthlyLock = await prisma.staffMonthlyLock.findFirst({
            where: {
                ma_khoa,
                monthYear,
                sheetType: 'CHAM_DOC_HAI'
            }
        });

        const hazardByStaffAndDay: Record<string, Record<number, any>> = {};
        hazardRecords.forEach(h => {
            const dayNum = parseInt(h.workDate.split('-')[2], 10);
            if (!hazardByStaffAndDay[h.staffId]) {
                hazardByStaffAndDay[h.staffId] = {};
            }
            hazardByStaffAndDay[h.staffId][dayNum] = h;
        });

        const attendanceByStaffAndDay: Record<string, Record<number, any>> = {};
        attendanceRecords.forEach(att => {
            const dayNum = parseInt(att.workDate.split('-')[2], 10);
            if (!attendanceByStaffAndDay[att.staffId]) {
                attendanceByStaffAndDay[att.staffId] = {};
            }
            attendanceByStaffAndDay[att.staffId][dayNum] = att;
        });

        // Lọc nhân sự theo quy tắc nghỉ việc/chuyển công tác
        const eligibleStaffList = staffList.filter(st => {
            if (st.__isInbound) return true;
            const hasRecord = Boolean(hazardByStaffAndDay[st.id] && Object.keys(hazardByStaffAndDay[st.id]).length > 0);
            const filterInfo = checkStaffAttendanceEligibility(st, year, month, hasRecord);
            return filterInfo.shouldInclude;
        });

        let grandTotalDays = 0;
        let grandTotalAmount = 0;
        let grandTotalM1 = 0;
        let grandTotalM2 = 0;
        let grandTotalM3 = 0;
        let grandTotalM4 = 0;

        const staffData = eligibleStaffList.map((st, index) => {
            const hMap = hazardByStaffAndDay[st.id] || {};
            const attMap = attendanceByStaffAndDay[st.id] || {};
            const staffDutiesInDept = (dutyByStaff[st.id] || []).filter(d => d.ma_khoa === ma_khoa);

            const isTransferredIn = Boolean(st.__isInbound);
            const homeDeptCode = st.ma_khoa;
            const homeDeptName = st.department?.ten_khoa || st.ma_khoa;
            const assignMeta = computeStaffMonthAssignmentMeta({
                staffId: st.id,
                homeDeptCode,
                homeDeptName,
                isInbound: isTransferredIn,
                year,
                month,
                daysInMonth,
                ma_khoa,
                inboundWindows,
                outboundWindows,
                allDutyRecordsForStaff: dutyByStaff[st.id] || [],
                hasAnyAttInDept: Object.keys(attMap).length > 0,
                hasAnyDutyInDept: staffDutiesInDept.length > 0,
                hasAnyHazardInDept: Object.keys(hMap).length > 0,
                deptNameMap
            });

            const showOnHazardTab = assignMeta.showOnTabs.HAZARD || staffDutiesInDept.length > 0;

            let totalDays = 0;
            let m1Days = 0; // Mức 1: 13.000
            let m2Days = 0; // Mức 2: 20.000
            let m3Days = 0; // Mức 3: 26.000
            let m4Days = 0; // Mức 4: 32.000
            let totalAmount = 0;

            for (let d = 1; d <= daysInMonth; d++) {
                const rec = hMap[d];
                if (rec) {
                    const val = rec.value ?? (rec.code === 'I' ? 0.5 : 1.0);
                    const rate = rec.allowanceRate ?? 20000;
                    const level = rec.hazardLevel ?? 2;

                    totalDays += val;
                    if (level === 1 || rate === 13000) m1Days += val;
                    else if (level === 3 || rate === 26000) m3Days += val;
                    else if (level === 4 || rate === 32000) m4Days += val;
                    else m2Days += val;

                    totalAmount += val * rate;
                }
            }

            grandTotalDays += totalDays;
            grandTotalAmount += totalAmount;
            grandTotalM1 += m1Days;
            grandTotalM2 += m2Days;
            grandTotalM3 += m3Days;
            grandTotalM4 += m4Days;

            return {
                stt: index + 1,
                staffId: st.id,
                ma_nv: st.ma_nv,
                ho_ten: st.ho_ten,
                chuc_vu: st.chuc_vu_ref?.name || '',
                chuc_danh: st.chuc_danh_ref?.name || '',
                isTransferredIn,
                homeDeptCode,
                homeDeptName,
                inboundWindows: assignMeta.inboundForStaff,
                outboundWindows: assignMeta.outboundForStaff,
                showOnTabs: { ...assignMeta.showOnTabs, HAZARD: showOnHazardTab },
                dayLocks: assignMeta.dayLocks,
                hazardMap: hMap,
                attendanceMap: attMap,
                summary: {
                    totalDays,
                    m1Days,
                    m2Days,
                    m3Days,
                    m4Days,
                    totalAmount
                }
            };
        });

        // Lấy thông tin khoa phòng
        const dept = await prisma.department.findUnique({
            where: { ma_khoa },
            select: { ma_khoa: true, ten_khoa: true }
        });

        return NextResponse.json({
            success: true,
            monthYear,
            ma_khoa,
            departmentName: dept?.ten_khoa || ma_khoa,
            daysInMonth,
            daysInfo,
            staffData,
            grandSummary: {
                totalStaff: staffData.length,
                totalDays: grandTotalDays,
                m1Days: grandTotalM1,
                m2Days: grandTotalM2,
                m3Days: grandTotalM3,
                m4Days: grandTotalM4,
                totalAmount: grandTotalAmount
            },
            isLocked: Boolean(monthlyLock?.isLocked),
            lockedInfo: monthlyLock
        });

    } catch (error: any) {
        console.error('Lỗi lấy ma trận chấm độc hại:', error);
        return NextResponse.json({ error: error.message || 'Lỗi server nội bộ' }, { status: 500 });
    }
}

