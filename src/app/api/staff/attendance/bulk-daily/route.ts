import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUserFromRequest } from '@/actions/auth';
import { checkStaffAttendanceEligibility } from '@/lib/attendanceStaffFilter';
import {
    doesAssignmentAffectScope,
    getAttendanceUserPermissions,
    loadDeptStaffPoolWithAssignments,
    resolveStaffDayOwnership,
} from '../assignmentHelper';

export async function POST(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const isSuperAdmin = user.role === 'ADMIN';
        const isTCCB = user.role === 'TCCB' || (user.ma_khoa && ['TCCB', 'TC_CB', 'P02'].includes(user.ma_khoa.toUpperCase()));
        const isDirector = user.userLevel === 'LEVEL_1_BGD' || user.isDirector;
        const isDeptLeader = Boolean(
            user.userLevel === 'LEVEL_2_LEADER' || 
            user.isDeptLeader || 
            user.isManager
        );
        const isLeader = isSuperAdmin || isTCCB || isDirector || isDeptLeader;

        if (!isLeader) {
            return NextResponse.json({ error: 'Chỉ lãnh đạo khoa/phòng mới có quyền chấm nhanh ngày công!' }, { status: 403 });
        }

        const body = await request.json();
        const {
            ma_khoa = 'KP046',
            date, // 'YYYY-MM-DD'
            code = '+',
            overwrite = false // Nếu true thì ghi đè cả các ô đã có, false thì chỉ điền ô còn trống
        } = body;

        if (!date) {
            return NextResponse.json({ error: 'Thiếu ngày chấm công (date)' }, { status: 400 });
        }

        const perms = getAttendanceUserPermissions(user);
        if (!perms.isSuperAdmin && !perms.isTCCB && perms.userMaKhoa !== ma_khoa) {
            return NextResponse.json({ error: 'Bạn chỉ có quyền chấm nhanh cho khoa mình phụ trách!' }, { status: 403 });
        }

        const monthYearStr = date.slice(0, 7);
        const lock = await prisma.staffMonthlyLock.findFirst({
            where: { ma_khoa, monthYear: monthYearStr, sheetType: 'CHAM_CONG', isLocked: true }
        });
        if (lock) {
            return NextResponse.json({ error: `Bảng công tháng ${monthYearStr} của khoa đã bị khóa sổ!` }, { status: 403 });
        }

        // Kiểm tra ngày nghỉ cuối tuần (Thứ 7 & Chủ Nhật)
        const dayOfWeek = new Date(date).getDay(); // 0: Chủ Nhật, 6: Thứ 7
        if (dayOfWeek === 0 || dayOfWeek === 6) {
            // Kiểm tra xem có phải ngày làm bù được cấu hình toàn viện không
            let isMakeupWorkday = false;
            try {
                const hospitalConfigRule = await prisma.specializedRule.findUnique({
                    where: { slug: 'hospital-attendance-config' }
                });
                if (hospitalConfigRule && hospitalConfigRule.logicConfig) {
                    const makeupList: any[] = (hospitalConfigRule.logicConfig as any).makeupWorkdays || [];
                    if (makeupList.some((m: any) => m.date === date)) {
                        isMakeupWorkday = true;
                    }
                }
            } catch (errConfig) {
                console.error('Lỗi kiểm tra makeupWorkdays trong bulk-daily:', errConfig);
            }

            if (!isMakeupWorkday) {
                return NextResponse.json({ 
                    error: `Ngày ${date} là ngày nghỉ cuối tuần (${dayOfWeek === 0 ? 'Chủ Nhật' : 'Thứ 7'}), không có công đi làm hành chính! Nếu cán bộ có làm việc, vui lòng chấm bên tab Bảng Trực hoặc Chấm Thêm Giờ.` 
                }, { status: 400 });
            }
        }

        const { combinedStaffList, inboundWindows, outboundWindows } = await loadDeptStaffPoolWithAssignments({
            ma_khoa,
            startDateStr: date,
            endDateStr: date,
            isLeader: true,
            user
        });
        const allRelevantWindows = [...inboundWindows, ...outboundWindows];
        const staffList = combinedStaffList.filter(st => {
            if (!st.__isInbound) return true;
            return inboundWindows.some(
                w => w.staffId === st.id && doesAssignmentAffectScope(w.assignmentType, 'ATTENDANCE')
            );
        });

        if (staffList.length === 0) {
            return NextResponse.json({ error: 'Không tìm thấy nhân sự trong khoa phòng' }, { status: 404 });
        }

        const dateParts = date.split('-');
        const dateYear = parseInt(dateParts[0], 10);
        const dateMonth = parseInt(dateParts[1], 10);
        const dateDay = parseInt(dateParts[2], 10);

        const todayStr = new Date().toISOString().split('T')[0];
        let updatedCount = 0;

        for (const st of staffList) {
            const filterInfo = checkStaffAttendanceEligibility(st, dateYear, dateMonth, false);
            // Bỏ qua nếu đã nghỉ trước tháng này hoặc nếu ngày chấm >= ngày chuyển công tác
            if (!filterInfo.shouldInclude) continue;
            if (filterInfo.resignedDay && dateDay >= filterInfo.resignedDay) continue;

            const ownership = resolveStaffDayOwnership({
                staffId: st.id,
                homeDeptCode: st.ma_khoa,
                dateStr: date,
                scope: 'ATTENDANCE',
                windows: allRelevantWindows
            });
            if (ownership.ownerDeptCode !== ma_khoa) {
                continue;
            }

            const existing = await prisma.staffAttendanceRecord.findFirst({
                where: {
                    staffId: st.id,
                    workDate: date,
                    session: 'FULL_DAY'
                }
            });

            if (!existing || (overwrite && existing.ma_khoa === ma_khoa)) {
                await (prisma as any).staffAttendanceRecord.upsert({
                    where: {
                        staffId_workDate_session: {
                            staffId: st.id,
                            workDate: date,
                            session: 'FULL_DAY'
                        }
                    },
                    update: {
                        ma_khoa,
                        assignmentDecisionId: ownership.window?.decisionId || null,
                        code,
                        value: 1.0,
                        updatedBy: user.id
                    },
                    create: {
                        staffId: st.id,
                        ma_khoa,
                        assignmentDecisionId: ownership.window?.decisionId || null,
                        workDate: date,
                        code,
                        session: 'FULL_DAY',
                        value: 1.0,
                        updatedBy: user.id
                    }
                });
                updatedCount++;
            }

            // Tự động BẬT isAvailable cho Kỹ thuật viên & Lãnh đạo nếu là ngày hôm nay và đi làm đủ
            if (date === todayStr && st.user && ['x', '+'].includes(code.toLowerCase())) {
                const explicitLevel = (st.chuc_vu_ref as any)?.level;
                const cvCode = (st.chuc_vu_ref?.code || '').toUpperCase();
                const cvName = (st.chuc_vu_ref?.name || '').toLowerCase();
                const isTeamLeader = Boolean(
                    explicitLevel === 'LEVEL_2_1_TEAM_LEADER' || 
                    explicitLevel === 'LEVEL_2.1' || 
                    cvCode === 'TO_TRUONG' || 
                    cvCode.includes('TO_TRUONG') || 
                    cvName.includes('tổ trưởng')
                );
                const isLeader = !isTeamLeader && Boolean(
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

                let applyForLeaders = false;
                try {
                    const itConfigRule = await prisma.specializedRule.findUnique({
                        where: { slug: 'it-request-fields-config' }
                    });
                    const itConfig: any = itConfigRule?.logicConfig || {};
                    if (itConfig.applyForLeaders !== undefined) {
                        applyForLeaders = Boolean(itConfig.applyForLeaders);
                    }
                } catch {}

                if (!isLeader || applyForLeaders) {
                    await prisma.user.update({
                        where: { id: st.user.id },
                        data: { isAvailable: true }
                    });
                }
            }

            // Tự động đồng bộ sang Lịch Lâm Sàng (StaffAttendance: Bật DVKT)
            try {
                await prisma.staffAttendance.upsert({
                    where: {
                        staffId_workDate: { staffId: st.id, workDate: date }
                    },
                    update: {
                        is_thuc_hien_dvkt: true
                    },
                    create: {
                        staffId: st.id,
                        workDate: date,
                        is_thuc_hien_dvkt: true
                    }
                });
            } catch (eClin) {
                // bỏ qua lỗi nếu có
            }
        }

        return NextResponse.json({
            success: true,
            message: `Đã chấm công nhanh cho ${updatedCount} cán bộ ngày ${date}!`,
            updatedCount
        });
    } catch (error: any) {
        console.error('Error bulk daily attendance:', error);
        return NextResponse.json({ error: error.message || 'Lỗi khi chấm công hàng loạt' }, { status: 500 });
    }
}
