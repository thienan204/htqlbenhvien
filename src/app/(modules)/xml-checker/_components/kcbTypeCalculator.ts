import { HosoRecord, getXmlDataList } from '@/lib/xml';
import {
    MA_LOAI_KCB_MAP,
    MA_LOAI_RV_MAP,
    parseXmlDateTime,
    formatXmlDateDisplay,
} from './bedDaysCalculator';

export type KcbTypeErrorType =
    | '02_HAS_PL1_DISEASE'
    | '05_08_NO_PL1_DISEASE'
    | '03_UNDER_4H'
    | '04_UNDER_4H'
    | '04_OVERNIGHT'
    | '04_INPATIENT_BED'
    | '05_HAS_DVKT';

export interface KcbTypeErrorMeta {
    type: KcbTypeErrorType;
    label: string;
    shortLabel: string;
    tagColor: string;
    suggestedKcb: string;
    ruleRef: string;
}

export const KCB_TYPE_ERROR_META: Record<KcbTypeErrorType, KcbTypeErrorMeta> = {
    '02_HAS_PL1_DISEASE': {
        type: '02_HAS_PL1_DISEASE',
        label: 'Mã 02 nhưng bệnh thuộc Phụ lục I TT25',
        shortLabel: '02 → 05/08 (Bệnh PL I TT25)',
        tagColor: 'red',
        suggestedKcb: '05 / 08',
        ruleRef: 'TT25/2025/TT-BYT (Mục 2 - Mã 02)',
    },
    '05_08_NO_PL1_DISEASE': {
        type: '05_08_NO_PL1_DISEASE',
        label: 'Mã 05/08 nhưng bệnh KHÔNG thuộc Phụ lục I TT25',
        shortLabel: '05/08 → 02 (Không thuộc PL I)',
        tagColor: 'orange',
        suggestedKcb: '02',
        ruleRef: 'TT25/2025/TT-BYT (Chiều ngược mã 05/08)',
    },
    '03_UNDER_4H': {
        type: '03_UNDER_4H',
        label: 'Mã 03 nội trú dưới 4 giờ (phải dùng mã 09)',
        shortLabel: '03 → 09 (< 4 giờ)',
        tagColor: 'magenta',
        suggestedKcb: '09',
        ruleRef: 'TT25/2025/TT-BYT (Mục 3 - Mã 03)',
    },
    '04_UNDER_4H': {
        type: '04_UNDER_4H',
        label: 'Mã 04 ban ngày dưới 4 giờ (phải dùng mã 09)',
        shortLabel: '04 → 09 (< 4 giờ)',
        tagColor: 'volcano',
        suggestedKcb: '09',
        ruleRef: 'TT25/2025/TT-BYT (Mục 4 - Mã 04)',
    },
    '04_OVERNIGHT': {
        type: '04_OVERNIGHT',
        label: 'Mã 04 ban ngày có phát sinh chi phí/y lệnh ngoài giờ (17h-07h)',
        shortLabel: '04 Ngoài giờ (17h-07h)',
        tagColor: 'purple',
        suggestedKcb: '03',
        ruleRef: 'TT25/2025/TT-BYT (Mục 4 - Không lưu qua đêm)',
    },
    '04_INPATIENT_BED': {
        type: '04_INPATIENT_BED',
        label: 'Mã 04 ban ngày nhưng XML3 kê nhóm giường nội trú',
        shortLabel: '04 Kê giường nội trú',
        tagColor: 'geekblue',
        suggestedKcb: '03 / Nhóm 14',
        ruleRef: 'TT25/2025 & QĐ 130/QĐ-BYT',
    },
    '05_HAS_DVKT': {
        type: '05_HAS_DVKT',
        label: 'Mã 05 có thực hiện DVKT trong XML3 (phải dùng mã 08)',
        shortLabel: '05 → 08 (Có DVKT)',
        tagColor: 'blue',
        suggestedKcb: '08',
        ruleRef: 'TT25/2025/TT-BYT (Mục 5 - Mã 05)',
    },
};

export interface Xml3MaNhomOption {
    code: string;
    label: string;
    defaultDvkt: boolean;
}

export const XML3_MA_NHOM_OPTIONS: Xml3MaNhomOption[] = [
    { code: '1', label: 'Nhóm 1: Xét nghiệm', defaultDvkt: true },
    { code: '2', label: 'Nhóm 2: Chẩn đoán hình ảnh (CĐHA)', defaultDvkt: true },
    { code: '3', label: 'Nhóm 3: Thăm dò chức năng (TDCN)', defaultDvkt: true },
    { code: '7', label: 'Nhóm 7: Máu và chế phẩm máu', defaultDvkt: true },
    { code: '8', label: 'Nhóm 8: Phẫu thuật, thủ thuật (PTTT)', defaultDvkt: true },
    { code: '10', label: 'Nhóm 10: VTYT trong danh mục', defaultDvkt: false },
    { code: '11', label: 'Nhóm 11: VTYT thanh toán theo tỷ lệ', defaultDvkt: false },
    { code: '12', label: 'Nhóm 12: DVKT thanh toán theo tỷ lệ', defaultDvkt: true },
    { code: '13', label: 'Nhóm 13: Tiền khám bệnh (Loại trừ với mã 05)', defaultDvkt: false },
    { code: '14', label: 'Nhóm 14: Tiền giường ban ngày / Ngoại trú', defaultDvkt: false },
    { code: '15', label: 'Nhóm 15: Tiền giường nội trú', defaultDvkt: false },
    { code: '17', label: 'Nhóm 17: Vận chuyển người bệnh', defaultDvkt: false },
    { code: '18', label: 'Nhóm 18: DVKT khác (Thận nhân tạo...)', defaultDvkt: true },
];

export const DEFAULT_DVKT_MA_NHOM_LIST = XML3_MA_NHOM_OPTIONS.filter(o => o.defaultDvkt).map(o => o.code);

export interface KcbTypeAuditOptions {
    check02AgainstPl1: boolean;
    includeMaBenhKtFor02: boolean;
    includeMaBenhYhctFor02: boolean;
    checkReverse05_08: boolean;
    check03Under4Hours: boolean;
    fourHourThresholdMode: 'STRICT_LT' | 'LTE';
    check04Under4Hours: boolean;
    check04Overnight: boolean;
    daycareOvernightMethod: 'BY_OUT_OF_HOURS_ORDERS' | 'BY_ADMISSION_DISCHARGE' | 'BOTH';
    outOfHoursCheckNgayYl: boolean;
    outOfHoursCheckNgayThYl: boolean;
    outOfHoursCheckNgayKq: boolean;
    outOfHoursIncludeXml2Drugs: boolean;
    outOfHoursIncludeXml3Dvkt: boolean;
    outOfHoursIgnoreBedGroups: boolean;
    outOfHoursIgnoreExactMidnight: boolean;
    outOfHoursOnlyPositiveCost: boolean;
    daycareOfficeStartHour: number;
    daycareOfficeEndHour: number;
    daycareOvernightToleranceMinutes: number;
    daycareOvernightMode: 'ANY_NIGHT_WINDOW' | 'CROSS_MIDNIGHT_OR_MULTI_DAY';
    check04InpatientBed: boolean;
    inpatientBedGroupFor04: string;
    check05WithDvktTo08: boolean;
    dvktCheckMode: 'SELECTED_GROUPS' | 'ALL_EXCEPT_EXAM';
    dvktMaNhomList: string[];
    checkXml1DvktFallback: boolean;
}

export const DEFAULT_KCB_TYPE_AUDIT_OPTIONS: KcbTypeAuditOptions = {
    check02AgainstPl1: true,
    includeMaBenhKtFor02: false,
    includeMaBenhYhctFor02: false,
    checkReverse05_08: true,
    check03Under4Hours: true,
    fourHourThresholdMode: 'STRICT_LT',
    check04Under4Hours: true,
    check04Overnight: true,
    daycareOvernightMethod: 'BY_OUT_OF_HOURS_ORDERS',
    outOfHoursCheckNgayYl: true,
    outOfHoursCheckNgayThYl: true,
    outOfHoursCheckNgayKq: false,
    outOfHoursIncludeXml2Drugs: true,
    outOfHoursIncludeXml3Dvkt: true,
    outOfHoursIgnoreBedGroups: true,
    outOfHoursIgnoreExactMidnight: true,
    outOfHoursOnlyPositiveCost: true,
    daycareOfficeStartHour: 7,
    daycareOfficeEndHour: 17,
    daycareOvernightToleranceMinutes: 0,
    daycareOvernightMode: 'ANY_NIGHT_WINDOW',
    check04InpatientBed: false,
    inpatientBedGroupFor04: '15',
    check05WithDvktTo08: true,
    dvktCheckMode: 'SELECTED_GROUPS',
    dvktMaNhomList: [...DEFAULT_DVKT_MA_NHOM_LIST],
    checkXml1DvktFallback: true,
};

export const KCB_AUDIT_OPTIONS_STORAGE_KEY = 'xml_checker_kcb_type_audit_options_v1';

export function loadKcbAuditOptionsFromStorage(): KcbTypeAuditOptions {
    if (typeof window === 'undefined') {
        return { ...DEFAULT_KCB_TYPE_AUDIT_OPTIONS };
    }
    try {
        const raw = window.localStorage.getItem(KCB_AUDIT_OPTIONS_STORAGE_KEY);
        if (!raw) return { ...DEFAULT_KCB_TYPE_AUDIT_OPTIONS };
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
            return { ...DEFAULT_KCB_TYPE_AUDIT_OPTIONS };
        }
        return {
            ...DEFAULT_KCB_TYPE_AUDIT_OPTIONS,
            ...parsed,
            dvktMaNhomList: Array.isArray(parsed.dvktMaNhomList)
                ? parsed.dvktMaNhomList.map((v: unknown) => normalizeMaNhom(v)).filter(Boolean)
                : [...DEFAULT_DVKT_MA_NHOM_LIST],
        };
    } catch {
        return { ...DEFAULT_KCB_TYPE_AUDIT_OPTIONS };
    }
}

export function saveKcbAuditOptionsToStorage(options: KcbTypeAuditOptions): void {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(KCB_AUDIT_OPTIONS_STORAGE_KEY, JSON.stringify(options));
    } catch {
        // Ignore storage quota errors
    }
}

export type Pl1CatalogSource = Record<string, string> | Set<string> | undefined | null;

export interface MatchedPl1Disease {
    code: string;
    name: string;
    source: 'MA_BENH_CHINH' | 'MA_BENH_KT' | 'MA_BENH_YHCT';
}

export interface DetectedDvktItem {
    maDv: string;
    tenDv: string;
    maNhom: string;
    thanhTien: number;
    maKhoa: string;
    ngayYl: string;
    ngayThYl: string;
    ngayKq: string;
}

export type OutOfHoursTimeField = 'NGAY_YL' | 'NGAY_TH_YL' | 'NGAY_KQ';

export interface OutOfHoursCostItem {
    sourceXml: 'XML2' | 'XML3';
    maNhom: string;
    maDichVu: string;
    tenDichVu: string;
    thanhTien: number;
    maKhoa: string;
    ngayYlRaw: string;
    ngayThYlRaw: string;
    ngayKqRaw: string;
    ngayYlDisplay: string;
    ngayThYlDisplay: string;
    ngayKqDisplay: string;
    violatedFields: OutOfHoursTimeField[];
}

export interface KcbTypeViolationDetail {
    type: KcbTypeErrorType;
    label: string;
    shortLabel: string;
    suggestedKcb: string;
    message: string;
    ruleRef: string;
}

export interface KcbTypeRecordAudit {
    maLk: string;
    maBn: string;
    hoTen: string;
    maKhoa: string;
    tenKhoa: string;
    maKhoaXml1: string;
    maKhoaRv: string;
    maLoaiKcb: string;
    tenLoaiKcb: string;
    maLoaiRv: string;
    tenLoaiRv: string;
    ngayVaoStr: string;
    ngayVaoNoiTruStr: string;
    ngayRaStr: string;
    ngayVaoDisplay: string;
    ngayVaoNoiTruDisplay: string;
    ngayRaDisplay: string;
    hasTimePrecision: boolean;
    durationMinutes: number;
    durationHours: number;
    officeMinutes: number;
    officeHours: number;
    overnightMinutes: number;
    overnightHours: number;
    overnightSegments: string[];
    crossesMidnightOrMultiDay: boolean;
    maBenhChinh: string;
    tenBenhChinh: string;
    maBenhKtList: string[];
    maBenhYhctList: string[];
    matchedPl1Diseases: MatchedPl1Disease[];
    dvktItems: DetectedDvktItem[];
    dvktTotalCost: number;
    outOfHoursItems: OutOfHoursCostItem[];
    outOfHoursTotalCost: number;
    bedGroupMatchesCount: number;
    totalChiPhi: number;
    totalBhtt: number;
    isError: boolean;
    errorTypes: KcbTypeErrorType[];
    primaryErrorType: KcbTypeErrorType | null;
    suggestedMaLoaiKcb: string;
    violations: KcbTypeViolationDetail[];
    summaryReason: string;
    rawRecord: HosoRecord;
}

export interface KcbTypeDepartmentSummary {
    maKhoa: string;
    tenKhoa: string;
    totalRecords: number;
    errorRecords: number;
    countByType: Record<KcbTypeErrorType, number>;
    complianceRate: number;
}

export interface KcbTypeAuditBatchResult {
    allAudits: KcbTypeRecordAudit[];
    errorAudits: KcbTypeRecordAudit[];
    departmentSummaries: KcbTypeDepartmentSummary[];
    totalRecords: number;
    totalErrors: number;
    countByType: Record<KcbTypeErrorType, number>;
    countCheckedByKcb: {
        kcb02: number;
        kcb03: number;
        kcb04: number;
        kcb05: number;
        kcb08: number;
    };
}

export function normalizeMaLoaiKcb(val: unknown): string {
    if (val === null || val === undefined) return '';
    const raw = String(val).trim();
    if (!raw) return '';
    if (/^\d$/.test(raw)) return raw.padStart(2, '0');
    return raw;
}

export function normalizeMaNhom(val: unknown): string {
    if (val === null || val === undefined) return '';
    const raw = String(val).trim();
    if (!raw) return '';
    if (/^\d+$/.test(raw)) {
        return String(parseInt(raw, 10));
    }
    return raw;
}

export function splitIcdList(val: unknown): string[] {
    if (val === null || val === undefined) return [];
    return String(val)
        .split(/[;,\s]+/)
        .map(s => s.trim().toUpperCase())
        .filter(Boolean);
}

function hasPl1Code(catalog: Pl1CatalogSource, code: string): boolean {
    if (!catalog || !code) return false;
    const norm = code.trim().toUpperCase();
    if (!norm) return false;
    if (catalog instanceof Set) {
        return catalog.has(norm);
    }
    return Boolean(catalog[norm]);
}

function getPl1DiseaseName(catalog: Pl1CatalogSource, code: string): string {
    if (!catalog || !code) return code;
    const norm = code.trim().toUpperCase();
    if (catalog instanceof Set) return norm;
    return catalog[norm] || norm;
}

function formatDurationHm(totalMinutes: number): string {
    const mins = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} phút`;
    if (m === 0) return `${h} giờ`;
    return `${h} giờ ${m} phút`;
}

export interface DaycareTimeBreakdown {
    totalDurationMinutes: number;
    totalDurationHours: number;
    officeMinutes: number;
    officeHours: number;
    overnightMinutes: number;
    overnightHours: number;
    overnightSegments: string[];
    crossesMidnightOrMultiDay: boolean;
}

/**
 * Phân tách khoảng [dateVao, dateRa] thành:
 * - Giờ hành chính ban ngày (mặc định 07:00 - 17:00, tính cả buổi trưa)
 * - Giờ qua đêm / ngoài giờ hành chính (17:00 hôm trước -> 07:00 sáng hôm sau)
 */
export function calculateDaycareTimeBreakdown(
    dateVao: Date | null,
    dateRa: Date | null,
    officeStartHour = 7,
    officeEndHour = 17
): DaycareTimeBreakdown {
    if (!dateVao || !dateRa || dateRa.getTime() <= dateVao.getTime()) {
        return {
            totalDurationMinutes: 0,
            totalDurationHours: 0,
            officeMinutes: 0,
            officeHours: 0,
            overnightMinutes: 0,
            overnightHours: 0,
            overnightSegments: [],
            crossesMidnightOrMultiDay: false,
        };
    }

    const safeStartHour = Math.max(0, Math.min(23, Math.floor(officeStartHour)));
    const safeEndHour = Math.max(safeStartHour + 1, Math.min(24, Math.floor(officeEndHour)));

    const totalDurationMinutes = Math.round((dateRa.getTime() - dateVao.getTime()) / 60000);
    const calDayVao = new Date(dateVao.getFullYear(), dateVao.getMonth(), dateVao.getDate());
    const calDayRa = new Date(dateRa.getFullYear(), dateRa.getMonth(), dateRa.getDate());
    const crossesMidnightOrMultiDay = calDayRa.getTime() > calDayVao.getTime();

    let officeMinutes = 0;
    let overnightMinutes = 0;
    const overnightSegments: string[] = [];

    const fmtDateTimeShort = (ms: number): string => {
        const dt = new Date(ms);
        const dd = String(dt.getDate()).padStart(2, '0');
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const hh = String(dt.getHours()).padStart(2, '0');
        const mi = String(dt.getMinutes()).padStart(2, '0');
        return `${dd}/${mm} ${hh}:${mi}`;
    };

    // Bắt đầu từ ngày D-1 để bắt luôn khung [D-1 endHour, D startHour] (ví dụ vào trước 07:00 sáng ngày vào)
    const cur = new Date(calDayVao.getFullYear(), calDayVao.getMonth(), calDayVao.getDate() - 1);

    while (cur.getTime() <= calDayRa.getTime()) {
        const y = cur.getFullYear();
        const m = cur.getMonth();
        const d = cur.getDate();

        // 1. Khung hành chính ngày D: [D safeStartHour:00 -> D safeEndHour:00]
        if (cur.getTime() >= calDayVao.getTime()) {
            const officeStart = new Date(y, m, d, safeStartHour, 0, 0).getTime();
            const officeEnd = new Date(y, m, d, safeEndHour, 0, 0).getTime();
            const actStart = Math.max(dateVao.getTime(), officeStart);
            const actEnd = Math.min(dateRa.getTime(), officeEnd);
            if (actEnd > actStart) {
                officeMinutes += Math.round((actEnd - actStart) / 60000);
            }
        }

        // 2. Khung qua đêm bắt đầu tối ngày D: [D safeEndHour:00 -> D+1 safeStartHour:00]
        const nightStart = new Date(y, m, d, safeEndHour, 0, 0).getTime();
        const nightEnd = new Date(y, m, d + 1, safeStartHour, 0, 0).getTime();
        const nightActStart = Math.max(dateVao.getTime(), nightStart);
        const nightActEnd = Math.min(dateRa.getTime(), nightEnd);
        if (nightActEnd > nightActStart) {
            const segMins = Math.round((nightActEnd - nightActStart) / 60000);
            overnightMinutes += segMins;
            overnightSegments.push(
                `${fmtDateTimeShort(nightActStart)} → ${fmtDateTimeShort(nightActEnd)} (${formatDurationHm(segMins)})`
            );
        }

        cur.setDate(cur.getDate() + 1);
    }

    return {
        totalDurationMinutes,
        totalDurationHours: Math.round((totalDurationMinutes / 60) * 10) / 10,
        officeMinutes,
        officeHours: Math.round((officeMinutes / 60) * 10) / 10,
        overnightMinutes,
        overnightHours: Math.round((overnightMinutes / 60) * 10) / 10,
        overnightSegments,
        crossesMidnightOrMultiDay,
    };
}

function isUnder4Hours(minutes: number, mode: 'STRICT_LT' | 'LTE'): boolean {
    if (mode === 'LTE') return minutes <= 240;
    return minutes < 240;
}

function isDvktItemFor05(maNhomNorm: string, options: KcbTypeAuditOptions): boolean {
    if (!maNhomNorm || maNhomNorm === '13') {
        return false; // Loại trừ tiền khám nhóm 13
    }
    if (options.dvktCheckMode === 'ALL_EXCEPT_EXAM') {
        return true;
    }
    const targetSet = new Set(options.dvktMaNhomList.map(n => normalizeMaNhom(n)).filter(Boolean));
    return targetSet.has(maNhomNorm);
}

/**
 * Kiểm tra 1 dấu thời gian (YYYYMMDDHHmm) có rơi vào khung ngoài giờ hành chính [officeEndHour -> officeStartHour hôm sau] hay không
 */
export function isTimestampOutOfHours(
    dateStr: string,
    officeStartHour = 7,
    officeEndHour = 17,
    toleranceMinutes = 0,
    ignoreExactMidnight = true
): boolean {
    const raw = (dateStr || '').trim();
    if (raw.length < 12) return false; // Thiếu giờ phút -> không đánh giá giờ ngoài hành chính

    const dt = parseXmlDateTime(raw);
    if (!dt) return false;

    const hours = dt.getHours();
    const mins = dt.getMinutes();
    if (ignoreExactMidnight && hours === 0 && mins === 0) {
        return false;
    }

    const safeStart = Math.max(0, Math.min(23, Math.floor(officeStartHour)));
    const safeEnd = Math.max(safeStart + 1, Math.min(24, Math.floor(officeEndHour)));
    const tol = Math.max(0, Number(toleranceMinutes) || 0);

    const effectiveStartMin = Math.max(0, safeStart * 60 - tol);
    const effectiveEndMin = Math.min(24 * 60, safeEnd * 60 + tol);
    const minuteOfDay = hours * 60 + mins;

    return minuteOfDay < effectiveStartMin || minuteOfDay > effectiveEndMin;
}

export function formatOutOfHoursOrderSummary(item: OutOfHoursCostItem): string {
    const fmtField = (field: OutOfHoursTimeField, label: string, display: string) => {
        const val = display || '-';
        const mark = item.violatedFields.includes(field) ? ' [Ngoài giờ]' : '';
        return `${label}: ${val}${mark}`;
    };
    return `[${item.sourceXml}-N${item.maNhom}] ${item.maDichVu ? item.maDichVu + ' - ' : ''}${item.tenDichVu} (${item.thanhTien.toLocaleString('vi-VN')}đ | ${fmtField('NGAY_YL', 'NGAY_YL', item.ngayYlDisplay)} | ${fmtField('NGAY_TH_YL', 'NGAY_TH_YL', item.ngayThYlDisplay)} | ${fmtField('NGAY_KQ', 'NGAY_KQ', item.ngayKqDisplay)})`;
}

/**
 * Rà soát hợp lệ Mã loại KCB (TT25/2025/TT-BYT) cho 1 hồ sơ XML
 */
export function auditKcbTypeForRecord(
    record: HosoRecord,
    pl1Catalog: Pl1CatalogSource,
    options: KcbTypeAuditOptions = DEFAULT_KCB_TYPE_AUDIT_OPTIONS,
    departmentsMap: Record<string, string> = {}
): KcbTypeRecordAudit {
    const summary = record.summary || {};
    const maLk = String(summary.MA_LK || record.id || '').trim();
    const maBn = String(summary.MA_BN || '').trim();
    const hoTen = String(summary.HO_TEN || '').trim();

    const maLoaiKcb = normalizeMaLoaiKcb(summary.MA_LOAI_KCB);
    const tenLoaiKcb = MA_LOAI_KCB_MAP[maLoaiKcb] || (maLoaiKcb ? `Loại ${maLoaiKcb}` : 'Chưa có');

    const maLoaiRv = String(summary.MA_LOAI_RV || '').trim();
    const tenLoaiRv = MA_LOAI_RV_MAP[maLoaiRv] || (maLoaiRv ? `Mã ${maLoaiRv}` : '');

    // Khoa ra viện / Khoa điều trị
    const maKhoaXml1 = String(summary.MA_KHOA || '').trim();
    let maKhoaRv = '';
    const xml7Group = record.groups?.find(g => g.type === 'XML7');
    if (xml7Group) {
        const xml7List = getXmlDataList(xml7Group);
        const firstXml7 =
            Array.isArray(xml7List) && xml7List.length > 0
                ? xml7List[xml7List.length - 1] || xml7List[0]
                : (xml7Group.data as Record<string, unknown>)?.CHITIEU_DU_LIEU_GIAY_RA_VIEN ||
                  (xml7Group.data as Record<string, unknown>)?.GIAY_RA_VIEN ||
                  xml7Group.data;
        const target = Array.isArray(firstXml7) ? firstXml7[firstXml7.length - 1] || firstXml7[0] : firstXml7;
        const val = (target as Record<string, unknown>)?.MA_KHOA_RV || (target as Record<string, unknown>)?.ma_khoa_rv;
        if (val) maKhoaRv = String(val).trim();
    }
    if (!maKhoaRv) {
        maKhoaRv = String(summary.MA_KHOA_RV || summary.MA_KHOA || '').trim();
    }
    const maKhoa = maKhoaRv || maKhoaXml1 || 'UNKNOWN';
    const tenKhoa = departmentsMap[maKhoa] || departmentsMap[maKhoaXml1] || summary.TEN_KHOA || maKhoa;

    // Ngày vào / ra
    const ngayVaoStr = String(summary.NGAY_VAO || '').trim();
    const ngayVaoNoiTruStr = String(summary.NGAY_VAO_NOI_TRU || '').trim();
    const ngayRaStr = String(summary.NGAY_RA || '').trim();
    const effectiveVaoStr = ngayVaoNoiTruStr || ngayVaoStr;

    const hasTimePrecision = effectiveVaoStr.length >= 12 && ngayRaStr.length >= 12;
    const dateVao = parseXmlDateTime(effectiveVaoStr);
    const dateRa = parseXmlDateTime(ngayRaStr);

    const timeBreakdown =
        dateVao && dateRa && dateRa.getTime() >= dateVao.getTime()
            ? calculateDaycareTimeBreakdown(
                  dateVao,
                  dateRa,
                  options.daycareOfficeStartHour,
                  options.daycareOfficeEndHour
              )
            : {
                  totalDurationMinutes: 0,
                  totalDurationHours: 0,
                  officeMinutes: 0,
                  officeHours: 0,
                  overnightMinutes: 0,
                  overnightHours: 0,
                  overnightSegments: [],
                  crossesMidnightOrMultiDay: false,
              };

    // Mã bệnh chính / kèm theo / YHCT
    const maBenhChinhRaw = String(summary.MA_BENH_CHINH || summary.MA_BENH || '').trim().toUpperCase();
    const maBenhChinhCodes = splitIcdList(maBenhChinhRaw);
    const maBenhChinh = maBenhChinhCodes[0] || maBenhChinhRaw;
    const tenBenhChinh = String(summary.TEN_BENH || summary.TEN_BENH_CHINH || '').trim();
    const maBenhKtList = splitIcdList(summary.MA_BENH_KT);
    const maBenhYhctList = splitIcdList(summary.MA_BENH_YHCT);

    // Tìm các mã bệnh khớp Phụ lục I TT25 theo cấu hình
    const matchedPl1Diseases: MatchedPl1Disease[] = [];
    const checkedSeen = new Set<string>();

    const collectMatches = (codes: string[], source: MatchedPl1Disease['source']) => {
        for (const c of codes) {
            const key = `${source}:${c}`;
            if (checkedSeen.has(key)) continue;
            checkedSeen.add(key);
            if (hasPl1Code(pl1Catalog, c)) {
                matchedPl1Diseases.push({
                    code: c,
                    name: getPl1DiseaseName(pl1Catalog, c),
                    source,
                });
            }
        }
    };

    collectMatches(maBenhChinhCodes, 'MA_BENH_CHINH');
    if (options.includeMaBenhKtFor02) {
        collectMatches(maBenhKtList, 'MA_BENH_KT');
    }
    if (options.includeMaBenhYhctFor02) {
        collectMatches(maBenhYhctList, 'MA_BENH_YHCT');
    }

    // Quét XML3 (DVKT & Giường) và XML2 (Thuốc)
    const xml3Group = record.groups?.find(g => g.type === 'XML3');
    const xml3Items = getXmlDataList(xml3Group);
    const xml2Group = record.groups?.find(g => g.type === 'XML2');
    const xml2Items = getXmlDataList(xml2Group);

    const dvktItems: DetectedDvktItem[] = [];
    let dvktTotalCost = 0;
    let bedGroupMatchesCount = 0;
    const outOfHoursItems: OutOfHoursCostItem[] = [];
    let outOfHoursTotalCost = 0;
    const inpatientBedGroupNorm = normalizeMaNhom(options.inpatientBedGroupFor04 || '15');

    const collectOutOfHoursIfTriggered = (
        sourceXml: 'XML2' | 'XML3',
        maNhomNorm: string,
        maDichVu: string,
        tenDichVu: string,
        thanhTien: number,
        maKhoaItem: string,
        item: Record<string, unknown>
    ) => {
        if (maLoaiKcb !== '04' || !options.check04Overnight) return;
        if (options.outOfHoursOnlyPositiveCost && thanhTien <= 0) return;
        if (sourceXml === 'XML3' && !options.outOfHoursIncludeXml3Dvkt) return;
        if (sourceXml === 'XML2' && !options.outOfHoursIncludeXml2Drugs) return;
        if (sourceXml === 'XML3' && options.outOfHoursIgnoreBedGroups && ['14', '15'].includes(maNhomNorm)) {
            return;
        }

        const ngayYlRaw = String(item.NGAY_YL || '').trim();
        const ngayThYlRaw = String(item.NGAY_TH_YL || '').trim();
        const ngayKqRaw = String(item.NGAY_KQ || '').trim();

        const violatedFields: OutOfHoursTimeField[] = [];
        if (
            options.outOfHoursCheckNgayYl &&
            isTimestampOutOfHours(
                ngayYlRaw,
                options.daycareOfficeStartHour,
                options.daycareOfficeEndHour,
                options.daycareOvernightToleranceMinutes,
                options.outOfHoursIgnoreExactMidnight
            )
        ) {
            violatedFields.push('NGAY_YL');
        }
        if (
            options.outOfHoursCheckNgayThYl &&
            isTimestampOutOfHours(
                ngayThYlRaw,
                options.daycareOfficeStartHour,
                options.daycareOfficeEndHour,
                options.daycareOvernightToleranceMinutes,
                options.outOfHoursIgnoreExactMidnight
            )
        ) {
            violatedFields.push('NGAY_TH_YL');
        }
        if (
            options.outOfHoursCheckNgayKq &&
            isTimestampOutOfHours(
                ngayKqRaw,
                options.daycareOfficeStartHour,
                options.daycareOfficeEndHour,
                options.daycareOvernightToleranceMinutes,
                options.outOfHoursIgnoreExactMidnight
            )
        ) {
            violatedFields.push('NGAY_KQ');
        }

        if (violatedFields.length > 0) {
            outOfHoursItems.push({
                sourceXml,
                maNhom: maNhomNorm || String(item.MA_NHOM || '').trim(),
                maDichVu,
                tenDichVu,
                thanhTien: isNaN(thanhTien) ? 0 : thanhTien,
                maKhoa: maKhoaItem,
                ngayYlRaw,
                ngayThYlRaw,
                ngayKqRaw,
                ngayYlDisplay: formatXmlDateDisplay(ngayYlRaw),
                ngayThYlDisplay: formatXmlDateDisplay(ngayThYlRaw),
                ngayKqDisplay: formatXmlDateDisplay(ngayKqRaw),
                violatedFields,
            });
            outOfHoursTotalCost += isNaN(thanhTien) ? 0 : thanhTien;
        }
    };

    if (Array.isArray(xml3Items)) {
        for (const item of xml3Items) {
            const maNhomNorm = normalizeMaNhom(item.MA_NHOM);
            const maDv = String(item.MA_DICH_VU || item.MA_VAT_TU || '').trim();
            const tenDv = String(item.TEN_DICH_VU || item.TEN_VAT_TU || 'Dịch vụ kỹ thuật').trim();
            const qty = Number(item.SO_LUONG) || 0;
            const thanhTien = Number(item.THANH_TIEN) || qty * (Number(item.DON_GIA) || 0) || 0;
            const itemKhoa = String(item.MA_KHOA || '').trim();
            const ngayYl = String(item.NGAY_YL || '').trim();
            const ngayThYl = String(item.NGAY_TH_YL || '').trim();
            const ngayKq = String(item.NGAY_KQ || '').trim();

            if (isDvktItemFor05(maNhomNorm, options)) {
                dvktItems.push({
                    maDv,
                    tenDv,
                    maNhom: maNhomNorm || String(item.MA_NHOM || '').trim(),
                    thanhTien: isNaN(thanhTien) ? 0 : thanhTien,
                    maKhoa: itemKhoa,
                    ngayYl: formatXmlDateDisplay(ngayYl) || ngayYl,
                    ngayThYl: formatXmlDateDisplay(ngayThYl) || ngayThYl,
                    ngayKq: formatXmlDateDisplay(ngayKq) || ngayKq,
                });
                dvktTotalCost += isNaN(thanhTien) ? 0 : thanhTien;
            }

            if (inpatientBedGroupNorm && maNhomNorm === inpatientBedGroupNorm) {
                bedGroupMatchesCount++;
            }

            collectOutOfHoursIfTriggered(
                'XML3',
                maNhomNorm || String(item.MA_NHOM || '').trim(),
                maDv,
                tenDv,
                isNaN(thanhTien) ? 0 : thanhTien,
                itemKhoa,
                item as Record<string, unknown>
            );
        }
    }

    if (Array.isArray(xml2Items)) {
        for (const item of xml2Items) {
            const maNhomNorm = normalizeMaNhom(item.MA_NHOM) || '4';
            const maThuoc = String(item.MA_THUOC || item.MA_DICH_VU || '').trim();
            const tenThuoc = String(item.TEN_THUOC || item.TEN_DICH_VU || 'Thuốc').trim();
            const qty = Number(item.SO_LUONG) || 0;
            const thanhTien = Number(item.THANH_TIEN) || qty * (Number(item.DON_GIA) || 0) || 0;
            const itemKhoa = String(item.MA_KHOA || '').trim();

            collectOutOfHoursIfTriggered(
                'XML2',
                maNhomNorm,
                maThuoc,
                tenThuoc,
                isNaN(thanhTien) ? 0 : thanhTien,
                itemKhoa,
                item as Record<string, unknown>
            );
        }
    }

    // Fallback kiểm tra tiền DVKT trên XML1 nếu XML3 không liệt kê
    const xml1DvktSum =
        (Number(summary.T_XN) || 0) +
        (Number(summary.T_CDHA) || 0) +
        (Number(summary.T_PTTT) || 0) +
        (Number(summary.T_DVKT_TYLE) || 0) +
        (Number(summary.T_MAU) || 0);
    const hasXml1DvktFallback = options.checkXml1DvktFallback && dvktItems.length === 0 && xml1DvktSum > 0;
    const hasAnyDvkt = dvktItems.length > 0 || hasXml1DvktFallback;

    const totalChiPhi = Number(summary.T_TONGCHI_BV || summary.T_TONGCHI || 0) || 0;
    const totalBhtt = Number(summary.T_BHTT || 0) || 0;

    // Bắt đầu áp các quy tắc kiểm tra
    const violations: KcbTypeViolationDetail[] = [];

    const addViolation = (type: KcbTypeErrorType, message: string, overrideSuggestedKcb?: string) => {
        const meta = KCB_TYPE_ERROR_META[type];
        violations.push({
            type,
            label: meta.label,
            shortLabel: meta.shortLabel,
            suggestedKcb: overrideSuggestedKcb || meta.suggestedKcb,
            message,
            ruleRef: meta.ruleRef,
        });
    };

    // 1. Mã 02: Không được là bệnh dài ngày thuộc Phụ lục I TT25
    const catalogAvailable = pl1Catalog instanceof Set ? pl1Catalog.size > 0 : Boolean(pl1Catalog && Object.keys(pl1Catalog).length > 0);
    if (maLoaiKcb === '02' && options.check02AgainstPl1 && catalogAvailable) {
        if (matchedPl1Diseases.length > 0) {
            const diseaseDesc = matchedPl1Diseases
                .map(d => `${d.code} (${d.source === 'MA_BENH_CHINH' ? 'Bệnh chính' : d.source === 'MA_BENH_KT' ? 'Bệnh KT' : 'YHCT'}: ${d.name})`)
                .join('; ');
            const suggest = hasAnyDvkt ? '08' : '05';
            addViolation(
                '02_HAS_PL1_DISEASE',
                `Mã loại KCB là 02 (Điều trị ngoại trú thường) nhưng mã bệnh [${diseaseDesc}] thuộc Phụ lục I TT25/2025/TT-BYT → Đề xuất chuyển sang mã ${suggest}${hasAnyDvkt ? ' (do có phát sinh DVKT)' : ' (khám bệnh & lĩnh thuốc)'}.`,
                suggest
            );
        }
    }

    // 1b. Chiều ngược lại: Mã 05 hoặc 08 nhưng KHÔNG có bệnh thuộc Phụ lục I TT25 -> Đề xuất 02
    if ((maLoaiKcb === '05' || maLoaiKcb === '08') && options.checkReverse05_08 && catalogAvailable) {
        // Chỉ cảnh báo nếu có mã bệnh chính trên hồ sơ nhưng không khớp danh mục PL1
        if (maBenhChinh && matchedPl1Diseases.length === 0) {
            const checkedScope = [
                'Mã bệnh chính',
                options.includeMaBenhKtFor02 ? 'Mã bệnh KT' : null,
                options.includeMaBenhYhctFor02 ? 'Mã bệnh YHCT' : null,
            ]
                .filter(Boolean)
                .join(', ');
            addViolation(
                '05_08_NO_PL1_DISEASE',
                `Mã loại KCB là ${maLoaiKcb} (Điều trị ngoại trú dài ngày PL I TT25) nhưng ${checkedScope} [${maBenhChinh}${options.includeMaBenhKtFor02 && maBenhKtList.length > 0 ? '; KT: ' + maBenhKtList.join(',') : ''}] KHÔNG thuộc Phụ lục I TT25/2025 → Kiểm tra chuyển sang mã 02 (Điều trị ngoại trú thường).`,
                '02'
            );
        }
    }

    // 2. Mã 03: Nội trú dưới 4 giờ -> bắt buộc mã 09
    if (maLoaiKcb === '03' && options.check03Under4Hours && hasTimePrecision && dateVao && dateRa && dateRa >= dateVao) {
        if (isUnder4Hours(timeBreakdown.totalDurationMinutes, options.fourHourThresholdMode)) {
            const thresholdLabel = options.fourHourThresholdMode === 'STRICT_LT' ? '< 4 giờ (< 240 phút)' : '≤ 4 giờ (≤ 240 phút)';
            addViolation(
                '03_UNDER_4H',
                `Mã loại KCB là 03 (Điều trị nội trú) nhưng thời gian điều trị thực tế là ${formatDurationHm(timeBreakdown.totalDurationMinutes)} (${timeBreakdown.totalDurationMinutes} phút, ${thresholdLabel}) → Bắt buộc sử dụng mã 09 (Điều trị nội trú dưới 04 giờ).`,
                '09'
            );
        }
    }

    // 3. Mã 04: Điều trị ban ngày
    if (maLoaiKcb === '04') {
        if (options.check04Under4Hours && hasTimePrecision && dateVao && dateRa && dateRa >= dateVao) {
            if (isUnder4Hours(timeBreakdown.totalDurationMinutes, options.fourHourThresholdMode)) {
                const thresholdLabel = options.fourHourThresholdMode === 'STRICT_LT' ? '< 4 giờ (< 240 phút)' : '≤ 4 giờ (≤ 240 phút)';
                addViolation(
                    '04_UNDER_4H',
                    `Mã loại KCB là 04 (Điều trị ban ngày) nhưng tổng thời gian điều trị chỉ ${formatDurationHm(timeBreakdown.totalDurationMinutes)} (${timeBreakdown.totalDurationMinutes} phút, ${thresholdLabel}) → Theo TT25 không áp dụng mã 04, bắt buộc dùng mã 09.`,
                    '09'
                );
            }
        }

        if (options.check04Overnight) {
            const startH = String(options.daycareOfficeStartHour).padStart(2, '0');
            const endH = String(options.daycareOfficeEndHour).padStart(2, '0');
            const method = options.daycareOvernightMethod || 'BY_OUT_OF_HOURS_ORDERS';
            const tol = Math.max(0, Number(options.daycareOvernightToleranceMinutes) || 0);

            const hasAdmissionOvernight =
                dateVao &&
                dateRa &&
                dateRa >= dateVao &&
                (options.daycareOvernightMode === 'CROSS_MIDNIGHT_OR_MULTI_DAY'
                    ? (timeBreakdown.crossesMidnightOrMultiDay && timeBreakdown.overnightMinutes > tol) ||
                      (hasTimePrecision && timeBreakdown.officeMinutes === 0 && timeBreakdown.overnightMinutes > tol)
                    : timeBreakdown.overnightMinutes > tol);

            const hasOrderOvernight = outOfHoursItems.length > 0;

            const shouldFlag =
                method === 'BY_OUT_OF_HOURS_ORDERS'
                    ? hasOrderOvernight
                    : method === 'BY_ADMISSION_DISCHARGE'
                      ? hasAdmissionOvernight
                      : hasOrderOvernight || hasAdmissionOvernight;

            if (shouldFlag) {
                if (hasOrderOvernight) {
                    const previewOrders = outOfHoursItems
                        .slice(0, 3)
                        .map(o => formatOutOfHoursOrderSummary(o))
                        .join('; ');
                    const moreCount =
                        outOfHoursItems.length > 3 ? ` ... (+${outOfHoursItems.length - 3} dòng ngoài giờ khác)` : '';
                    addViolation(
                        '04_OVERNIGHT',
                        `Mã loại KCB là 04 (Điều trị ban ngày) nhưng có ${outOfHoursItems.length} dòng chi phí/y lệnh phát sinh ngoài giờ (${endH}:00 → ${startH}:00 hôm sau, tổng tiền ${outOfHoursTotalCost.toLocaleString('vi-VN')} đ): ${previewOrders}${moreCount} → Không hợp lệ ban ngày (xem xét chuyển mã 03).`,
                        '03'
                    );
                } else if (hasAdmissionOvernight) {
                    const segText = timeBreakdown.overnightSegments.slice(0, 3).join('; ');
                    const moreCount =
                        timeBreakdown.overnightSegments.length > 3
                            ? ` (+${timeBreakdown.overnightSegments.length - 3} khoảng khác)`
                            : '';
                    addViolation(
                        '04_OVERNIGHT',
                        `Mã loại KCB là 04 (Điều trị ban ngày, không lưu qua đêm) nhưng khoảng NGAY_VAO → NGAY_RA có ${formatDurationHm(timeBreakdown.overnightMinutes)} nằm trong khung ${endH}:00 → ${startH}:00 hôm sau${segText ? `: ${segText}${moreCount}` : ''}. Giờ HC (${startH}:00-${endH}:00): ${formatDurationHm(timeBreakdown.officeMinutes)}.`,
                        '03'
                    );
                }
            }
        }

        if (options.check04InpatientBed && bedGroupMatchesCount > 0) {
            addViolation(
                '04_INPATIENT_BED',
                `Mã loại KCB là 04 (Điều trị ban ngày) nhưng XML3 có ${bedGroupMatchesCount} dòng tiền giường thuộc nhóm ${inpatientBedGroupNorm} → Kiểm tra lại mã nhóm giường hoặc mã loại KCB (03).`,
                '03'
            );
        }
    }

    // 4. Mã 05: Ngoại trú dài ngày PL I nhưng có thực hiện DVKT -> bắt buộc mã 08
    if (maLoaiKcb === '05' && options.check05WithDvktTo08 && hasAnyDvkt) {
        if (dvktItems.length > 0) {
            const previewList = dvktItems
                .slice(0, 4)
                .map(d => `[Nhóm ${d.maNhom}] ${d.tenDv} (${d.maDv})`)
                .join('; ');
            const more = dvktItems.length > 4 ? ` ... (+${dvktItems.length - 4} DVKT khác)` : '';
            addViolation(
                '05_HAS_DVKT',
                `Mã loại KCB là 05 (Chỉ khám bệnh & lĩnh thuốc) nhưng XML3 có ${dvktItems.length} dịch vụ kỹ thuật: ${previewList}${more} → Bắt buộc sử dụng mã 08, không sử dụng mã 05.`,
                '08'
            );
        } else if (hasXml1DvktFallback) {
            addViolation(
                '05_HAS_DVKT',
                `Mã loại KCB là 05 (Chỉ khám bệnh & lĩnh thuốc) nhưng XML1 có chi phí DVKT (XN/CĐHA/PTTT/DVKT tỷ lệ/Máu = ${xml1DvktSum.toLocaleString('vi-VN')} đ) → Bắt buộc sử dụng mã 08, không sử dụng mã 05.`,
                '08'
            );
        }
    }

    const errorTypes = violations.map(v => v.type);
    const primaryViolation = violations[0] || null;
    const isError = violations.length > 0;
    const suggestedMaLoaiKcb = primaryViolation ? primaryViolation.suggestedKcb : maLoaiKcb;
    const summaryReason = violations.map(v => v.message).join(' | ');

    return {
        maLk,
        maBn,
        hoTen,
        maKhoa,
        tenKhoa,
        maKhoaXml1,
        maKhoaRv,
        maLoaiKcb,
        tenLoaiKcb,
        maLoaiRv,
        tenLoaiRv,
        ngayVaoStr,
        ngayVaoNoiTruStr,
        ngayRaStr,
        ngayVaoDisplay: formatXmlDateDisplay(ngayVaoStr),
        ngayVaoNoiTruDisplay: formatXmlDateDisplay(ngayVaoNoiTruStr),
        ngayRaDisplay: formatXmlDateDisplay(ngayRaStr),
        hasTimePrecision,
        durationMinutes: timeBreakdown.totalDurationMinutes,
        durationHours: timeBreakdown.totalDurationHours,
        officeMinutes: timeBreakdown.officeMinutes,
        officeHours: timeBreakdown.officeHours,
        overnightMinutes: timeBreakdown.overnightMinutes,
        overnightHours: timeBreakdown.overnightHours,
        overnightSegments: timeBreakdown.overnightSegments,
        crossesMidnightOrMultiDay: timeBreakdown.crossesMidnightOrMultiDay,
        maBenhChinh,
        tenBenhChinh,
        maBenhKtList,
        maBenhYhctList,
        matchedPl1Diseases,
        dvktItems,
        dvktTotalCost,
        outOfHoursItems,
        outOfHoursTotalCost,
        bedGroupMatchesCount,
        totalChiPhi,
        totalBhtt,
        isError,
        errorTypes,
        primaryErrorType: primaryViolation ? primaryViolation.type : null,
        suggestedMaLoaiKcb,
        violations,
        summaryReason,
        rawRecord: record,
    };
}

function createEmptyCountByType(): Record<KcbTypeErrorType, number> {
    return {
        '02_HAS_PL1_DISEASE': 0,
        '05_08_NO_PL1_DISEASE': 0,
        '03_UNDER_4H': 0,
        '04_UNDER_4H': 0,
        '04_OVERNIGHT': 0,
        '04_INPATIENT_BED': 0,
        '05_HAS_DVKT': 0,
    };
}

/**
 * Rà soát hàng loạt toàn bộ danh sách hồ sơ XML theo TT25/2025/TT-BYT
 */
export function auditKcbTypesBatch(
    records: HosoRecord[],
    pl1Catalog: Pl1CatalogSource,
    options: KcbTypeAuditOptions = DEFAULT_KCB_TYPE_AUDIT_OPTIONS,
    departmentsMap: Record<string, string> = {}
): KcbTypeAuditBatchResult {
    const allAudits: KcbTypeRecordAudit[] = [];
    const errorAudits: KcbTypeRecordAudit[] = [];
    const countByType = createEmptyCountByType();
    const countCheckedByKcb = { kcb02: 0, kcb03: 0, kcb04: 0, kcb05: 0, kcb08: 0 };

    const deptMap = new Map<
        string,
        {
            maKhoa: string;
            tenKhoa: string;
            totalRecords: number;
            errorRecords: number;
            countByType: Record<KcbTypeErrorType, number>;
        }
    >();

    for (const rec of records) {
        const audit = auditKcbTypeForRecord(rec, pl1Catalog, options, departmentsMap);
        allAudits.push(audit);

        if (audit.maLoaiKcb === '02') countCheckedByKcb.kcb02++;
        else if (audit.maLoaiKcb === '03') countCheckedByKcb.kcb03++;
        else if (audit.maLoaiKcb === '04') countCheckedByKcb.kcb04++;
        else if (audit.maLoaiKcb === '05') countCheckedByKcb.kcb05++;
        else if (audit.maLoaiKcb === '08') countCheckedByKcb.kcb08++;

        let dept = deptMap.get(audit.maKhoa);
        if (!dept) {
            dept = {
                maKhoa: audit.maKhoa,
                tenKhoa: audit.tenKhoa,
                totalRecords: 0,
                errorRecords: 0,
                countByType: createEmptyCountByType(),
            };
            deptMap.set(audit.maKhoa, dept);
        }
        dept.totalRecords++;

        if (audit.isError) {
            errorAudits.push(audit);
            dept.errorRecords++;
            for (const errType of audit.errorTypes) {
                countByType[errType]++;
                dept.countByType[errType]++;
            }
        }
    }

    const departmentSummaries: KcbTypeDepartmentSummary[] = Array.from(deptMap.values())
        .filter(d => d.errorRecords > 0 || d.totalRecords > 0)
        .map(d => ({
            ...d,
            complianceRate:
                d.totalRecords > 0
                    ? Math.round(((d.totalRecords - d.errorRecords) / d.totalRecords) * 1000) / 10
                    : 100,
        }))
        .sort((a, b) => b.errorRecords - a.errorRecords || b.totalRecords - a.totalRecords);

    return {
        allAudits,
        errorAudits,
        departmentSummaries,
        totalRecords: records.length,
        totalErrors: errorAudits.length,
        countByType,
        countCheckedByKcb,
    };
}

