import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUserFromRequest } from '@/actions/auth';
import { checkStaffAttendanceEligibility } from '@/lib/attendanceStaffFilter';
import {
    computeStaffMonthAssignmentMeta,
    loadDeptStaffPoolWithAssignments,
} from '../assignmentHelper';
import dayjs from 'dayjs';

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
            // Tài khoản khoa/phòng: bắt buộc xem khoa của mình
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

        // Tính số ngày trong tháng
        const daysInMonth = new Date(year, month, 0).getDate();
        const daysInfo: any[] = [];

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

        // Danh mục ngày lễ dương lịch cố định tại Việt Nam (mặc định)
        const solarHolidays: Record<string, string> = {
            '01-01': 'Tết Dương Lịch',
            '04-30': 'Chiến Thắng 30/4',
            '05-01': 'Quốc Tế Lao Động 1/5',
            '09-02': 'Quốc Khánh 2/9',
            '09-03': 'Nghỉ Lễ Quốc Khánh'
        };

        for (let d = 1; d <= daysInMonth; d++) {
            const dateObj = new Date(year, month - 1, d);
            const dayOfWeek = dateObj.getDay(); // 0 = Chủ Nhật, 6 = Thứ Bảy
            const monthDayStr = `${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const dateStr = `${year}-${monthDayStr}`;

            const configuredHoliday = configHolidays.find((h: any) => h.date === dateStr);
            const configuredMakeup = configMakeupWorkdays.find((m: any) => m.date === dateStr);
            const isConfiguredHoliday = Boolean(configuredHoliday);
            const isConfiguredMakeup = Boolean(configuredMakeup);

            const holidayName = configuredHoliday?.name || solarHolidays[monthDayStr] || null;
            const isHoliday = isConfiguredHoliday || Boolean(solarHolidays[monthDayStr]);
            // Nếu là ngày làm bù Thứ 7, CN thì không tính là cuối tuần (mở khóa để chấm công)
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

        // Lấy danh sách toàn bộ khoa phòng để map tên khoa
        const allDepartments = await prisma.department.findMany({
            select: { ma_khoa: true, ten_khoa: true },
            orderBy: { ten_khoa: 'asc' }
        });
        const deptNameMap = new Map(allDepartments.map(d => [d.ma_khoa, d.ten_khoa]));

        const startDateStr = `${year}-${String(month).padStart(2, '0')}-01`;
        const endDateStr = `${year}-${String(month).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

        // Lấy danh sách nhân sự biên chế + nhân sự tăng cường (Inbound) hiệu lực trong tháng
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
        const db = prisma as any;

        // Lấy tất cả bản ghi chấm công trong tháng (sau đó tách rõ theo ma_khoa đang xem)
        const allAttendanceRecords = await db.staffAttendanceRecord.findMany({
            where: {
                staffId: { in: staffIds },
                workDate: {
                    gte: startDateStr,
                    lte: endDateStr
                }
            },
            include: {
                dutyRecord: {
                    select: {
                        id: true,
                        ma_khoa: true,
                        dutyDate: true,
                        dutyCode: true,
                        allowanceDays: true
                    }
                }
            }
        });
        const attendanceRecords = allAttendanceRecords.filter((att: any) => att.ma_khoa === ma_khoa);

        // Lấy tất cả bản ghi chấm trực trong tháng (giữ bản toàn viện để khóa ngày trực chéo khoa, còn bản của khoa mới tính vào bảng trực khoa)
        const allDutyRecords = await db.staffDutyRecord.findMany({
            where: {
                staffId: { in: staffIds },
                dutyDate: {
                    gte: startDateStr,
                    lte: endDateStr
                }
            },
            include: {
                compensations: {
                    select: {
                        id: true,
                        ma_khoa: true,
                        workDate: true,
                        session: true,
                        value: true,
                        code: true
                    }
                }
            }
        });
        const dutyRecords = allDutyRecords.filter((d: any) => d.ma_khoa === ma_khoa);

        // Lấy tất cả các ca trực chưa nghỉ bù của cán bộ (bao gồm cả các tháng trước & liên khoa)
        const uncompensatedDutyRecords = await db.staffDutyRecord.findMany({
            where: {
                staffId: { in: staffIds },
                isFullyCompensated: false
            },
            orderBy: {
                dutyDate: 'desc'
            },
            select: {
                id: true,
                staffId: true,
                ma_khoa: true,
                dutyDate: true,
                dutyCode: true,
                dutyType: true,
                allowanceDays: true,
                compensatedDays: true
            }
        });

        // Nhóm các ca trực chưa bù theo từng cán bộ
        const uncompensatedByStaff: Record<string, any[]> = {};
        uncompensatedDutyRecords.forEach((d: any) => {
            const allowance = d.allowanceDays || 1.0;
            const comp = d.compensatedDays || 0.0;
            const remaining = Math.max(0, allowance - comp);
            if (remaining > 0) {
                if (!uncompensatedByStaff[d.staffId]) {
                    uncompensatedByStaff[d.staffId] = [];
                }
                const parts = d.dutyDate.split('-');
                const shortDate = `${parts[2]}/${parts[1]}`;
                const dutyDeptName = deptNameMap.get(d.ma_khoa) || d.ma_khoa;
                const deptSuffix = d.ma_khoa !== ma_khoa ? ` · ${dutyDeptName}` : '';
                uncompensatedByStaff[d.staffId].push({
                    id: d.id,
                    dutyDate: d.dutyDate,
                    dutyCode: d.dutyCode,
                    dutyType: d.dutyType,
                    dutyDeptCode: d.ma_khoa,
                    dutyDeptName,
                    allowanceDays: allowance,
                    compensatedDays: comp,
                    remainingDays: remaining,
                    shortDate,
                    label: `${shortDate} (${d.dutyCode}: ${remaining}d${deptSuffix})`
                });
            }
        });

        // Lấy dữ liệu Chấm Thêm Giờ (Overtime) thuộc khoa đang xem
        const allOvertimeRecords = await db.staffOvertimeRecord.findMany({
            where: {
                staffId: { in: staffIds },
                workDate: {
                    gte: startDateStr,
                    lte: endDateStr
                }
            }
        });
        const overtimeRecords = allOvertimeRecords.filter((ot: any) => ot.ma_khoa === ma_khoa);

        // Lấy bản ghi Độc hại của khoa để biết nhân sự Inbound đã có phát sinh dữ liệu Độc hại hay chưa
        const hazardRecordsInDept = await db.staffHazardRecord.findMany({
            where: {
                staffId: { in: staffIds },
                ma_khoa,
                workDate: {
                    gte: startDateStr,
                    lte: endDateStr
                }
            },
            select: { staffId: true }
        });
        const hazardStaffSet = new Set<string>(hazardRecordsInDept.map((h: any) => h.staffId));

        // Lấy trạng thái khóa sổ tháng
        const monthlyLocks = await db.staffMonthlyLock.findMany({
            where: {
                ma_khoa,
                monthYear
            }
        });

        // Lấy ghi chú chấm công tháng thuộc khoa đang xem
        const monthlyNotes = await db.staffMonthlyAttendanceNote.findMany({
            where: {
                staffId: { in: staffIds },
                ma_khoa,
                monthYear
            }
        });
        const noteByStaff: Record<string, string> = {};
        monthlyNotes.forEach((mn: any) => {
            noteByStaff[mn.staffId] = mn.note;
        });

        // Nhóm tất cả ca trực theo staffId (bao gồm cả khoa khác) để kiểm tra khóa ngày trực chéo khoa
        const allDutyRecordsByStaff: Record<string, any[]> = {};
        allDutyRecords.forEach((d: any) => {
            if (!allDutyRecordsByStaff[d.staffId]) allDutyRecordsByStaff[d.staffId] = [];
            allDutyRecordsByStaff[d.staffId].push(d);
        });

        // Đánh dấu thêm các ngày có chấm công Lễ (L/Te) hoặc trực Lễ (L/Te)
        attendanceRecords.forEach((att: any) => {
            const code = (att.code || '').trim().toUpperCase();
            if (code === 'L' || code === 'TE') {
                const dayNum = parseInt(att.workDate.split('-')[2], 10);
                const d = daysInfo.find(di => di.day === dayNum);
                if (d) {
                    d.isHoliday = true;
                    if (!d.holidayName) d.holidayName = code === 'TE' ? 'Tết' : 'Ngày Lễ';
                }
            }
        });
        dutyRecords.forEach((dr: any) => {
            const code = (dr.dutyCode || '').trim().toUpperCase();
            if (code === 'L' || code === 'TE') {
                const dayNum = parseInt(dr.dutyDate.split('-')[2], 10);
                const d = daysInfo.find(di => di.day === dayNum);
                if (d) {
                    d.isHoliday = true;
                    if (!d.holidayName) d.holidayName = code === 'TE' ? 'Trực Tết' : 'Trực Lễ';
                }
            }
        });

        const lockMap: Record<string, any> = {};
        monthlyLocks.forEach((l: any) => {
            lockMap[l.sheetType] = l;
        });

        // Tổ chức dữ liệu theo từng cán bộ
        const attendanceByStaffAndDay: Record<string, Record<number, any>> = {};
        const dutyByStaffAndDay: Record<string, Record<number, any>> = {};
        const overtimeByStaffAndDay: Record<string, Record<number, any>> = {};

        const dayInfoMap = new Map(daysInfo.map(di => [di.day, di]));
        const spuriousDayOffAttIds: string[] = [];

        attendanceRecords.forEach((att: any) => {
            const dayNum = parseInt(att.workDate.split('-')[2], 10);
            const dInfo = dayInfoMap.get(dayNum);
            const isDayOff = Boolean((dInfo?.isWeekend && !dInfo?.isMakeupWorkday) || dInfo?.isHoliday);
            const codeUpper = (att.code || '').trim().toUpperCase();

            // QUY TẮC PHƯƠNG ÁN 1: Ngày nghỉ (Thứ 7, CN không làm bù hoặc Ngày Lễ) KHÔNG tính công hành chính ('+', 'x')
            // Nếu có bản ghi '+' hoặc 'x' trên ngày nghỉ mà không phải nghỉ bù/chế độ liên kết ca trực -> loại trừ & dọn dẹp
            if (isDayOff && ['+', 'X', '+/2', 'X/2'].includes(codeUpper) && !att.dutyRecordId) {
                if (att.id) spuriousDayOffAttIds.push(att.id);
                return;
            }

            if (!attendanceByStaffAndDay[att.staffId]) {
                attendanceByStaffAndDay[att.staffId] = {};
            }
            attendanceByStaffAndDay[att.staffId][dayNum] = att;
        });

        // Dọn dẹp ngầm các bản ghi '+' trên ngày nghỉ trong DB
        if (spuriousDayOffAttIds.length > 0) {
            prisma.staffAttendanceRecord.deleteMany({
                where: { id: { in: spuriousDayOffAttIds } }
            }).catch(err => console.error('Lỗi dọn dẹp bản ghi công ngày nghỉ cũ:', err));
        }

        dutyRecords.forEach((d: any) => {
            const dayNum = parseInt(d.dutyDate.split('-')[2], 10);
            if (!dutyByStaffAndDay[d.staffId]) {
                dutyByStaffAndDay[d.staffId] = {};
            }
            dutyByStaffAndDay[d.staffId][dayNum] = d;
        });

        overtimeRecords.forEach((ot: any) => {
            const dayNum = parseInt(ot.workDate.split('-')[2], 10);
            if (!overtimeByStaffAndDay[ot.staffId]) {
                overtimeByStaffAndDay[ot.staffId] = {};
            }
            overtimeByStaffAndDay[ot.staffId][dayNum] = ot;
        });

        // Lọc nhân sự theo quy tắc: Không hiển thị người đã nghỉ việc / chuyển công tác trước tháng này
        const eligibleStaffList = staffList.filter(st => {
            if (st.__isInbound) return true;
            const hasAtt = Boolean(attendanceByStaffAndDay[st.id] && Object.keys(attendanceByStaffAndDay[st.id]).length > 0);
            const hasDuty = Boolean(dutyByStaffAndDay[st.id] && Object.keys(dutyByStaffAndDay[st.id]).length > 0);
            const hasRecord = hasAtt || hasDuty;
            const filterInfo = checkStaffAttendanceEligibility(st, year, month, hasRecord);
            return filterInfo.shouldInclude;
        });

        // Tổng kết từng nhân viên
        const staffData = eligibleStaffList.map((st, index) => {
            const attMap = attendanceByStaffAndDay[st.id] || {};
            const dMap = dutyByStaffAndDay[st.id] || {};
            const otMap = overtimeByStaffAndDay[st.id] || {};
            const filterInfo = checkStaffAttendanceEligibility(st, year, month, true);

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
                allDutyRecordsForStaff: allDutyRecordsByStaff[st.id] || [],
                hasAnyAttInDept: Object.keys(attMap).length > 0,
                hasAnyDutyInDept: Object.keys(dMap).length > 0,
                hasAnyOtInDept: Object.keys(otMap).length > 0,
                hasAnyHazardInDept: hazardStaffSet.has(st.id),
                deptNameMap
            });

            // Tính công:
            // - Lương thời gian: x (1.0), Nb (1.0 hoặc 0.5), Nb/x (1.0), x/Nb (1.0), P (1.0), L (1.0), H (1.0)
            // - Không lương: KL (1.0)
            // - BHXH: Ô (ốm), TS (thai sản)
            let luongThoiGian = 0;
            let nghiKhongLuong = 0;
            let huongBHXH = 0;

            for (let d = 1; d <= daysInMonth; d++) {
                const att = attMap[d];
                if (att) {
                    const c = (att.code || '').trim().toUpperCase();
                    const sec = (att.secondaryCode || '').trim().toUpperCase();

                    const dInfo = dayInfoMap.get(d);
                    const isDayOff = Boolean((dInfo?.isWeekend && !dInfo?.isMakeupWorkday) || dInfo?.isHoliday);
                    if (isDayOff && ['X', '+', 'X/2', '+/2'].includes(c) && !att.dutyRecordId) {
                        continue;
                    }

                    if (['X', '+', 'P', 'L', 'H'].includes(c)) {
                        luongThoiGian += (att.value ?? 1.0);
                    } else if (c === 'X/2' || c === '+/2') {
                        luongThoiGian += (att.value ?? 0.5);
                    } else if (c === 'P/2') {
                        // Nghỉ phép 1/2 ngày: 0.5 công đi làm + 0.5 công nghỉ phép = 1.0 công thời gian
                        luongThoiGian += 1.0;
                    } else if (c === 'NB') {
                        // Nghỉ bù cả ngày hưởng nguyên lương thời gian
                        luongThoiGian += (att.value ?? 1.0);
                        if (sec === 'X' || sec === '+') {
                            luongThoiGian += 0.5; // Đã bao gồm cả buổi làm việc
                        }
                    } else if (c === 'NB/2') {
                        // Nghỉ bù 1/2 ngày: 0.5 công đi làm + 0.5 công nghỉ bù = 1.0 công thời gian
                        luongThoiGian += 1.0;
                    } else if (c === 'KL') {
                        nghiKhongLuong += (att.value ?? 1.0);
                    } else if (['Ô', 'O', 'TS'].includes(c)) {
                        huongBHXH += (att.value ?? 1.0);
                    }
                }
            }

            // Tính trực:
            // - Ngày thường: T
            // - T7, CN: C
            // - Lễ tết: L, Te
            // - Trực kèm: TK
            // - Thường trú: TT
            let dutyNgayThuong = 0;
            let dutyT7CN = 0;
            let dutyLeTet = 0;
            let dutyTrucKem = 0;
            let dutyThuongTru = 0;
            let totalAllowanceDays = 0;
            let totalCompensatedDays = 0;

            for (let d = 1; d <= daysInMonth; d++) {
                const duty = dMap[d];
                if (duty) {
                    const code = (duty.dutyCode || '').trim().toUpperCase();
                    if (code === 'T') dutyNgayThuong += 1;
                    else if (code === 'C') dutyT7CN += 1;
                    else if (code === 'L' || code === 'TE') dutyLeTet += 1;
                    else if (code === 'TK') dutyTrucKem += 1;
                    else if (code === 'TT') dutyThuongTru += 1;

                    totalAllowanceDays += (duty.allowanceDays ?? 1.0);
                    totalCompensatedDays += (duty.compensatedDays ?? 0.0);
                }
            }

            const totalDuty = dutyNgayThuong + dutyT7CN + dutyLeTet + dutyTrucKem + dutyThuongTru;
            
            // Tính số ngày nghỉ bù còn dư thực tế từ tất cả các ca trực chưa bù hết
            const staffUncompDuties = uncompensatedByStaff[st.id] || [];
            const trueRemainingCompensatoryDays = staffUncompDuties.reduce((acc, item) => acc + item.remainingDays, 0);
            const dutyDatesText = staffUncompDuties.map(d => d.label).join(', ');

            // Thu thập chi tiết các ngày đã chấm nghỉ bù trong tháng của cán bộ
            const actualCompensatedRecords: Array<{
                date: string;
                day: number;
                session: string;
                code: string;
                value: number;
                dutyRecordId?: string | null;
                dutyDate?: string | null;
                dutyCode?: string | null;
                shortDutyDate?: string | null;
            }> = [];

            for (let d = 1; d <= daysInMonth; d++) {
                const att = attMap[d];
                if (att) {
                    const c = (att.code || '').trim().toUpperCase();
                    if (c === 'NB' || c === 'NB/2' || c === 'NB/X' || c === 'X/NB') {
                        const val = att.value ?? (c === 'NB/2' || att.session === 'MORNING' || att.session === 'AFTERNOON' ? 0.5 : 1.0);
                        const parts = att.dutyRecord?.dutyDate ? att.dutyRecord.dutyDate.split('-') : null;
                        const shortDutyDate = parts && parts.length === 3 ? `${parts[2]}/${parts[1]}` : null;
                        actualCompensatedRecords.push({
                            date: att.workDate,
                            day: d,
                            session: att.session || 'FULL_DAY',
                            code: att.code,
                            value: val,
                            dutyRecordId: att.dutyRecordId || null,
                            dutyDate: att.dutyRecord?.dutyDate || null,
                            dutyCode: att.dutyRecord?.dutyCode || null,
                            shortDutyDate
                        });
                    }
                }
            }
            const actualCompensatedDays = actualCompensatedRecords.reduce((acc, r) => acc + r.value, 0);

            // Tính làm thêm giờ (Overtime):
            let totalDayHours = 0;
            let totalNightHours = 0;
            for (let d = 1; d <= daysInMonth; d++) {
                const ot = otMap[d];
                if (ot) {
                    totalDayHours += (ot.dayHours || 0);
                    totalNightHours += (ot.nightHours || 0);
                }
            }
            const totalOvertimeHours = totalDayHours + totalNightHours;

            const manualNote = noteByStaff[st.id] || '';
            const combinedMonthlyNote = manualNote || assignMeta.autoAssignmentNote || '';

            return {
                stt: index + 1,
                staffId: st.id,
                ma_nv: st.ma_nv,
                ho_ten: st.ho_ten,
                so_dien_thoai: st.so_dien_thoai,
                chuc_vu: st.chuc_vu_ref?.name || '',
                chuc_danh: st.chuc_danh_ref?.name || '',
                bac_luong: st.bac_luong_ref?.name || '',
                he_so_luong: st.he_so_luong_ref?.name || '',
                userId: st.user?.id || null,
                username: st.user?.username || null,
                isAvailable: st.user?.isAvailable ?? false,
                trang_thai_lam_viec: st.trang_thai_ref?.name || 'Đang làm việc',
                trang_thai_code: st.trang_thai_ref?.code || 'DANG_LAM_VIEC',
                ngay_nghi_viec: (st as any).ngay_nghi_viec ? dayjs((st as any).ngay_nghi_viec).format('YYYY-MM-DD') : null,
                isResignedInMonth: filterInfo.isResignedInMonth,
                resignedDay: filterInfo.resignedDay,
                resignedStatus: filterInfo.resignedStatusName,
                isTransferredIn,
                homeDeptCode,
                homeDeptName,
                inboundWindows: assignMeta.inboundForStaff,
                outboundWindows: assignMeta.outboundForStaff,
                showOnTabs: assignMeta.showOnTabs,
                dayLocks: assignMeta.dayLocks,
                autoAssignmentNote: assignMeta.autoAssignmentNote,
                attendanceMap: attMap,
                dutyMap: dMap,
                overtimeMap: otMap,
                monthlyNote: combinedMonthlyNote,
                manualMonthlyNote: manualNote,
                attendanceSummary: {
                    luongThoiGian,
                    nghiKhongLuong,
                    huongBHXH,
                    tongCong: luongThoiGian + nghiKhongLuong + huongBHXH
                },
                dutySummary: {
                    ngayThuong: dutyNgayThuong,
                    t7cn: dutyT7CN,
                    leTet: dutyLeTet,
                    trucKem: dutyTrucKem,
                    thuongTru: dutyThuongTru,
                    tongSo: totalDuty,
                    totalAllowanceDays,
                    totalCompensatedDays,
                    actualCompensatedDays,
                    actualCompensatedRecords,
                    remainingCompensatoryDays: trueRemainingCompensatoryDays,
                    uncompensatedDuties: staffUncompDuties,
                    dutyDatesText
                },
                overtimeSummary: {
                    totalDayHours,
                    totalNightHours,
                    totalOvertimeHours
                }
            };
        });

        // Dòng CỘNG toàn phòng
        const totalDeptAttendance = {
            luongThoiGian: staffData.reduce((acc, cur) => acc + cur.attendanceSummary.luongThoiGian, 0),
            nghiKhongLuong: staffData.reduce((acc, cur) => acc + cur.attendanceSummary.nghiKhongLuong, 0),
            huongBHXH: staffData.reduce((acc, cur) => acc + cur.attendanceSummary.huongBHXH, 0),
        };

        const totalDeptDuty = {
            ngayThuong: staffData.reduce((acc, cur) => acc + cur.dutySummary.ngayThuong, 0),
            t7cn: staffData.reduce((acc, cur) => acc + cur.dutySummary.t7cn, 0),
            leTet: staffData.reduce((acc, cur) => acc + cur.dutySummary.leTet, 0),
            trucKem: staffData.reduce((acc, cur) => acc + cur.dutySummary.trucKem, 0),
            thuongTru: staffData.reduce((acc, cur) => acc + cur.dutySummary.thuongTru, 0),
            tongSo: staffData.reduce((acc, cur) => acc + cur.dutySummary.tongSo, 0),
        };

        const totalDeptOvertime = {
            totalDayHours: staffData.reduce((acc, cur) => acc + (cur.overtimeSummary?.totalDayHours || 0), 0),
            totalNightHours: staffData.reduce((acc, cur) => acc + (cur.overtimeSummary?.totalNightHours || 0), 0),
            totalOvertimeHours: staffData.reduce((acc, cur) => acc + (cur.overtimeSummary?.totalOvertimeHours || 0), 0),
        };

        // Gom nhóm các QĐ có nhân sự khoa mình đang đi tăng cường (Outbound) để hiển thị banner nhắc nhở
        const outboundMap = new Map<string, any>();
        for (const w of outboundWindows) {
            if (!outboundMap.has(w.decisionId)) {
                outboundMap.set(w.decisionId, {
                    decisionId: w.decisionId,
                    decisionNumber: w.decisionNumber,
                    title: w.title,
                    assignmentType: w.assignmentType,
                    targetDeptCode: w.targetDeptCode,
                    targetDeptName: w.targetDeptName,
                    startDate: w.startDate,
                    endDate: w.endDate,
                    unacknowledgedCount: w.homeDeptAckAt ? 0 : 1,
                    staffNames: [w.staffName]
                });
            } else {
                const entry = outboundMap.get(w.decisionId);
                if (!w.homeDeptAckAt) entry.unacknowledgedCount += 1;
                entry.staffNames.push(w.staffName);
            }
        }
        const outboundDecisions = Array.from(outboundMap.values());
        const pendingOutboundAckCount = outboundDecisions.reduce((acc, d) => acc + (d.unacknowledgedCount > 0 ? 1 : 0), 0);

        // Lấy tên khoa phòng hiện tại
        const department = await prisma.department.findUnique({
            where: { ma_khoa },
            select: { ten_khoa: true, ma_khoa: true }
        });

        return NextResponse.json({
            monthYear,
            year,
            month,
            ma_khoa,
            ten_khoa: department?.ten_khoa || ma_khoa,
            departments: (isSuperAdmin || isTCCB || isDirector) 
                ? allDepartments 
                : allDepartments.filter(d => d.ma_khoa === ma_khoa),
            daysInMonth,
            daysInfo,
            staffData,
            outboundDecisions,
            pendingOutboundAckCount,
            inboundCount: staffData.filter(s => s.isTransferredIn).length,
            totalDeptAttendance,
            totalDeptDuty,
            totalDeptOvertime,
            lockMap,
            isLeader,
            canEdit: isLeader && (isSuperAdmin || isTCCB || user.ma_khoa === ma_khoa)
        });
    } catch (error: any) {
        console.error('Error in attendance matrix:', error);
        return NextResponse.json({ error: error.message || 'Lỗi máy chủ khi lấy bảng chấm công' }, { status: 500 });
    }
}
