import type {
    ContractPackageRow,
    DepartmentGroupConfig,
    DuplicateExamineeMaBaAlert,
    ExamineeMatchField,
    ExamineeMatchStatus,
    ExamineeRecord,
    GenderType,
    MissingServiceInfo,
    OutsideUnitPatientRow,
    ParsedContractPackage,
    ParsedExamineeDataset,
    ParsedHisDataset,
    PatientReconcileRow,
    PatientReconcileStatus,
    PatientServiceCellState,
    PriceMismatchItem,
    RawHisRow,
    ReconcileOptions,
    ReconcileResult,
    ServiceGroupCategory,
    ServiceSummaryRow,
    UnitHisRowStatus,
    UnmatchedExamineeAlert,
    UnmatchedSuggestedHisMatch,
} from '../_types';
import { normalizeCompareKey, normalizeDateString } from './excelParser';

export const DEFAULT_DEPT_GROUP_CONFIG: DepartmentGroupConfig = {
    departmentOverrides: {},
    cdhaKeywords: [
        'cđha',
        'chẩn đoán hình ảnh',
        'siêu âm',
        'x quang',
        'x-quang',
        'xquang',
        'ct scanner',
        'cắt lớp',
        'mri',
        'cộng hưởng từ',
        'thăm dò chức năng',
        'điện tim',
        'điện tâm đồ',
        'nội soi',
        'đo mật độ xương',
        'đo chức năng hô hấp',
    ],
    xetNghiemKeywords: [
        'xét nghiệm',
        'hoá sinh',
        'hóa sinh',
        'vi sinh',
        'huyết học',
        'truyền máu',
        'giải phẫu bệnh',
        'tế bào',
        'papanicolaou',
        'nước tiểu',
        'định lượng',
        'tổng phân tích',
        'hpv',
        'phụ-sản',
        'phụ sản',
    ],
};

const DEFAULT_CLINICAL_ITEMS: { danhMuc: string; yNghia: string }[] = [
    {
        danhMuc: 'Khám thể lực: (Chiều cao, cân nặng; đo mạch, huyết áp)',
        yNghia: 'Đo chiều cao, cân nặng, đo mạch, huyết áp',
    },
    {
        danhMuc:
            'Khám Nội khoa (Tuần hoàn, hô hấp, tiêu hóa, thận-tiết niệu, nội tiết, cơ - xương - khớp, thần kinh, tâm thần)',
        yNghia:
            'Khám nội khoa chung, tư vấn sức khoẻ, tư vấn dùng thuốc, chế độ ăn, tập luyện, kết luận về sức khoẻ',
    },
    {
        danhMuc: 'Khám Ngoại khoa',
        yNghia: 'Phát hiện một số bệnh lý ngoại khoa',
    },
    {
        danhMuc: 'Khám Da liễu',
        yNghia: 'Phát hiện một số bệnh lý về Da',
    },
    {
        danhMuc: 'Khám Mắt',
        yNghia: 'Đánh giá thị lực, Phát hiện một số bệnh lý về mắt',
    },
    {
        danhMuc: 'Nội soi Tai - mũi - họng',
        yNghia: 'Phát hiện một số bệnh lý Tai - mũi - họng',
    },
    {
        danhMuc: 'Khám Răng - hàm - mặt',
        yNghia: 'Phát hiện một số bệnh lý Răng - hàm - mặt',
    },
    {
        danhMuc: 'Khám Phụ khoa',
        yNghia: 'Phát hiện một số bệnh lý phụ khoa',
    },
];

export function classifyDepartmentCategory(
    khoaPhongThucHien: string,
    serviceName: string,
    fallbackCategory: ServiceGroupCategory | undefined,
    config: DepartmentGroupConfig
): 'CDHA_TDCN' | 'XET_NGHIEM' {
    if (khoaPhongThucHien) {
        const directOverride = config.departmentOverrides[khoaPhongThucHien];
        if (directOverride) return directOverride;

        const deptNorm = normalizeCompareKey(khoaPhongThucHien);
        if (config.xetNghiemKeywords.some((kw) => kw && deptNorm.includes(normalizeCompareKey(kw)))) {
            return 'XET_NGHIEM';
        }
        if (config.cdhaKeywords.some((kw) => kw && deptNorm.includes(normalizeCompareKey(kw)))) {
            return 'CDHA_TDCN';
        }
    }

    if (fallbackCategory === 'XET_NGHIEM' || fallbackCategory === 'CDHA_TDCN') {
        return fallbackCategory;
    }

    const svcNorm = normalizeCompareKey(serviceName);
    if (config.xetNghiemKeywords.some((kw) => kw && svcNorm.includes(normalizeCompareKey(kw)))) {
        return 'XET_NGHIEM';
    }
    if (config.cdhaKeywords.some((kw) => kw && svcNorm.includes(normalizeCompareKey(kw)))) {
        return 'CDHA_TDCN';
    }

    return 'XET_NGHIEM';
}

function getApplicablePackagePrice(row: ContractPackageRow, gender: GenderType): number | null {
    if (gender === 'NAM') return row.donGiaNam ?? row.donGiaChung;
    if (gender === 'NU') return row.donGiaNu ?? row.donGiaChung;
    return row.donGiaChung ?? row.donGiaNam ?? row.donGiaNu;
}

function isServiceApplicableToGender(row: ContractPackageRow, gender: GenderType): boolean {
    if (gender === 'NAM') return row.appliesNam;
    if (gender === 'NU') return row.appliesNu;
    return row.appliesNam || row.appliesNu;
}

export function getPackageMappingKey(pkgRow: ContractPackageRow): string {
    const trimmed = pkgRow.maDichVu.trim();
    if (trimmed) return trimmed;
    return `NAME:${normalizeCompareKey(pkgRow.danhMuc)}`;
}

function getAllCodesForPackageRow(
    pkgRow: ContractPackageRow,
    codeMappings: Record<string, string[]>
): string[] {
    const codes = new Set<string>();
    const mainCode = normalizeCompareKey(pkgRow.maDichVu);
    if (mainCode) codes.add(mainCode);

    const stableKey = getPackageMappingKey(pkgRow);
    const mapped =
        codeMappings[stableKey] ||
        codeMappings[pkgRow.maDichVu] ||
        codeMappings[mainCode] ||
        [];
    for (const alias of mapped) {
        const norm = normalizeCompareKey(alias);
        if (norm) codes.add(norm);
    }
    return Array.from(codes);
}

function tokenizeVietnameseServiceName(name: string): string[] {
    const cleaned = normalizeCompareKey(name)
        .replace(/[\[\]\(\)\.,:;\-\/]/g, ' ')
        .replace(/\bx\s*-?\s*quang\b/g, 'xquang')
        .replace(/\bu\s+rê\b/g, 'urê')
        .replace(/\s+/g, ' ')
        .trim();
    const stopWords = new Set(['đo', 'hoạt', 'độ', 'định', 'lượng', 'chụp', 'siêu', 'âm', 'máu', 'tổng', 'phân', 'tích', 'bằng', 'máy', 'theo', 'làm', 'khám', 'của', 'và', 'cho', 'với']);
    return cleaned
        .split(' ')
        .filter((w) => w.length >= 2 && !stopWords.has(w));
}

/**
 * Tự gợi ý ánh xạ mã dịch vụ từ HIS vào các dịch vụ trong Gói dựa theo độ tương đồng tên.
 */
export function suggestAutoCodeMappings(
    packageRows: ContractPackageRow[],
    hisRows: RawHisRow[],
    existingMappings: Record<string, string[]>
): Record<string, string[]> {
    const uniqueHisServices = new Map<string, { maDichVu: string; tenDichVu: string; normName: string; tokens: string[] }>();
    for (const r of hisRows) {
        if (!r.maDichVu) continue;
        if (!uniqueHisServices.has(r.maDichVu)) {
            const normName = normalizeCompareKey(r.tenDichVu).replace(/x\s*-?\s*quang/g, 'xquang');
            uniqueHisServices.set(r.maDichVu, {
                maDichVu: r.maDichVu,
                tenDichVu: r.tenDichVu,
                normName,
                tokens: tokenizeVietnameseServiceName(r.tenDichVu),
            });
        }
    }

    const hisList = Array.from(uniqueHisServices.values());
    const nextMappings: Record<string, string[]> = { ...existingMappings };

    for (const pkgRow of packageRows) {
        if (pkgRow.kind !== 'SERVICE') continue;
        const mapKey = getPackageMappingKey(pkgRow);
        if (pkgRow.maDichVu && hisList.some((h) => normalizeCompareKey(h.maDichVu) === normalizeCompareKey(pkgRow.maDichVu))) {
            continue;
        }
        if ((nextMappings[mapKey] || []).length > 0) {
            continue;
        }

        const pkgNorm = normalizeCompareKey(pkgRow.danhMuc).replace(/x\s*-?\s*quang/g, 'xquang');
        const pkgTokens = tokenizeVietnameseServiceName(pkgRow.danhMuc);
        if (!pkgNorm) continue;

        let bestScore = 0;
        let bestCode = '';

        for (const h of hisList) {
            let score = 0;
            if (h.normName === pkgNorm) {
                score = 100;
            } else if (h.normName.includes(pkgNorm) || pkgNorm.includes(h.normName)) {
                score = 80;
            } else if (pkgTokens.length > 0 && h.tokens.length > 0) {
                const hSet = new Set(h.tokens);
                const overlap = pkgTokens.filter((t) => hSet.has(t)).length;
                const unionSize = new Set([...pkgTokens, ...h.tokens]).size;
                const jaccard = unionSize > 0 ? (overlap / unionSize) * 100 : 0;
                const ratioPkg = overlap / pkgTokens.length;
                score = ratioPkg >= 0.6 ? Math.max(jaccard, ratioPkg * 75) : jaccard;
            }

            if (score > bestScore && score >= 50) {
                bestScore = score;
                bestCode = h.maDichVu;
            }
        }

        if (bestCode) {
            nextMappings[mapKey] = [bestCode];
        }
    }

    return nextMappings;
}

interface MatchCandidateFields {
    hoTen: string;
    ngaySinh: string;
    gioiTinh: GenderType;
    cccd: string;
    maBhyt: string;
    maBenhNhan: string;
    maBenhAn: string;
}

function buildCompositeMatchKey(
    fields: ExamineeMatchField[],
    data: MatchCandidateFields
): string {
    const effectiveFields: ExamineeMatchField[] =
        fields.length > 0 ? fields : ['HO_TEN', 'NGAY_SINH'];

    const parts: string[] = [];
    for (const field of effectiveFields) {
        switch (field) {
            case 'HO_TEN': {
                const v = normalizeCompareKey(data.hoTen);
                if (!v) return '';
                parts.push(v);
                break;
            }
            case 'NGAY_SINH': {
                const v = normalizeCompareKey(data.ngaySinh);
                if (!v) return '';
                parts.push(v);
                break;
            }
            case 'GIOI_TINH': {
                if (data.gioiTinh === 'KHAC') return '';
                parts.push(data.gioiTinh);
                break;
            }
            case 'CCCD': {
                const v = normalizeCompareKey(data.cccd).replace(/\s/g, '');
                if (!v) return '';
                parts.push(v);
                break;
            }
            case 'MA_BHYT': {
                const v = normalizeCompareKey(data.maBhyt).replace(/\s/g, '');
                if (!v) return '';
                parts.push(v);
                break;
            }
            case 'MA_BENH_NHAN': {
                const v = normalizeCompareKey(data.maBenhNhan);
                if (!v) return '';
                parts.push(v);
                break;
            }
            case 'MA_BENH_AN': {
                const v = normalizeCompareKey(data.maBenhAn);
                if (!v) return '';
                parts.push(v);
                break;
            }
        }
    }
    return parts.join('|');
}

function isSwappedDayMonth(d1: string, d2: string): boolean {
    const m1 = d1.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const m2 = d2.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m1 || !m2) return false;
    return m1[3] === m2[3] && m1[1] === m2[2] && m1[2] === m2[1] && m1[1] !== m1[2];
}

function extractCccdFromRaw(rawInfo: Record<string, string | number | null>): string {
    for (const [k, v] of Object.entries(rawInfo)) {
        const normKey = normalizeCompareKey(k);
        if (normKey.includes('cccd') || normKey.includes('căn cước') || normKey.includes('cmnd')) {
            if (v !== null && v !== undefined && String(v).trim() !== '') {
                return String(v).trim();
            }
        }
    }
    return '';
}

function resolveCanonicalClinicalItems(pkgRows: ContractPackageRow[]): ContractPackageRow[] {
    const clinicalRows = pkgRows.filter(
        (r) => r.kind === 'CLINICAL_BASE' || r.kind === 'CLINICAL_SUB'
    );
    const baseRow = pkgRows.find((r) => r.kind === 'CLINICAL_BASE');

    if (clinicalRows.length >= 8 && baseRow) {
        return clinicalRows;
    }

    const basePrice = baseRow?.donGiaChung ?? baseRow?.donGiaNam ?? baseRow?.donGiaNu ?? 160000;
    const baseNam = baseRow ? baseRow.appliesNam : true;
    const baseNu = baseRow ? baseRow.appliesNu : true;
    const baseExpectedQty = baseRow?.soLuongDuKien ?? null;

    return DEFAULT_CLINICAL_ITEMS.map((item, idx) => ({
        id: idx === 0 && baseRow ? baseRow.id : `default-clinical-${idx + 1}`,
        rowIndex: idx + 1,
        kind: idx === 0 ? 'CLINICAL_BASE' : 'CLINICAL_SUB',
        stt: String(idx + 1),
        danhMuc: idx === 0 && baseRow ? baseRow.danhMuc : item.danhMuc,
        yNghia: idx === 0 && baseRow && baseRow.yNghia ? baseRow.yNghia : item.yNghia,
        appliesNam: baseNam,
        appliesNu: baseNu,
        donGiaNam: idx === 0 ? basePrice : null,
        donGiaNu: idx === 0 ? basePrice : null,
        donGiaChung: idx === 0 ? basePrice : null,
        soLuongDuKien: idx === 0 ? baseExpectedQty : null,
        maDichVu: '',
        originalCategory: 'CLINICAL',
    }));
}

function isStrayPackageHeaderRow(row: ContractPackageRow): boolean {
    const nameNorm = normalizeCompareKey(row.danhMuc);
    const codeNorm = normalizeCompareKey(row.maDichVu);
    return (
        nameNorm === 'danh mục' ||
        codeNorm === 'mã dịch vụ' ||
        codeNorm === 'ma_dich_vu' ||
        codeNorm === 'mã tương đương' ||
        nameNorm === 'khám lâm sàng tổng quát' ||
        nameNorm.startsWith('chẩn đoán hình ảnh') ||
        nameNorm === 'xét nghiệm'
    );
}

/**
 * Động cơ đối chiếu 3 nguồn + phát hiện cảnh báo lệch ngày sinh / trùng Mã BA + hỗ trợ sửa trực tiếp trước khi xuất Excel.
 */
export function runKskReconciliation(
    pkg: ParsedContractPackage,
    dataset: ParsedHisDataset,
    options: ReconcileOptions,
    examineeDataset?: ParsedExamineeDataset | null
): ReconcileResult {
    const manualEdits = options.manualPatientEdits || {};
    const manualLinks = options.manualExamineeLinks || {};
    const manualMergeSet = new Set(options.manualMergeExamineeIds || []);

    // 1. Clean package rows & build code -> package rows index
    const cleanPkgRows = pkg.rows.filter((r) => !isStrayPackageHeaderRow(r));
    const codeToPackageRows = new Map<string, ContractPackageRow[]>();
    for (const pkgRow of cleanPkgRows) {
        if (pkgRow.kind !== 'SERVICE') continue;
        const codes = getAllCodesForPackageRow(pkgRow, options.codeMappings);
        for (const c of codes) {
            const list = codeToPackageRows.get(c) || [];
            list.push(pkgRow);
            codeToPackageRows.set(c, list);
        }
    }

    // 2. Group all HIS rows by patientKey (applying any manual edits keyed by patientKey)
    const allPatientGroups = new Map<string, RawHisRow[]>();
    for (const hisRow of dataset.rows) {
        const key =
            options.groupPatientBy === 'MA_BENH_NHAN'
                ? hisRow.maBenhNhan || hisRow.maBenhAn || hisRow.hoTen
                : hisRow.maBenhAn || hisRow.maBenhNhan || hisRow.hoTen;
        const normalizedKey = normalizeCompareKey(key) || hisRow.id;
        const override = manualEdits[normalizedKey];
        const effectiveRow: RawHisRow = override
            ? {
                  ...hisRow,
                  hoTen: override.hoTen ?? hisRow.hoTen,
                  ngaySinh: override.ngaySinh ? normalizeDateString(override.ngaySinh) : hisRow.ngaySinh,
                  gioiTinh: override.gioiTinh ?? hisRow.gioiTinh,
                  cccd: override.cccd ?? hisRow.cccd,
              }
            : hisRow;

        const group = allPatientGroups.get(normalizedKey) || [];
        group.push(effectiveRow);
        allPatientGroups.set(normalizedKey, group);
    }

    // 3. Apply manual edits on Examinee records and build strict composite match index
    const hasExamineeList = Boolean(examineeDataset && examineeDataset.rows.length > 0);
    const effectiveExaminees: ExamineeRecord[] = examineeDataset
        ? examineeDataset.rows.map((ex) => {
              const ov = manualEdits[ex.id];
              if (!ov) return ex;
              return {
                  ...ex,
                  hoTen: ov.hoTen ?? ex.hoTen,
                  ngaySinh: ov.ngaySinh ? normalizeDateString(ov.ngaySinh) : ex.ngaySinh,
                  gioiTinh: ov.gioiTinh ?? ex.gioiTinh,
                  cccd: ov.cccd ?? ex.cccd,
              };
          })
        : [];

    const examineeById = new Map<string, ExamineeRecord>(effectiveExaminees.map((e) => [e.id, e]));
    const examineeByCompositeKey = new Map<string, ExamineeRecord[]>();
    const matchFields: ExamineeMatchField[] =
        options.examineeMatchFields.length > 0
            ? options.examineeMatchFields
            : ['HO_TEN', 'NGAY_SINH', 'GIOI_TINH'];

    for (const ex of effectiveExaminees) {
        const key = buildCompositeMatchKey(matchFields, {
            hoTen: ex.hoTen,
            ngaySinh: ex.ngaySinh,
            gioiTinh: ex.gioiTinh,
            cccd: ex.cccd || extractCccdFromRaw(ex.rawCells),
            maBhyt: ex.maBhyt,
            maBenhNhan: ex.maBenhNhan,
            maBenhAn: ex.maBenhAn,
        });
        if (!key) continue;
        const list = examineeByCompositeKey.get(key) || [];
        list.push(ex);
        examineeByCompositeKey.set(key, list);
    }

    // Build reverse map from manualLinks (hisPatientKey -> examinee)
    const manualHisKeyToExaminee = new Map<string, ExamineeRecord>();
    for (const [exId, hisKey] of Object.entries(manualLinks)) {
        const ex = examineeById.get(exId);
        if (ex && hisKey) {
            manualHisKeyToExaminee.set(hisKey, ex);
        }
    }

    const matchedExamineeIds = new Set<string>();
    const examineeToMatchedHisKeys = new Map<string, string[]>();
    const rawUnitPatientGroups = new Map<string, { rows: RawHisRow[]; examinee?: ExamineeRecord }>();
    const outsideUnitPatients: OutsideUnitPatientRow[] = [];
    let outsideUnitRowCount = 0;

    for (const [patientKey, rows] of allPatientGroups.entries()) {
        if (!hasExamineeList) {
            rawUnitPatientGroups.set(patientKey, { rows });
            continue;
        }

        let matchedExaminee = manualHisKeyToExaminee.get(patientKey);
        if (!matchedExaminee) {
            const rep = rows.find((r) => r.gioiTinh !== 'KHAC') || rows[0];
            const hisCccd = rep.cccd || extractCccdFromRaw(rep.rawCells);
            const primaryKey = buildCompositeMatchKey(matchFields, {
                hoTen: rep.hoTen,
                ngaySinh: rep.ngaySinh,
                gioiTinh: rep.gioiTinh,
                cccd: hisCccd,
                maBhyt: rep.maBhyt,
                maBenhNhan: rep.maBenhNhan,
                maBenhAn: rep.maBenhAn,
            });
            if (primaryKey) {
                const candidates = examineeByCompositeKey.get(primaryKey);
                if (candidates && candidates.length > 0) {
                    matchedExaminee = candidates.find((c) => !matchedExamineeIds.has(c.id)) || candidates[0];
                }
            }
        }

        if (matchedExaminee) {
            matchedExamineeIds.add(matchedExaminee.id);
            const list = examineeToMatchedHisKeys.get(matchedExaminee.id) || [];
            list.push(patientKey);
            examineeToMatchedHisKeys.set(matchedExaminee.id, list);
            rawUnitPatientGroups.set(patientKey, { rows, examinee: matchedExaminee });
        } else {
            outsideUnitRowCount += rows.length;
            const rep = rows.find((r) => r.gioiTinh !== 'KHAC') || rows[0];
            const hisCccd = rep.cccd || extractCccdFromRaw(rep.rawCells);
            const maBaSet = new Set<string>();
            let doneCount = 0;
            let totalAmt = 0;
            for (const r of rows) {
                if (r.maBenhAn) maBaSet.add(r.maBenhAn);
                if (r.isDone) {
                    doneCount++;
                    totalAmt += r.soLuong * r.giaVienPhi;
                }
            }
            outsideUnitPatients.push({
                patientKey,
                maBenhNhan: rep.maBenhNhan,
                maBenhAnList: Array.from(maBaSet),
                hoTen: rep.hoTen,
                ngaySinh: rep.ngaySinh,
                gioiTinh: rep.gioiTinh,
                cccd: hisCccd,
                maBhyt: rep.maBhyt,
                diaChi: rep.diaChi,
                serviceCount: rows.length,
                doneCount,
                totalAmount: totalAmt,
                hisRows: rows,
            });
        }
    }

    // Apply explicit manual merges if user clicked "Gộp Mã BA" for specific examinees; otherwise DO NOT merge!
    const duplicateExamineeMaBaAlerts: DuplicateExamineeMaBaAlert[] = [];
    const unitPatientGroups = new Map<string, { rows: RawHisRow[]; examinee?: ExamineeRecord }>();

    if (!hasExamineeList) {
        for (const [k, v] of rawUnitPatientGroups.entries()) {
            unitPatientGroups.set(k, v);
        }
    } else {
        const mergedExamineeHandled = new Set<string>();
        for (const [examineeId, keys] of examineeToMatchedHisKeys.entries()) {
            if (keys.length > 1) {
                const ex = examineeById.get(examineeId);
                const allMaBas = new Set<string>();
                for (const k of keys) {
                    const grp = rawUnitPatientGroups.get(k);
                    grp?.rows.forEach((r) => {
                        if (r.maBenhAn) allMaBas.add(r.maBenhAn);
                    });
                }
                if (ex && !manualMergeSet.has(examineeId)) {
                    duplicateExamineeMaBaAlerts.push({
                        examineeId,
                        hoTen: ex.hoTen,
                        ngaySinh: ex.ngaySinh,
                        gioiTinh: ex.gioiTinh,
                        maBenhAnList: Array.from(allMaBas),
                        patientKeys: keys,
                    });
                }
            }
        }

        for (const [patientKey, grp] of rawUnitPatientGroups.entries()) {
            const exId = grp.examinee?.id;
            if (exId && manualMergeSet.has(exId)) {
                if (mergedExamineeHandled.has(exId)) continue;
                mergedExamineeHandled.add(exId);
                const keys = examineeToMatchedHisKeys.get(exId) || [patientKey];
                const combinedRows: RawHisRow[] = [];
                for (const k of keys) {
                    const sub = rawUnitPatientGroups.get(k);
                    if (sub) combinedRows.push(...sub.rows);
                }
                unitPatientGroups.set(keys[0], { rows: combinedRows, examinee: grp.examinee });
            } else {
                unitPatientGroups.set(patientKey, grp);
            }
        }
    }

    const unmatchedExaminees: ExamineeRecord[] = effectiveExaminees.filter(
        (e) => !matchedExamineeIds.has(e.id)
    );

    // Build suggested HIS matches for unmatched examinees (e.g., Nông Văn Duy 03/12/1988 vs 12/03/1988)
    const outsideByName = new Map<string, OutsideUnitPatientRow[]>();
    for (const outP of outsideUnitPatients) {
        const nk = normalizeCompareKey(outP.hoTen);
        if (!nk) continue;
        const list = outsideByName.get(nk) || [];
        list.push(outP);
        outsideByName.set(nk, list);
    }

    const unmatchedAlerts: UnmatchedExamineeAlert[] = unmatchedExaminees.map((ex) => {
        const nk = normalizeCompareKey(ex.hoTen);
        const candidates = nk ? outsideByName.get(nk) || [] : [];
        const suggestedHisMatches: UnmatchedSuggestedHisMatch[] = candidates.map((c) => {
            const diffReasons: string[] = [];
            if (ex.ngaySinh && c.ngaySinh && ex.ngaySinh !== c.ngaySinh) {
                if (isSwappedDayMonth(ex.ngaySinh, c.ngaySinh)) {
                    diffReasons.push(`Đảo ngày/tháng (DS: ${ex.ngaySinh} ↔ HIS: ${c.ngaySinh})`);
                } else {
                    diffReasons.push(`Lệch ngày sinh (DS: ${ex.ngaySinh} ↔ HIS: ${c.ngaySinh})`);
                }
            } else if (!ex.ngaySinh || !c.ngaySinh) {
                diffReasons.push(`Thiếu ngày sinh (DS: ${ex.ngaySinh || 'trống'} ↔ HIS: ${c.ngaySinh || 'trống'})`);
            }
            if (ex.gioiTinh !== 'KHAC' && c.gioiTinh !== 'KHAC' && ex.gioiTinh !== c.gioiTinh) {
                diffReasons.push('Lệch giới tính');
            }
            if (ex.cccd && c.cccd && ex.cccd !== c.cccd) {
                diffReasons.push(`Lệch CCCD (DS: ${ex.cccd} ↔ HIS: ${c.cccd})`);
            }
            if (diffReasons.length === 0) {
                diffReasons.push('Trùng Họ tên trong HIS ngoài DS');
            }
            return {
                patientKey: c.patientKey,
                maBenhNhan: c.maBenhNhan,
                maBenhAnList: c.maBenhAnList,
                hoTen: c.hoTen,
                ngaySinh: c.ngaySinh,
                gioiTinh: c.gioiTinh,
                cccd: c.cccd,
                diffReasons,
            };
        });
        return { examinee: ex, suggestedHisMatches };
    });

    // Unit HIS rows ONLY
    const unitHisRows: RawHisRow[] = [];
    for (const grp of unitPatientGroups.values()) {
        unitHisRows.push(...grp.rows);
    }

    let hisMalePatients = 0;
    let hisFemalePatients = 0;
    let hisOtherGenderPatients = 0;
    for (const { rows } of unitPatientGroups.values()) {
        const rep = rows.find((r) => r.gioiTinh !== 'KHAC') || rows[0];
        if (rep.gioiTinh === 'NAM') hisMalePatients++;
        else if (rep.gioiTinh === 'NU') hisFemalePatients++;
        else hisOtherGenderPatients++;
    }

    let exMalePatients = 0;
    let exFemalePatients = 0;
    let exOtherGenderPatients = 0;
    for (const ex of effectiveExaminees) {
        if (ex.gioiTinh === 'NAM') exMalePatients++;
        else if (ex.gioiTinh === 'NU') exFemalePatients++;
        else exOtherGenderPatients++;
    }

    const useExamineeForClinical =
        hasExamineeList &&
        (options.clinicalCountSource === 'EXAMINEE_LIST' || options.clinicalCountSource === 'AUTO');

    const malePatients = useExamineeForClinical ? exMalePatients : hisMalePatients;
    const femalePatients = useExamineeForClinical ? exFemalePatients : hisFemalePatients;
    const otherGenderPatients = useExamineeForClinical ? exOtherGenderPatients : hisOtherGenderPatients;
    const totalPatients = useExamineeForClinical
        ? effectiveExaminees.length
        : unitPatientGroups.size;

    // 4. Classify ONLY unit HIS rows
    const notDoneRows: RawHisRow[] = [];
    const outOfPackageRows: RawHisRow[] = [];
    const wrongGenderRows: RawHisRow[] = [];
    const priceMismatchRows: PriceMismatchItem[] = [];

    for (const hisRow of unitHisRows) {
        if (!hisRow.isDone) {
            notDoneRows.push(hisRow);
        }
        const codeKey = normalizeCompareKey(hisRow.maDichVu);
        const matchedPackages = codeKey ? codeToPackageRows.get(codeKey) : undefined;
        if (!matchedPackages || matchedPackages.length === 0) {
            outOfPackageRows.push(hisRow);
        } else {
            const eligible = matchedPackages.some((p) => isServiceApplicableToGender(p, hisRow.gioiTinh));
            if (!eligible) {
                wrongGenderRows.push(hisRow);
            }
        }
    }

    // 5. Build canonical Group I, Group II, Group III
    const canonicalClinical = resolveCanonicalClinicalItems(cleanPkgRows);
    const clinicalNameSet = new Set(
        DEFAULT_CLINICAL_ITEMS.map((c) => normalizeCompareKey(c.danhMuc))
    );
    const servicePackageItems = cleanPkgRows.filter((r) => {
        if (r.kind !== 'SERVICE') return false;
        const nameNorm = normalizeCompareKey(r.danhMuc);
        if (!r.maDichVu && clinicalNameSet.has(nameNorm)) return false;
        return true;
    });

    let totalContractExpectedAmount = 0;
    let totalActualAmount = 0;

    const clinicalSummaries: ServiceSummaryRow[] = canonicalClinical.map((pkgRow) => {
        if (pkgRow.kind === 'CLINICAL_SUB') {
            return {
                ...pkgRow,
                effectiveCode: '',
                assignedCategory: 'CLINICAL',
                khoaPhongThucHien: '',
                slNamThucTe: 0,
                slNuThucTe: 0,
                slThucTe: null,
                slChuaThucHien: 0,
                slSaiGioiTinh: 0,
                donGiaApDung: null,
                thanhTienThucTe: null,
                thanhTienDuKien: null,
                hasPriceMismatch: false,
                statusNote: 'Gộp trong giá khám chung',
            };
        }

        const slNamThucTe = pkgRow.appliesNam ? malePatients : 0;
        const slNuThucTe = pkgRow.appliesNu ? femalePatients : 0;
        const extraOther = pkgRow.appliesNam && pkgRow.appliesNu ? otherGenderPatients : 0;
        const slThucTe = slNamThucTe + slNuThucTe + extraOther;
        const donGiaApDung = pkgRow.donGiaChung ?? pkgRow.donGiaNam ?? pkgRow.donGiaNu ?? 160000;

        const thanhTienThucTe =
            slNamThucTe * (pkgRow.donGiaNam ?? donGiaApDung) +
            slNuThucTe * (pkgRow.donGiaNu ?? donGiaApDung) +
            extraOther * donGiaApDung;

        const thanhTienDuKien =
            pkgRow.soLuongDuKien !== null ? pkgRow.soLuongDuKien * donGiaApDung : null;

        if (thanhTienDuKien !== null) totalContractExpectedAmount += thanhTienDuKien;
        totalActualAmount += thanhTienThucTe;

        const sourceTag = useExamineeForClinical ? 'theo DS khám' : 'theo HIS';
        return {
            ...pkgRow,
            effectiveCode: '',
            assignedCategory: 'CLINICAL',
            khoaPhongThucHien: '',
            slNamThucTe,
            slNuThucTe,
            slThucTe,
            slChuaThucHien: 0,
            slSaiGioiTinh: 0,
            donGiaApDung,
            thanhTienThucTe,
            thanhTienDuKien,
            hasPriceMismatch: false,
            statusNote: `Tính 1 lần/người (${slThucTe} người ${sourceTag})`,
        };
    });

    const cdhaSummaries: ServiceSummaryRow[] = [];
    const xnSummaries: ServiceSummaryRow[] = [];

    for (const pkgRow of servicePackageItems) {
        const codes = new Set(getAllCodesForPackageRow(pkgRow, options.codeMappings));
        let slNamThucTe = 0;
        let slNuThucTe = 0;
        let slOtherThucTe = 0;
        let slChuaThucHien = 0;
        let slSaiGioiTinh = 0;
        let hasPriceMismatch = false;
        const deptFreq = new Map<string, number>();

        for (const hisRow of unitHisRows) {
            const hisCode = normalizeCompareKey(hisRow.maDichVu);
            if (!hisCode || !codes.has(hisCode)) continue;

            if (hisRow.khoaPhongThucHien) {
                deptFreq.set(
                    hisRow.khoaPhongThucHien,
                    (deptFreq.get(hisRow.khoaPhongThucHien) || 0) + 1
                );
            }

            if (!isServiceApplicableToGender(pkgRow, hisRow.gioiTinh)) {
                slSaiGioiTinh += hisRow.soLuong;
                continue;
            }

            if (options.onlyCountDone && !hisRow.isDone) {
                slChuaThucHien += hisRow.soLuong;
                continue;
            }

            if (hisRow.gioiTinh === 'NAM') slNamThucTe += hisRow.soLuong;
            else if (hisRow.gioiTinh === 'NU') slNuThucTe += hisRow.soLuong;
            else slOtherThucTe += hisRow.soLuong;

            const expectedUnitPrice = getApplicablePackagePrice(pkgRow, hisRow.gioiTinh);
            if (
                expectedUnitPrice !== null &&
                hisRow.giaVienPhi > 0 &&
                Math.abs(hisRow.giaVienPhi - expectedUnitPrice) > 0.5
            ) {
                hasPriceMismatch = true;
                priceMismatchRows.push({
                    maBenhNhan: hisRow.maBenhNhan,
                    maBenhAn: hisRow.maBenhAn,
                    hoTen: hisRow.hoTen,
                    maDichVu: hisRow.maDichVu,
                    tenDichVu: hisRow.tenDichVu,
                    packagePrice: expectedUnitPrice,
                    hisPrice: hisRow.giaVienPhi,
                });
            }
        }

        let primaryDept = '';
        let maxDeptCount = 0;
        for (const [dept, cnt] of deptFreq.entries()) {
            if (cnt > maxDeptCount) {
                maxDeptCount = cnt;
                primaryDept = dept;
            }
        }

        const assignedCategory = classifyDepartmentCategory(
            primaryDept,
            pkgRow.danhMuc,
            pkgRow.originalCategory,
            options.deptGroupConfig
        );

        const slThucTe = slNamThucTe + slNuThucTe + slOtherThucTe;
        const donGiaApDung = pkgRow.donGiaChung ?? pkgRow.donGiaNam ?? pkgRow.donGiaNu;
        const priceNam = pkgRow.donGiaNam ?? donGiaApDung ?? 0;
        const priceNu = pkgRow.donGiaNu ?? donGiaApDung ?? 0;
        const priceOther = donGiaApDung ?? 0;

        const thanhTienThucTe =
            donGiaApDung !== null
                ? slNamThucTe * priceNam + slNuThucTe * priceNu + slOtherThucTe * priceOther
                : null;
        const thanhTienDuKien =
            pkgRow.soLuongDuKien !== null && donGiaApDung !== null
                ? pkgRow.soLuongDuKien * donGiaApDung
                : null;

        if (thanhTienDuKien !== null) totalContractExpectedAmount += thanhTienDuKien;
        if (thanhTienThucTe !== null) totalActualAmount += thanhTienThucTe;

        const notes: string[] = [];
        const allCodesForPkg = getAllCodesForPackageRow(pkgRow, options.codeMappings);
        const mappedAliases = options.codeMappings[getPackageMappingKey(pkgRow)] || [];
        const effectiveCode = pkgRow.maDichVu || mappedAliases.join(', ');

        if (allCodesForPkg.length === 0) notes.push('Chưa có mã dịch vụ');
        else if (slThucTe === 0 && slChuaThucHien === 0) notes.push('Chưa có dữ liệu trong HIS');
        if (slChuaThucHien > 0) notes.push(`${slChuaThucHien} ca chưa thực hiện`);
        if (slSaiGioiTinh > 0) notes.push(`${slSaiGioiTinh} ca sai giới tính`);
        if (hasPriceMismatch) notes.push('Có lệch đơn giá');

        const summaryItem: ServiceSummaryRow = {
            ...pkgRow,
            effectiveCode,
            assignedCategory,
            khoaPhongThucHien: primaryDept,
            slNamThucTe,
            slNuThucTe,
            slThucTe,
            slChuaThucHien,
            slSaiGioiTinh,
            donGiaApDung,
            thanhTienThucTe,
            thanhTienDuKien,
            hasPriceMismatch,
            statusNote: notes.length > 0 ? notes.join('; ') : 'Khớp',
        };

        if (assignedCategory === 'CDHA_TDCN') cdhaSummaries.push(summaryItem);
        else xnSummaries.push(summaryItem);
    }

    let runningStt = 1;
    const numberedClinical = clinicalSummaries.map((item) => ({
        ...item,
        stt: String(runningStt++),
    }));
    const numberedCdha = cdhaSummaries.map((item) => ({
        ...item,
        stt: String(runningStt++),
    }));
    const numberedXn = xnSummaries.map((item) => ({
        ...item,
        stt: String(runningStt++),
    }));

    const makeGroupHeader = (
        id: string,
        stt: string,
        danhMuc: string,
        cat: ServiceGroupCategory
    ): ServiceSummaryRow => ({
        id,
        rowIndex: 0,
        kind: 'GROUP',
        stt,
        danhMuc,
        yNghia: '',
        appliesNam: false,
        appliesNu: false,
        donGiaNam: null,
        donGiaNu: null,
        donGiaChung: null,
        soLuongDuKien: null,
        maDichVu: '',
        effectiveCode: '',
        originalCategory: cat,
        assignedCategory: cat,
        khoaPhongThucHien: '',
        slNamThucTe: 0,
        slNuThucTe: 0,
        slThucTe: null,
        slChuaThucHien: 0,
        slSaiGioiTinh: 0,
        donGiaApDung: null,
        thanhTienThucTe: null,
        thanhTienDuKien: null,
        hasPriceMismatch: false,
        statusNote: 'Nhóm mục',
    });

    const serviceRows: ServiceSummaryRow[] = [
        makeGroupHeader('grp-clinical', 'I', 'Khám lâm sàng tổng quát', 'CLINICAL'),
        ...numberedClinical,
        ...(numberedCdha.length > 0
            ? [
                  makeGroupHeader(
                      'grp-cdha',
                      'II',
                      'Chẩn đoán hình ảnh và thăm dò chức năng',
                      'CDHA_TDCN'
                  ),
                  ...numberedCdha,
              ]
            : []),
        ...(numberedXn.length > 0
            ? [
                  makeGroupHeader(
                      'grp-xn',
                      numberedCdha.length > 0 ? 'III' : 'II',
                      'Xét nghiệm',
                      'XET_NGHIEM'
                  ),
                  ...numberedXn,
              ]
            : []),
    ];

    // 6. Compute Patient-level Reconciliation strictly on Unit Patients
    const clinicalBaseItem = canonicalClinical.find((r) => r.kind === 'CLINICAL_BASE') || null;
    const orderedMatrixServices = [...numberedCdha, ...numberedXn].filter(
        (s) => getAllCodesForPackageRow(s, options.codeMappings).length > 0
    );
    const patientRows: PatientReconcileRow[] = [];
    const unitHisRowStatuses: Record<string, UnitHisRowStatus> = {};

    for (const [patientKey, { rows, examinee: matchedExaminee }] of unitPatientGroups.entries()) {
        const rep = rows.find((r) => r.gioiTinh !== 'KHAC') || rows[0];
        const examineeStatus: ExamineeMatchStatus = !hasExamineeList
            ? 'KHONG_AP_DUNG'
            : 'TRONG_DS_DA_KHAM';
        const examineeGenderMismatch = Boolean(
            matchedExaminee &&
                matchedExaminee.gioiTinh !== 'KHAC' &&
                rep.gioiTinh !== 'KHAC' &&
                matchedExaminee.gioiTinh !== rep.gioiTinh
        );

        const maBaSet = new Set<string>();
        rows.forEach((r) => {
            if (r.maBenhAn) maBaSet.add(r.maBenhAn);
        });

        const serviceCells: Record<string, PatientServiceCellState> = {};
        const missingServices: MissingServiceInfo[] = [];
        let donePackageServiceCount = 0;
        let expectedServiceCount = 0;

        if (clinicalBaseItem) {
            if (!isServiceApplicableToGender(clinicalBaseItem, rep.gioiTinh)) {
                serviceCells[clinicalBaseItem.id] = { amount: null, status: 'NOT_APPLICABLE' };
            } else {
                const clinicalFee = getApplicablePackagePrice(clinicalBaseItem, rep.gioiTinh) ?? 160000;
                serviceCells[clinicalBaseItem.id] = { amount: clinicalFee, status: 'DONE' };
            }
        }

        for (const exp of orderedMatrixServices) {
            if (!isServiceApplicableToGender(exp, rep.gioiTinh)) {
                serviceCells[exp.id] = { amount: null, status: 'NOT_APPLICABLE' };
                continue;
            }
            expectedServiceCount++;
            const codes = new Set(getAllCodesForPackageRow(exp, options.codeMappings));
            const matchingHis = rows.filter((r) => codes.has(normalizeCompareKey(r.maDichVu)));
            const validDoneRows = matchingHis.filter((r) => (options.onlyCountDone ? r.isDone : true));

            if (validDoneRows.length > 0) {
                donePackageServiceCount++;
                const unitPrice = getApplicablePackagePrice(exp, rep.gioiTinh) ?? validDoneRows[0].giaVienPhi;
                const totalItemAmt = validDoneRows.reduce((s, r) => s + r.soLuong * unitPrice, 0);
                serviceCells[exp.id] = { amount: totalItemAmt, status: 'DONE' };
            } else if (matchingHis.length > 0) {
                missingServices.push({
                    maDichVu: exp.effectiveCode || exp.maDichVu,
                    danhMuc: exp.danhMuc,
                    reason: 'CHUA_THUC_HIEN',
                });
                serviceCells[exp.id] = { amount: null, status: 'MISSING' };
            } else {
                missingServices.push({
                    maDichVu: exp.effectiveCode || exp.maDichVu,
                    danhMuc: exp.danhMuc,
                    reason: 'CHUA_CHI_DINH',
                });
                serviceCells[exp.id] = { amount: null, status: 'MISSING' };
            }
        }

        const outOfPackageServices: RawHisRow[] = [];
        const wrongGenderServices: RawHisRow[] = [];
        let totalPackageAmount = 0;
        let totalOutOfPackageAmount = 0;

        if (clinicalBaseItem && isServiceApplicableToGender(clinicalBaseItem, rep.gioiTinh)) {
            totalPackageAmount += getApplicablePackagePrice(clinicalBaseItem, rep.gioiTinh) ?? 160000;
        }

        for (const r of rows) {
            const codeKey = normalizeCompareKey(r.maDichVu);
            const matchedPkg = codeKey ? codeToPackageRows.get(codeKey) : undefined;
            if (!matchedPkg || matchedPkg.length === 0) {
                outOfPackageServices.push(r);
                unitHisRowStatuses[r.id] = !r.isDone
                    ? {
                          flag: 'OUT_OF_PACKAGE_NOT_DONE',
                          label: 'Ngoài gói | Chưa thực hiện',
                      }
                    : {
                          flag: 'OUT_OF_PACKAGE',
                          label: 'Ngoài gói (không có trong Rà soát)',
                      };
                if (!options.onlyCountDone || r.isDone) {
                    totalOutOfPackageAmount += r.soLuong * r.giaVienPhi;
                }
                continue;
            }

            const eligiblePkg = matchedPkg.find((p) => isServiceApplicableToGender(p, rep.gioiTinh));
            if (!eligiblePkg) {
                wrongGenderServices.push(r);
                unitHisRowStatuses[r.id] = {
                    flag: 'WRONG_GENDER',
                    label: !r.isDone
                        ? 'Sai giới tính gói | Chưa thực hiện'
                        : 'Sai giới tính gói (không tính quyết toán)',
                };
                continue;
            }

            if (!r.isDone) {
                unitHisRowStatuses[r.id] = {
                    flag: 'NOT_DONE',
                    label: options.onlyCountDone
                        ? 'Chưa thực hiện (không tính quyết toán)'
                        : 'Chưa thực hiện trên HIS',
                };
            } else {
                const expectedUnitPrice = getApplicablePackagePrice(eligiblePkg, rep.gioiTinh);
                if (
                    expectedUnitPrice !== null &&
                    r.giaVienPhi > 0 &&
                    Math.abs(r.giaVienPhi - expectedUnitPrice) > 0.5
                ) {
                    unitHisRowStatuses[r.id] = {
                        flag: 'PRICE_MISMATCH',
                        label: `Khớp (Lệch giá: HIS ${r.giaVienPhi.toLocaleString('vi-VN')}đ ≠ Gói ${expectedUnitPrice.toLocaleString('vi-VN')}đ)`,
                    };
                } else {
                    unitHisRowStatuses[r.id] = {
                        flag: 'MATCHED',
                        label: 'Khớp trong gói',
                    };
                }
            }

            if (!options.onlyCountDone || r.isDone) {
                const pkgPrice = getApplicablePackagePrice(eligiblePkg, rep.gioiTinh) ?? r.giaVienPhi;
                totalPackageAmount += r.soLuong * pkgPrice;
            }
        }

        const hasMissing = missingServices.length > 0;
        const hasExtra = outOfPackageServices.length > 0 || wrongGenderServices.length > 0;
        let status: PatientReconcileStatus = 'DU';
        if (hasMissing && hasExtra) status = 'THIEU_VA_PHAT_SINH';
        else if (hasMissing) status = 'THIEU';
        else if (hasExtra) status = 'PHAT_SINH';

        const cccd =
            matchedExaminee?.cccd ||
            (matchedExaminee ? extractCccdFromRaw(matchedExaminee.rawCells) : '') ||
            rep.cccd ||
            extractCccdFromRaw(rep.rawCells);

        patientRows.push({
            patientKey,
            matchedExamineeId: matchedExaminee?.id,
            maBenhNhan: rep.maBenhNhan,
            maBenhAnList: Array.from(maBaSet),
            hoTen: rep.hoTen,
            ngaySinh: rep.ngaySinh || matchedExaminee?.ngaySinh || '',
            cccd,
            gioiTinh: rep.gioiTinh,
            examineeStatus,
            examineeGenderMismatch,
            expectedServiceCount,
            donePackageServiceCount,
            missingServices,
            outOfPackageServices,
            wrongGenderServices,
            totalPackageAmount,
            totalOutOfPackageAmount,
            status,
            serviceCells,
            hisRows: rows,
            rawInfo: rep.rawCells,
            examineeInfo: matchedExaminee?.rawCells || {},
        });
    }

    // 7. Add examinees from DS Khám who had NO rows in HIS
    for (const ex of unmatchedExaminees) {
        const serviceCells: Record<string, PatientServiceCellState> = {};
        const missingServices: MissingServiceInfo[] = [];
        let expectedServiceCount = 0;

        let clinicalOnlyAmount = 0;
        if (clinicalBaseItem) {
            if (!isServiceApplicableToGender(clinicalBaseItem, ex.gioiTinh)) {
                serviceCells[clinicalBaseItem.id] = { amount: null, status: 'NOT_APPLICABLE' };
            } else if (useExamineeForClinical) {
                clinicalOnlyAmount =
                    getApplicablePackagePrice(clinicalBaseItem, ex.gioiTinh) ?? 160000;
                serviceCells[clinicalBaseItem.id] = { amount: clinicalOnlyAmount, status: 'DONE' };
            } else {
                serviceCells[clinicalBaseItem.id] = { amount: null, status: 'MISSING' };
            }
        }

        for (const exp of orderedMatrixServices) {
            if (!isServiceApplicableToGender(exp, ex.gioiTinh)) {
                serviceCells[exp.id] = { amount: null, status: 'NOT_APPLICABLE' };
            } else {
                expectedServiceCount++;
                missingServices.push({
                    maDichVu: exp.effectiveCode || exp.maDichVu,
                    danhMuc: exp.danhMuc,
                    reason: 'CHUA_CHI_DINH',
                });
                serviceCells[exp.id] = { amount: null, status: 'MISSING' };
            }
        }

        patientRows.push({
            patientKey: `unmatched-${ex.id}`,
            matchedExamineeId: ex.id,
            maBenhNhan: ex.maBenhNhan,
            maBenhAnList: ex.maBenhAn ? [ex.maBenhAn] : [],
            hoTen: ex.hoTen,
            ngaySinh: ex.ngaySinh,
            cccd: ex.cccd || extractCccdFromRaw(ex.rawCells),
            gioiTinh: ex.gioiTinh,
            examineeStatus: 'TRONG_DS_CHUA_CO_HIS',
            examineeGenderMismatch: false,
            expectedServiceCount,
            donePackageServiceCount: 0,
            missingServices,
            outOfPackageServices: [],
            wrongGenderServices: [],
            totalPackageAmount: clinicalOnlyAmount,
            totalOutOfPackageAmount: 0,
            status: missingServices.length > 0 ? 'THIEU' : 'DU',
            serviceCells,
            hisRows: [],
            rawInfo: {},
            examineeInfo: ex.rawCells,
        });
    }

    const multiMaBaPatients = patientRows.filter((p) => p.maBenhAnList.length > 1);
    const genderMismatchPatients = patientRows.filter((p) => p.examineeGenderMismatch);
    const totalOutOfPackageAmount = patientRows.reduce((acc, p) => acc + p.totalOutOfPackageAmount, 0);

    // Collect all original HIS rows belonging strictly to unit patients, sorted in original file/row order
    const fileOrderMap = new Map<string, number>();
    dataset.fileNames.forEach((fname, idx) => fileOrderMap.set(fname, idx));
    const seenUnitHisIds = new Set<string>();
    const sortedUnitHisRows: RawHisRow[] = [];
    for (const p of patientRows) {
        for (const r of p.hisRows) {
            if (!seenUnitHisIds.has(r.id)) {
                seenUnitHisIds.add(r.id);
                sortedUnitHisRows.push(r);
            }
        }
    }
    sortedUnitHisRows.sort((a, b) => {
        const fa = fileOrderMap.get(a.sourceFileName) ?? 0;
        const fb = fileOrderMap.get(b.sourceFileName) ?? 0;
        if (fa !== fb) return fa - fb;
        return a.rowNumber - b.rowNumber;
    });

    return {
        organizationName: options.organizationName.trim(),
        packageTitle: pkg.packageTitle,
        hasExamineeList,
        totalRegisteredExaminees: effectiveExaminees.length,
        matchedExamineesCount: matchedExamineeIds.size,
        unmatchedExamineesCount: unmatchedExaminees.length,
        outsideUnitPatientCount: outsideUnitPatients.length,
        outsideUnitRowCount,
        outsideUnitPatients,
        totalPatients,
        malePatients,
        femalePatients,
        otherGenderPatients,
        multiMaBaPatients,
        genderMismatchPatients,
        unmatchedAlerts,
        duplicateExamineeMaBaAlerts,
        serviceRows,
        patientRows,
        notDoneRows,
        outOfPackageRows,
        wrongGenderRows,
        priceMismatchRows,
        totalContractExpectedAmount,
        totalActualAmount,
        totalOutOfPackageAmount,
        unitHisColumns: dataset.availableColumns,
        unitHisRows: sortedUnitHisRows,
        unitHisRowStatuses,
    };
}

const MALE_ONLY_SERVICE_KEYWORDS = ['tiền liệt tuyến', 'tuyến tiền liệt', 'psa'];
const FEMALE_ONLY_SERVICE_KEYWORDS = [
    'tử cung',
    'phần phụ',
    'âm đạo',
    'cổ tử cung',
    'papanicolaou',
    'pap smear',
    'ca 125',
    'ca 15-3',
    'hpv',
    'phụ khoa',
];

function detectGenderApplicabilityFromHis(
    serviceName: string
): { appliesNam: boolean; appliesNu: boolean } {
    const norm = normalizeCompareKey(serviceName);
    if (FEMALE_ONLY_SERVICE_KEYWORDS.some((kw) => norm.includes(kw))) {
        return { appliesNam: false, appliesNu: true };
    }
    if (MALE_ONLY_SERVICE_KEYWORDS.some((kw) => norm.includes(kw))) {
        return { appliesNam: true, appliesNu: false };
    }
    return { appliesNam: true, appliesNu: true };
}

/**
 * Tự động tạo Gói KSK ảo từ dữ liệu HIS (giữ nguyên Phần I Khám lâm sàng 160.000đ + gom toàn bộ dịch vụ HIS vào Phần II và III).
 */
export function buildPackageFromHisDataset(
    dataset: ParsedHisDataset,
    deptConfig: DepartmentGroupConfig,
    clinicalFee = 160000
): ParsedContractPackage {
    const clinicalRows: ContractPackageRow[] = DEFAULT_CLINICAL_ITEMS.map((item, idx) => ({
        id: `auto-clin-${idx + 1}`,
        rowIndex: idx + 1,
        kind: idx === 0 ? 'CLINICAL_BASE' : 'CLINICAL_SUB',
        stt: String(idx + 1),
        danhMuc: item.danhMuc,
        yNghia: item.yNghia,
        appliesNam: true,
        appliesNu: true,
        donGiaNam: idx === 0 ? clinicalFee : null,
        donGiaNu: idx === 0 ? clinicalFee : null,
        donGiaChung: idx === 0 ? clinicalFee : null,
        soLuongDuKien: null,
        maDichVu: '',
        originalCategory: 'CLINICAL',
    }));

    const svcMap = new Map<
        string,
        {
            maDichVu: string;
            tenDichVu: string;
            deptFreq: Map<string, number>;
            priceFreq: Map<number, number>;
            firstOrder: number;
        }
    >();

    dataset.rows.forEach((r, idx) => {
        const codeKey = normalizeCompareKey(r.maDichVu);
        const nameKey = normalizeCompareKey(r.tenDichVu);
        const groupKey = codeKey || (nameKey ? `NAME:${nameKey}` : '');
        if (!groupKey) return;

        let entry = svcMap.get(groupKey);
        if (!entry) {
            entry = {
                maDichVu: r.maDichVu,
                tenDichVu: r.tenDichVu || r.maDichVu,
                deptFreq: new Map<string, number>(),
                priceFreq: new Map<number, number>(),
                firstOrder: idx,
            };
            svcMap.set(groupKey, entry);
        } else if (!entry.tenDichVu && r.tenDichVu) {
            entry.tenDichVu = r.tenDichVu;
        }

        if (r.khoaPhongThucHien) {
            entry.deptFreq.set(
                r.khoaPhongThucHien,
                (entry.deptFreq.get(r.khoaPhongThucHien) || 0) + 1
            );
        }
        if (r.giaVienPhi > 0) {
            entry.priceFreq.set(r.giaVienPhi, (entry.priceFreq.get(r.giaVienPhi) || 0) + 1);
        }
    });

    const cdhaServices: ContractPackageRow[] = [];
    const xnServices: ContractPackageRow[] = [];

    for (const entry of svcMap.values()) {
        let primaryDept = '';
        let maxDeptCnt = 0;
        for (const [dept, cnt] of entry.deptFreq.entries()) {
            if (cnt > maxDeptCnt) {
                maxDeptCnt = cnt;
                primaryDept = dept;
            }
        }

        let bestPrice = 0;
        let maxPriceCnt = 0;
        for (const [price, cnt] of entry.priceFreq.entries()) {
            if (cnt > maxPriceCnt || (cnt === maxPriceCnt && price > bestPrice)) {
                maxPriceCnt = cnt;
                bestPrice = price;
            }
        }

        const cat = classifyDepartmentCategory(
            primaryDept,
            entry.tenDichVu,
            undefined,
            deptConfig
        );
        const { appliesNam, appliesNu } = detectGenderApplicabilityFromHis(entry.tenDichVu);

        const row: ContractPackageRow = {
            id: `auto-svc-${entry.firstOrder}-${entry.maDichVu || entry.tenDichVu}`,
            rowIndex: 100 + entry.firstOrder,
            kind: 'SERVICE',
            stt: '',
            danhMuc: entry.tenDichVu,
            yNghia: '',
            appliesNam,
            appliesNu,
            donGiaNam: null,
            donGiaNu: null,
            donGiaChung: bestPrice,
            soLuongDuKien: null,
            maDichVu: entry.maDichVu,
            originalCategory: cat,
        };

        if (cat === 'CDHA_TDCN') cdhaServices.push(row);
        else xnServices.push(row);
    }

    const numberedServices = [...cdhaServices, ...xnServices].map((row, idx) => ({
        ...row,
        stt: String(DEFAULT_CLINICAL_ITEMS.length + idx + 1),
    }));

    return {
        fileName: dataset.fileNames[0] || 'Tong_hop_tu_HIS',
        sheetNames: ['HIS'],
        selectedSheet: 'HIS',
        packageTitle: 'Tổng hợp dịch vụ thực tế từ HIS',
        formatDetected: 'SIX_COL_QUOTE',
        rows: [...clinicalRows, ...numberedServices],
    };
}
