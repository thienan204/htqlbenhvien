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
            doctorTimeRanges: rawDoctorTimeRanges = [],
            savedSchedules = [], 
            patientTimeConstraints: rawPatientTimeConstraints = [],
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

        const availableSavedSchedules = [...savedSchedules];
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

        // Nạp trước số lần sử dụng máy từ các lịch đã lưu trước đó (nếu có)
        if (Array.isArray(savedSchedules)) {
            savedSchedules.forEach((s: any) => {
                if (s.ma_may) {
                    machineUsageCount[s.ma_may] = (machineUsageCount[s.ma_may] || 0) + 1;
                }
            });
        }

        const scheduledResults: any[] = [];
        const failedResults: any[] = [];
        const patientAssignedStaff: Record<string, Set<string>> = {};
        const availableStaffIds = new Set(availableStaff.map(s => s.id));

        if (enableAdvancedPriority && Array.isArray(savedSchedules) && savedSchedules.length > 0) {
            // Reset machineUsageCount trước khi preload để không đếm đúp với đoạn cũ phía trên
            Object.keys(machineUsageCount).forEach(k => { machineUsageCount[k] = 0; });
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
        }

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

        // Nhóm các dịch vụ theo Bệnh nhân (ma_ba) để đảm bảo các dịch vụ của cùng 1 người được xếp liên tiếp nhau
        const groupedServices: Record<string, any[]> = {};
        for (const task of services) {
            if (!groupedServices[task.ma_ba]) {
                groupedServices[task.ma_ba] = [];
            }
            groupedServices[task.ma_ba].push(task);
        }
        
        const maBaList = Object.keys(groupedServices);
        // Sắp xếp thứ tự ưu tiên xử lý Bệnh nhân
        maBaList.sort((a, b) => {
            if (enableAdvancedPriority) {
                const tasksA = groupedServices[a];
                const tasksB = groupedServices[b];
                for (const rule of priorityRules) {
                    if (!rule.enabled) continue;
                    if (rule.key === 'PATIENT_TIME_CONSTRAINT') {
                        const cA = patientConstraintMap[a];
                        const cB = patientConstraintMap[b];
                        if (cA && cB && cA.endMinutes !== cB.endMinutes) return cA.endMinutes - cB.endMinutes;
                        if (cA && !cB) return -1;
                        if (!cA && cB) return 1;
                    } else if (rule.key === 'PATIENT_SHIFT') {
                        const sA = patientShifts[a] || 'AUTO';
                        const sB = patientShifts[b] || 'AUTO';
                        const p = (s: string) => (s === 'MORNING' ? 1 : s === 'AFTERNOON' ? 3 : 2);
                        if (p(sA) !== p(sB)) return p(sA) - p(sB);
                    } else if (rule.key === 'SERVICE_STAFF_MAPPING') {
                        const hasA = tasksA.some(t => !!(serviceStaffMappings[t.ten_dich_vu] || serviceStaffMappings[String(t.ma_dich_vu)])?.length);
                        const hasB = tasksB.some(t => !!(serviceStaffMappings[t.ten_dich_vu] || serviceStaffMappings[String(t.ma_dich_vu)])?.length);
                        if (hasA !== hasB) return hasA ? -1 : 1;
                    } else if (rule.key === 'SERVICE_SHIFT') {
                        const hasMorningA = tasksA.some(t => (resolvedServiceShifts[t.ten_dich_vu] || resolvedServiceShifts[t.ma_dich_vu]) === 'MORNING');
                        const hasMorningB = tasksB.some(t => (resolvedServiceShifts[t.ten_dich_vu] || resolvedServiceShifts[t.ma_dich_vu]) === 'MORNING');
                        if (hasMorningA !== hasMorningB) return hasMorningA ? -1 : 1;
                    }
                }
                return 0;
            }

            // Luồng cũ mặc định
            const constraintA = patientConstraintMap[a];
            const constraintB = patientConstraintMap[b];

            if (constraintA && constraintB) {
                return constraintA.endMinutes - constraintB.endMinutes;
            }
            if (constraintA) return -1;
            if (constraintB) return 1;

            const shiftA = patientShifts[a] || 'AUTO';
            const shiftB = patientShifts[b] || 'AUTO';
            
            const getPriority = (shift: string) => {
                if (shift === 'MORNING') return 1;
                if (shift === 'AFTERNOON') return 3;
                return 2; // AUTO
            };
            
            return getPriority(shiftA) - getPriority(shiftB);
        });

        const sortedServices = [];
        for (const ma_ba of maBaList) {
            const patientServiceList = [...groupedServices[ma_ba]];
            patientServiceList.sort((a, b) => {
                if (enableAdvancedPriority) {
                    for (const rule of priorityRules) {
                        if (!rule.enabled) continue;
                        if (rule.key === 'SERVICE_STAFF_MAPPING') {
                            const hasA = !!(serviceStaffMappings[a.ten_dich_vu] || serviceStaffMappings[String(a.ma_dich_vu)])?.length;
                            const hasB = !!(serviceStaffMappings[b.ten_dich_vu] || serviceStaffMappings[String(b.ma_dich_vu)])?.length;
                            if (hasA !== hasB) return hasA ? -1 : 1;
                        } else if (rule.key === 'SERVICE_SHIFT') {
                            const shiftA = resolvedServiceShifts[a.ten_dich_vu] || resolvedServiceShifts[a.ma_dich_vu] || 'AUTO';
                            const shiftB = resolvedServiceShifts[b.ten_dich_vu] || resolvedServiceShifts[b.ma_dich_vu] || 'AUTO';
                            const p = (s: string) => (s === 'MORNING' ? 1 : s === 'AFTERNOON' ? 3 : 2);
                            if (p(shiftA) !== p(shiftB)) return p(shiftA) - p(shiftB);
                        }
                    }
                    return 0;
                }
                const shiftA = resolvedServiceShifts[a.ten_dich_vu] || resolvedServiceShifts[a.ma_dich_vu] || 'AUTO';
                const shiftB = resolvedServiceShifts[b.ten_dich_vu] || resolvedServiceShifts[b.ma_dich_vu] || 'AUTO';
                const getServicePriority = (shift: string) => {
                    if (shift === 'MORNING') return 1;
                    if (shift === 'AFTERNOON') return 3;
                    return 2;
                };
                return getServicePriority(shiftA) - getServicePriority(shiftB);
            });
            sortedServices.push(...patientServiceList);
        }

        // 5. Chạy thuật toán cho từng dòng dữ liệu đã được nhóm
        for (const task of sortedServices) {
            const ma_dich_vu = String(task.ma_dich_vu);
            const ma_ba = String(task.ma_ba);
            const ngay_yl = task.ngay_yl || task.thoi_gian_chi_dinh || task._originalRow?.NGAY_YL || task._originalRow?.NGAY_YLENH || task._originalRow?.THOIGIAN || task._originalRow?.THOI_GIAN || '';
            const config = catalogMap[ma_dich_vu] || { time: 10, qualification: null, bufferTime: deptBufferTime, isConcurrent: false };
            const requiredTime = config.time;
            const requiredQual = config.qualification ? config.qualification.toLowerCase() : null;
            const currentServiceBufferTime = config.bufferTime;
            // Tính toán thời gian Bác sĩ thực sự bị chiếm dụng (khoảng cách giữa các lần làm song song)
            // Lấy chính xác theo cấu hình Buffer của Dịch vụ -> Khoa (tối thiểu 1 phút để không bị trùng hoàn toàn)
            const staffOccupiedTime = config.isConcurrent ? Math.max(1, currentServiceBufferTime) : requiredTime;

            // Tìm nhân viên phù hợp dựa trên CCHN
            const requiredScopes = serviceScopes[ma_dich_vu] || [];
            
            const rawCapableStaff = availableStaff.filter(s => {
                // Kiểm tra các CCHN đang hoạt động của nhân viên
                if (!s.certificates || s.certificates.length === 0) return false;

                for (const cert of s.certificates) {
                    // 1. Kiểm tra Dịch vụ kỹ thuật khác (Mẫu 05)
                    if (cert.dich_vu_ky_thuat) {
                        const extraServices = cert.dich_vu_ky_thuat.split(/[,;]/).map((code: string) => code.trim()).filter(Boolean);
                        const isMatch = extraServices.some(allowedCode => {
                            return allowedCode === ma_dich_vu || ma_dich_vu.startsWith(allowedCode);
                        });
                        if (isMatch) return true;
                    }

                    // 2. Kiểm tra Phạm vi hành nghề (Mapping)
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
            const targetIds: string[] = assignedStaffConfig
                ? (Array.isArray(assignedStaffConfig) ? assignedStaffConfig : [assignedStaffConfig])
                : [];

            let capableStaff: any[] = [];

            if (isStrict) {
                // CHẾ ĐỘ CHIA CỨNG DỊCH VỤ (STRICT):
                if (targetIds.length > 0) {
                    // 1. Dịch vụ này CÓ gán đích danh: CHỈ cho phép những người được gán làm!
                    capableStaff = rawCapableStaff.filter(s => targetIds.includes(s.id));
                } else {
                    // 2. Dịch vụ này KHÔNG gán đích danh:
                    // Loại bỏ tất cả những nhân sự đã bị gán cứng vào các dịch vụ khác!
                    capableStaff = rawCapableStaff.filter(s => !allAssignedStaffIds.has(s.id));
                }
            } else {
                // CHẾ ĐỘ LINH HOẠT - TỰ ĐỘNG SAN SẺ CA (FLEXIBLE - KHUYÊN DÙNG):
                if (targetIds.length > 0) {
                    const assignedStaff = rawCapableStaff.filter(s => targetIds.includes(s.id));
                    const fallbackStaff = rawCapableStaff.filter(s => !targetIds.includes(s.id));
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
                } else if (isStrict && targetIds.length > 0) {
                    failedPriority = 'Gán cứng đích danh';
                    const assignedStaffNames = availableStaff.filter(s => targetIds.includes(s.id)).map(s => s.ho_ten).join(', ') || 'nhân sự không bật làm DVKT/đã nghỉ';
                    errorReason = `[Chế độ Cố định cứng]: Dịch vụ được gán cho [${assignedStaffNames}], nhưng nhân sự này không có CCHN phù hợp với DVKT này (Yêu cầu PVHN: ${requiredScopes.join(', ')}). Chế độ cố định không cho phép san sẻ.${t1Hint}`;
                } else if (isStrict) {
                    failedPriority = 'Gán cứng đích danh';
                    errorReason = `[Chế độ Cố định cứng]: Tất cả NV có CCHN phù hợp (${rawCapableStaff.map(s => s.ho_ten).join(', ')}) đều đã bị gán cố định cho các DVKT khác. Chế độ cố định không cho phép họ làm dịch vụ này.${t1Hint}`;
                } else {
                    errorReason = `Dịch vụ chưa cấu hình Phạm vi hành nghề yêu cầu (và không có NV nào được gán).${t1Hint}`;
                }
                failedResults.push({ ...task, ngay_yl, ...(enableAdvancedPriority ? { failedPriority } : {}), error: errorReason });
                continue;
            }

            if (!patientTracker[ma_ba]) {
                patientTracker[ma_ba] = [];
            }

            // Lấy danh sách máy phù hợp (nếu dịch vụ có yêu cầu máy)
            const requiredMachineCode = config.reqMachineCode;
            let capableMachines = availableMachines;
            if (requiredMachineCode) {
                capableMachines = availableMachines.filter((m: any) => (m.loai_may_code || '').trim() === requiredMachineCode.trim());
            }
            
            if (requiredMachineCode && capableMachines.length === 0) {
                failedResults.push({ ...task, ngay_yl, ...(enableAdvancedPriority ? { failedPriority: 'Kín máy' } : {}), error: `Khoa không có thiết bị loại "${requiredMachineCode}" khả dụng trong ngày hoặc thiết bị chưa được phân bổ về khoa.` });
                continue;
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
                    availableSavedSchedules.splice(matchIndex, 1);
                }
            }

            if (matchedSavedSchedule) {
                const sStart = parseTime(matchedSavedSchedule.bat_dau);
                if (matchedSavedSchedule.ma_may) {
                    machineUsageCount[matchedSavedSchedule.ma_may] = (machineUsageCount[matchedSavedSchedule.ma_may] || 0) + 1;
                }
                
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
                    is_saved: true
                });
                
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

                // Chỉ áp dụng giờ y lệnh làm mốc bắt đầu tối thiểu nếu y lệnh trong cùng ngày thực hiện
                if (isSameDay) {
                    const timeStr = String(task.thoi_gian_chi_dinh).trim();
                    let hm = '';
                    if (timeStr.includes(' ')) {
                        const parts = timeStr.split(' ');
                        hm = parts.find(p => p.includes(':')) || '';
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

            const serviceShiftPrefForTask = resolvedServiceShifts[task.ten_dich_vu] || resolvedServiceShifts[task.ma_dich_vu];
            const patientShiftPrefForTask = patientShifts[ma_ba];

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
                    serviceShiftPref: serviceShiftPrefForTask,
                    patientShiftPref: patientShiftPrefForTask,
                    staffShifts,
                    staffShiftMode,
                    staffTimeWindowMap,
                    targetIds,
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

            // Tìm khung giờ sớm nhất thỏa mãn cả 3 yếu tố: Nhân viên, Bệnh nhân, và Máy móc (nếu cần)
            let earliestGlobalTime = 24 * 60; // Max time
            let earliestPriorityTime = 24 * 60;
            let chosenStaffForEarliest = null;
            let chosenStaffForPriority = null;
            let chosenMachineForEarliest = null;
            let chosenMachineForPriority = null;
            
            const previouslyAssignedStaffIds = patientAssignedStaff[ma_ba] || new Set();

            if (enableAdvancedPriority) {
                const candidateSlots: {
                    staff: any;
                    time: number;
                    machine: any;
                    isTargetStaff: boolean;
                    matchesStaffShift: boolean;
                    hasDoctorWindow: boolean;
                    hasAffinity: boolean;
                }[] = [];

                const searchStaffInRange = (staff: any, rangeStart: number, rangeEnd: number) => {
                    const sTracker = staffTracker[staff.id];
                    const pTracker = patientTracker[ma_ba];
                    let currentTime = Math.max(minStartMinutes, rangeStart);

                    while (currentTime < rangeEnd) {
                        if (currentTime + requiredTime > mEnd && currentTime < aStart) {
                            currentTime = aStart;
                        }
                        if (currentTime + requiredTime > rangeEnd) break;
                        if (patientConstraint && currentTime + requiredTime > patientConstraint.endMinutes) break;

                        const shiftPref = patientShifts[ma_ba];
                        if (shiftPref === 'MORNING' && currentTime >= mEnd) break;
                        if (shiftPref === 'AFTERNOON' && currentTime < aStart) {
                            currentTime = aStart;
                            continue;
                        }

                        const serviceShiftPref = resolvedServiceShifts[task.ten_dich_vu] || resolvedServiceShifts[task.ma_dich_vu];
                        if (serviceShiftPref === 'MORNING' && currentTime >= mEnd) break;
                        if (serviceShiftPref === 'AFTERNOON' && currentTime < aStart) {
                            currentTime = aStart;
                            continue;
                        }

                        const staffShiftPref = staffShifts[staff.id];
                        if (staffShiftMode === 'STRICT') {
                            if (staffShiftPref === 'MORNING' && currentTime >= mEnd) break;
                            if (staffShiftPref === 'AFTERNOON' && currentTime < aStart) {
                                currentTime = aStart;
                                continue;
                            }
                        }

                        const staffWindows = staffTimeWindowMap[staff.id];
                        if (staffWindows && staffWindows.length > 0) {
                            const fitsInWindow = staffWindows.some(w => currentTime >= w.startMinutes && (currentTime + requiredTime) <= w.endMinutes);
                            if (!fitsInWindow) {
                                const nextWin = staffWindows.find(w => w.startMinutes > currentTime);
                                if (nextWin && nextWin.startMinutes < rangeEnd) {
                                    currentTime = nextWin.startMinutes;
                                    continue;
                                } else {
                                    break;
                                }
                            }
                        }

                        const totalStaffOccupiedTime = staffOccupiedTime + (config.isConcurrent ? 0 : currentServiceBufferTime);
                        const totalPatientOccupiedTime = requiredTime + currentServiceBufferTime;

                        if (isSlotFree(sTracker, currentTime, totalStaffOccupiedTime) && isSlotFree(pTracker, currentTime, totalPatientOccupiedTime)) {
                            let machineFree = true;
                            let selectedMachine = null;

                            if (requiredMachineCode) {
                                machineFree = false;
                                const freeMachines = capableMachines.filter((machine: any) => {
                                    if (!machine.MA_MAY) return false;
                                    const mTracker = machineTracker[machine.MA_MAY as string];
                                    return isSlotFree(mTracker, currentTime, requiredTime + currentServiceBufferTime);
                                });
                                if (freeMachines.length > 0) {
                                    let minUsage = Infinity;
                                    for (const m of freeMachines) {
                                        const code = m.MA_MAY as string;
                                        const usage = machineUsageCount[code] || 0;
                                        if (usage < minUsage) minUsage = usage;
                                    }
                                    const leastUsedMachines = freeMachines.filter(
                                        (m: any) => (machineUsageCount[m.MA_MAY as string] || 0) === minUsage
                                    );
                                    selectedMachine = leastUsedMachines[Math.floor(Math.random() * leastUsedMachines.length)];
                                    machineFree = true;
                                }
                            }

                            if (machineFree) {
                                return { time: currentTime, machine: selectedMachine };
                            }
                        }
                        currentTime += 1;
                    }
                    return null;
                };

                for (const staff of capableStaff) {
                    const sShiftPref = staffShifts[staff.id];
                    let found: { time: number; machine: any } | null = null;
                    let matchesStaffShift = true;

                    if (staffShiftMode === 'FLEXIBLE' && sShiftPref === 'MORNING') {
                        found = searchStaffInRange(staff, mStart, mEnd);
                        if (!found) {
                            found = searchStaffInRange(staff, aStart, aEnd);
                            matchesStaffShift = false;
                        }
                    } else if (staffShiftMode === 'FLEXIBLE' && sShiftPref === 'AFTERNOON') {
                        found = searchStaffInRange(staff, aStart, aEnd);
                        if (!found) {
                            found = searchStaffInRange(staff, mStart, mEnd);
                            matchesStaffShift = false;
                        }
                    } else {
                        found = searchStaffInRange(staff, mStart, aEnd);
                    }

                    if (found) {
                        candidateSlots.push({
                            staff,
                            time: found.time,
                            machine: found.machine,
                            isTargetStaff: targetIds.includes(staff.id),
                            matchesStaffShift,
                            hasDoctorWindow: !!(staffTimeWindowMap[staff.id] && staffTimeWindowMap[staff.id].length > 0),
                            hasAffinity: previouslyAssignedStaffIds.has(staff.id),
                        });
                    }
                }

                if (candidateSlots.length > 0) {
                    candidateSlots.sort((a, b) => {
                        for (const rule of priorityRules) {
                            if (!rule.enabled) continue;
                            if (rule.key === 'SERVICE_STAFF_MAPPING' && targetIds.length > 0) {
                                if (a.isTargetStaff !== b.isTargetStaff) return a.isTargetStaff ? -1 : 1;
                            } else if (rule.key === 'DOCTOR_TIME_RANGE') {
                                if (a.hasDoctorWindow !== b.hasDoctorWindow) return a.hasDoctorWindow ? -1 : 1;
                            } else if (rule.key === 'STAFF_SHIFT') {
                                if (a.matchesStaffShift !== b.matchesStaffShift) return a.matchesStaffShift ? -1 : 1;
                            }
                        }
                        if (a.hasAffinity !== b.hasAffinity) return a.hasAffinity ? -1 : 1;
                        return a.time - b.time;
                    });
                    chosenStaffForEarliest = candidateSlots[0].staff;
                    earliestGlobalTime = candidateSlots[0].time;
                    chosenMachineForEarliest = candidateSlots[0].machine;
                }
            } else {
                for (const staff of capableStaff) {
                    const sTracker = staffTracker[staff.id];
                    const pTracker = patientTracker[ma_ba];
                    
                    let currentTime = minStartMinutes;
                    while (currentTime < aEnd) { 
                        // Bỏ qua giờ nghỉ trưa
                        if (currentTime + requiredTime > mEnd && currentTime < aStart) {
                            currentTime = aStart;
                        }

                        // Nếu nhảy qua aEnd thì dừng
                        if (currentTime + requiredTime > aEnd) {
                            break;
                        }

                        // Ràng buộc giờ hẹn của Bệnh nhân (VD: Ra viện lúc 10h)
                        if (patientConstraint && currentTime + requiredTime > patientConstraint.endMinutes) {
                            break; // Đã vượt quá giờ giới hạn kết thúc của bệnh nhân
                        }

                        // Ưu tiên Sáng/Chiều theo cấu hình
                        const shiftPref = patientShifts[ma_ba];
                        if (shiftPref === 'MORNING' && currentTime >= mEnd) {
                            break; // Hết giờ sáng thì dừng tìm cho nhân viên này
                        }
                        if (shiftPref === 'AFTERNOON' && currentTime < aStart) {
                            currentTime = aStart; // Nhảy thẳng đến giờ chiều
                            continue;
                        }

                        // Ưu tiên Sáng/Chiều theo cấu hình Dịch vụ
                        const serviceShiftPref = resolvedServiceShifts[task.ten_dich_vu] || resolvedServiceShifts[task.ma_dich_vu];
                        if (serviceShiftPref === 'MORNING' && currentTime >= mEnd) {
                            break; // Dịch vụ này chỉ làm buổi sáng
                        }
                        if (serviceShiftPref === 'AFTERNOON' && currentTime < aStart) {
                            currentTime = aStart; // Nhảy thẳng đến giờ chiều cho dịch vụ này
                            continue;
                        }

                        // Ưu tiên Sáng/Chiều theo cấu hình Nhân viên & Chế độ staffShiftMode (STRICT vs FLEXIBLE)
                        const staffShiftPref = staffShifts[staff.id];
                        if (staffShiftPref === 'MORNING') {
                            if (staffShiftMode === 'STRICT' && currentTime >= mEnd) {
                                break; // Cố định ca: Hết giờ sáng thì dừng tìm cho nhân viên này
                            }
                        }
                        if (staffShiftPref === 'AFTERNOON') {
                            if (staffShiftMode === 'STRICT' && currentTime < aStart) {
                                currentTime = aStart; // Cố định ca: Nhảy đến buổi chiều cho nhân viên này
                                continue;
                            }
                        }

                        // Ràng buộc khung giờ làm việc theo giờ của Bác sĩ / Nhân viên (doctorTimeRanges)
                        const staffWindows = staffTimeWindowMap[staff.id];
                        if (staffWindows && staffWindows.length > 0) {
                            const fitsInWindow = staffWindows.some(w => currentTime >= w.startMinutes && (currentTime + requiredTime) <= w.endMinutes);
                            if (!fitsInWindow) {
                                // Tìm khung giờ tiếp theo của nhân viên này bắt đầu sau currentTime
                                const nextWin = staffWindows.find(w => w.startMinutes > currentTime);
                                if (nextWin) {
                                    currentTime = nextWin.startMinutes;
                                    continue;
                                } else {
                                    // Đã hết khung giờ làm việc của nhân viên này trong ngày
                                    break;
                                }
                            }
                        }

                        // Tính tổng thời gian chiếm dụng (bao gồm cả buffer time) để check khoảng trống thực sự
                        const totalStaffOccupiedTime = staffOccupiedTime + (config.isConcurrent ? 0 : currentServiceBufferTime);
                        const totalPatientOccupiedTime = requiredTime + currentServiceBufferTime;

                        // Điều kiện 1 & 2: Nhân viên rảnh và Bệnh nhân rảnh (tính cả thời gian nghỉ)
                        if (isSlotFree(sTracker, currentTime, totalStaffOccupiedTime) && isSlotFree(pTracker, currentTime, totalPatientOccupiedTime)) {
                            
                            // Điều kiện 3: Máy móc rảnh (nếu cần)
                            let machineFree = true;
                            let selectedMachine = null;
                            
                            if (requiredMachineCode) {
                                machineFree = false;
                                // Tìm tất cả các máy rảnh trong số các máy phù hợp (máy luôn bị giam đủ thời gian + buffer)
                                const freeMachines = capableMachines.filter((machine: any) => {
                                    if (!machine.MA_MAY) return false;
                                    const mTracker = machineTracker[machine.MA_MAY as string];
                                    return isSlotFree(mTracker, currentTime, requiredTime + currentServiceBufferTime);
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

                            if (machineFree) {
                                if (previouslyAssignedStaffIds.has(staff.id)) {
                                    if (currentTime < earliestPriorityTime) {
                                        earliestPriorityTime = currentTime;
                                        chosenStaffForPriority = staff;
                                        chosenMachineForPriority = selectedMachine;
                                    }
                                } else {
                                    if (currentTime < earliestGlobalTime) {
                                        earliestGlobalTime = currentTime;
                                        chosenStaffForEarliest = staff;
                                        chosenMachineForEarliest = selectedMachine;
                                    }
                                }
                                break; // Tìm được giờ sớm nhất cho nhân viên này thì dừng vòng lặp while
                            }
                        }
                        // Nhảy 1 phút một lần để check lại
                        currentTime += 1;
                    }
                }
            }
            
            let finalStaff = null;
            let finalTime = 24 * 60;
            let finalMachine = null;

            // Ưu tiên tuyệt đối Nhân viên đã từng thực hiện dịch vụ cho Bệnh nhân này trong ngày (ở luồng cũ hoặc fallback ở luồng mới)
            if (chosenStaffForPriority && earliestPriorityTime < 24 * 60) {
                finalStaff = chosenStaffForPriority;
                finalTime = earliestPriorityTime;
                finalMachine = chosenMachineForPriority;
            } else if (chosenStaffForEarliest && earliestGlobalTime < 24 * 60) {
                finalStaff = chosenStaffForEarliest;
                finalTime = earliestGlobalTime;
                finalMachine = chosenMachineForEarliest;
            }

            if (finalStaff && finalTime < 24 * 60) {
                // Đánh dấu nhân viên này đã thực hiện cho bệnh nhân
                if (!patientAssignedStaff[ma_ba]) {
                    patientAssignedStaff[ma_ba] = new Set();
                }
                patientAssignedStaff[ma_ba].add(finalStaff.id);

                // Book the slot
                const endTime = finalTime + requiredTime;
                
                // Bác sĩ chỉ bị giam khoảng staffOccupiedTime, cộng thêm bufferTime nếu không phải làm song song
                staffTracker[finalStaff.id].push({ start: finalTime, end: finalTime + staffOccupiedTime + (config.isConcurrent ? 0 : currentServiceBufferTime) });
                
                // Bệnh nhân vẫn tính đủ buffer time
                patientTracker[ma_ba].push({ start: finalTime, end: endTime + currentServiceBufferTime }); 
                
                // Máy móc bị giam 100% thời gian (kể cả làm song song), cộng thêm buffer time để máy được vệ sinh/nghỉ ngơi
                if (finalMachine && finalMachine.MA_MAY) {
                    machineTracker[finalMachine.MA_MAY as string].push({ start: finalTime, end: endTime + currentServiceBufferTime });
                    machineUsageCount[finalMachine.MA_MAY as string] = (machineUsageCount[finalMachine.MA_MAY as string] || 0) + 1;
                }

                let lyDoChia = '';
                const isTargetStaff = targetIds.includes(finalStaff.id);
                const machineInfo = finalMachine ? `; Máy: ${finalMachine.TEN_BV || finalMachine.TEN_TB || finalMachine.MA_MAY}` : '';
                if (isTargetStaff) {
                    const prioTag = enableAdvancedPriority ? ` [${formatPriorityBadge(priorityRules, 'SERVICE_STAFF_MAPPING')}]` : '';
                    lyDoChia = `Chỉ định đích danh cho ${finalStaff.ho_ten}${prioTag}; Khung giờ: ${formatTime(finalTime)} - ${formatTime(endTime)}${machineInfo}`;
                } else if (targetIds.length > 0) {
                    lyDoChia = `San sẻ ca cho ${finalStaff.ho_ten} theo CCHN (Nhân sự gán đích danh đã kín ca/hết giờ); Khung giờ: ${formatTime(finalTime)} - ${formatTime(endTime)}${machineInfo}`;
                } else {
                    lyDoChia = `Tự động xếp theo CCHN (PVHN phù hợp); Khung giờ: ${formatTime(finalTime)} - ${formatTime(endTime)}${machineInfo}`;
                }

                scheduledResults.push({
                    ...task,
                    ngay_yl,
                    nguoi_thuc_hien: finalStaff.ho_ten,
                    ma_nv: finalStaff.ma_nv,
                    cchn: (finalStaff.certificates && finalStaff.certificates.length > 0) ? finalStaff.certificates[0].so_cchn : '',
                    ma_may: finalMachine ? finalMachine.MA_MAY : '',
                    ten_may: finalMachine ? (finalMachine.TEN_BV || finalMachine.TEN_TB) : '',
                    bat_dau: formatTime(finalTime),
                    ket_thuc: formatTime(endTime),
                    ly_do_chia: lyDoChia,
                    _startMinutes: finalTime // used for sorting later
                });
            } else if (enableAdvancedPriority) {
                const diag = diagnoseSchedulingFailure({
                    rules: priorityRules,
                    task,
                    ma_ba,
                    capableStaff,
                    capableMachines,
                    requiredMachineCode,
                    minStartMinutes,
                    requiredTime,
                    staffOccupiedTime,
                    currentServiceBufferTime,
                    isConcurrent: !!config.isConcurrent,
                    mStart,
                    mEnd,
                    aStart,
                    aEnd,
                    patientConstraint,
                    serviceShiftPref: serviceShiftPrefForTask,
                    patientShiftPref: patientShiftPrefForTask,
                    staffShifts,
                    staffShiftMode,
                    staffTimeWindowMap,
                    targetIds,
                    isStrictMapping: isStrict,
                    rawCapableStaff,
                    staffTracker,
                    patientTracker,
                    machineTracker,
                    excludedTier1Staff,
                });
                failedResults.push({
                    ...task,
                    ngay_yl,
                    failedPriority: diag.failedPriority,
                    error: diag.error,
                });
            } else {
                const capableNames = capableStaff.map(s => s.ho_ten).join(', ');
                let failureReason = '';
                if (patientConstraint) {
                    failureReason = `Không thể hoàn thành trước ${formatTime(patientConstraint.endMinutes)} theo yêu cầu hẹn giờ của BN (${patientConstraint.note || 'Hẹn giờ ra viện/chuyển khoa'}) do các nhân sự có CCHN (${capableNames}) đã kín lịch trước giờ này hoặc bệnh nhân trùng lịch DVKT khác.`;
                } else if (isStrict && targetIds.length > 0) {
                    failureReason = `[Chế độ Cố định cứng]: Chỉ định riêng cho [${capableNames}], nhưng các nhân sự này đã kín toàn bộ lịch làm việc trong ngày. Hệ thống dừng không san sẻ cho người khác.`;
                } else {
                    const serviceShiftPref = resolvedServiceShifts[task.ten_dich_vu] || resolvedServiceShifts[task.ma_dich_vu];
                    const pPref = patientShifts[ma_ba];
                    if (serviceShiftPref === 'MORNING' || pPref === 'MORNING') {
                        failureReason = `Đã kín lịch hoặc không có máy trống trong buổi Sáng theo cấu hình ưu tiên (Nhân sự có CCHN: ${capableNames}).`;
                    } else if (serviceShiftPref === 'AFTERNOON' || pPref === 'AFTERNOON') {
                        failureReason = `Đã kín lịch hoặc không có máy trống trong buổi Chiều theo cấu hình ưu tiên (Nhân sự có CCHN: ${capableNames}).`;
                    } else {
                        failureReason = `Đã kín lịch trong toàn bộ khung giờ làm việc của các nhân sự có CCHN (${capableNames})${requiredMachineCode ? ` hoặc máy móc (${requiredMachineCode}) đã kín lịch` : ''}.`;
                    }
                }
                failedResults.push({ ...task, ngay_yl, error: failureReason });
            }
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
