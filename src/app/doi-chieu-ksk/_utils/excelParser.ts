import * as XLSX from 'xlsx';
import type {
    ColumnConditionRule,
    ContractPackageRow,
    ExamineeRecord,
    GenderType,
    InspectedPreviewRow,
    InspectedSheetColumn,
    InspectedWorkbookState,
    MappingFieldDef,
    MappingSourceKind,
    PackageRowKind,
    ParsedContractPackage,
    ParsedExamineeDataset,
    ParsedHisDataset,
    RawHisRow,
    SourceColumnMapping,
} from '../_types';

export const EMPTY_CELL_SENTINEL = '__EMPTY__';

export function parseKeywordList(keywordText: string): string[] {
    return keywordText
        .split(/[,;\r\n]+/)
        .map((k) => normalizeUnicodeText(k))
        .filter(Boolean);
}

export function matchesConditionRule(
    rawValue: string,
    rule: ColumnConditionRule
): boolean {
    const normVal = normalizeCompareKey(rawValue);

    if (rule.operator === 'IN_LIST') {
        if (rule.selectedValues.length === 0) return true;
        return rule.selectedValues.some((sel) => {
            if (sel === EMPTY_CELL_SENTINEL) return normVal === '';
            return normVal === normalizeCompareKey(sel);
        });
    }

    const keywords = parseKeywordList(rule.keywordText);
    if (keywords.length === 0) return true;

    const hasAnyMatch = keywords.some((kw) => normVal.includes(normalizeCompareKey(kw)));
    if (rule.operator === 'CONTAINS_ANY') return hasAnyMatch;
    if (rule.operator === 'NOT_CONTAINS_ANY') return !hasAnyMatch;
    return true;
}

export const PACKAGE_MAPPING_FIELDS: MappingFieldDef[] = [
    { key: 'danhMuc', label: 'Tên dịch vụ (DANH MỤC)', required: true, hint: 'Tên kỹ thuật / dịch vụ trong gói' },
    { key: 'maDichVu', label: 'Mã dịch vụ (MA_DICH_VU)', hint: 'Khóa đối chiếu với dữ liệu HIS' },
    { key: 'nam', label: 'Cột Nam (giá hoặc đánh dấu x)', hint: 'Có giá trị (>0 hoặc x) = Nam làm' },
    { key: 'nu', label: 'Cột Nữ (giá hoặc đánh dấu x)', hint: 'Có giá trị (>0 hoặc x) = Nữ làm' },
    { key: 'donGiaChung', label: 'Đơn giá chung (nếu tách riêng)', hint: 'Dùng khi cột Nam/Nữ chỉ đánh dấu x' },
    { key: 'stt', label: 'Cột STT / Nhóm La Mã', hint: 'Nhận diện nhóm I, II, III' },
    { key: 'yNghia', label: 'Cột Ý nghĩa / Mô tả' },
    { key: 'soLuongDuKien', label: 'Cột Số lượng dự kiến' },
];

export const EXAMINEE_MAPPING_FIELDS: MappingFieldDef[] = [
    { key: 'hoTen', label: 'Họ và tên người khám', required: true, hint: 'Dùng để liên kết với HIS' },
    { key: 'ngaySinh', label: 'Ngày sinh', hint: 'Khuyên chọn để ghép chính xác' },
    { key: 'gioiTinh', label: 'Giới tính (1-NAM/2-NỮ hoặc Nam/Nữ)' },
    { key: 'cccd', label: 'CCCD / CMND', hint: 'Có thể dùng để ghép chính xác với HIS' },
    { key: 'maBhyt', label: 'Mã thẻ BHYT' },
    { key: 'diaChi', label: 'Địa chỉ / Nơi làm việc' },
    { key: 'sdt', label: 'Số điện thoại' },
    { key: 'maBenhNhan', label: 'Mã bệnh nhân (nếu có)' },
    { key: 'maBenhAn', label: 'Mã bệnh án (nếu có)' },
    { key: 'stt', label: 'Cột STT' },
];

export const HIS_MAPPING_FIELDS: MappingFieldDef[] = [
    { key: 'maDichVu', label: 'Mã dịch vụ', required: true, hint: 'Khóa đối chiếu với Gói KSK' },
    { key: 'maBenhNhan', label: 'Mã bệnh nhân', hint: 'Ít nhất chọn Mã BN, Mã BA hoặc Họ tên' },
    { key: 'maBenhAn', label: 'Mã bệnh án' },
    { key: 'hoTen', label: 'Họ và tên' },
    { key: 'ngaySinh', label: 'Ngày sinh' },
    { key: 'gioiTinh', label: 'Giới tính' },
    { key: 'cccd', label: 'CCCD / CMND (nếu có)' },
    { key: 'maBhyt', label: 'Mã thẻ BHYT (nếu có)' },
    { key: 'diaChi', label: 'Địa chỉ (nếu có)' },
    { key: 'sdt', label: 'Số điện thoại (nếu có)' },
    { key: 'tenDichVu', label: 'Tên dịch vụ' },
    { key: 'khoaPhongThucHien', label: 'Khoa phòng thực hiện', hint: 'Dùng xếp nhóm CĐHA/TDCN & Xét nghiệm' },
    { key: 'soLuong', label: 'Số lượng' },
    { key: 'giaVienPhi', label: 'Đơn giá / Giá viện phí' },
    { key: 'giaBHYT', label: 'Giá BHYT (tùy chọn)' },
    { key: 'thucHien', label: 'Trạng thái thực hiện', hint: 'Bỏ trống = mặc định tính đã thực hiện' },
    { key: 'thanhToan', label: 'Trạng thái thanh toán' },
];

export function getFieldsForSource(kind: MappingSourceKind): MappingFieldDef[] {
    if (kind === 'PACKAGE') return PACKAGE_MAPPING_FIELDS;
    if (kind === 'EXAMINEE') return EXAMINEE_MAPPING_FIELDS;
    return HIS_MAPPING_FIELDS;
}

export function normalizeUnicodeText(value: unknown): string {
    if (value === null || value === undefined) return '';
    return String(value)
        .normalize('NFC')
        .replace(/\u00A0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function normalizeCompareKey(value: unknown): string {
    return normalizeUnicodeText(value).toLowerCase();
}

export function normalizeGender(value: unknown): GenderType {
    const norm = normalizeCompareKey(value);
    if (!norm) return 'KHAC';
    if (
        norm === 'nam' ||
        norm === 'male' ||
        norm === 'm' ||
        norm === '1' ||
        norm.startsWith('1-') ||
        norm.includes('-nam')
    ) {
        return 'NAM';
    }
    if (
        norm === 'nữ' ||
        norm === 'nu' ||
        norm === 'female' ||
        norm === 'f' ||
        norm === '2' ||
        norm === '0' ||
        norm.startsWith('2-') ||
        norm.includes('-nữ') ||
        norm.includes('-nu')
    ) {
        return 'NU';
    }
    return 'KHAC';
}

export function normalizeDateString(value: unknown): string {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'number' && Number.isFinite(value) && value > 1000) {
        const parsed = XLSX.SSF.parse_date_code(value);
        if (parsed && parsed.y && parsed.m && parsed.d) {
            const dd = String(parsed.d).padStart(2, '0');
            const mm = String(parsed.m).padStart(2, '0');
            return `${dd}/${mm}/${parsed.y}`;
        }
    }

    const str = normalizeUnicodeText(value);
    if (!str) return '';

    const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmy) {
        return `${dmy[1].padStart(2, '0')}/${dmy[2].padStart(2, '0')}/${dmy[3]}`;
    }

    const ymd = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (ymd) {
        return `${ymd[3].padStart(2, '0')}/${ymd[2].padStart(2, '0')}/${ymd[1]}`;
    }

    return str;
}

export function cleanColumnHeader(rawHeader: unknown, fallbackIdx: number): string {
    const norm = normalizeUnicodeText(rawHeader);
    if (!norm) return `Cột_${fallbackIdx + 1}`;
    return norm.replace(/\(bắt buộc\)/gi, '').replace(/\s+/g, ' ').trim();
}

export function parseNumericCell(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }
    const raw = normalizeUnicodeText(value);
    if (!raw) return null;
    let cleaned = raw.replace(/\s/g, '');
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
        cleaned = cleaned.replace(/\./g, '');
    } else if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) {
        cleaned = cleaned.replace(/,/g, '');
    } else {
        cleaned = cleaned.replace(/,/g, '');
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
}

function isRomanNumeral(stt: string): boolean {
    return /^(I|II|III|IV|V|VI|VII|VIII|IX|X)$/i.test(stt.trim());
}

function isCheckMark(value: unknown): boolean {
    const norm = normalizeCompareKey(value);
    return (
        norm === 'x' ||
        norm === '✓' ||
        norm === 'v' ||
        norm === 'có' ||
        norm === 'co' ||
        norm === 'true' ||
        norm === '1'
    );
}

function isFooterOrNoiseRow(row: unknown[]): boolean {
    const joined = row.map((c) => normalizeCompareKey(c)).filter(Boolean).join(' ');
    if (!joined) return true;
    return (
        joined.startsWith('tổng') ||
        joined.includes('tổng giá dịch vụ') ||
        joined.includes('tổng số tiền bằng chữ') ||
        joined.startsWith('lạng sơn, ngày') ||
        joined.startsWith('giám đốc') ||
        joined.startsWith('đại diện')
    );
}

function findHeaderColIndex(headers: string[], candidates: string[]): number {
    const normalizedHeaders = headers.map(normalizeCompareKey);
    for (const cand of candidates) {
        const idx = normalizedHeaders.findIndex((h) => h === cand);
        if (idx !== -1) return idx;
    }
    for (const cand of candidates) {
        const idx = normalizedHeaders.findIndex((h) => h.includes(cand));
        if (idx !== -1) return idx;
    }
    return -1;
}

function toNullableCol(idx: number): number | null {
    return idx >= 0 ? idx : null;
}

function guessDefaultSheet(sheetNames: string[], kind: MappingSourceKind): string {
    if (kind === 'PACKAGE') {
        return (
            sheetNames.find((s) => !normalizeCompareKey(s).includes('tổng các dịch vụ')) ||
            sheetNames[0]
        );
    }
    if (kind === 'EXAMINEE') {
        return (
            sheetNames.find((s) => normalizeCompareKey(s) === 'danhsach') ||
            sheetNames.find((s) => normalizeCompareKey(s).includes('danh')) ||
            sheetNames[0]
        );
    }
    return sheetNames[0];
}

function guessHeaderRow1Based(matrix: unknown[][], kind: MappingSourceKind): number {
    const limit = Math.min(matrix.length, 25);

    if (kind === 'PACKAGE') {
        for (let i = 0; i < limit; i++) {
            const row = matrix[i] || [];
            const cells = row.map(normalizeCompareKey);
            const nonEmptyCount = cells.filter(Boolean).length;
            const hasNameCol = cells.some(
                (c) => c === 'danh mục' || c === 'tên dịch vụ' || c === 'ten dich vu' || c.includes('danh mục dịch vụ')
            );
            const hasOtherHeaderCol = cells.some(
                (c) =>
                    c === 'stt' ||
                    c.includes('ý nghĩa') ||
                    c.includes('mã dịch vụ') ||
                    c.includes('ma_dich_vu') ||
                    c.includes('đơn giá') ||
                    c === 'nam' ||
                    c === 'nữ'
            );
            if (hasNameCol && hasOtherHeaderCol && nonEmptyCount >= 2) {
                return i + 1;
            }
        }
        for (let i = 0; i < limit; i++) {
            const cells = (matrix[i] || []).map(normalizeCompareKey);
            if (cells.filter(Boolean).length >= 2 && cells.some((c) => c.includes('danh mục') || c.includes('tên dịch vụ'))) {
                return i + 1;
            }
        }
    } else if (kind === 'EXAMINEE') {
        for (let i = 0; i < limit; i++) {
            const cells = (matrix[i] || []).map((c) => normalizeCompareKey(cleanColumnHeader(c, 0)));
            if (
                cells.some(
                    (c) =>
                        c.includes('tenbenhnhan') ||
                        c.includes('họ tên') ||
                        c.includes('ho ten') ||
                        c.includes('họ và tên')
                )
            ) {
                return i + 1;
            }
        }
    } else {
        for (let i = 0; i < limit; i++) {
            const cells = (matrix[i] || []).map(normalizeCompareKey);
            const hasPatient = cells.some(
                (c) =>
                    c.includes('mã bệnh án') ||
                    c.includes('ma benh an') ||
                    c.includes('mã bệnh nhân') ||
                    c.includes('họ tên')
            );
            const hasService = cells.some(
                (c) => c.includes('mã dịch vụ') || c.includes('ma dich vu') || c === 'dịch vụ'
            );
            if (hasPatient && hasService) {
                return i + 1;
            }
        }
    }

    // Generic fallback: first row with at least 2 non-empty cells
    for (let i = 0; i < limit; i++) {
        const nonEmpty = (matrix[i] || []).filter((c) => normalizeUnicodeText(c) !== '').length;
        if (nonEmpty >= 2) return i + 1;
    }
    return 1;
}

function extractColumnsAtRow(
    matrix: unknown[][],
    headerRow1Based: number,
    dataStartRow1Based: number
): InspectedSheetColumn[] {
    const hIdx = Math.max(0, headerRow1Based - 1);
    const headerRow = matrix[hIdx] || [];
    const subRow = matrix[hIdx + 1] || [];
    const hasSubGender =
        subRow.map(normalizeCompareKey).some((c) => c === 'nam') &&
        subRow.map(normalizeCompareKey).some((c) => c === 'nữ' || c === 'nu');

    const sampleRow = matrix[Math.max(0, dataStartRow1Based - 1)] || [];
    const maxCols = Math.max(headerRow.length, subRow.length, sampleRow.length);

    const cols: InspectedSheetColumn[] = [];
    for (let c = 0; c < maxCols; c++) {
        const rawMain = normalizeUnicodeText(headerRow[c]);
        const rawSub = hasSubGender ? normalizeUnicodeText(subRow[c]) : '';
        const cleanedMain = rawMain.replace(/\(bắt buộc\)/gi, '').replace(/\s+/g, ' ').trim();
        let label = cleanedMain;
        if (hasSubGender && rawSub) {
            label = cleanedMain ? `${cleanedMain} / ${rawSub}` : rawSub;
        }
        if (!label) {
            label = `Cột ${XLSX.utils.encode_col(c)}`;
        }
        const sample = normalizeUnicodeText(sampleRow[c]);
        cols.push({
            index: c,
            colLetter: XLSX.utils.encode_col(c),
            label,
            sampleValue: sample.length > 35 ? `${sample.slice(0, 35)}…` : sample,
        });
    }
    return cols;
}

function guessAutoMapping(
    columns: InspectedSheetColumn[],
    kind: MappingSourceKind,
    subRow: unknown[]
): SourceColumnMapping {
    const labels = columns.map((c) => c.label);
    const subNorm = subRow.map(normalizeCompareKey);
    const hasSubGender =
        subNorm.some((c) => c === 'nam') && subNorm.some((c) => c === 'nữ' || c === 'nu');

    if (kind === 'PACKAGE') {
        const namFromSub = hasSubGender ? subNorm.findIndex((c) => c === 'nam') : -1;
        const nuFromSub = hasSubGender
            ? subNorm.findIndex((c) => c === 'nữ' || c === 'nu')
            : -1;

        return {
            stt: toNullableCol(findHeaderColIndex(labels, ['stt'])),
            danhMuc: toNullableCol(
                findHeaderColIndex(labels, ['danh mục', 'tên dịch vụ', 'ten dich vu', 'dịch vụ'])
            ),
            yNghia: toNullableCol(findHeaderColIndex(labels, ['ý nghĩa', 'mô tả', 'ghi chú'])),
            nam: toNullableCol(
                namFromSub !== -1
                    ? namFromSub
                    : findHeaderColIndex(labels, ['nam', 'giới tính / nam', 'đơn giá nam'])
            ),
            nu: toNullableCol(
                nuFromSub !== -1
                    ? nuFromSub
                    : findHeaderColIndex(labels, ['nữ', 'nu', 'giới tính / nữ', 'đơn giá nữ'])
            ),
            donGiaChung: toNullableCol(
                findHeaderColIndex(labels, ['đơn giá dịch vụ', 'đơn giá', 'don gia', 'giá'])
            ),
            soLuongDuKien: toNullableCol(findHeaderColIndex(labels, ['số lượng', 'so luong', 'sl'])),
            maDichVu: toNullableCol(
                findHeaderColIndex(labels, [
                    'ma_dich_vu',
                    'mã dịch vụ',
                    'ma dich vu',
                    'mã tương đương',
                    'mã kt',
                ])
            ),
        };
    }

    if (kind === 'EXAMINEE') {
        return {
            stt: toNullableCol(findHeaderColIndex(labels, ['stt'])),
            hoTen: toNullableCol(
                findHeaderColIndex(labels, ['tenbenhnhan', 'họ và tên', 'họ tên', 'ho ten', 'tên'])
            ),
            ngaySinh: toNullableCol(findHeaderColIndex(labels, ['ngaysinh', 'ngày sinh', 'ngay sinh', 'năm sinh'])),
            gioiTinh: toNullableCol(findHeaderColIndex(labels, ['gioitinh', 'giới tính', 'gioi tinh'])),
            cccd: toNullableCol(findHeaderColIndex(labels, ['cccd', 'cmnd', 'căn cước'])),
            maBhyt: toNullableCol(findHeaderColIndex(labels, ['ma_bhyt', 'mã thẻ bhyt', 'số thẻ bhyt'])),
            diaChi: toNullableCol(findHeaderColIndex(labels, ['noilamviec', 'diachi', 'địa chỉ', 'nơi làm việc'])),
            sdt: toNullableCol(findHeaderColIndex(labels, ['sdtbenhnhan', 'sdt', 'số điện thoại', 'điện thoại'])),
            maBenhNhan: toNullableCol(findHeaderColIndex(labels, ['mã bệnh nhân', 'mabenhnhan', 'ma benh nhan', 'mã bn'])),
            maBenhAn: toNullableCol(findHeaderColIndex(labels, ['mã bệnh án', 'mabenh an', 'maba', 'mã ba'])),
        };
    }

    return {
        maBenhNhan: toNullableCol(findHeaderColIndex(labels, ['mã bệnh nhân', 'ma benh nhan', 'mabn', 'mã bn'])),
        maBenhAn: toNullableCol(findHeaderColIndex(labels, ['mã bệnh án', 'ma benh an', 'maba', 'mã ba'])),
        hoTen: toNullableCol(findHeaderColIndex(labels, ['họ tên', 'ho ten', 'họ và tên', 'tên bệnh nhân'])),
        ngaySinh: toNullableCol(findHeaderColIndex(labels, ['ngày sinh', 'ngay sinh'])),
        gioiTinh: toNullableCol(findHeaderColIndex(labels, ['giới tính', 'gioi tinh'])),
        cccd: toNullableCol(findHeaderColIndex(labels, ['cccd', 'cmnd', 'căn cước'])),
        maBhyt: toNullableCol(findHeaderColIndex(labels, ['mã thẻ bhyt', 'ma_bhyt', 'số thẻ bhyt'])),
        diaChi: toNullableCol(findHeaderColIndex(labels, ['địa chỉ', 'dia chi'])),
        sdt: toNullableCol(findHeaderColIndex(labels, ['số điện thoại', 'điện thoại', 'sdt'])),
        maDichVu: toNullableCol(findHeaderColIndex(labels, ['mã dịch vụ', 'ma dich vu', 'ma_dich_vu', 'mã kt'])),
        tenDichVu: toNullableCol(findHeaderColIndex(labels, ['dịch vụ', 'tên dịch vụ', 'ten dich vu'])),
        khoaPhongThucHien: toNullableCol(
            findHeaderColIndex(labels, ['khoa phòng thực hiện', 'khoa thực hiện', 'phòng thực hiện', 'nơi thực hiện'])
        ),
        soLuong: toNullableCol(findHeaderColIndex(labels, ['số lượng', 'so luong', 'sl'])),
        giaVienPhi: toNullableCol(findHeaderColIndex(labels, ['giá viện phí', 'đơn giá', 'gia vien phi', 'thành tiền'])),
        giaBHYT: toNullableCol(findHeaderColIndex(labels, ['giá bhyt', 'gia bhyt'])),
        thucHien: toNullableCol(findHeaderColIndex(labels, ['thực hiện', 'thuc hien', 'trạng thái'])),
        thanhToan: toNullableCol(findHeaderColIndex(labels, ['thanh toán', 'thanh toan'])),
    };
}

export function getMissingRequiredMappingKeys(
    kind: MappingSourceKind,
    mapping: SourceColumnMapping
): string[] {
    const missing: string[] = [];
    const fields = getFieldsForSource(kind);
    for (const f of fields) {
        if (f.required && (mapping[f.key] === null || mapping[f.key] === undefined)) {
            missing.push(f.key);
        }
    }
    if (kind === 'HIS') {
        const hasIdentity =
            mapping.maBenhNhan !== null ||
            mapping.maBenhAn !== null ||
            mapping.hoTen !== null;
        if (!hasIdentity) {
            missing.push('maBenhNhan');
        }
    }
    return missing;
}

/**
 * Pha 1: Đọc thô workbook, đoán sheet / dòng tiêu đề / mapping và trả về preview 15 dòng đầu.
 */
export function inspectWorkbookForMapping(
    buffer: ArrayBuffer,
    fileName: string,
    kind: MappingSourceKind,
    override?: {
        sheetName?: string;
        headerRowNumber?: number;
        dataStartRowNumber?: number;
        savedLabelMapping?: Record<string, string>;
    }
): InspectedWorkbookState {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetNames = workbook.SheetNames;
    if (sheetNames.length === 0) {
        throw new Error(`File "${fileName}" không có sheet dữ liệu nào.`);
    }

    const selectedSheet =
        override?.sheetName && sheetNames.includes(override.sheetName)
            ? override.sheetName
            : guessDefaultSheet(sheetNames, kind);

    const worksheet = workbook.Sheets[selectedSheet];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: null });

    const headerRowNumber =
        override?.headerRowNumber && override.headerRowNumber >= 1
            ? override.headerRowNumber
            : guessHeaderRow1Based(matrix, kind);

    const hIdx = Math.max(0, headerRowNumber - 1);
    const subRow = matrix[hIdx + 1] || [];
    const subNorm = subRow.map(normalizeCompareKey);
    const hasSubGender =
        subNorm.some((c) => c === 'nam') && subNorm.some((c) => c === 'nữ' || c === 'nu');

    const dataStartRowNumber =
        override?.dataStartRowNumber && override.dataStartRowNumber > headerRowNumber
            ? override.dataStartRowNumber
            : hasSubGender
              ? headerRowNumber + 2
              : headerRowNumber + 1;

    const columns = extractColumnsAtRow(matrix, headerRowNumber, dataStartRowNumber);
    const autoMapping = guessAutoMapping(columns, kind, subRow);

    // Apply saved label mapping if any column label matches
    if (override?.savedLabelMapping) {
        for (const [fieldKey, savedColLabel] of Object.entries(override.savedLabelMapping)) {
            if (!savedColLabel) continue;
            const found = columns.find(
                (c) => normalizeCompareKey(c.label) === normalizeCompareKey(savedColLabel)
            );
            if (found) {
                autoMapping[fieldKey] = found.index;
            }
        }
    }

    const maxPreviewCols = Math.min(12, Math.max(columns.length, 6));
    const previewRows: InspectedPreviewRow[] = [];
    for (let r = 0; r < Math.min(matrix.length, 15); r++) {
        const row = matrix[r] || [];
        const cells: string[] = [];
        for (let c = 0; c < maxPreviewCols; c++) {
            const val = normalizeUnicodeText(row[c]);
            cells.push(val.length > 28 ? `${val.slice(0, 28)}…` : val);
        }
        previewRows.push({ rowNumber: r + 1, cells });
    }

    const missingRequiredKeys = getMissingRequiredMappingKeys(kind, autoMapping);

    return {
        fileName,
        sheetNames,
        selectedSheet,
        totalRows: matrix.length,
        headerRowNumber,
        dataStartRowNumber,
        columns,
        previewRows,
        mapping: autoMapping,
        missingRequiredKeys,
    };
}

/**
 * Pha 2A: Parse Gói Hợp đồng KSK theo mapping cột đã chốt.
 */
export function parseContractPackageWithMapping(
    buffer: ArrayBuffer,
    fileName: string,
    config: {
        sheetName: string;
        headerRowNumber: number;
        dataStartRowNumber: number;
        mapping: SourceColumnMapping;
    }
): ParsedContractPackage {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetNames = workbook.SheetNames;
    const worksheet = workbook.Sheets[config.sheetName];
    if (!worksheet) {
        throw new Error(`Không tìm thấy sheet "${config.sheetName}".`);
    }

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: null });
    const hIdx = Math.max(0, config.headerRowNumber - 1);
    const dataStartIdx = Math.max(hIdx + 1, config.dataStartRowNumber - 1);

    let packageTitle = config.sheetName;
    for (let i = 0; i < hIdx; i++) {
        const firstText = (matrix[i] || []).map(normalizeUnicodeText).find(Boolean);
        if (firstText && !normalizeCompareKey(firstText).startsWith('đơn vị tính')) {
            packageTitle = firstText;
            break;
        }
    }

    const m = config.mapping;
    const sttCol = m.stt ?? -1;
    const danhMucCol = m.danhMuc ?? -1;
    const yNghiaCol = m.yNghia ?? -1;
    const namCol = m.nam ?? -1;
    const nuCol = m.nu ?? -1;
    const donGiaCol = m.donGiaChung ?? -1;
    const soLuongCol = m.soLuongDuKien ?? -1;
    const maDichVuCol = m.maDichVu ?? -1;

    if (danhMucCol === -1) {
        throw new Error('Vui lòng map cột Tên dịch vụ (DANH MỤC) cho File Gói KSK.');
    }

    const formatDetected: ParsedContractPackage['formatDetected'] =
        donGiaCol !== -1 && soLuongCol !== -1 ? 'APPENDIX_WITH_QTY' : 'SIX_COL_QUOTE';

    const rows: ContractPackageRow[] = [];
    let inClinicalGroup = false;
    let clinicalBaseAssigned = false;
    let currentCategory: ContractPackageRow['originalCategory'] = 'CDHA_TDCN';

    for (let r = dataStartIdx; r < matrix.length; r++) {
        const rawRow = matrix[r] || [];
        if (isFooterOrNoiseRow(rawRow)) {
            const hasStopWord = rawRow.some((c) => {
                const t = normalizeCompareKey(c);
                return (
                    t.startsWith('tổng') ||
                    t.includes('tổng giá dịch vụ') ||
                    t.startsWith('lạng sơn, ngày')
                );
            });
            if (hasStopWord) break;
            continue;
        }

        const stt = normalizeUnicodeText(sttCol !== -1 ? rawRow[sttCol] : '');
        const danhMuc = normalizeUnicodeText(rawRow[danhMucCol]);
        const yNghia = normalizeUnicodeText(yNghiaCol !== -1 ? rawRow[yNghiaCol] : '');
        const maDichVu = normalizeUnicodeText(maDichVuCol !== -1 ? rawRow[maDichVuCol] : '');

        if (!stt && !danhMuc) continue;

        // Skip stray table header / sub-header rows if user chose an earlier header row
        const danhMucNorm = normalizeCompareKey(danhMuc);
        const maDvNorm = normalizeCompareKey(maDichVu);
        if (
            danhMucNorm === 'danh mục' ||
            maDvNorm === 'mã dịch vụ' ||
            maDvNorm === 'ma_dich_vu' ||
            maDvNorm === 'mã tương đương' ||
            (danhMucNorm === '' && (normalizeCompareKey(rawRow[namCol] ?? '') === 'nam' || normalizeCompareKey(rawRow[nuCol] ?? '') === 'nữ'))
        ) {
            continue;
        }

        const rawNamCell = namCol !== -1 ? rawRow[namCol] : null;
        const rawNuCell = nuCol !== -1 ? rawRow[nuCol] : null;
        const rawDonGiaCell = donGiaCol !== -1 ? rawRow[donGiaCol] : null;
        const rawSlCell = soLuongCol !== -1 ? rawRow[soLuongCol] : null;

        const priceNam = parseNumericCell(rawNamCell);
        const priceNu = parseNumericCell(rawNuCell);
        const priceChung = parseNumericCell(rawDonGiaCell);
        const soLuongDuKien = parseNumericCell(rawSlCell);

        const hasAnyPriceOrCheck =
            priceNam !== null ||
            priceNu !== null ||
            priceChung !== null ||
            isCheckMark(rawNamCell) ||
            isCheckMark(rawNuCell) ||
            Boolean(maDichVu);

        const isKnownGroupTitle =
            danhMucNorm === 'khám lâm sàng tổng quát' ||
            danhMucNorm.startsWith('chẩn đoán hình ảnh') ||
            danhMucNorm === 'xét nghiệm';

        const isGroupRow =
            isRomanNumeral(stt) ||
            isKnownGroupTitle ||
            (!hasAnyPriceOrCheck && Boolean(stt) && !/^\d+$/.test(stt));

        if (isGroupRow) {
            inClinicalGroup =
                stt.toUpperCase() === 'I' || danhMucNorm.includes('khám lâm sàng');
            if (inClinicalGroup) {
                currentCategory = 'CLINICAL';
            } else if (danhMucNorm.includes('xét nghiệm') || danhMucNorm.includes('xet nghiem')) {
                currentCategory = 'XET_NGHIEM';
            } else {
                currentCategory = 'CDHA_TDCN';
            }
            rows.push({
                id: `pkg-${r + 1}`,
                rowIndex: r + 1,
                kind: 'GROUP',
                stt,
                danhMuc,
                yNghia,
                appliesNam: false,
                appliesNu: false,
                donGiaNam: null,
                donGiaNu: null,
                donGiaChung: null,
                soLuongDuKien: null,
                maDichVu: '',
                originalCategory: currentCategory,
            });
            continue;
        }

        const appliesNam =
            namCol === -1 ? true : priceNam !== null ? priceNam > 0 : isCheckMark(rawNamCell);
        const appliesNu =
            nuCol === -1 ? true : priceNu !== null ? priceNu > 0 : isCheckMark(rawNuCell);

        const effectivePriceNam = priceNam !== null ? priceNam : appliesNam ? priceChung : null;
        const effectivePriceNu = priceNu !== null ? priceNu : appliesNu ? priceChung : null;
        const effectiveCommonPrice =
            priceChung !== null
                ? priceChung
                : effectivePriceNam !== null
                  ? effectivePriceNam
                  : effectivePriceNu;

        let kind: PackageRowKind = 'SERVICE';
        if (!maDichVu && inClinicalGroup) {
            if (!clinicalBaseAssigned && effectiveCommonPrice !== null && effectiveCommonPrice > 0) {
                kind = 'CLINICAL_BASE';
                clinicalBaseAssigned = true;
            } else if (effectiveCommonPrice === null || effectiveCommonPrice === 0) {
                kind = 'CLINICAL_SUB';
            }
        } else if (
            !maDichVu &&
            !clinicalBaseAssigned &&
            effectiveCommonPrice !== null &&
            effectiveCommonPrice > 0 &&
            normalizeCompareKey(danhMuc).includes('khám thể lực')
        ) {
            kind = 'CLINICAL_BASE';
            clinicalBaseAssigned = true;
        }

        rows.push({
            id: `pkg-${r + 1}`,
            rowIndex: r + 1,
            kind,
            stt,
            danhMuc,
            yNghia,
            appliesNam,
            appliesNu,
            donGiaNam: effectivePriceNam,
            donGiaNu: effectivePriceNu,
            donGiaChung: effectiveCommonPrice,
            soLuongDuKien,
            maDichVu,
            originalCategory: kind === 'CLINICAL_BASE' || kind === 'CLINICAL_SUB' ? 'CLINICAL' : currentCategory,
        });
    }

    if (rows.length === 0) {
        throw new Error(`Không đọc được dòng dịch vụ nào từ sheet "${config.sheetName}".`);
    }

    return {
        fileName,
        sheetNames,
        selectedSheet: config.sheetName,
        packageTitle,
        formatDetected,
        rows,
    };
}

/**
 * Pha 2B: Parse File Danh sách Khám sức khỏe theo mapping cột đã chốt.
 */
export function parseExamineeListWithMapping(
    buffer: ArrayBuffer,
    fileName: string,
    config: {
        sheetName: string;
        headerRowNumber: number;
        dataStartRowNumber: number;
        mapping: SourceColumnMapping;
    }
): ParsedExamineeDataset {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetNames = workbook.SheetNames;
    const worksheet = workbook.Sheets[config.sheetName];
    if (!worksheet) {
        throw new Error(`Không tìm thấy sheet "${config.sheetName}".`);
    }

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: null });
    const hIdx = Math.max(0, config.headerRowNumber - 1);
    const dataStartIdx = Math.max(hIdx + 1, config.dataStartRowNumber - 1);

    const headers = (matrix[hIdx] || []).map((c, idx) => cleanColumnHeader(c, idx));
    const m = config.mapping;

    const sttCol = m.stt ?? -1;
    const nameCol = m.hoTen ?? -1;
    const dobCol = m.ngaySinh ?? -1;
    const genderCol = m.gioiTinh ?? -1;
    const cccdMappedCol = m.cccd ?? -1;
    const bhytMappedCol = m.maBhyt ?? -1;
    const diaChiMappedCol = m.diaChi ?? -1;
    const sdtMappedCol = m.sdt ?? -1;
    const maBnCol = m.maBenhNhan ?? -1;
    const maBaCol = m.maBenhAn ?? -1;

    if (nameCol === -1) {
        throw new Error('Vui lòng map cột Họ tên cho Danh sách Khám sức khỏe.');
    }

    const workplaceCol =
        diaChiMappedCol !== -1
            ? diaChiMappedCol
            : findHeaderColIndex(headers, ['noilamviec', 'nơi làm việc', 'đơn vị', 'bộ phận']);
    const cccdCol =
        cccdMappedCol !== -1
            ? cccdMappedCol
            : findHeaderColIndex(headers, ['cccd', 'cmnd', 'căn cước']);
    const dotKhamCol = findHeaderColIndex(headers, ['dotkham', 'đợt khám']);
    const sdtCol =
        sdtMappedCol !== -1
            ? sdtMappedCol
            : findHeaderColIndex(headers, ['sdtbenhnhan', 'sdt', 'số điện thoại', 'điện thoại']);
    const bhytCol =
        bhytMappedCol !== -1
            ? bhytMappedCol
            : findHeaderColIndex(headers, ['ma_bhyt', 'mã thẻ bhyt', 'số thẻ bhyt']);
    const diaChiRawCol =
        diaChiMappedCol !== -1
            ? diaChiMappedCol
            : findHeaderColIndex(headers, ['diachi', 'địa chỉ', 'noilamviec']);

    const rows: ExamineeRecord[] = [];

    for (let r = dataStartIdx; r < matrix.length; r++) {
        const rawRow = matrix[r] || [];
        if (!rawRow.some((c) => c !== null && normalizeUnicodeText(c) !== '')) continue;

        const hoTen = normalizeUnicodeText(rawRow[nameCol]);
        if (!hoTen) continue;

        const ngaySinh = normalizeDateString(dobCol !== -1 ? rawRow[dobCol] : '');
        const gioiTinhRaw = normalizeUnicodeText(genderCol !== -1 ? rawRow[genderCol] : '');

        const rawCells: Record<string, string | number | null> = {};
        for (let c = 0; c < headers.length; c++) {
            const cellVal = rawRow[c];
            if (c === dobCol) {
                rawCells[headers[c]] = ngaySinh || null;
            } else if (typeof cellVal === 'number') {
                rawCells[headers[c]] = cellVal;
            } else {
                const str = normalizeUnicodeText(cellVal);
                rawCells[headers[c]] = str || null;
            }
        }

        rows.push({
            id: `ds-${r + 1}`,
            rowNumber: r + 1,
            stt: normalizeUnicodeText(sttCol !== -1 ? rawRow[sttCol] : `${rows.length + 1}`),
            hoTen,
            ngaySinh,
            gioiTinh: normalizeGender(gioiTinhRaw),
            gioiTinhRaw,
            noiLamViec: normalizeUnicodeText(workplaceCol !== -1 ? rawRow[workplaceCol] : ''),
            cccd: normalizeUnicodeText(cccdCol !== -1 ? rawRow[cccdCol] : ''),
            dotKham: normalizeUnicodeText(dotKhamCol !== -1 ? rawRow[dotKhamCol] : ''),
            sdt: normalizeUnicodeText(sdtCol !== -1 ? rawRow[sdtCol] : ''),
            diaChi: normalizeUnicodeText(diaChiRawCol !== -1 ? rawRow[diaChiRawCol] : ''),
            maBhyt: normalizeUnicodeText(bhytCol !== -1 ? rawRow[bhytCol] : ''),
            maBenhNhan: normalizeUnicodeText(maBnCol !== -1 ? rawRow[maBnCol] : ''),
            maBenhAn: normalizeUnicodeText(maBaCol !== -1 ? rawRow[maBaCol] : ''),
            rawCells,
        });
    }

    if (rows.length === 0) {
        throw new Error(
            `Sheet "${config.sheetName}" trong file "${fileName}" hiện chưa có dòng dữ liệu nào.`
        );
    }

    return {
        fileName,
        sheetNames,
        selectedSheet: config.sheetName,
        rows,
        availableColumns: headers,
    };
}

export interface RawHisFileWithConfig {
    name: string;
    buffer: ArrayBuffer;
    sheetName: string;
    headerRowNumber: number;
    dataStartRowNumber: number;
    mapping: SourceColumnMapping;
    preFilterRules?: ColumnConditionRule[];
}

export interface HisPreFilterSnapshot {
    headers: string[];
    totalDataRows: number;
    rowsTextMatrix: string[][];
}

/**
 * Đọc nhanh tiêu đề và ma trận chuỗi gọn nhẹ của 1 sheet HIS để xem trước và lọc trước khi nạp đầy đủ.
 */
export function buildHisPreFilterSnapshot(
    buffer: ArrayBuffer,
    sheetName: string,
    headerRowNumber: number,
    dataStartRowNumber: number
): HisPreFilterSnapshot {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const worksheet = workbook.Sheets[sheetName] || workbook.Sheets[workbook.SheetNames[0]];
    if (!worksheet) {
        return { headers: [], totalDataRows: 0, rowsTextMatrix: [] };
    }
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: null });
    const hIdx = Math.max(0, headerRowNumber - 1);
    const dataStartIdx = Math.max(hIdx + 1, dataStartRowNumber - 1);
    const headers = (matrix[hIdx] || []).map((c, idx) => cleanColumnHeader(c, idx));

    const rowsTextMatrix: string[][] = [];
    for (let r = dataStartIdx; r < matrix.length; r++) {
        const rawRow = matrix[r] || [];
        if (!rawRow.some((c) => c !== null && normalizeUnicodeText(c) !== '')) continue;
        rowsTextMatrix.push(
            headers.map((_, cIdx) => normalizeUnicodeText(rawRow[cIdx]))
        );
    }

    return {
        headers,
        totalDataRows: rowsTextMatrix.length,
        rowsTextMatrix,
    };
}

/**
 * Pha 2C: Parse 1 hoặc nhiều file dữ liệu thô HIS theo mapping cột từng file (hỗ trợ lọc sớm preFilterRules).
 */
export function parseRawHisWorkbooksWithMapping(
    files: RawHisFileWithConfig[]
): ParsedHisDataset {
    const allRows: RawHisRow[] = [];
    const availableColumnSet = new Set<string>();
    const availableDeptSet = new Set<string>();
    const fileNames: string[] = [];
    let totalRawRowCount = 0;
    let hasAnyPreFilter = false;

    for (const file of files) {
        fileNames.push(file.name);
        const workbook = XLSX.read(file.buffer, { type: 'array' });
        const worksheet = workbook.Sheets[file.sheetName] || workbook.Sheets[workbook.SheetNames[0]];
        if (!worksheet) continue;

        const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: null });
        const hIdx = Math.max(0, file.headerRowNumber - 1);
        const dataStartIdx = Math.max(hIdx + 1, file.dataStartRowNumber - 1);

        const headers = (matrix[hIdx] || []).map((c, idx) => cleanColumnHeader(c, idx));
        headers.forEach((h) => availableColumnSet.add(h));

        const resolvedPreFilters = (file.preFilterRules || [])
            .filter((rule) => Boolean(rule.columnName))
            .map((rule) => {
                const targetNorm = normalizeCompareKey(rule.columnName);
                const colIdx = headers.findIndex(
                    (h) => normalizeCompareKey(h) === targetNorm
                );
                return { rule, colIdx };
            })
            .filter((item) => item.colIdx !== -1);

        if (resolvedPreFilters.length > 0) {
            hasAnyPreFilter = true;
        }

        const m = file.mapping;
        const maBnCol = m.maBenhNhan ?? -1;
        const maBaCol = m.maBenhAn ?? -1;
        const hoTenCol = m.hoTen ?? -1;
        const ngaySinhCol = m.ngaySinh ?? -1;
        const gioiTinhCol = m.gioiTinh ?? -1;
        const cccdCol = m.cccd ?? -1;
        const bhytCol = m.maBhyt ?? -1;
        const diaChiCol = m.diaChi ?? -1;
        const sdtCol = m.sdt ?? -1;
        const maDvCol = m.maDichVu ?? -1;
        const tenDvCol = m.tenDichVu ?? -1;
        const khoaThucHienCol = m.khoaPhongThucHien ?? -1;
        const soLuongCol = m.soLuong ?? -1;
        const giaBhytCol = m.giaBHYT ?? -1;
        const giaVpCol = m.giaVienPhi ?? -1;
        const thanhToanCol = m.thanhToan ?? -1;
        const thucHienCol = m.thucHien ?? -1;

        if (maDvCol === -1) {
            throw new Error(`File "${file.name}" chưa map cột Mã dịch vụ.`);
        }

        for (let r = dataStartIdx; r < matrix.length; r++) {
            const rawRow = matrix[r] || [];
            if (!rawRow.some((c) => c !== null && normalizeUnicodeText(c) !== '')) continue;

            totalRawRowCount += 1;

            if (resolvedPreFilters.length > 0) {
                const passAll = resolvedPreFilters.every(({ rule, colIdx }) =>
                    matchesConditionRule(normalizeUnicodeText(rawRow[colIdx]), rule)
                );
                if (!passAll) continue;
            }

            const maBenhNhan = normalizeUnicodeText(maBnCol !== -1 ? rawRow[maBnCol] : '');
            const maBenhAn = normalizeUnicodeText(maBaCol !== -1 ? rawRow[maBaCol] : '');
            const hoTen = normalizeUnicodeText(hoTenCol !== -1 ? rawRow[hoTenCol] : '');
            const maDichVu = normalizeUnicodeText(rawRow[maDvCol]);
            const tenDichVu = normalizeUnicodeText(tenDvCol !== -1 ? rawRow[tenDvCol] : '');
            const khoaPhongThucHien = normalizeUnicodeText(
                khoaThucHienCol !== -1 ? rawRow[khoaThucHienCol] : ''
            );

            if (khoaPhongThucHien) availableDeptSet.add(khoaPhongThucHien);
            if (!maBenhNhan && !maBenhAn && !hoTen && !maDichVu) continue;

            const rawCells: Record<string, string | number | null> = {};
            for (let c = 0; c < headers.length; c++) {
                const cellVal = rawRow[c];
                if (c === ngaySinhCol) {
                    rawCells[headers[c]] = normalizeDateString(cellVal) || null;
                } else if (typeof cellVal === 'number') {
                    rawCells[headers[c]] = cellVal;
                } else {
                    const str = normalizeUnicodeText(cellVal);
                    rawCells[headers[c]] = str || null;
                }
            }

            const gioiTinhRaw = normalizeUnicodeText(gioiTinhCol !== -1 ? rawRow[gioiTinhCol] : '');
            const thucHien = normalizeUnicodeText(thucHienCol !== -1 ? rawRow[thucHienCol] : '');
            const thanhToan = normalizeUnicodeText(thanhToanCol !== -1 ? rawRow[thanhToanCol] : '');
            const soLuongParsed = parseNumericCell(soLuongCol !== -1 ? rawRow[soLuongCol] : 1);
            const giaBhytParsed = parseNumericCell(giaBhytCol !== -1 ? rawRow[giaBhytCol] : 0);
            const giaVpParsed = parseNumericCell(giaVpCol !== -1 ? rawRow[giaVpCol] : 0);

            const thucHienNorm = normalizeCompareKey(thucHien);
            const thanhToanNorm = normalizeCompareKey(thanhToan);

            allRows.push({
                id: `${file.name}-r${r + 1}-${allRows.length}`,
                sourceFileName: file.name,
                rowNumber: r + 1,
                maBenhNhan,
                maBenhAn,
                hoTen,
                ngaySinh: normalizeDateString(ngaySinhCol !== -1 ? rawRow[ngaySinhCol] : ''),
                gioiTinh: normalizeGender(gioiTinhRaw),
                gioiTinhRaw,
                cccd: normalizeUnicodeText(cccdCol !== -1 ? rawRow[cccdCol] : ''),
                maBhyt: normalizeUnicodeText(bhytCol !== -1 ? rawRow[bhytCol] : ''),
                diaChi: normalizeUnicodeText(diaChiCol !== -1 ? rawRow[diaChiCol] : ''),
                sdt: normalizeUnicodeText(sdtCol !== -1 ? rawRow[sdtCol] : ''),
                maDichVu,
                tenDichVu,
                khoaPhongThucHien,
                soLuong: soLuongParsed !== null && soLuongParsed > 0 ? soLuongParsed : 1,
                giaBHYT: giaBhytParsed ?? 0,
                giaVienPhi: giaVpParsed ?? 0,
                thanhToan,
                thucHien,
                isDone: thucHienCol === -1 ? true : thucHienNorm === 'đã thực hiện' || thucHienNorm === '',
                isPaid: thanhToanNorm === 'đã thanh toán',
                rawCells,
            });
        }
    }

    if (allRows.length === 0 && !hasAnyPreFilter) {
        throw new Error('Không đọc được dòng dữ liệu thực hiện nào từ file HIS với mapping hiện tại.');
    }

    return {
        fileNames,
        rows: allRows,
        totalRawRowCount,
        availableColumns: Array.from(availableColumnSet),
        availablePerformingDepts: Array.from(availableDeptSet).sort(),
    };
}

// Convenience wrapper helpers for direct parsing with auto-guessed mapping (used in tests or quick loads)
export function parseContractPackageWorkbook(
    buffer: ArrayBuffer,
    fileName: string,
    preferredSheetName?: string
): ParsedContractPackage {
    const inspected = inspectWorkbookForMapping(buffer, fileName, 'PACKAGE', {
        sheetName: preferredSheetName,
    });
    return parseContractPackageWithMapping(buffer, fileName, {
        sheetName: inspected.selectedSheet,
        headerRowNumber: inspected.headerRowNumber,
        dataStartRowNumber: inspected.dataStartRowNumber,
        mapping: inspected.mapping,
    });
}

export function parseRawHisWorkbooks(
    files: { name: string; buffer: ArrayBuffer }[]
): ParsedHisDataset {
    const configs: RawHisFileWithConfig[] = files.map((f) => {
        const inspected = inspectWorkbookForMapping(f.buffer, f.name, 'HIS');
        return {
            name: f.name,
            buffer: f.buffer,
            sheetName: inspected.selectedSheet,
            headerRowNumber: inspected.headerRowNumber,
            dataStartRowNumber: inspected.dataStartRowNumber,
            mapping: inspected.mapping,
        };
    });
    return parseRawHisWorkbooksWithMapping(configs);
}

export function parseExamineeListWorkbook(
    buffer: ArrayBuffer,
    fileName: string,
    preferredSheetName?: string
): ParsedExamineeDataset {
    const inspected = inspectWorkbookForMapping(buffer, fileName, 'EXAMINEE', {
        sheetName: preferredSheetName,
    });
    return parseExamineeListWithMapping(buffer, fileName, {
        sheetName: inspected.selectedSheet,
        headerRowNumber: inspected.headerRowNumber,
        dataStartRowNumber: inspected.dataStartRowNumber,
        mapping: inspected.mapping,
    });
}
