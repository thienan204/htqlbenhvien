import {
    PriorityKey,
    PriorityRuleItem,
    PRIORITY_META_MAP,
    normalizePriorityConfig,
} from '@/app/clinical-scheduling/_lib/priorityConfig';

export interface TimeInterval {
    start: number;
    end: number;
}

export interface DiagnosticResult {
    hasConflict: boolean;
    failedPriority: string;
    error: string;
}

export interface ExcludedTier1StaffInfo {
    ho_ten: string;
    ma_nv: string;
    reason: string;
}

export function formatTimeMin(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

export function isSlotFreeHelper(tracker: TimeInterval[], startSlot: number, duration: number): boolean {
    const endSlot = startSlot + duration;
    for (const busy of tracker) {
        if (startSlot < busy.end && endSlot > busy.start) {
            return false;
        }
    }
    return true;
}

export function isPriorityEnabled(rules: PriorityRuleItem[], key: PriorityKey): boolean {
    const found = rules.find(r => r.key === key);
    return found ? found.enabled : true;
}

export function getEnabledPriorityRankMap(rules: PriorityRuleItem[]): Record<PriorityKey, number> {
    const normalized = normalizePriorityConfig(rules);
    const rankMap: Record<string, number> = {};
    let rank = 1;
    for (const item of normalized) {
        if (item.enabled) {
            rankMap[item.key] = rank++;
        } else {
            rankMap[item.key] = 999;
        }
    }
    return rankMap as Record<PriorityKey, number>;
}

export function formatPriorityBadge(rules: PriorityRuleItem[], key: PriorityKey): string {
    const rankMap = getEnabledPriorityRankMap(rules);
    const rank = rankMap[key];
    const meta = PRIORITY_META_MAP[key];
    if (!meta) return key;
    return rank < 999 ? `Ưu tiên #${rank}: ${meta.shortLabel}` : meta.shortLabel;
}

/**
 * Nạp các lịch đã lưu từ DB vào trackers theo đúng staff.id (ánh xạ từ ma_nv -> staff.id)
 */
export function preloadSavedSchedulesToTrackers(params: {
    savedSchedules: any[];
    availableStaff: any[];
    parseTimeFn: (timeStr: string) => number;
    staffTracker: Record<string, TimeInterval[]>;
    patientTracker: Record<string, TimeInterval[]>;
    machineTracker: Record<string, TimeInterval[]>;
    machineUsageCount: Record<string, number>;
    patientAssignedStaff: Record<string, Set<string>>;
}) {
    const {
        savedSchedules,
        availableStaff,
        parseTimeFn,
        staffTracker,
        patientTracker,
        machineTracker,
        machineUsageCount,
        patientAssignedStaff,
    } = params;

    if (!Array.isArray(savedSchedules) || savedSchedules.length === 0) return;

    const maNvToStaffId: Record<string, string> = {};
    availableStaff.forEach(s => {
        if (s.ma_nv) maNvToStaffId[String(s.ma_nv).trim()] = s.id;
        if (s.id) maNvToStaffId[String(s.id).trim()] = s.id;
    });

    for (const saved of savedSchedules) {
        const sStart = parseTimeFn(saved.bat_dau);
        const sEnd = parseTimeFn(saved.ket_thuc);
        if (sEnd <= sStart) continue;

        const rawMaNv = saved.ma_nv ? String(saved.ma_nv).trim() : '';
        const resolvedStaffId = (rawMaNv && maNvToStaffId[rawMaNv]) || rawMaNv;
        const ma_may = saved.ma_may ? String(saved.ma_may).trim() : '';
        const ma_ba = saved.ma_ba ? String(saved.ma_ba).trim() : '';

        if (resolvedStaffId) {
            if (!staffTracker[resolvedStaffId]) staffTracker[resolvedStaffId] = [];
            staffTracker[resolvedStaffId].push({ start: sStart, end: sEnd });
            if (ma_ba) {
                if (!patientAssignedStaff[ma_ba]) patientAssignedStaff[ma_ba] = new Set();
                patientAssignedStaff[ma_ba].add(resolvedStaffId);
            }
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
    }
}

/**
 * Tìm nhân sự trong khoa CÓ CCHN phù hợp với dịch vụ nhưng đã bị loại ở Tầng 1
 * (VD: đang tắt "Thực hiện DVKT", báo nghỉ, hoặc chưa xác nhận điểm danh).
 */
export function findExcludedTier1StaffWithMatchingCCHN(params: {
    rawStaff: any[];
    availableStaffIds: Set<string>;
    ma_dich_vu: string;
    requiredScopes: string[];
    requireAttendance: boolean;
}): ExcludedTier1StaffInfo[] {
    const { rawStaff, availableStaffIds, ma_dich_vu, requiredScopes, requireAttendance } = params;
    const excluded: ExcludedTier1StaffInfo[] = [];

    for (const staff of rawStaff) {
        if (availableStaffIds.has(staff.id)) continue;

        const trinhDoName = (staff.trinh_do_ref?.name || '').toLowerCase();
        const chucDanhName = (staff.chuc_danh_ref?.name || '').toLowerCase();
        if (trinhDoName.includes('hộ lý') || chucDanhName.includes('hộ lý')) continue;

        if (!staff.certificates || staff.certificates.length === 0) continue;

        let hasCCHNMatch = false;
        for (const cert of staff.certificates) {
            if (cert.dich_vu_ky_thuat) {
                const extraServices = cert.dich_vu_ky_thuat.split(/[,;]/).map((c: string) => c.trim()).filter(Boolean);
                if (extraServices.some((code: string) => code === ma_dich_vu || ma_dich_vu.startsWith(code))) {
                    hasCCHNMatch = true;
                    break;
                }
            }
            if (cert.scopes && cert.scopes.length > 0) {
                const certScopes = cert.scopes.map((sc: any) => sc.ma_pham_vi);
                if (requiredScopes.some(req => certScopes.includes(req))) {
                    hasCCHNMatch = true;
                    break;
                }
            }
        }

        if (!hasCCHNMatch) continue;

        const todayAttendance = staff.attendances?.[0];
        const attRec = staff.attendanceRecords?.[0];
        let reason = 'chưa đủ điều kiện điểm danh';

        if (todayAttendance) {
            const statusName = (todayAttendance.status_ref?.name || '').toLowerCase();
            const statusCode = (todayAttendance.status_ref?.code || '').toUpperCase();
            if (
                (statusName.includes('nghỉ') || statusName.includes('học') || statusCode.includes('NGHI_') || statusCode === 'DI_HOC') &&
                !['NGHI_BU_NUA_NGAY', 'NGHI_PHEP_NUA_NGAY'].includes(statusCode)
            ) {
                reason = `đang báo "${todayAttendance.status_ref?.name || statusCode}"`;
            } else if (todayAttendance.is_thuc_hien_dvkt === false) {
                reason = 'đang TẮT công tắc "Thực hiện DVKT"';
            }
        } else if (requireAttendance) {
            reason = 'chưa xác nhận điểm danh ngày này';
        } else if (attRec?.code) {
            reason = `bảng chấm công ghi "${attRec.code}"`;
        }

        excluded.push({
            ho_ten: staff.ho_ten,
            ma_nv: staff.ma_nv || '',
            reason,
        });
    }

    return excluded;
}

export function formatTier1Hint(excludedStaff: ExcludedTier1StaffInfo[]): string {
    if (!excludedStaff || excludedStaff.length === 0) return '';
    const preview = excludedStaff
        .slice(0, 4)
        .map(s => `${s.ho_ten} (${s.reason})`)
        .join(', ');
    const extra = excludedStaff.length > 4 ? ` và ${excludedStaff.length - 4} người khác` : '';
    return ` [Lưu ý Tầng 1 - Tab Người thực hiện: ${preview}${extra} có CCHN phù hợp nhưng không được bật làm DVKT/đang nghỉ]`;
}

/**
 * Kiểm tra xem có bất kỳ khung thời gian lý thuyết nào hợp lệ (bỏ qua bận rộn hiện tại) cho 1 nhân sự hay không.
 */
function hasTheoreticalSlotForStaff(params: {
    staffId: string;
    minStartMinutes: number;
    requiredTime: number;
    mStart: number;
    mEnd: number;
    aStart: number;
    aEnd: number;
    patientConstraint?: { startMinutes: number; endMinutes: number; note: string };
    serviceShiftPref?: string;
    patientShiftPref?: string;
    staffShiftPref?: string;
    staffShiftMode: string;
    staffWindows?: { startMinutes: number; endMinutes: number }[];
}): { valid: boolean; blockedReasons: Set<PriorityKey | 'TIME_LIMIT'> } {
    const {
        minStartMinutes,
        requiredTime,
        mEnd,
        aStart,
        aEnd,
        patientConstraint,
        serviceShiftPref,
        patientShiftPref,
        staffShiftPref,
        staffShiftMode,
        staffWindows,
    } = params;

    const blockedReasons = new Set<PriorityKey | 'TIME_LIMIT'>();
    let t = minStartMinutes;

    while (t < aEnd) {
        if (t + requiredTime > mEnd && t < aStart) {
            t = aStart;
        }
        if (t + requiredTime > aEnd) {
            blockedReasons.add('TIME_LIMIT');
            break;
        }
        if (patientConstraint && t + requiredTime > patientConstraint.endMinutes) {
            blockedReasons.add('PATIENT_TIME_CONSTRAINT');
            break;
        }
        if (patientShiftPref === 'MORNING' && t >= mEnd) {
            blockedReasons.add('PATIENT_SHIFT');
            break;
        }
        if (patientShiftPref === 'AFTERNOON' && t < aStart) {
            blockedReasons.add('PATIENT_SHIFT');
            t = aStart;
            continue;
        }
        if (serviceShiftPref === 'MORNING' && t >= mEnd) {
            blockedReasons.add('SERVICE_SHIFT');
            break;
        }
        if (serviceShiftPref === 'AFTERNOON' && t < aStart) {
            blockedReasons.add('SERVICE_SHIFT');
            t = aStart;
            continue;
        }
        if (staffShiftMode === 'STRICT') {
            if (staffShiftPref === 'MORNING' && t >= mEnd) {
                blockedReasons.add('STAFF_SHIFT');
                break;
            }
            if (staffShiftPref === 'AFTERNOON' && t < aStart) {
                blockedReasons.add('STAFF_SHIFT');
                t = aStart;
                continue;
            }
        }
        if (staffWindows && staffWindows.length > 0) {
            const fitsInWindow = staffWindows.some(w => t >= w.startMinutes && t + requiredTime <= w.endMinutes);
            if (!fitsInWindow) {
                blockedReasons.add('DOCTOR_TIME_RANGE');
                const nextWin = staffWindows.find(w => w.startMinutes > t);
                if (nextWin) {
                    t = nextWin.startMinutes;
                    continue;
                } else {
                    break;
                }
            }
        }

        // Tìm thấy ít nhất 1 phút hợp lệ về mặt quy tắc!
        return { valid: true, blockedReasons };
    }

    return { valid: false, blockedReasons };
}

/**
 * Kiểm tra xung đột trực tiếp giữa các Tùy chọn Ưu tiên Tầng 2 trước khi tìm slot
 */
export function detectPreSchedulingConflicts(params: {
    rules: PriorityRuleItem[];
    capableStaff: any[];
    minStartMinutes: number;
    prescriptionMinStart?: number;
    requiredTime: number;
    mStart: number;
    mEnd: number;
    aStart: number;
    aEnd: number;
    patientConstraint?: { startMinutes: number; endMinutes: number; note: string };
    serviceShiftPref?: string;
    patientShiftPref?: string;
    staffShifts: Record<string, string>;
    staffShiftMode: string;
    staffTimeWindowMap: Record<string, { startMinutes: number; endMinutes: number }[]>;
    targetIds: string[];
    isStrictMapping: boolean;
    excludedTier1Staff: ExcludedTier1StaffInfo[];
}): DiagnosticResult | null {
    const {
        rules,
        capableStaff,
        minStartMinutes,
        prescriptionMinStart,
        requiredTime,
        mStart,
        mEnd,
        aStart,
        aEnd,
        patientConstraint,
        serviceShiftPref,
        patientShiftPref,
        staffShifts,
        staffShiftMode,
        staffTimeWindowMap,
        targetIds,
        isStrictMapping,
        excludedTier1Staff,
    } = params;

    const t1Hint = formatTier1Hint(excludedTier1Staff);

    // 1. Xung đột Ca Dịch vụ vs Ca Bệnh nhân
    if (serviceShiftPref && patientShiftPref && serviceShiftPref !== patientShiftPref) {
        const sLabel = formatPriorityBadge(rules, 'SERVICE_SHIFT');
        const pLabel = formatPriorityBadge(rules, 'PATIENT_SHIFT');
        return {
            hasConflict: true,
            failedPriority: 'Xung đột ưu tiên',
            error: `[${sLabel}] chọn buổi ${serviceShiftPref === 'MORNING' ? 'Sáng' : 'Chiều'} nhưng [${pLabel}] lại chọn buổi ${patientShiftPref === 'MORNING' ? 'Sáng' : 'Chiều'} → Hai ưu tiên triệt tiêu nhau, không có khung giờ chung.`,
        };
    }

    // 2. Xung đột Giờ hẹn BN vs Ca Dịch vụ / Ca Bệnh nhân buổi Chiều
    if (patientConstraint) {
        if (patientConstraint.endMinutes <= aStart && serviceShiftPref === 'AFTERNOON') {
            return {
                hasConflict: true,
                failedPriority: 'Xung đột ưu tiên',
                error: `[${formatPriorityBadge(rules, 'PATIENT_TIME_CONSTRAINT')}] yêu cầu xong trước ${formatTimeMin(patientConstraint.endMinutes)}, nhưng [${formatPriorityBadge(rules, 'SERVICE_SHIFT')}] lại ép làm buổi Chiều (từ ${formatTimeMin(aStart)}) → Không thể thực hiện đồng thời.`,
            };
        }
        if (patientConstraint.endMinutes <= aStart && patientShiftPref === 'AFTERNOON') {
            return {
                hasConflict: true,
                failedPriority: 'Xung đột ưu tiên',
                error: `[${formatPriorityBadge(rules, 'PATIENT_TIME_CONSTRAINT')}] yêu cầu xong trước ${formatTimeMin(patientConstraint.endMinutes)}, nhưng [${formatPriorityBadge(rules, 'PATIENT_SHIFT')}] lại ép làm buổi Chiều (từ ${formatTimeMin(aStart)}) → Không thể thực hiện đồng thời.`,
            };
        }
        if (prescriptionMinStart && prescriptionMinStart + requiredTime > patientConstraint.endMinutes) {
            return {
                hasConflict: true,
                failedPriority: 'Giờ hẹn BN',
                error: `[${formatPriorityBadge(rules, 'PATIENT_TIME_CONSTRAINT')}] yêu cầu xong trước ${formatTimeMin(patientConstraint.endMinutes)}, nhưng Giờ Y lệnh chỉ định là ${formatTimeMin(prescriptionMinStart)} (+ ${requiredTime} phút thực hiện = ${formatTimeMin(prescriptionMinStart + requiredTime)}) → Quá giờ hẹn của bệnh nhân.`,
            };
        }
        if (patientConstraint.endMinutes - Math.max(mStart, patientConstraint.startMinutes) < requiredTime) {
            return {
                hasConflict: true,
                failedPriority: 'Giờ hẹn BN',
                error: `[${formatPriorityBadge(rules, 'PATIENT_TIME_CONSTRAINT')}] có khoảng giờ (${formatTimeMin(patientConstraint.startMinutes)} - ${formatTimeMin(patientConstraint.endMinutes)}) ngắn hơn thời lượng DVKT (${requiredTime} phút).`,
            };
        }
    }

    // 3. Quét lý thuyết xem có ít nhất 1 nhân sự có khung giờ hợp lệ không
    let anyStaffValid = false;
    const staffBlockDetails: string[] = [];

    for (const staff of capableStaff) {
        const res = hasTheoreticalSlotForStaff({
            staffId: staff.id,
            minStartMinutes,
            requiredTime,
            mStart,
            mEnd,
            aStart,
            aEnd,
            patientConstraint,
            serviceShiftPref,
            patientShiftPref,
            staffShiftPref: staffShifts[staff.id],
            staffShiftMode,
            staffWindows: staffTimeWindowMap[staff.id],
        });

        if (res.valid) {
            anyStaffValid = true;
            break;
        } else {
            const reasonsText: string[] = [];
            if (res.blockedReasons.has('DOCTOR_TIME_RANGE')) {
                const wins = (staffTimeWindowMap[staff.id] || []).map(w => `${formatTimeMin(w.startMinutes)}-${formatTimeMin(w.endMinutes)}`).join(', ');
                reasonsText.push(`khung giờ riêng BS [${wins}] không khớp với ca/giờ y lệnh`);
            }
            if (res.blockedReasons.has('STAFF_SHIFT')) {
                const sh = staffShifts[staff.id] === 'MORNING' ? 'Sáng' : 'Chiều';
                reasonsText.push(`cố định chỉ làm buổi ${sh}`);
            }
            if (res.blockedReasons.has('SERVICE_SHIFT')) {
                reasonsText.push(`chặn bởi ca ${serviceShiftPref === 'MORNING' ? 'Sáng' : 'Chiều'} của DVKT`);
            }
            if (res.blockedReasons.has('PATIENT_SHIFT')) {
                reasonsText.push(`chặn bởi ca ${patientShiftPref === 'MORNING' ? 'Sáng' : 'Chiều'} của BN`);
            }
            if (res.blockedReasons.has('PATIENT_TIME_CONSTRAINT') && patientConstraint) {
                reasonsText.push(`không kịp xong trước giờ hẹn ${formatTimeMin(patientConstraint.endMinutes)}`);
            }
            if (res.blockedReasons.has('TIME_LIMIT')) {
                reasonsText.push(`giờ chỉ định (${formatTimeMin(minStartMinutes)}) + ${requiredTime}p vượt quá giờ đóng cửa (${formatTimeMin(aEnd)})`);
            }
            staffBlockDetails.push(`${staff.ho_ten}: ${reasonsText.join('; ') || 'không có khung giờ hợp lệ'}`);
        }
    }

    if (!anyStaffValid) {
        const prefix = isStrictMapping && targetIds.length > 0
            ? `[${formatPriorityBadge(rules, 'SERVICE_STAFF_MAPPING')} - Cố định cứng]`
            : 'Xung đột giữa các ưu tiên đang bật';
        return {
            hasConflict: true,
            failedPriority: 'Xung đột ưu tiên',
            error: `${prefix}: Không có nhân sự nào có khung giờ hợp lệ để xếp ca này (${staffBlockDetails.join(' | ')}).${t1Hint}`,
        };
    }

    return null;
}

/**
 * Truy vết nguyên nhân thất bại chi tiết sau khi đã chạy xếp lịch mà không tìm được slot trống
 */
export function diagnoseSchedulingFailure(params: {
    rules: PriorityRuleItem[];
    task: any;
    ma_ba: string;
    capableStaff: any[];
    capableMachines: any[];
    requiredMachineCode: string | null;
    minStartMinutes: number;
    requiredTime: number;
    staffOccupiedTime: number;
    currentServiceBufferTime: number;
    isConcurrent: boolean;
    mStart: number;
    mEnd: number;
    aStart: number;
    aEnd: number;
    patientConstraint?: { startMinutes: number; endMinutes: number; note: string };
    serviceShiftPref?: string;
    patientShiftPref?: string;
    staffShifts: Record<string, string>;
    staffShiftMode: string;
    staffTimeWindowMap: Record<string, { startMinutes: number; endMinutes: number }[]>;
    targetIds: string[];
    isStrictMapping: boolean;
    rawCapableStaff: any[];
    staffTracker: Record<string, TimeInterval[]>;
    patientTracker: Record<string, TimeInterval[]>;
    machineTracker: Record<string, TimeInterval[]>;
    excludedTier1Staff: ExcludedTier1StaffInfo[];
}): { failedPriority: string; error: string } {
    const {
        rules,
        ma_ba,
        capableStaff,
        capableMachines,
        requiredMachineCode,
        minStartMinutes,
        requiredTime,
        staffOccupiedTime,
        currentServiceBufferTime,
        isConcurrent,
        mStart,
        mEnd,
        aStart,
        aEnd,
        patientConstraint,
        serviceShiftPref,
        patientShiftPref,
        staffShifts,
        staffShiftMode,
        staffTimeWindowMap,
        targetIds,
        isStrictMapping,
        rawCapableStaff,
        staffTracker,
        patientTracker,
        machineTracker,
        excludedTier1Staff,
    } = params;

    const totalStaffOcc = staffOccupiedTime + (isConcurrent ? 0 : currentServiceBufferTime);
    const totalPatOcc = requiredTime + currentServiceBufferTime;
    const pTracker = patientTracker[ma_ba] || [];
    const t1Hint = formatTier1Hint(excludedTier1Staff);

    let totalStaffBusyMinutes = 0;
    let totalPatientBusyMinutes = 0;
    let totalMachineBusyMinutes = 0;
    let totalAllowedValidMinutes = 0;
    const perStaffSummaries: string[] = [];

    for (const staff of capableStaff) {
        const sTracker = staffTracker[staff.id] || [];
        const sWindows = staffTimeWindowMap[staff.id];
        const sShiftPref = staffShifts[staff.id];

        let staffAllowed = 0;
        let staffBusy = 0;
        let patBusy = 0;
        let macBusy = 0;

        let t = minStartMinutes;
        while (t < aEnd) {
            if (t + requiredTime > mEnd && t < aStart) {
                t = aStart;
            }
            if (t + requiredTime > aEnd) break;
            if (patientConstraint && t + requiredTime > patientConstraint.endMinutes) break;
            if (patientShiftPref === 'MORNING' && t >= mEnd) break;
            if (patientShiftPref === 'AFTERNOON' && t < aStart) { t = aStart; continue; }
            if (serviceShiftPref === 'MORNING' && t >= mEnd) break;
            if (serviceShiftPref === 'AFTERNOON' && t < aStart) { t = aStart; continue; }
            if (staffShiftMode === 'STRICT') {
                if (sShiftPref === 'MORNING' && t >= mEnd) break;
                if (sShiftPref === 'AFTERNOON' && t < aStart) { t = aStart; continue; }
            }
            if (sWindows && sWindows.length > 0) {
                const fits = sWindows.some(w => t >= w.startMinutes && t + requiredTime <= w.endMinutes);
                if (!fits) {
                    const nextW = sWindows.find(w => w.startMinutes > t);
                    if (nextW) { t = nextW.startMinutes; continue; }
                    else break;
                }
            }

            staffAllowed++;
            const sFree = isSlotFreeHelper(sTracker, t, totalStaffOcc);
            const pFree = isSlotFreeHelper(pTracker, t, totalPatOcc);
            let mFree = true;
            if (requiredMachineCode) {
                mFree = capableMachines.some((m: any) => m.MA_MAY && isSlotFreeHelper(machineTracker[m.MA_MAY] || [], t, totalPatOcc));
            }

            if (!sFree) staffBusy++;
            if (!pFree) patBusy++;
            if (!mFree) macBusy++;
            t++;
        }

        totalAllowedValidMinutes += staffAllowed;
        totalStaffBusyMinutes += staffBusy;
        totalPatientBusyMinutes += patBusy;
        totalMachineBusyMinutes += macBusy;

        if (staffAllowed === 0) {
            perStaffSummaries.push(`${staff.ho_ten} (không có giờ khớp ưu tiên)`);
        } else if (staffBusy >= staffAllowed) {
            perStaffSummaries.push(`${staff.ho_ten} (kín toàn bộ ${staffAllowed} phút hợp lệ)`);
        } else if (macBusy > 0 && staffBusy + macBusy >= staffAllowed) {
            perStaffSummaries.push(`${staff.ho_ten} (kín máy ${requiredMachineCode})`);
        } else if (patBusy > 0) {
            perStaffSummaries.push(`${staff.ho_ten} (rảnh nhưng BN trùng giờ DVKT khác)`);
        } else {
            perStaffSummaries.push(`${staff.ho_ten} (lệch pha rảnh giữa BS/BN/Máy)`);
        }
    }

    // Kiểm tra xem nếu BỎ các ràng buộc Tầng 2 (chỉ check giờ khoa + tracker thực tế) thì có xếp được ở buổi/giờ khác không!
    const findRelaxedFreeStaff = (opts: { ignoreShiftPref?: boolean; ignoreDoctorWindow?: boolean; ignorePatientConstraint?: boolean }) => {
        const freeNames: string[] = [];
        for (const staff of capableStaff) {
            const sTracker = staffTracker[staff.id] || [];
            const sWindows = opts.ignoreDoctorWindow ? undefined : staffTimeWindowMap[staff.id];
            const sShiftPref = staffShifts[staff.id];
            let t = minStartMinutes;
            while (t < aEnd) {
                if (t + requiredTime > mEnd && t < aStart) t = aStart;
                if (t + requiredTime > aEnd) break;
                if (!opts.ignorePatientConstraint && patientConstraint && t + requiredTime > patientConstraint.endMinutes) break;
                if (!opts.ignoreShiftPref) {
                    if (patientShiftPref === 'MORNING' && t >= mEnd) break;
                    if (patientShiftPref === 'AFTERNOON' && t < aStart) { t = aStart; continue; }
                    if (serviceShiftPref === 'MORNING' && t >= mEnd) break;
                    if (serviceShiftPref === 'AFTERNOON' && t < aStart) { t = aStart; continue; }
                }
                if (staffShiftMode === 'STRICT' && !opts.ignoreShiftPref) {
                    if (sShiftPref === 'MORNING' && t >= mEnd) break;
                    if (sShiftPref === 'AFTERNOON' && t < aStart) { t = aStart; continue; }
                }
                if (sWindows && sWindows.length > 0) {
                    const fits = sWindows.some(w => t >= w.startMinutes && t + requiredTime <= w.endMinutes);
                    if (!fits) {
                        const nextW = sWindows.find(w => w.startMinutes > t);
                        if (nextW) { t = nextW.startMinutes; continue; } else break;
                    }
                }
                const sFree = isSlotFreeHelper(sTracker, t, totalStaffOcc);
                const pFree = isSlotFreeHelper(pTracker, t, totalPatOcc);
                const mFree = !requiredMachineCode || capableMachines.some((m: any) => m.MA_MAY && isSlotFreeHelper(machineTracker[m.MA_MAY] || [], t, totalPatOcc));
                if (sFree && pFree && mFree) {
                    freeNames.push(`${staff.ho_ten} (từ ${formatTimeMin(t)})`);
                    break;
                }
                t++;
            }
        }
        return freeNames;
    };

    // Kiểm tra ưu tiên nào đang bóp nghẹt và nếu nới ra có xếp được không:
    if (isStrictMapping && targetIds.length > 0) {
        const otherCapable = rawCapableStaff.filter(s => !targetIds.includes(s.id));
        const otherFreeNames: string[] = [];
        for (const staff of otherCapable) {
            const sTracker = staffTracker[staff.id] || [];
            let t = minStartMinutes;
            while (t < aEnd) {
                if (t + requiredTime > mEnd && t < aStart) t = aStart;
                if (t + requiredTime > aEnd) break;
                if (isSlotFreeHelper(sTracker, t, totalStaffOcc) && isSlotFreeHelper(pTracker, t, totalPatOcc)) {
                    otherFreeNames.push(`${staff.ho_ten} (lúc ${formatTimeMin(t)})`);
                    break;
                }
                t++;
            }
        }
        const badge = formatPriorityBadge(rules, 'SERVICE_STAFF_MAPPING');
        const otherHint = otherFreeNames.length > 0
            ? ` Hiện trong khoa còn [${otherFreeNames.join(', ')}] có CCHN phù hợp đang rảnh, nhưng chế độ "Cố định cứng" không cho phép san sẻ.`
            : ' Đồng thời các nhân sự khác có CCHN cũng đã kín lịch.';
        return {
            failedPriority: 'Gán cứng đích danh',
            error: `Bị chặn bởi [${badge} - Cố định cứng]: Nhân sự được gán (${perStaffSummaries.join(', ')}) đã kín toàn bộ khung giờ làm việc.${otherHint}${t1Hint}`,
        };
    }

    if (patientConstraint) {
        const relaxedNames = findRelaxedFreeStaff({ ignorePatientConstraint: true });
        const badge = formatPriorityBadge(rules, 'PATIENT_TIME_CONSTRAINT');
        const relaxHint = relaxedNames.length > 0
            ? ` Sau ${formatTimeMin(patientConstraint.endMinutes)} hiện có [${relaxedNames.join(', ')}] rảnh.`
            : '';
        return {
            failedPriority: 'Giờ hẹn BN',
            error: `Bị chặn bởi [${badge}] (yêu cầu xong trước ${formatTimeMin(patientConstraint.endMinutes)} - ${patientConstraint.note || 'Hẹn giờ'}): Trước mốc giờ này các nhân sự đều không có slot khớp (${perStaffSummaries.join(', ')}).${relaxHint}${t1Hint}`,
        };
    }

    if (serviceShiftPref === 'MORNING' || serviceShiftPref === 'AFTERNOON') {
        const relaxedNames = findRelaxedFreeStaff({ ignoreShiftPref: true });
        const badge = formatPriorityBadge(rules, 'SERVICE_SHIFT');
        const shiftText = serviceShiftPref === 'MORNING' ? 'Sáng' : 'Chiều';
        const otherShiftText = serviceShiftPref === 'MORNING' ? 'Chiều' : 'Sáng';
        const relaxHint = relaxedNames.length > 0
            ? ` Gợi ý: Buổi ${otherShiftText} còn trống [${relaxedNames.join(', ')}] — có thể cân nhắc bỏ giới hạn ca ${shiftText} của dịch vụ.`
            : '';
        return {
            failedPriority: 'Ca Dịch vụ',
            error: `Bị chặn bởi [${badge}] (giới hạn buổi ${shiftText}): Toàn bộ khung buổi ${shiftText} không thể xếp (${perStaffSummaries.join(', ')}).${relaxHint}${t1Hint}`,
        };
    }

    if (patientShiftPref === 'MORNING' || patientShiftPref === 'AFTERNOON') {
        const relaxedNames = findRelaxedFreeStaff({ ignoreShiftPref: true });
        const badge = formatPriorityBadge(rules, 'PATIENT_SHIFT');
        const shiftText = patientShiftPref === 'MORNING' ? 'Sáng' : 'Chiều';
        const otherShiftText = patientShiftPref === 'MORNING' ? 'Chiều' : 'Sáng';
        const relaxHint = relaxedNames.length > 0
            ? ` Gợi ý: Buổi ${otherShiftText} còn trống [${relaxedNames.join(', ')}] — có thể chuyển hoặc bỏ ưu tiên buổi ${shiftText} của bệnh nhân.`
            : '';
        return {
            failedPriority: 'Ca Bệnh nhân',
            error: `Bị chặn bởi [${badge}] (giới hạn buổi ${shiftText}): Toàn bộ khung buổi ${shiftText} không thể xếp (${perStaffSummaries.join(', ')}).${relaxHint}${t1Hint}`,
        };
    }

    const anyHasWindow = capableStaff.some(s => (staffTimeWindowMap[s.id] || []).length > 0);
    if (anyHasWindow) {
        const relaxedNames = findRelaxedFreeStaff({ ignoreDoctorWindow: true });
        if (relaxedNames.length > 0) {
            const badge = formatPriorityBadge(rules, 'DOCTOR_TIME_RANGE');
            return {
                failedPriority: 'Khung giờ Bác sĩ',
                error: `Bị chặn bởi [${badge}]: Trong khung giờ riêng cấu hình cho bác sĩ không còn chỗ trống (${perStaffSummaries.join(', ')}). Ngoài khung giờ này còn trống [${relaxedNames.join(', ')}].${t1Hint}`,
            };
        }
    }

    const anyStrictStaffShift = staffShiftMode === 'STRICT' && capableStaff.some(s => !!staffShifts[s.id]);
    if (anyStrictStaffShift) {
        const relaxedNames = findRelaxedFreeStaff({ ignoreShiftPref: true });
        if (relaxedNames.length > 0) {
            const badge = formatPriorityBadge(rules, 'STAFF_SHIFT');
            return {
                failedPriority: 'Ca Nhân viên',
                error: `Bị chặn bởi [${badge} - Cố định ca]: Nhân sự bị giới hạn ca làm việc (${perStaffSummaries.join(', ')}). Nếu chuyển sang "Ưu tiên ca" linh hoạt thì có thể xếp cho [${relaxedNames.join(', ')}].${t1Hint}`,
            };
        }
    }

    if (requiredMachineCode && totalMachineBusyMinutes > 0 && totalMachineBusyMinutes >= totalStaffBusyMinutes) {
        return {
            failedPriority: 'Kín máy',
            error: `Hết công suất máy móc loại "${requiredMachineCode}": Toàn bộ ${capableMachines.length} máy khả dụng trong khoa đều kín lịch vào các khung giờ nhân sự rảnh.${t1Hint}`,
        };
    }

    if (totalPatientBusyMinutes > 0 && totalPatientBusyMinutes >= totalAllowedValidMinutes) {
        return {
            failedPriority: 'Trùng giờ Bệnh nhân',
            error: `Bệnh nhân bị trùng lịch với các dịch vụ kỹ thuật khác trong suốt các khung giờ nhân sự có thể làm (${perStaffSummaries.join(', ')}).${t1Hint}`,
        };
    }

    return {
        failedPriority: 'Kín lịch toàn khoa',
        error: `Đã kín lịch trong toàn bộ khung giờ làm việc (${perStaffSummaries.join(', ')}).${t1Hint}`,
    };
}

