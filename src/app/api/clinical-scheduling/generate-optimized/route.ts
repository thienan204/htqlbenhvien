import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';
import dayjs from 'dayjs';
import { isSystemConfigEnabled } from '@/lib/systemConfig';
import {
    PriorityRuleItem,
    normalizePriorityConfig,
} from '@/app/clinical-scheduling/_lib/priorityConfig';
import {
    preloadSavedSchedulesToTrackers,
    findExcludedTier1StaffWithMatchingCCHN,
    formatTier1Hint,
    detectPreSchedulingConflicts,
    diagnoseSchedulingFailure,
    isPriorityEnabled,
    formatPriorityBadge,
} from '../_lib/priorityDiagnostics';

const prisma = new PrismaClient();

// Helper to parse time string HH:mm to minutes
function parseTime(timeStr: string) {
    if (!timeStr) return 0;
    const [h, m] = timeStr.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
}

// Helper to convert minutes from midnight to HH:mm string
function formatTime(minutes: number) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

// Helper to check if a time slot is free in a tracker array
function isSlotFree(tracker: { start: number, end: number }[], startSlot: number, duration: number) {
    const endSlot = startSlot + duration;
    for (const busy of tracker) {
        // If there's an overlap
        if (startSlot < busy.end && endSlot > busy.start) {
            return false;
        }
    }
    return true;
}

// Helper to normalize date to YYYY-MM-DD
function extractDateString(val: any): string {
    if (!val) return '';
    if (val instanceof Date) {
        const y = val.getFullYear();
        const m = String(val.getMonth() + 1).padStart(2, '0');
        const d = String(val.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    if (typeof val === 'number') {
        const d = new Date((val - 25569) * 86400 * 1000);
        const y = d.getUTCFullYear();
        const m = String(d.getUTCMonth() + 1).padStart(2, '0');
        const day = String(d.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }
    const str = String(val).trim();
    if (!str) return '';
    const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmyMatch) {
        const day = dmyMatch[1].padStart(2, '0');
        const month = dmyMatch[2].padStart(2, '0');
        const year = dmyMatch[3];
        return `${year}-${month}-${day}`;
    }
    const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (ymdMatch) {
        const year = ymdMatch[1];
        const month = ymdMatch[2].padStart(2, '0');
        const day = ymdMatch[3].padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
    return '';
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { 
            date, 
            maKhoa, 
            services, 
            patientShifts: rawPatientShifts = {}, 
            serviceShifts: rawServiceShifts = {},
            morningServices: rawMorningServices = [],
            afternoonServices: rawAfternoonServices = [],
            serviceStaffMappings: rawServiceStaffMappings = {}, 
            serviceMappingMode = 'FLEXIBLE',
            isStrictServiceStaffMapping,
            staffShifts: rawStaffShifts = {}, 
            staffShiftMode = 'STRICT',
            morningStaffs: rawMorningStaffs = [], 
            afternoonStaffs: rawAfternoonStaffs = [], 
            doctorTimeRanges: rawDoctorTimeRanges = [],
            savedSchedules = [], 
            patientTimeConstraints: rawPatientTimeConstraints = [], 
            heuristic = 'LPT',
            enableAdvancedPriority = false,
            priorityConfig: rawPriorityConfig = null,
        } = body;

        // Xác định cấu hình thứ tự ưu tiên Tầng 2 (chỉ dùng khi enableAdvancedPriority = true)
        let priorityRules: PriorityRuleItem[] = normalizePriorityConfig(rawPriorityConfig);
        if (enableAdvancedPriority && (!Array.isArray(rawPriorityConfig) || rawPriorityConfig.length === 0)) {
            const deptPrioRecord = await prisma.systemConfig.findUnique({
                where: { key: 'clinical_scheduling_dept_priorities' }
            });
            if (deptPrioRecord?.value) {
                try {
                    const parsed = JSON.parse(deptPrioRecord.value);
                    if (parsed && Array.isArray(parsed[maKhoa])) {
                        priorityRules = normalizePriorityConfig(parsed[maKhoa]);
                    }
                } catch {}
            }
        }

        // Khi enableAdvancedPriority = true, bỏ qua các ưu tiên bị tắt (enabled === false)
        const patientShifts = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'PATIENT_SHIFT')) ? rawPatientShifts : {};
        const serviceShifts = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'SERVICE_SHIFT')) ? rawServiceShifts : {};
        const morningServices = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'SERVICE_SHIFT')) ? rawMorningServices : [];
        const afternoonServices = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'SERVICE_SHIFT')) ? rawAfternoonServices : [];
        const serviceStaffMappings = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'SERVICE_STAFF_MAPPING')) ? rawServiceStaffMappings : {};
        const staffShifts = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'STAFF_SHIFT')) ? rawStaffShifts : {};
        const morningStaffs = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'STAFF_SHIFT')) ? rawMorningStaffs : [];
        const afternoonStaffs = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'STAFF_SHIFT')) ? rawAfternoonStaffs : [];
        const doctorTimeRanges = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'DOCTOR_TIME_RANGE')) ? rawDoctorTimeRanges : [];
        const patientTimeConstraints = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'PATIENT_TIME_CONSTRAINT')) ? rawPatientTimeConstraints : [];

        // Xác định chế độ gán dịch vụ: STRICT (Cố định cứng) vs FLEXIBLE (Linh hoạt, san sẻ ca khi hết giờ)
        const isStrict = (!enableAdvancedPriority || isPriorityEnabled(priorityRules, 'SERVICE_STAFF_MAPPING'))
            ? (serviceMappingMode === 'STRICT' || isStrictServiceStaffMapping === true)
            : false;

        // Xử lý bản đồ nhân sự được gán cứng vào các dịch vụ cụ thể
        const allAssignedStaffIds = new Set<string>();
        if (serviceStaffMappings && typeof serviceStaffMappings === 'object') {
            Object.values(serviceStaffMappings).forEach((staffIds: any) => {
                const list = Array.isArray(staffIds) ? staffIds : (staffIds ? [staffIds] : []);
                list.forEach((sid: string) => {
                    if (sid) allAssignedStaffIds.add(sid);
                });
            });
        }

        // Xử lý khung giờ làm việc theo giờ của Bác sĩ / Nhân viên (doctorTimeRanges)
        const staffTimeWindowMap: Record<string, { startMinutes: number; endMinutes: number }[]> = {};
        if (Array.isArray(doctorTimeRanges)) {
            doctorTimeRanges.forEach((r: any) => {
                if (r.staffId && r.startTime && r.endTime) {
                    const startM = parseTime(r.startTime);
                    const endM = parseTime(r.endTime);
                    if (endM > startM) {
                        if (!staffTimeWindowMap[r.staffId]) {
                            staffTimeWindowMap[r.staffId] = [];
                        }
                        staffTimeWindowMap[r.staffId].push({ startMinutes: startM, endMinutes: endM });
                    }
                }
            });
            // Sắp xếp các khung giờ tăng dần cho từng nhân viên
            Object.keys(staffTimeWindowMap).forEach(sid => {
                staffTimeWindowMap[sid].sort((a, b) => a.startMinutes - b.startMinutes);
            });
        }

        const resolvedServiceShifts: Record<string, string> = { ...serviceShifts };
        if (Array.isArray(morningServices)) {
            morningServices.forEach((s: string) => { resolvedServiceShifts[s] = 'MORNING'; });
        }
        if (Array.isArray(afternoonServices)) {
            afternoonServices.forEach((s: string) => { resolvedServiceShifts[s] = 'AFTERNOON'; });
        }
        // services = [{ ma_ba, ten_bn, ma_dich_vu, ten_dich_vu, ... }, ...]

        if (!date || !maKhoa || !Array.isArray(services) || services.length === 0) {
            return NextResponse.json({ success: false, message: 'Dữ liệu đầu vào không hợp lệ' }, { status: 400 });
        }

        // 1. Lấy cấu hình khoảng cách nghỉ (buffer time)
        const config = await prisma.systemConfig.findUnique({ where: { key: 'clinical_scheduling_buffer_time' } });
        const bufferTime = config ? parseInt(config.value, 10) : 0;

        // 1b. Lấy cấu hình giờ làm việc theo Khoa
        const deptHoursConfig = await prisma.systemConfig.findUnique({ where: { key: 'clinical_scheduling_dept_hours' } });
        let deptHours: { morningStart: string; morningEnd: string; afternoonStart: string; afternoonEnd: string; bufferTime?: number | string } = { morningStart: '07:30', morningEnd: '11:30', afternoonStart: '13:30', afternoonEnd: '17:30' }; // Default
        if (deptHoursConfig && deptHoursConfig.value) {
            const allHours = JSON.parse(deptHoursConfig.value);
            if (allHours[maKhoa]) {
                deptHours = { ...deptHours, ...allHours[maKhoa] };
            }
        }
        const mStart = parseTime(deptHours.morningStart);
        const mEnd = parseTime(deptHours.morningEnd);
        const aStart = parseTime(deptHours.afternoonStart);
        const aEnd = parseTime(deptHours.afternoonEnd);
        const deptBufferTime = deptHours.bufferTime !== undefined ? Number(deptHours.bufferTime) : bufferTime;

        // 2. Lấy thông tin các dịch vụ từ Catalog
        const uniqueServiceCodes = [...new Set(services.map(s => String(s.ma_dich_vu)))];
        const catalogItems = await prisma.mau05Catalog.findMany({
            where: { MA_DICH_VU: { in: uniqueServiceCodes } }
        });

        // Lấy thông tin Phạm vi hành nghề yêu cầu của các dịch vụ
        const scopeMappings = await prisma.scopeServiceMapping.findMany({
            where: { ma_dich_vu: { in: uniqueServiceCodes } }
        });
        const serviceScopes: Record<string, string[]> = {};
        scopeMappings.forEach(mapping => {
            if (!serviceScopes[mapping.ma_dich_vu]) serviceScopes[mapping.ma_dich_vu] = [];
            serviceScopes[mapping.ma_dich_vu].push(mapping.ma_pham_vi);
        });

        const catalogMap: Record<string, any> = {};
        catalogItems.forEach(item => {
            // @ts-ignore: buffer_time có thể chưa được định nghĩa trong type sinh ra
            const itemBufferTime = item.buffer_time;
            // @ts-ignore
            const itemIsConcurrent = item.is_concurrent;
            // @ts-ignore
            const itemReqMachine = item.yeu_cau_may_moc;
            
            if (item.MA_DICH_VU) {
                catalogMap[item.MA_DICH_VU] = {
                    time: item.thoigian_thuc_hien || 10, // Default 10 mins if not set
                    qualification: item.yeu_cau_trinh_do, // Tên hoặc mã chức danh/trình độ
                    bufferTime: itemBufferTime !== null && itemBufferTime !== undefined ? itemBufferTime : deptBufferTime,
                    isConcurrent: itemIsConcurrent || false,
                    reqMachineCode: itemReqMachine || null
                };
            }
        });

        // 2b. Lấy danh sách máy móc khả dụng của Khoa trong ngày
        const targetDate = new Date(date);
        const targetStartOfDay = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 0, 0, 0);
        const targetEndOfDay = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 23, 59, 59, 999);
        
        // Bỏ qua lỗi schema chưa sync
        // @ts-ignore
        const locationHistories = await prisma.machineLocationHistory.findMany({
            where: {
                ma_khoa: maKhoa,
                AND: [
                    { OR: [{ tu_ngay: null }, { tu_ngay: { lte: targetEndOfDay } }] },
                    { OR: [{ den_ngay: null }, { den_ngay: { gte: targetStartOfDay } }] }
                ]
            }
        });
        const activeMachineCodesInDept = locationHistories.map((h: any) => h.ma_may);

        // Lấy chi tiết các máy đó từ Mau06Catalog
        // @ts-ignore
        const availableMachines = await prisma.mau06Catalog.findMany({
            where: {
                MA_MAY: { in: activeMachineCodesInDept },
                isActive: { not: false }
            }
        });

        // 3. Lấy danh sách nhân viên của khoa và trạng thái điểm danh
        const rawStaff = await prisma.staff.findMany({
            where: { ma_khoa: maKhoa },
            include: {
                chuc_danh_ref: true,
                trinh_do_ref: true,
                attendances: {
                    where: { workDate: date },
                    include: { status_ref: true }
                },
                attendanceRecords: {
                    where: { workDate: date }
                },
                dutyRecords: {
                    where: { dutyDate: date }
                },
                certificates: {
                    where: { isActive: true },
                    include: { scopes: true }
                }
            }
        });

        // Kiểm tra cấu hình Bắt buộc chấm công từ SystemConfig
        const requireAttendance = await isSystemConfigEnabled('CLINICAL_SCHEDULING_REQUIRE_ATTENDANCE', false);

        // Khi BẬT cấu hình, ngày đó bắt buộc phải có dữ liệu điểm danh thực tế trong StaffAttendance của khoa
        const hasAttendanceDataInDept = rawStaff.some(s => 
            s.attendances && s.attendances.length > 0
        );

        if (requireAttendance && !hasAttendanceDataInDept) {
            return NextResponse.json({ 
                success: false, 
                requireAttendanceError: true,
                message: `Quy định Bệnh viện yêu cầu Khoa phải hoàn thành chấm công/điểm danh ngày ${dayjs(date).format('DD/MM/YYYY')} trước khi chia lịch PTTT. Vui lòng điểm danh tại tab "Người thực hiện" trước!` 
            }, { status: 400 });
        }

        // Lọc ra nhân viên đi làm và đủ điều kiện thực hiện DVKT
        const availableStaff = rawStaff.filter(staff => {
            // 1. KIỂM TRA CHỨNG CHỈ HÀNH NGHỀ & CHỨC DANH:
            // Bắt buộc phải có CCHN còn hoạt động và không phải là Hộ lý
            const trinhDoName = (staff.trinh_do_ref?.name || '').toLowerCase();
            const chucDanhName = (staff.chuc_danh_ref?.name || '').toLowerCase();
            const isHoLy = trinhDoName.includes('hộ lý') || chucDanhName.includes('hộ lý');
            if (isHoLy) return false;

            const hasActiveCert = staff.certificates && staff.certificates.length > 0;
            if (!hasActiveCert) return false;

            // 2. KIỂM TRA ĐIỀU KIỆN ĐI LÀM TRONG NGÀY
            const todayAttendance = staff.attendances?.[0];
            const attRec = staff.attendanceRecords?.[0];
            const dutyRec = staff.dutyRecords?.[0];

            if (todayAttendance) {
                const statusName = (todayAttendance.status_ref?.name || '').toLowerCase();
                const statusCode = (todayAttendance.status_ref?.code || '').toUpperCase();
                if (statusName.includes('nghỉ') || statusName.includes('học') || statusCode.includes('NGHI_') || statusCode === 'DI_HOC') {
                    if (!['NGHI_BU_NUA_NGAY', 'NGHI_PHEP_NUA_NGAY'].includes(statusCode)) {
                        return false;
                    }
                }
                if (todayAttendance.is_thuc_hien_dvkt === false) return false;
                return true;
            }

            // Nếu ngày hôm nay chưa có bản ghi điểm danh và cấu hình requireAttendance đang BẬT:
            if (requireAttendance) {
                return false;
            }

            // Fallback khi TẮT cấu hình: Kiểm tra bảng trực hoặc bảng chấm công thường
            if (dutyRec?.dutyCode) {
                return true;
            }

            if (attRec?.code) {
                const c = attRec.code.trim().toUpperCase();
                if (['X', '+', 'NB/2', 'P/2'].includes(c)) {
                    return true;
                }
                if (['P', 'Ô', 'O', 'TS', 'H', 'NB', 'KL', 'L'].includes(c)) {
                    return false;
                }
            }

            // Mặc định nhân sự có CCHN đi làm bình thường khi tắt cấu hình
            return true;
        });

        if (availableStaff.length === 0) {
            return NextResponse.json({ success: false, message: 'Không có nhân viên nào có CCHN đang làm việc tại Khoa này trong ngày đã chọn.' }, { status: 400 });
        }

        // 4. Khởi tạo thuật toán xếp lịch
        const staffTracker: Record<string, { start: number, end: number }[]> = {};
        const patientTracker: Record<string, { start: number, end: number }[]> = {};
        const machineTracker: Record<string, { start: number, end: number }[]> = {};
        const machineUsageCount: Record<string, number> = {};

        availableStaff.forEach(s => {
            staffTracker[s.id] = [];
        });
        availableMachines.forEach((m: any) => {
            machineTracker[m.MA_MAY] = [];
            machineUsageCount[m.MA_MAY] = 0;
        });

        const scheduledResults: any[] = [];
        const failedResults: any[] = [];
        const patientAssignedStaff: Record<string, Set<string>> = {};
        const availableStaffIds = new Set(availableStaff.map(s => s.id));

        // Bản đồ giới hạn thời gian riêng của từng bệnh nhân (hẹn giờ ra viện, chuyển khoa...)
        const patientConstraintMap: Record<string, { startMinutes: number; endMinutes: number; note: string }> = {};
        if (Array.isArray(patientTimeConstraints)) {
            patientTimeConstraints.forEach((c: any) => {
                if (c.ma_ba && c.endTime) {
                    patientConstraintMap[String(c.ma_ba)] = {
                        startMinutes: c.startTime ? parseTime(c.startTime) : mStart,
                        endMinutes: parseTime(c.endTime),
                        note: c.note || ''
                    };
                }
            });
        }

        // --- PRE-LOAD TRACKERS WITH ALL SAVED SCHEDULES ---
        if (enableAdvancedPriority) {
            preloadSavedSchedulesToTrackers({
                savedSchedules,
                availableStaff,
                parseTimeFn: parseTime,
                staffTracker,
                patientTracker,
                machineTracker,
                machineUsageCount,
                patientAssignedStaff,
            });
        } else {
            savedSchedules.forEach((saved: any) => {
                const sStart = parseTime(saved.bat_dau);
                const sEnd = parseTime(saved.ket_thuc);
                const ma_nv = saved.ma_nv;
                const ma_may = saved.ma_may;
                const ma_ba = saved.ma_ba;
                
                if (ma_nv) {
                    if (!staffTracker[ma_nv]) staffTracker[ma_nv] = [];
                    staffTracker[ma_nv].push({ start: sStart, end: sEnd });
                    if (!patientAssignedStaff[ma_ba]) patientAssignedStaff[ma_ba] = new Set();
                    patientAssignedStaff[ma_ba].add(ma_nv);
                }
                if (ma_may) {
                    if (!machineTracker[ma_may]) machineTracker[ma_may] = [];
                    machineTracker[ma_may].push({ start: sStart, end: sEnd });
                    machineUsageCount[ma_may] = (machineUsageCount[ma_may] || 0) + 1;
                }
                if (ma_ba) {
                    if (!patientTracker[ma_ba]) patientTracker[ma_ba] = [];
                    patientTracker[ma_ba].push({ start: sStart, end: sEnd });
                }
            });
        }

        // --- SEQUENTIAL MATCHING LOGIC ---
        // Biến danh sách savedSchedules thành một mảng clone để có thể 'gạch sổ'
        const availableSavedSchedules = [...savedSchedules];

        // 5. Chuẩn bị danh sách dịch vụ chờ xếp lịch (Unscheduled Pool)
        const unscheduled = [];
        for (let i = 0; i < services.length; i++) {
            const task = services[i];
            const ma_dich_vu = String(task.ma_dich_vu);
            const ma_ba = String(task.ma_ba);
            const ngay_yl = task.ngay_yl || task.thoi_gian_chi_dinh || task._originalRow?.NGAY_YL || task._originalRow?.NGAY_YLENH || task._originalRow?.THOIGIAN || task._originalRow?.THOI_GIAN || '';
            const config = catalogMap[ma_dich_vu] || { time: 10, qualification: null, bufferTime: deptBufferTime, isConcurrent: false };
            const requiredTime = config.time;
            const requiredQual = config.qualification ? config.qualification.toLowerCase() : null;
            const currentServiceBufferTime = config.bufferTime;
            const staffOccupiedTime = config.isConcurrent ? Math.max(1, currentServiceBufferTime) : requiredTime;
            const requiredScopes = serviceScopes[ma_dich_vu] || [];
            
            const rawCapableStaff = availableStaff.filter(s => {
                if (!s.certificates || s.certificates.length === 0) return false;
                for (const cert of s.certificates) {
                    if (cert.dich_vu_ky_thuat) {
                        const extraServices = cert.dich_vu_ky_thuat.split(/[,;]/).map((code: string) => code.trim()).filter(Boolean);
                        const isMatch = extraServices.some(allowedCode => allowedCode === ma_dich_vu || ma_dich_vu.startsWith(allowedCode));
                        if (isMatch) return true;
                    }
                    if (cert.scopes && cert.scopes.length > 0) {
                        const certScopes = cert.scopes.map((sc: any) => sc.ma_pham_vi);
                        const hasMatchingScope = requiredScopes.some(reqScope => certScopes.includes(reqScope));
                        if (hasMatchingScope) return true;
                    }
                }
                return false;
            });

            // Xử lý tùy chọn gán đích danh Bác sĩ / Điều dưỡng (key là Tên Dịch Vụ hoặc Mã Dịch Vụ)
            const assignedStaffConfig = serviceStaffMappings[task.ten_dich_vu] || serviceStaffMappings[ma_dich_vu];
            let assignedStaffTargetIds: string[] = [];
            if (assignedStaffConfig) {
                assignedStaffTargetIds = Array.isArray(assignedStaffConfig)
                    ? assignedStaffConfig
                    : (typeof assignedStaffConfig === 'string' ? [assignedStaffConfig] : []);
            }

            let capableStaff: any[] = [];

            if (isStrict) {
                // CHẾ ĐỘ CHIA CỨNG DỊCH VỤ (STRICT):
                if (assignedStaffTargetIds.length > 0) {
                    // 1. Dịch vụ này CÓ gán đích danh: CHỈ cho phép những người được gán làm!
                    capableStaff = rawCapableStaff.filter(s => assignedStaffTargetIds.includes(s.id));
                } else {
                    // 2. Dịch vụ này KHÔNG gán đích danh:
                    // Loại bỏ tất cả những nhân sự đã bị gán cứng vào các dịch vụ khác!
                    capableStaff = rawCapableStaff.filter(s => !allAssignedStaffIds.has(s.id));
                }
            } else {
                // CHẾ ĐỘ LINH HOẠT - TỰ ĐỘNG SAN SẺ CA (FLEXIBLE - KHUYÊN DÙNG):
                if (assignedStaffTargetIds.length > 0) {
                    const assignedStaff = rawCapableStaff.filter(s => assignedStaffTargetIds.includes(s.id));
                    const fallbackStaff = rawCapableStaff.filter(s => !assignedStaffTargetIds.includes(s.id));
                    // Ưu tiên nhân viên được gán đích danh trước, fallback cho các nhân sự khác có CCHN
                    capableStaff = [...assignedStaff, ...fallbackStaff];
                } else {
                    capableStaff = [...rawCapableStaff];
                }
            }

            const excludedTier1Staff = enableAdvancedPriority
                ? findExcludedTier1StaffWithMatchingCCHN({
                    rawStaff,
                    availableStaffIds,
                    ma_dich_vu,
                    requiredScopes,
                    requireAttendance,
                })
                : [];

            if (capableStaff.length === 0) {
                let errorReason = '';
                let failedPriority = 'Thiếu CCHN';
                const t1Hint = enableAdvancedPriority ? formatTier1Hint(excludedTier1Staff) : '';

                if (rawCapableStaff.length === 0) {
                    const staffWithCertNames = availableStaff.map(s => s.ho_ten).join(', ');
                    errorReason = `Không có NV nào trong Khoa đi làm có CCHN phù hợp (Yêu cầu PVHN: ${requiredScopes.length > 0 ? requiredScopes.join(', ') : 'Chưa cấu hình'}). Danh sách NV đi làm có CCHN: [${staffWithCertNames}] đều không có PVHN này.${t1Hint}`;
                } else if (isStrict && assignedStaffTargetIds.length > 0) {
                    failedPriority = 'Gán cứng đích danh';
                    const assignedStaffNames = availableStaff.filter(s => assignedStaffTargetIds.includes(s.id)).map(s => s.ho_ten).join(', ') || 'nhân sự không bật làm DVKT/đã nghỉ';
                    errorReason = `[Chế độ Cố định cứng]: Dịch vụ được gán cho [${assignedStaffNames}], nhưng nhân sự này không có CCHN phù hợp với DVKT này (Yêu cầu PVHN: ${requiredScopes.join(', ')}). Chế độ cố định không cho phép san sẻ.${t1Hint}`;
                } else if (isStrict) {
                    failedPriority = 'Gán cứng đích danh';
                    errorReason = `[Chế độ Cố định cứng]: Tất cả NV có CCHN phù hợp (${rawCapableStaff.map(s => s.ho_ten).join(', ')}) đều đã bị gán cố định cho các DVKT khác. Chế độ cố định không cho phép họ làm dịch vụ này.${t1Hint}`;
                } else {
                    errorReason = `Dịch vụ chưa cấu hình Phạm vi hành nghề yêu cầu (Và không có NV nào được gán).${t1Hint}`;
                }
                failedResults.push({ ...task, ngay_yl, ...(enableAdvancedPriority ? { failedPriority } : {}), error: errorReason });
                continue;
            }

            const requiredMachineCode = config.reqMachineCode;
            let capableMachines = availableMachines;
            if (requiredMachineCode) {
                capableMachines = availableMachines.filter((m: any) => (m.loai_may_code || '').trim() === requiredMachineCode.trim());
            }
            if (requiredMachineCode && capableMachines.length === 0) {
                failedResults.push({ ...task, ngay_yl, ...(enableAdvancedPriority ? { failedPriority: 'Kín máy' } : {}), error: `Khoa không có thiết bị loại "${requiredMachineCode}" khả dụng trong ngày hoặc thiết bị chưa được phân bổ về khoa.` });
                continue;
            }

            let minStartMinutes = mStart;
            let prescriptionMinStart: number | undefined = undefined;
            const patientConstraint = patientConstraintMap[ma_ba];
            if (patientConstraint && patientConstraint.startMinutes > minStartMinutes) {
                minStartMinutes = patientConstraint.startMinutes;
            }

            if (task.thoi_gian_chi_dinh) {
                const chiDinhDate = extractDateString(task.thoi_gian_chi_dinh);
                const isSameDay = !chiDinhDate || chiDinhDate === date;

                if (isSameDay) {
                    const timeStr = String(task.thoi_gian_chi_dinh).trim();
                    let hm = '';
                    if (timeStr.includes(' ')) {
                        hm = timeStr.split(' ').find(p => p.includes(':')) || '';
                    } else {
                        hm = timeStr;
                    }
                    if (hm) {
                        const prescriptionMinutes = parseTime(hm.substring(0, 5));
                        if (prescriptionMinutes > 0) {
                            prescriptionMinStart = prescriptionMinutes;
                        }
                        if (prescriptionMinutes > minStartMinutes && prescriptionMinutes < aEnd) {
                            const sPref = resolvedServiceShifts[task.ten_dich_vu] || resolvedServiceShifts[task.ma_dich_vu];
                            const pPref = patientShifts[ma_ba];
                            if ((sPref === 'MORNING' || pPref === 'MORNING') && prescriptionMinutes >= mEnd) {
                                // Không để giờ y lệnh chiều đẩy ca ưu tiên sáng ra khỏi buổi sáng
                            } else {
                                minStartMinutes = prescriptionMinutes;
                            }
                        }
                    }
                }
            }

            // --- SEQUENTIAL MATCH FINDER ---
            const soPhieu = String(task.so_phieu || task.SOPHIEU || '');
            let matchedSavedSchedule = null;
            if (soPhieu) {
                const matchIndex = availableSavedSchedules.findIndex(
                    (s: any) => s.so_phieu === soPhieu && String(s.ma_dich_vu) === ma_dich_vu
                );
                if (matchIndex !== -1) {
                    matchedSavedSchedule = availableSavedSchedules[matchIndex];
                    // Gạch sổ (Xóa khỏi danh sách đối chiếu để ca tiếp theo không lấy trùng)
                    availableSavedSchedules.splice(matchIndex, 1);
                }
            }

            // Nếu đã có lịch lưu, đẩy thẳng vào scheduledResults, bỏ qua unscheduled
            if (matchedSavedSchedule) {
                const sStart = parseTime(matchedSavedSchedule.bat_dau);
                
                scheduledResults.push({
                    ...task,
                    ngay_yl,
                    nguoi_thuc_hien: matchedSavedSchedule.nguoi_thuc_hien,
                    ma_nv: matchedSavedSchedule.ma_nv,
                    cchn: matchedSavedSchedule.cchn || '',
                    ma_may: matchedSavedSchedule.ma_may,
                    ten_may: matchedSavedSchedule.ten_may,
                    bat_dau: matchedSavedSchedule.bat_dau,
                    ket_thuc: matchedSavedSchedule.ket_thuc,
                    ly_do_chia: `Kế thừa lịch đã lưu trước đó; Khung giờ: ${matchedSavedSchedule.bat_dau} - ${matchedSavedSchedule.ket_thuc}${matchedSavedSchedule.ten_may ? `; Máy: ${matchedSavedSchedule.ten_may}` : ''}`,
                    _startMinutes: sStart,
                    is_saved: true // Cờ báo hiệu là dữ liệu bảo lưu
                });
                
                continue; // Chuyển sang dịch vụ tiếp theo
            }

            if (enableAdvancedPriority) {
                const conflict = detectPreSchedulingConflicts({
                    rules: priorityRules,
                    capableStaff,
                    minStartMinutes,
                    prescriptionMinStart,
                    requiredTime,
                    mStart,
                    mEnd,
                    aStart,
                    aEnd,
                    patientConstraint,
                    serviceShiftPref: resolvedServiceShifts[task.ten_dich_vu] || resolvedServiceShifts[task.ma_dich_vu],
                    patientShiftPref: patientShifts[ma_ba],
                    staffShifts,
                    staffShiftMode,
                    staffTimeWindowMap,
                    targetIds: assignedStaffTargetIds,
                    isStrictMapping: isStrict,
                    excludedTier1Staff,
                });
                if (conflict) {
                    failedResults.push({
                        ...task,
                        ngay_yl,
                        failedPriority: conflict.failedPriority,
                        error: conflict.error,
                    });
                    continue;
                }
            }

            unscheduled.push({
                task,
                ngay_yl,
                config,
                requiredTime,
                currentServiceBufferTime,
                staffOccupiedTime,
                capableStaff,
                rawCapableStaff,
                excludedTier1Staff,
                capableStaffIds: new Set(capableStaff.map(s => s.id)),
                assignedStaffIds: assignedStaffTargetIds,
                requiredMachineCode,
                capableMachines,
                minStartMinutes,
                patientConstraint,
                index: i
            });

            if (!patientTracker[ma_ba]) {
                patientTracker[ma_ba] = [];
            }
        }

        // Tạo danh sách ưu tiên theo buổi
        const morningPriorityStaffs = [...availableStaff].sort((a, b) => {
            if (enableAdvancedPriority) {
                const score = (sId: string) => (morningStaffs.includes(sId) ? 2 : afternoonStaffs.includes(sId) ? 0 : 1);
                return score(b.id) - score(a.id);
            }
            const aIsMorning = morningStaffs.includes(a.id) ? 1 : 0;
            const bIsMorning = morningStaffs.includes(b.id) ? 1 : 0;
            return bIsMorning - aIsMorning;
        });

        const afternoonPriorityStaffs = [...availableStaff].sort((a, b) => {
            if (enableAdvancedPriority) {
                const score = (sId: string) => (afternoonStaffs.includes(sId) ? 2 : morningStaffs.includes(sId) ? 0 : 1);
                return score(b.id) - score(a.id);
            }
            const aIsAfternoon = afternoonStaffs.includes(a.id) ? 1 : 0;
            const bIsAfternoon = afternoonStaffs.includes(b.id) ? 1 : 0;
            return bIsAfternoon - aIsAfternoon;
        });

        // 6. Mô phỏng sự kiện (Event-driven / Greedy) - Quét theo từng phút
        let currentTime = mStart;
        while (unscheduled.length > 0 && currentTime < aEnd) {
            // Bỏ qua giờ nghỉ trưa
            if (currentTime >= mEnd && currentTime < aStart) {
                currentTime = aStart;
            }

            let scheduledAnyInThisMinute = false;

            const currentStaffList = currentTime < mEnd ? morningPriorityStaffs : afternoonPriorityStaffs;

            // Xử lý từng nhân viên đang rảnh
            for (const staff of currentStaffList) {
                let keepAssigningToStaff = true;
                
                while (keepAssigningToStaff) {
                    keepAssigningToStaff = false;

                    // Tối ưu: Nếu nhân viên đang bận ngay tại phút này, bỏ qua luôn
                    if (!isSlotFree(staffTracker[staff.id], currentTime, 1)) break;

                    // Tìm tất cả ứng viên (dịch vụ) có thể thực hiện bởi staff này lúc currentTime
                    const candidates = [];
                    for (const u of unscheduled) {
                        const ma_ba = String(u.task.ma_ba);

                        // Chặn theo khung giờ hẹn của Bệnh nhân (VD: Ra viện lúc 10h)
                        if (u.patientConstraint) {
                            if (currentTime < u.patientConstraint.startMinutes) continue;
                            if (currentTime + u.requiredTime > u.patientConstraint.endMinutes) continue;
                        }

                        // Chặn theo ca Bệnh nhân
                        const shiftPref = patientShifts[ma_ba];
                        if (shiftPref === 'MORNING' && currentTime >= mEnd) continue;
                        if (shiftPref === 'AFTERNOON' && currentTime < aStart) continue;

                        // Chặn theo ca Dịch vụ
                        const serviceShiftPref = resolvedServiceShifts[u.task.ten_dich_vu] || resolvedServiceShifts[u.task.ma_dich_vu];
                        if (serviceShiftPref === 'MORNING' && currentTime >= mEnd) continue;
                        if (serviceShiftPref === 'AFTERNOON' && currentTime < aStart) continue;

                        // Chặn theo ca Nhân viên & Chế độ staffShiftMode (STRICT vs FLEXIBLE)
                        const staffShiftPref = staffShifts[staff.id];
                        if (staffShiftPref === 'MORNING') {
                            if (staffShiftMode === 'STRICT' && currentTime >= mEnd) continue;
                        }
                        if (staffShiftPref === 'AFTERNOON') {
                            if (staffShiftMode === 'STRICT' && currentTime < aStart) continue;
                        }

                        // Chặn theo khung giờ làm việc riêng của Bác sĩ / Nhân viên (doctorTimeRanges)
                        const staffWindows = staffTimeWindowMap[staff.id];
                        if (staffWindows && staffWindows.length > 0) {
                            const fitsInWindow = staffWindows.some(w => currentTime >= w.startMinutes && (currentTime + u.requiredTime) <= w.endMinutes);
                            if (!fitsInWindow) continue;
                        }

                        // Chặn theo thời gian chỉ định
                        if (currentTime < u.minStartMinutes) continue;

                        // Nhân viên này có làm được không?
                        if (!u.capableStaffIds.has(staff.id)) continue;

                        // Nhân viên có rảnh đủ thời gian không?
                        const totalStaffOccupiedTime = u.staffOccupiedTime + (u.config.isConcurrent ? 0 : u.currentServiceBufferTime);
                        if (currentTime + u.requiredTime > (currentTime < mEnd ? mEnd : aEnd)) continue; // Không vắt qua ca
                        if (!isSlotFree(staffTracker[staff.id], currentTime, totalStaffOccupiedTime)) continue;

                        // Bệnh nhân có rảnh không?
                        const totalPatientOccupiedTime = u.requiredTime + u.currentServiceBufferTime;
                        if (!isSlotFree(patientTracker[ma_ba], currentTime, totalPatientOccupiedTime)) continue;

                        // Máy có rảnh không?
                        let machineFree = true;
                        let selectedMachine = null;
                        if (u.requiredMachineCode) {
                            machineFree = false;
                            // Tìm tất cả các máy rảnh trong số các máy phù hợp
                            const freeMachines = u.capableMachines.filter((machine: any) => {
                                if (!machine.MA_MAY) return false;
                                const mTracker = machineTracker[machine.MA_MAY as string];
                                return isSlotFree(mTracker, currentTime, u.requiredTime + u.currentServiceBufferTime);
                            });

                            if (freeMachines.length > 0) {
                                // Tìm mức sử dụng ít nhất trong số các máy đang rảnh
                                let minUsage = Infinity;
                                for (const m of freeMachines) {
                                    const code = m.MA_MAY as string;
                                    const usage = machineUsageCount[code] || 0;
                                    if (usage < minUsage) minUsage = usage;
                                }

                                // Lọc nhóm máy có số lần sử dụng ít nhất (Cân bằng tải)
                                const leastUsedMachines = freeMachines.filter(
                                    (m: any) => (machineUsageCount[m.MA_MAY as string] || 0) === minUsage
                                );

                                // Bốc ngẫu nhiên 1 máy trong nhóm máy ít sử dụng nhất
                                const randomIndex = Math.floor(Math.random() * leastUsedMachines.length);
                                selectedMachine = leastUsedMachines[randomIndex];
                                machineFree = true;
                            }
                        }
                        if (!machineFree) continue;

                        candidates.push({ ...u, selectedMachine });
                    }

                    // Nếu có ứng viên, chọn ra 1 người dựa theo chiến thuật (Heuristic)
                    if (candidates.length > 0) {
                        let winner = candidates[0];
                        if (candidates.length > 1) {
                            candidates.sort((a, b) => {
                                const maBaA = String(a.task.ma_ba);
                                const maBaB = String(b.task.ma_ba);

                                if (enableAdvancedPriority) {
                                    // Chấm điểm động theo đúng Thứ tự Ưu tiên Tầng 2 Khoa đã cấu hình
                                    const isMorningNow = currentTime < mEnd;
                                    for (const rule of priorityRules) {
                                        if (!rule.enabled) continue;
                                        if (rule.key === 'PATIENT_TIME_CONSTRAINT') {
                                            const cA = a.patientConstraint;
                                            const cB = b.patientConstraint;
                                            if (cA && cB && cA.endMinutes !== cB.endMinutes) {
                                                return cA.endMinutes - cB.endMinutes;
                                            }
                                            if (cA && !cB) return -1;
                                            if (!cA && cB) return 1;
                                        } else if (rule.key === 'SERVICE_STAFF_MAPPING') {
                                            const isAssignedA = (a.assignedStaffIds || []).includes(staff.id) ? 1 : 0;
                                            const isAssignedB = (b.assignedStaffIds || []).includes(staff.id) ? 1 : 0;
                                            if (isAssignedA !== isAssignedB) return isAssignedB - isAssignedA;
                                        } else if (rule.key === 'DOCTOR_TIME_RANGE') {
                                            const hasWin = (u: any) => {
                                                const stList = Array.isArray(u.capableStaff) ? u.capableStaff : [];
                                                return stList.some((s: any) => (staffTimeWindowMap[s.id] || []).length > 0) ? 1 : 0;
                                            };
                                            const wA = hasWin(a);
                                            const wB = hasWin(b);
                                            if (wA !== wB) return wB - wA;
                                        } else if (rule.key === 'SERVICE_SHIFT') {
                                            const targetShift = isMorningNow ? 'MORNING' : 'AFTERNOON';
                                            const sA = (resolvedServiceShifts[a.task.ten_dich_vu] || resolvedServiceShifts[a.task.ma_dich_vu]) === targetShift ? 1 : 0;
                                            const sB = (resolvedServiceShifts[b.task.ten_dich_vu] || resolvedServiceShifts[b.task.ma_dich_vu]) === targetShift ? 1 : 0;
                                            if (sA !== sB) return sB - sA;
                                        } else if (rule.key === 'PATIENT_SHIFT') {
                                            const targetShift = isMorningNow ? 'MORNING' : 'AFTERNOON';
                                            const pA = patientShifts[maBaA] === targetShift ? 1 : 0;
                                            const pB = patientShifts[maBaB] === targetShift ? 1 : 0;
                                            if (pA !== pB) return pB - pA;
                                        }
                                    }
                                } else {
                                    // 0. Ưu tiên cao nhất cho ca được gán đích danh nhân viên hiện tại
                                    const isAssignedA = (a.assignedStaffIds || []).includes(staff.id) ? 1 : 0;
                                    const isAssignedB = (b.assignedStaffIds || []).includes(staff.id) ? 1 : 0;
                                    if (isAssignedA !== isAssignedB) return isAssignedB - isAssignedA;
                                    
                                    // 0. Ưu tiên TUYỆT ĐỐI cho Bệnh nhân có giờ hẹn xong sớm (VD: ra viện sớm)
                                    const constraintA = a.patientConstraint;
                                    const constraintB = b.patientConstraint;
                                    if (constraintA && constraintB) {
                                        if (constraintA.endMinutes !== constraintB.endMinutes) {
                                            return constraintA.endMinutes - constraintB.endMinutes;
                                        }
                                    } else if (constraintA) {
                                        return -1;
                                    } else if (constraintB) {
                                        return 1;
                                    }

                                    // 0.5. Ưu tiên dịch vụ có ca sáng nếu đang trong buổi sáng
                                    if (currentTime < mEnd) {
                                        const isMorningA = (resolvedServiceShifts[a.task.ten_dich_vu] || resolvedServiceShifts[a.task.ma_dich_vu]) === 'MORNING' ? 1 : 0;
                                        const isMorningB = (resolvedServiceShifts[b.task.ten_dich_vu] || resolvedServiceShifts[b.task.ma_dich_vu]) === 'MORNING' ? 1 : 0;
                                        if (isMorningA !== isMorningB) return isMorningB - isMorningA;
                                    }
                                }

                                // 1. Ưu tiên Máy móc (Nút thắt cổ chai)
                                const machineA = a.requiredMachineCode ? 1 : 0;
                                const machineB = b.requiredMachineCode ? 1 : 0;
                                if (machineA !== machineB) return machineB - machineA;
                                
                                // 2. Ưu tiên Bám sát Bác sĩ (Affinity)
                                const sameStaffA = patientAssignedStaff[maBaA]?.has(staff.id) ? 1 : 0;
                                const sameStaffB = patientAssignedStaff[maBaB]?.has(staff.id) ? 1 : 0;
                                if (sameStaffA !== sameStaffB) return sameStaffB - sameStaffA;
                                
                                // 3. Ưu tiên dứt điểm ca dang dở (Continuity)
                                const startedA = patientAssignedStaff[maBaA] ? 1 : 0;
                                const startedB = patientAssignedStaff[maBaB] ? 1 : 0;
                                if (startedA !== startedB) return startedB - startedA;
                                
                                // 4. Ưu tiên lấp khe hẹp cuối giờ
                                const shiftEnd = currentTime < mEnd ? mEnd : aEnd;
                                const timeRemaining = shiftEnd - currentTime;
                                if (timeRemaining <= 30) {
                                    // Gần hết giờ, ưu tiên ca NGẮN để nhét vừa khe hẹp
                                    return a.requiredTime - b.requiredTime || a.index - b.index;
                                }
                                
                                // 5. Theo chiến thuật mặc định (LPT/SPT/FCFS)
                                if (heuristic === 'LPT') {
                                    return b.requiredTime - a.requiredTime || a.index - b.index;
                                } else if (heuristic === 'SPT') {
                                    return a.requiredTime - b.requiredTime || a.index - b.index;
                                } else {
                                    return a.index - b.index;
                                }
                            });
                            winner = candidates[0];
                        }

                        // Gán lịch cho người chiến thắng
                        const finalTime = currentTime;
                        const endTime = finalTime + winner.requiredTime;
                        const ma_ba = String(winner.task.ma_ba);

                        const totalStaffOccupiedTime = winner.staffOccupiedTime + (winner.config.isConcurrent ? 0 : winner.currentServiceBufferTime);
                        
                        staffTracker[staff.id].push({ start: finalTime, end: finalTime + totalStaffOccupiedTime });
                        patientTracker[ma_ba].push({ start: finalTime, end: endTime + winner.currentServiceBufferTime });
                        
                        if (!patientAssignedStaff[ma_ba]) patientAssignedStaff[ma_ba] = new Set();
                        patientAssignedStaff[ma_ba].add(staff.id);
                        
                        if (winner.selectedMachine && winner.selectedMachine.MA_MAY) {
                            machineTracker[winner.selectedMachine.MA_MAY].push({ start: finalTime, end: endTime + winner.currentServiceBufferTime });
                            machineUsageCount[winner.selectedMachine.MA_MAY] = (machineUsageCount[winner.selectedMachine.MA_MAY] || 0) + 1;
                        }

                        let lyDoChia = '';
                        const isTargetStaff = winner.assignedStaffIds && winner.assignedStaffIds.includes(staff.id);
                        const machineInfo = winner.selectedMachine ? `; Máy: ${winner.selectedMachine.TEN_BV || winner.selectedMachine.TEN_TB || winner.selectedMachine.MA_MAY}` : '';
                        if (isTargetStaff) {
                            const prioTag = enableAdvancedPriority ? ` [${formatPriorityBadge(priorityRules, 'SERVICE_STAFF_MAPPING')}]` : '';
                            lyDoChia = `Chỉ định đích danh cho ${staff.ho_ten}${prioTag}; Khung giờ: ${formatTime(finalTime)} - ${formatTime(endTime)}${machineInfo}`;
                        } else if (winner.assignedStaffIds && winner.assignedStaffIds.length > 0) {
                            lyDoChia = `San sẻ ca cho ${staff.ho_ten} theo CCHN (Nhân sự gán đích danh đã kín ca/hết giờ); Khung giờ: ${formatTime(finalTime)} - ${formatTime(endTime)}${machineInfo}`;
                        } else {
                            lyDoChia = `Tự động xếp theo CCHN (PVHN phù hợp); Khung giờ: ${formatTime(finalTime)} - ${formatTime(endTime)}${machineInfo}`;
                        }

                        scheduledResults.push({
                            ...winner.task,
                            ngay_yl: winner.ngay_yl,
                            nguoi_thuc_hien: staff.ho_ten,
                            ma_nv: staff.ma_nv,
                            cchn: (staff.certificates && staff.certificates.length > 0) ? staff.certificates[0].so_cchn : '',
                            ma_may: winner.selectedMachine ? winner.selectedMachine.MA_MAY : '',
                            ten_may: winner.selectedMachine ? (winner.selectedMachine.TEN_BV || winner.selectedMachine.TEN_TB) : '',
                            bat_dau: formatTime(finalTime),
                            ket_thuc: formatTime(endTime),
                            ly_do_chia: lyDoChia,
                            _startMinutes: finalTime
                        });

                        // Xóa khỏi bể chứa
                        const idx = unscheduled.findIndex(u => u.index === winner.index);
                        if (idx !== -1) unscheduled.splice(idx, 1);

                        scheduledAnyInThisMinute = true;
                        
                        // Nếu dịch vụ này là song song (occupied time = 0), staff vẫn rảnh trong phút này!
                        if (isSlotFree(staffTracker[staff.id], currentTime, 1)) {
                            keepAssigningToStaff = true;
                        }
                    }
                }
            }

            if (!scheduledAnyInThisMinute) {
                // Không ai xếp được ở phút này, tua thời gian tới
                currentTime++;
            }
        }

        // 7. Nhặt những ca không thể xếp được (hết giờ)
        for (const u of unscheduled) {
            const ma_ba = String(u.task.ma_ba);
            if (enableAdvancedPriority) {
                const diag = diagnoseSchedulingFailure({
                    rules: priorityRules,
                    task: u.task,
                    ma_ba,
                    capableStaff: u.capableStaff || availableStaff.filter(s => u.capableStaffIds.has(s.id)),
                    capableMachines: u.capableMachines,
                    requiredMachineCode: u.requiredMachineCode,
                    minStartMinutes: u.minStartMinutes,
                    requiredTime: u.requiredTime,
                    staffOccupiedTime: u.staffOccupiedTime,
                    currentServiceBufferTime: u.currentServiceBufferTime,
                    isConcurrent: !!u.config?.isConcurrent,
                    mStart,
                    mEnd,
                    aStart,
                    aEnd,
                    patientConstraint: u.patientConstraint,
                    serviceShiftPref: resolvedServiceShifts[u.task.ten_dich_vu] || resolvedServiceShifts[u.task.ma_dich_vu],
                    patientShiftPref: patientShifts[ma_ba],
                    staffShifts,
                    staffShiftMode,
                    staffTimeWindowMap,
                    targetIds: u.assignedStaffIds || [],
                    isStrictMapping: isStrict,
                    rawCapableStaff: u.rawCapableStaff || availableStaff.filter(s => u.capableStaffIds.has(s.id)),
                    staffTracker,
                    patientTracker,
                    machineTracker,
                    excludedTier1Staff: u.excludedTier1Staff || [],
                });
                failedResults.push({
                    ...u.task,
                    ngay_yl: u.ngay_yl,
                    failedPriority: diag.failedPriority,
                    error: diag.error,
                });
                continue;
            }

            const capableStaffNames = availableStaff.filter(s => u.capableStaffIds.has(s.id)).map(s => s.ho_ten).join(', ') || 'Không tìm thấy NV';
            let failureReason = '';

            if (u.patientConstraint) {
                failureReason = `Không thể hoàn thành trước ${formatTime(u.patientConstraint.endMinutes)} theo yêu cầu hẹn giờ của BN (${u.patientConstraint.note || 'Hẹn giờ ra viện/chuyển khoa'}) do các nhân sự có CCHN (${capableStaffNames}) đã kín lịch hoặc BN trùng giờ DVKT khác.`;
            } else if (isStrict && u.assignedStaffIds && u.assignedStaffIds.length > 0) {
                failureReason = `[Chế độ Cố định cứng]: Chỉ định riêng cho [${capableStaffNames}], nhưng các nhân sự này đã kín toàn bộ lịch làm việc trong ngày. Hệ thống dừng không san sẻ cho người khác.`;
            } else {
                const serviceShiftPref = resolvedServiceShifts[u.task.ten_dich_vu] || resolvedServiceShifts[u.task.ma_dich_vu];
                const shiftPref = patientShifts[ma_ba];
                if (serviceShiftPref === 'MORNING' || shiftPref === 'MORNING') {
                    failureReason = `Đã kín lịch hoặc không có máy trống trong buổi Sáng theo cấu hình ưu tiên (Nhân sự có CCHN: ${capableStaffNames}).`;
                } else if (serviceShiftPref === 'AFTERNOON' || shiftPref === 'AFTERNOON') {
                    failureReason = `Đã kín lịch hoặc không có máy trống trong buổi Chiều theo cấu hình ưu tiên (Nhân sự có CCHN: ${capableStaffNames}).`;
                } else {
                    failureReason = `Đã kín lịch trong toàn bộ khung giờ làm việc của các nhân sự có CCHN (${capableStaffNames})${u.requiredMachineCode ? ` hoặc máy móc (${u.requiredMachineCode}) đã kín lịch` : ''}.`;
                }
            }

            failedResults.push({
                ...u.task,
                ngay_yl: u.ngay_yl,
                error: failureReason
            });
        }

        // Sắp xếp lại kết quả theo thời gian bắt đầu
        scheduledResults.sort((a, b) => a._startMinutes - b._startMinutes);

        return NextResponse.json({
            success: true,
            scheduled: scheduledResults,
            failed: failedResults
        });

    } catch (error: any) {
        return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }
}
