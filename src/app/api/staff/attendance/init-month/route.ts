import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUserFromRequest } from '@/actions/auth';
import { checkStaffAttendanceEligibility } from '@/lib/attendanceStaffFilter';
import {
    doesAssignmentAffectScope,
    loadDeptStaffPoolWithAssignments,
    resolveStaffDayOwnership,
} from '../assignmentHelper';
import dayjs from 'dayjs';

export async function POST(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await request.json();
        const {
            ma_khoa,
            monthYear, // 'YYYY-MM'
            code = '+',
            overwrite = false
        } = body;

        if (!ma_khoa || !monthYear) {
            return NextResponse.json({ error: 'Thiếu mã khoa (ma_khoa) hoặc tháng năm (monthYear)' }, { status: 400 });
        }

        // Kiểm tra phân quyền: ADMIN, TCCB hoặc Lãnh đạo của khoa
        const isSuperAdmin = user.role === 'ADMIN' || user.userLevel === 'LEVEL_1_BGD';
        const isTCCB = user.role === 'TCCB' || (user.ma_khoa && ['TCCB', 'TC_CB', 'P02'].includes(user.ma_khoa.toUpperCase()));
        const isDeptLeader = user.ma_khoa === ma_khoa && (user.isManager || user.isDeptLeader || user.userLevel === 'LEVEL_2_LEADER');

        if (!isSuperAdmin && !isTCCB && !isDeptLeader) {
            return NextResponse.json({ error: 'Bạn không có quyền khởi tạo công cho khoa phòng này' }, { status: 403 });
        }

        // Kiểm tra khóa sổ tháng
        const lock = await prisma.staffMonthlyLock.findFirst({
            where: {
                ma_khoa,
                monthYear,
                sheetType: 'CHAM_CONG',
                isLocked: true
            }
        });

        if (lock) {
            return NextResponse.json({ error: `Tháng ${monthYear} đã bị khóa sổ bởi ${lock.lockedBy || 'Phòng TCCB'}. Không thể chỉnh sửa!` }, { status: 400 });
        }

        const [yearStr, monthStr] = monthYear.split('-');
        const year = parseInt(yearStr, 10);
        const month = parseInt(monthStr, 10);
        const daysInMonth = dayjs(`${year}-${month}-01`).daysInMonth();
        const startDateStr = `${yearStr}-${String(month).padStart(2, '0')}-01`;
        const endDateStr = `${yearStr}-${String(month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

        // Lấy nhân sự biên chế + tăng cường (Inbound) & cửa sổ QĐ trong tháng
        const {
            combinedStaffList,
            inboundWindows,
            outboundWindows
        } = await loadDeptStaffPoolWithAssignments({
            ma_khoa,
            startDateStr,
            endDateStr,
            isLeader: true,
            user
        });

        const allRelevantWindows = [...inboundWindows, ...outboundWindows];

        // Lọc nhân sự hợp lệ (chỉ lấy Inbound có phạm vi ATT / FULL_SECONDMENT)
        const eligibleStaffList = combinedStaffList.filter(st => {
            if (st.__isInbound) {
                return inboundWindows.some(
                    w => w.staffId === st.id && doesAssignmentAffectScope(w.assignmentType, 'ATTENDANCE')
                );
            }
            const filterInfo = checkStaffAttendanceEligibility(st, year, month, false);
            return filterInfo.shouldInclude;
        });

        if (eligibleStaffList.length === 0) {
            return NextResponse.json({ error: 'Không tìm thấy nhân viên hợp lệ trong khoa phòng này' }, { status: 404 });
        }

        // Lấy cấu hình ngày Lễ & Ngày làm bù toàn viện
        let configHolidays: any[] = [];
        let configMakeupWorkdays: any[] = [];
        try {
            const hospitalConfigRule = await prisma.specializedRule.findUnique({
                where: { slug: 'hospital-attendance-config' }
            });
            if (hospitalConfigRule && hospitalConfigRule.logicConfig) {
                const logic: any = hospitalConfigRule.logicConfig;
                if (Array.isArray(logic.holidays)) configHolidays = logic.holidays;
                if (Array.isArray(logic.makeupWorkdays)) configMakeupWorkdays = logic.makeupWorkdays;
            }
        } catch (errConfig) {
            console.error('Lỗi đọc hospital-attendance-config:', errConfig);
        }

        const holidayDates = new Set(configHolidays.map((h: any) => h.date));
        const makeupDates = new Set(configMakeupWorkdays.map((m: any) => m.date));

        // Ký hiệu công mặc định toàn viện là '+' (hoặc theo code gửi lên)
        const defaultCode = (code || '+').trim();

        let createdCount = 0;
        const recordsToCreate: any[] = [];

        for (let d = 1; d <= daysInMonth; d++) {
            const dateStr = `${yearStr}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const dayObj = dayjs(dateStr);
            const dayOfWeek = dayObj.day(); // 0: Chủ Nhật, 1: T2, ..., 6: T7

            const isConfiguredHoliday = holidayDates.has(dateStr);
            const isConfiguredMakeup = makeupDates.has(dateStr);

            // Bỏ qua ngày nghỉ Lễ / Tết / Hoán đổi
            if (isConfiguredHoliday) {
                continue;
            }

            // Điền công ngày thường (T2..T6) HOẶC ngày Thứ 7/CN làm bù (mặc định bỏ qua T7, CN nếu không phải ngày làm bù)
            const isWeekday = dayOfWeek >= 1 && dayOfWeek <= 5;
            const shouldWork = isWeekday || isConfiguredMakeup;
            if (!shouldWork) {
                continue;
            }

            for (const st of eligibleStaffList) {
                const filterInfo = checkStaffAttendanceEligibility(st, year, month, false);
                // Nếu cán bộ chuyển công tác / nghỉ việc trong tháng này (ví dụ: ngày 15), từ ngày đó trở đi không khởi tạo công
                if (filterInfo.resignedDay && d >= filterInfo.resignedDay) {
                    continue;
                }

                // Kiểm tra quyền sở hữu ngày công hành chính (bỏ qua ngày biệt phái sang khoa khác hoặc ngày ngoài QĐ tăng cường)
                const ownership = resolveStaffDayOwnership({
                    staffId: st.id,
                    homeDeptCode: st.ma_khoa,
                    dateStr,
                    scope: 'ATTENDANCE',
                    windows: allRelevantWindows
                });
                if (ownership.ownerDeptCode !== ma_khoa) {
                    continue;
                }

                // Kiểm tra xem đã có bản ghi công chưa
                const existing = await prisma.staffAttendanceRecord.findFirst({
                    where: {
                        staffId: st.id,
                        workDate: dateStr,
                        session: 'FULL_DAY'
                    }
                });

                if (!existing) {
                    recordsToCreate.push({
                        staffId: st.id,
                        ma_khoa,
                        assignmentDecisionId: ownership.window?.decisionId || null,
                        workDate: dateStr,
                        code: defaultCode,
                        session: 'FULL_DAY',
                        value: 1.0,
                        updatedBy: user.id
                    });
                } else if (overwrite && existing.ma_khoa === ma_khoa && ['X', '+'].includes(existing.code.trim().toUpperCase())) {
                    // Nếu overwrite, chỉ cập nhật lại nếu công cũ thuộc đúng khoa này và là x hoặc +
                    await (prisma as any).staffAttendanceRecord.update({
                        where: { id: existing.id },
                        data: {
                            assignmentDecisionId: ownership.window?.decisionId || null,
                            code: defaultCode,
                            value: 1.0,
                            updatedBy: user.id
                        }
                    });
                    createdCount++;
                }
            }
        }

        if (recordsToCreate.length > 0) {
            await prisma.staffAttendanceRecord.createMany({
                data: recordsToCreate
            });
            createdCount += recordsToCreate.length;
        }

        return NextResponse.json({
            success: true,
            message: `Đã khởi tạo thành công ${createdCount} công đi làm ngày thường (T2-T6) cho cả tháng ${monthStr}/${year}!`,
            createdCount,
            staffCount: eligibleStaffList.length
        });
    } catch (error: any) {
        console.error('Error init month attendance:', error);
        return NextResponse.json({ error: error.message || 'Lỗi khi khởi tạo công tháng' }, { status: 500 });
    }
}
