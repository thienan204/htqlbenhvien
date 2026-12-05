import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import type {
    ExportColumnOption,
    ExportMultiRowMode,
    PatientReconcileRow,
    ReconcileResult,
    ServiceSummaryRow,
} from '../_types';
import { numberToVietnameseCurrencyText } from './numberToVietnameseText';
import { createZipBlob, type ZipEntryInput } from './zipBuilder';

export interface ExcelSheetExportOptions {
    includeServiceSheet: boolean;
    includePatientSheet: boolean;
    includeAlertSheet: boolean;
    includeMatrixSheet: boolean;
    includeUnitHisSheet?: boolean;
    includeOutsideUnitSheet?: boolean;
    multiRowMode?: ExportMultiRowMode;
    fileName?: string;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const BLACK_BORDER: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } },
};

const MULTI_LINE_KEYS = new Set(['dvThieu', 'dvPhatSinh', 'dvSaiGioiTinh']);
const MONEY_KEYS = new Set(['tongTienTrongGoi', 'tongTienNgoaiGoi']);

function formatGenderLabel(gender: PatientReconcileRow['gioiTinh']): string {
    if (gender === 'NAM') return 'Nam';
    if (gender === 'NU') return 'Nữ';
    return 'Khác';
}

function formatStatusLabel(status: PatientReconcileRow['status']): string {
    switch (status) {
        case 'DU':
            return 'Đủ gói';
        case 'THIEU':
            return 'Thiếu dịch vụ';
        case 'PHAT_SINH':
            return 'Phát sinh ngoài gói';
        case 'THIEU_VA_PHAT_SINH':
            return 'Thiếu & Phát sinh';
    }
}

function formatExamineeStatusLabel(status: PatientReconcileRow['examineeStatus']): string {
    switch (status) {
        case 'TRONG_DS_DA_KHAM':
            return 'Trong DS - Có HIS';
        case 'TRONG_DS_CHUA_CO_HIS':
            return 'Trong DS - Chưa có CLS HIS';
        case 'NGOAI_DS_KHAM':
            return 'Ngoài DS khám';
        default:
            return '—';
    }
}

function getMissingListStrings(patient: PatientReconcileRow): string[] {
    return patient.missingServices.map(
        (m) => `${m.danhMuc} (${m.reason === 'CHUA_THUC_HIEN' ? 'Chưa TH' : 'Chưa CĐ'})`
    );
}

function getOutOfPackageStrings(patient: PatientReconcileRow): string[] {
    return patient.outOfPackageServices.map((o) => `${o.tenDichVu} (${o.maDichVu})`);
}

function getWrongGenderStrings(patient: PatientReconcileRow): string[] {
    return patient.wrongGenderServices.map((w) => `${w.tenDichVu} (${w.maDichVu})`);
}

export function getPatientExportCellValue(
    patient: PatientReconcileRow,
    col: ExportColumnOption,
    subRowIndex?: number
): string | number | null {
    if (col.source === 'HIS') {
        const val = patient.rawInfo[col.key];
        return val === null || val === undefined ? '' : val;
    }

    if (col.source === 'EXAMINEE') {
        const val = patient.examineeInfo[col.key];
        return val === null || val === undefined ? '' : val;
    }

    switch (col.key) {
        case 'maBenhNhan':
            return patient.maBenhNhan;
        case 'maBenhAn':
            return patient.maBenhAnList.join(', ');
        case 'hoTen':
            return patient.hoTen;
        case 'ngaySinh':
            return patient.ngaySinh;
        case 'gioiTinh':
            return formatGenderLabel(patient.gioiTinh);
        case 'trangThaiDsKham':
            return formatExamineeStatusLabel(patient.examineeStatus);
        case 'trangThai':
            return formatStatusLabel(patient.status);
        case 'soDvHoanThanh':
            return `${patient.donePackageServiceCount}/${patient.expectedServiceCount}`;
        case 'dvThieu': {
            const list = getMissingListStrings(patient);
            if (subRowIndex === undefined) return list.join('; ');
            return list[subRowIndex] ?? '';
        }
        case 'dvPhatSinh': {
            const list = getOutOfPackageStrings(patient);
            if (subRowIndex === undefined) return list.join('; ');
            return list[subRowIndex] ?? '';
        }
        case 'dvSaiGioiTinh': {
            const list = getWrongGenderStrings(patient);
            if (subRowIndex === undefined) return list.join('; ');
            return list[subRowIndex] ?? '';
        }
        case 'tongTienTrongGoi':
            return patient.totalPackageAmount;
        case 'tongTienNgoaiGoi':
            return patient.totalOutOfPackageAmount;
        default:
            return '';
    }
}

function getMatrixServiceHeaderTitle(item: ServiceSummaryRow): string {
    if (item.kind === 'CLINICAL_BASE') {
        return 'Khám lâm sàng tổng quát';
    }
    if (item.appliesNam && !item.appliesNu) {
        return `${item.danhMuc} (Áp dụng với Nam)`;
    }
    if (!item.appliesNam && item.appliesNu) {
        return `${item.danhMuc} (Áp dụng với nữ)`;
    }
    return item.danhMuc;
}

function colNumberToLetter(colNum: number): string {
    let temp = colNum;
    let letter = '';
    while (temp > 0) {
        const mod = (temp - 1) % 26;
        letter = String.fromCharCode(65 + mod) + letter;
        temp = Math.floor((temp - mod - 1) / 26);
    }
    return letter;
}

/**
 * Xuất file Excel kết quả đối chiếu gồm:
 * - Sheet 1: Phụ lục 1 — Danh mục dịch vụ quyết toán (đúng 9 cột A..I theo mẫu ảnh, merge dọc mục I)
 * - Sheet 2: Chi tiết từng Bệnh nhân (chia nhiều hàng)
 * - Sheet 3: Cảnh báo & phát sinh ngoài gói
 * - Sheet 4: Bảng rà soát tổng hợp (Ma trận BN × Dịch vụ, có cột Phát sinh ngoài gói)
 * - Sheet 5 (ngay cạnh Rà soát tổng hợp): Dữ liệu HIS gốc đã lọc theo DS đơn vị
 */
export function sanitizeExcelFileSlug(text: string): string {
    return text
        .trim()
        .replace(/[\\/:*?"<>|]/g, '_')
        .replace(/\s+/g, '_');
}

/**
 * Tạo nội dung binary (.xlsx) cho 1 kết quả đối chiếu KSK.
 */
export async function buildReconcileWorkbookBuffer(
    result: ReconcileResult,
    exportColumns: ExportColumnOption[],
    options: ExcelSheetExportOptions
): Promise<Uint8Array> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Hệ thống Đối chiếu KSK';
    workbook.created = new Date();
    const multiRowMode: ExportMultiRowMode = options.multiRowMode || 'MERGE_PATIENT';
    const unitLabel = result.organizationName || result.packageTitle || 'Đơn vị KSK';
    const currentYear = new Date().getFullYear();

    // ---------------------------------------------------------
    // SHEET 1: DANH MỤC DỊCH VỤ (Đúng mẫu Phụ lục 1 - 9 cột A..I)
    // ---------------------------------------------------------
    if (options.includeServiceSheet) {
        const ws = workbook.addWorksheet('Phu_Luc_Quyet_Toan');
        ws.columns = [
            { width: 7 },  // A: STT
            { width: 48 }, // B: DANH MỤC
            { width: 44 }, // C: Ý NGHĨA
            { width: 8 },  // D: NAM
            { width: 8 },  // E: NỮ
            { width: 16 }, // F: ĐƠN GIÁ DỊCH VỤ
            { width: 13 }, // G: SỐ LƯỢNG
            { width: 17 }, // H: THÀNH TIỀN
            { width: 18 }, // I: MÃ DỊCH VỤ
        ];

        // Row 1: Tên đơn vị (trái) & Phụ lục 1 (phải)
        ws.mergeCells('B1:D1');
        const orgCell = ws.getCell('B1');
        const cleanUnitLabel =
            unitLabel.replace(/^\s*tên\s*đơn\s*vị\s*:\s*/i, '').trim() || unitLabel;
        orgCell.value = `Tên đơn vị: ${cleanUnitLabel}`;
        orgCell.font = { name: 'Times New Roman', size: 11, bold: true };
        orgCell.alignment = { horizontal: 'left', vertical: 'middle' };

        const appendixCell = ws.getCell('I1');
        appendixCell.value = 'Phụ lục 1';
        appendixCell.font = { name: 'Times New Roman', size: 11, bold: true };
        appendixCell.alignment = { horizontal: 'right', vertical: 'middle' };

        // Row 3-5: Title & unit
        ws.mergeCells('A3:I3');
        const titleCell = ws.getCell('A3');
        titleCell.value = 'DANH MỤC DỊCH VỤ';
        titleCell.font = { name: 'Times New Roman', size: 13, bold: true };
        titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
        ws.getRow(3).height = 22;

        ws.mergeCells('A4:I4');
        const subCell = ws.getCell('A4');
        subCell.value = `(Đối chiếu thực tế ${result.totalPatients} người — ${result.malePatients} Nam, ${result.femalePatients} Nữ, năm ${currentYear})`;
        subCell.font = { name: 'Times New Roman', size: 10, italic: true };
        subCell.alignment = { horizontal: 'center', vertical: 'middle' };

        ws.mergeCells('H5:I5');
        const unitCell = ws.getCell('H5');
        unitCell.value = 'Đơn vị tính: Đồng';
        unitCell.font = { name: 'Times New Roman', size: 10, italic: true };
        unitCell.alignment = { horizontal: 'right', vertical: 'middle' };

        // Row 6-7: 2-row merged header (matching image)
        ws.getRow(6).values = [
            'STT',
            'DANH MỤC',
            'Ý NGHĨA',
            'GIỚI TÍNH',
            '',
            'ĐƠN GIÁ\nDỊCH VỤ',
            'SỐ LƯỢNG',
            'THÀNH TIỀN',
            'MÃ DỊCH VỤ',
        ];
        ws.getRow(7).values = ['', '', '', 'NAM', 'NỮ', '', '', '', ''];

        ws.mergeCells('A6:A7');
        ws.mergeCells('B6:B7');
        ws.mergeCells('C6:C7');
        ws.mergeCells('D6:E6');
        ws.mergeCells('F6:F7');
        ws.mergeCells('G6:G7');
        ws.mergeCells('H6:H7');
        ws.mergeCells('I6:I7');

        for (const rIdx of [6, 7]) {
            const row = ws.getRow(rIdx);
            row.height = 20;
            row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
                if (colNumber > 9) return;
                cell.font = { name: 'Times New Roman', size: 11, bold: true };
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                cell.border = BLACK_BORDER;
            });
        }

        const dataStartRow = 8;
        let currentRowIdx = dataStartRow;
        let clinicalStartRow: number | null = null;
        let clinicalEndRow: number | null = null;

        for (const item of result.serviceRows) {
            const row = ws.getRow(currentRowIdx);
            const isGroup = item.kind === 'GROUP';
            const isClinicalBase = item.kind === 'CLINICAL_BASE';
            const isClinicalSub = item.kind === 'CLINICAL_SUB';

            row.getCell(1).value = item.stt;
            row.getCell(2).value = item.danhMuc;
            row.getCell(3).value = item.yNghia;

            if (!isGroup) {
                row.getCell(4).value = item.appliesNam ? 'x' : '';
                row.getCell(5).value = item.appliesNu ? 'x' : '';
            }

            if (isClinicalBase) {
                clinicalStartRow = currentRowIdx;
                clinicalEndRow = currentRowIdx;
                row.getCell(6).value = item.donGiaApDung ?? null;
                row.getCell(7).value = item.slThucTe ?? 0;
                row.getCell(8).value = {
                    formula: `F${currentRowIdx}*G${currentRowIdx}`,
                    result: item.thanhTienThucTe ?? 0,
                };
                row.getCell(9).value = '';
            } else if (isClinicalSub) {
                if (clinicalStartRow !== null) {
                    clinicalEndRow = currentRowIdx;
                }
                row.getCell(9).value = '';
            } else if (!isGroup) {
                row.getCell(6).value = item.donGiaApDung ?? null;
                row.getCell(7).value = item.slThucTe ?? 0;
                row.getCell(8).value = {
                    formula: `F${currentRowIdx}*G${currentRowIdx}`,
                    result: item.thanhTienThucTe ?? 0,
                };
                row.getCell(9).value = item.effectiveCode || item.maDichVu || '';
            }

            row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
                if (colNumber > 9) return;
                cell.font = {
                    name: 'Times New Roman',
                    size: 10.5,
                    bold: isGroup,
                };
                cell.border = BLACK_BORDER;
                cell.alignment = {
                    vertical: 'middle',
                    wrapText: true,
                    horizontal:
                        colNumber === 1 || colNumber === 4 || colNumber === 5 || colNumber === 9
                            ? 'center'
                            : colNumber === 6 || colNumber === 7 || colNumber === 8
                              ? 'right'
                              : 'left',
                };
                if (colNumber === 6 || colNumber === 7 || colNumber === 8) {
                    cell.numFmt = '#,##0';
                }
            });

            currentRowIdx++;
        }

        // Vertically merge Price (F), Quantity (G), Amount (H) across Group I clinical rows
        if (clinicalStartRow !== null && clinicalEndRow !== null && clinicalEndRow > clinicalStartRow) {
            ws.mergeCells(clinicalStartRow, 6, clinicalEndRow, 6);
            ws.mergeCells(clinicalStartRow, 7, clinicalEndRow, 7);
            ws.mergeCells(clinicalStartRow, 8, clinicalEndRow, 8);
        }

        const dataEndRow = currentRowIdx - 1;
        const totalRow = ws.getRow(currentRowIdx);
        ws.mergeCells(`B${currentRowIdx}:C${currentRowIdx}`);
        totalRow.getCell(2).value = 'Tổng giá dịch vụ:';
        totalRow.getCell(8).value = {
            formula: `SUM(H${dataStartRow}:H${dataEndRow})`,
            result: result.totalActualAmount,
        };
        totalRow.height = 22;
        totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            if (colNumber > 9) return;
            cell.font = { name: 'Times New Roman', size: 11, bold: true };
            cell.border = BLACK_BORDER;
            if (colNumber === 2) {
                cell.alignment = { horizontal: 'center', vertical: 'middle' };
            }
            if (colNumber === 8) {
                cell.numFmt = '#,##0';
                cell.alignment = { horizontal: 'right', vertical: 'middle' };
            }
        });

        currentRowIdx++;
        ws.mergeCells(`A${currentRowIdx}:I${currentRowIdx}`);
        const textTotalCell = ws.getCell(`A${currentRowIdx}`);
        textTotalCell.value = `Tổng số tiền bằng chữ: ${numberToVietnameseCurrencyText(result.totalActualAmount)}`;
        textTotalCell.font = { name: 'Times New Roman', size: 11, bold: true, italic: true };
        textTotalCell.alignment = { horizontal: 'center', vertical: 'middle' };
        ws.views = [{ state: 'frozen', ySplit: 7 }];
    }

    // ---------------------------------------------------------
    // SHEET 2: CHI TIẾT TỪNG BỆNH NHÂN (Chia nhiều hàng)
    // ---------------------------------------------------------
    if (options.includePatientSheet) {
        const activeCols = exportColumns.filter((c) => c.enabled);
        const colsToWrite =
            activeCols.length > 0
                ? activeCols
                : exportColumns.slice(0, Math.min(6, exportColumns.length));

        const ws = workbook.addWorksheet('Chi_Tiet_Benh_Nhan');
        ws.columns = colsToWrite.map((c) => ({
            header: c.label,
            key: c.key,
            width: MULTI_LINE_KEYS.has(c.key) ? 44 : c.key === 'hoTen' ? 26 : 18,
        }));

        const headerRow = ws.getRow(1);
        headerRow.height = 24;
        headerRow.eachCell((cell) => {
            cell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
            cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
            cell.border = BLACK_BORDER;
        });

        const hasMultiLineColSelected = colsToWrite.some(
            (c) => c.source === 'SYSTEM' && MULTI_LINE_KEYS.has(c.key)
        );

        let excelRowCursor = 2;

        for (const patient of result.patientRows) {
            const missingCount = colsToWrite.some((c) => c.key === 'dvThieu')
                ? getMissingListStrings(patient).length
                : 0;
            const outCount = colsToWrite.some((c) => c.key === 'dvPhatSinh')
                ? getOutOfPackageStrings(patient).length
                : 0;
            const wrongCount = colsToWrite.some((c) => c.key === 'dvSaiGioiTinh')
                ? getWrongGenderStrings(patient).length
                : 0;

            const rowSpan =
                multiRowMode === 'SINGLE_ROW' || !hasMultiLineColSelected
                    ? 1
                    : Math.max(1, missingCount, outCount, wrongCount);

            const startRow = excelRowCursor;
            const endRow = startRow + rowSpan - 1;

            const rowFillArgb =
                patient.examineeStatus === 'TRONG_DS_CHUA_CO_HIS' ||
                patient.examineeStatus === 'NGOAI_DS_KHAM'
                    ? 'FFFFEDD5'
                    : patient.status === 'THIEU'
                      ? 'FFFEF3C7'
                      : patient.status === 'PHAT_SINH' || patient.status === 'THIEU_VA_PHAT_SINH'
                        ? 'FFFEE2E2'
                        : null;

            for (let k = 0; k < rowSpan; k++) {
                const subRowIdx =
                    multiRowMode === 'SINGLE_ROW' || !hasMultiLineColSelected ? undefined : k;

                const values = colsToWrite.map((c) => {
                    if (
                        multiRowMode === 'REPEAT_PATIENT' &&
                        k > 0 &&
                        c.source === 'SYSTEM' &&
                        MONEY_KEYS.has(c.key)
                    ) {
                        return null;
                    }
                    return getPatientExportCellValue(patient, c, subRowIdx);
                });

                const row = ws.addRow(values);
                row.eachCell({ includeEmpty: true }, (cell, colIdx) => {
                    const colMeta = colsToWrite[colIdx - 1];
                    cell.font = { name: 'Times New Roman', size: 10 };
                    cell.border = THIN_BORDER;
                    cell.alignment = { vertical: 'middle', wrapText: true };
                    if (colMeta && colMeta.source === 'SYSTEM' && MONEY_KEYS.has(colMeta.key)) {
                        cell.numFmt = '#,##0';
                        cell.alignment = { horizontal: 'right', vertical: 'middle' };
                    }
                    if (rowFillArgb) {
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: rowFillArgb },
                        };
                    }
                });
                excelRowCursor++;
            }

            if (multiRowMode === 'MERGE_PATIENT' && rowSpan > 1) {
                colsToWrite.forEach((colMeta, idx) => {
                    const isListCol = colMeta.source === 'SYSTEM' && MULTI_LINE_KEYS.has(colMeta.key);
                    if (!isListCol) {
                        ws.mergeCells(startRow, idx + 1, endRow, idx + 1);
                    }
                });
            }
        }
        ws.views = [{ state: 'frozen', ySplit: 1 }];
    }

    // ---------------------------------------------------------
    // SHEET 3: CẢNH BÁO & PHÁT SINH NGOÀI GÓI
    // ---------------------------------------------------------
    if (options.includeAlertSheet) {
        const ws = workbook.addWorksheet('Canh_Bao_Phat_Sinh');
        ws.columns = [
            { width: 24 },
            { width: 16 },
            { width: 16 },
            { width: 26 },
            { width: 10 },
            { width: 16 },
            { width: 42 },
            { width: 14 },
            { width: 18 },
            { width: 18 },
        ];

        const header = ws.addRow([
            'Loại cảnh báo',
            'Mã bệnh nhân',
            'Mã bệnh án',
            'Họ tên',
            'Giới tính',
            'Mã dịch vụ',
            'Tên dịch vụ / Ghi chú',
            'Đơn giá',
            'Thực hiện',
            'Thanh toán',
        ]);
        header.height = 24;
        header.eachCell((cell) => {
            cell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB45309' } };
            cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
            cell.border = BLACK_BORDER;
        });

        const addAlertRows = (label: string, rows: ReconcileResult['notDoneRows']) => {
            for (const r of rows) {
                const row = ws.addRow([
                    label,
                    r.maBenhNhan,
                    r.maBenhAn,
                    r.hoTen,
                    r.gioiTinhRaw,
                    r.maDichVu,
                    r.tenDichVu,
                    r.giaVienPhi,
                    r.thucHien,
                    r.thanhToan,
                ]);
                row.eachCell((cell, idx) => {
                    cell.font = { name: 'Times New Roman', size: 10 };
                    cell.border = THIN_BORDER;
                    if (idx === 8) cell.numFmt = '#,##0';
                });
            }
        };

        addAlertRows('Ngoài gói hợp đồng', result.outOfPackageRows);
        addAlertRows('Chưa thực hiện', result.notDoneRows);
        addAlertRows('Sai giới tính so với gói', result.wrongGenderRows);

        for (const p of result.patientRows) {
            if (p.examineeStatus === 'TRONG_DS_CHUA_CO_HIS') {
                const row = ws.addRow([
                    'Trong DS - Chưa có CLS HIS',
                    p.maBenhNhan,
                    p.maBenhAnList.join(', '),
                    p.hoTen,
                    formatGenderLabel(p.gioiTinh),
                    '',
                    `Thiếu ${p.missingServices.length} dịch vụ theo gói`,
                    p.totalPackageAmount,
                    'Chưa có CLS HIS',
                    '',
                ]);
                row.eachCell((cell) => {
                    cell.font = { name: 'Times New Roman', size: 10 };
                    cell.border = THIN_BORDER;
                });
            } else if (p.examineeStatus === 'NGOAI_DS_KHAM') {
                const row = ws.addRow([
                    'Ngoài DS Khám sức khỏe',
                    p.maBenhNhan,
                    p.maBenhAnList.join(', '),
                    p.hoTen,
                    formatGenderLabel(p.gioiTinh),
                    '',
                    `Đã làm ${p.donePackageServiceCount} dịch vụ trong gói`,
                    p.totalPackageAmount,
                    'Có trong HIS',
                    '',
                ]);
                row.eachCell((cell) => {
                    cell.font = { name: 'Times New Roman', size: 10 };
                    cell.border = THIN_BORDER;
                });
            }
        }

        ws.views = [{ state: 'frozen', ySplit: 1 }];
    }

    // ---------------------------------------------------------
    // SHEET 4: BẢNG RÀ SOÁT TỔNG HỢP (Ma trận BN × Dịch vụ + Ngoài gói)
    // ---------------------------------------------------------
    if (options.includeMatrixSheet) {
        const ws = workbook.addWorksheet('Ra_Soat_Tong_Hop');

        const clinicalBaseItem = result.serviceRows.find((r) => r.kind === 'CLINICAL_BASE');
        const matrixServices: ServiceSummaryRow[] = [
            ...(clinicalBaseItem ? [clinicalBaseItem] : []),
            ...result.serviceRows.filter(
                (r) => r.kind === 'SERVICE' && Boolean(r.effectiveCode || r.maDichVu)
            ),
        ];

        const fixedInfoCols = 6; // A..F
        const serviceStartCol = 7; // G
        const serviceEndCol = serviceStartCol + matrixServices.length - 1;
        const totalInPkgCol = serviceEndCol + 1;
        const outOfPkgNamesCol = totalInPkgCol + 1;
        const outOfPkgAmtCol = outOfPkgNamesCol + 1;
        const lastCol = outOfPkgAmtCol;
        const lastColLetter = colNumberToLetter(lastCol);

        const colConfigs: Partial<ExcelJS.Column>[] = [
            { width: 6 },  // A: STT
            { width: 15 }, // B: MÃ BỆNH ÁN
            { width: 25 }, // C: TÊN BỆNH NHÂN
            { width: 10 }, // D: GIỚI TÍNH
            { width: 13 }, // E: NĂM SINH
            { width: 18 }, // F: CĂN CƯỚC CÔNG DÂN
            ...matrixServices.map(() => ({ width: 16 })),
            { width: 16 }, // TỔNG CỘNG
            { width: 32 }, // PHÁT SINH NGOÀI GÓI
            { width: 16 }, // TIỀN NGOÀI GÓI
        ];
        ws.columns = colConfigs;

        // Rows 1-2: Hospital header
        ws.mergeCells('A1:D1');
        ws.getCell('A1').value = 'SỞ Y TẾ LẠNG SƠN';
        ws.getCell('A1').font = { name: 'Times New Roman', size: 11, bold: true };
        ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

        ws.mergeCells('A2:D2');
        ws.getCell('A2').value = 'BỆNH VIỆN ĐA KHOA TỈNH';
        ws.getCell('A2').font = { name: 'Times New Roman', size: 11, bold: true };
        ws.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };

        // Row 4: Title
        ws.mergeCells(`A4:${lastColLetter}4`);
        const mTitle = ws.getCell('A4');
        mTitle.value = `TỔNG HỢP SỐ TIỀN KHÁM SỨC KHOẺ ${unitLabel.toUpperCase()}`;
        mTitle.font = { name: 'Times New Roman', size: 13, bold: true };
        mTitle.alignment = { horizontal: 'center', vertical: 'middle' };
        ws.getRow(4).height = 24;

        // Row 7: Matrix Header
        const headerValues = [
            'STT',
            'MÃ BỆNH ÁN',
            'TÊN BỆNH NHÂN',
            'GIỚI TÍNH',
            'NĂM SINH',
            'CĂN CƯỚC CÔNG DÂN',
            ...matrixServices.map(getMatrixServiceHeaderTitle),
            'TỔNG CỘNG',
            'PHÁT SINH NGOÀI GÓI',
            'TIỀN NGOÀI GÓI',
        ];
        const headerRow = ws.getRow(7);
        headerRow.values = headerValues;
        headerRow.height = 68;
        headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            if (colNumber > lastCol) return;
            cell.font = { name: 'Times New Roman', size: 10, bold: true };
            cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
            cell.border = BLACK_BORDER;
        });

        const matrixDataStart = 8;
        let rowCursor = matrixDataStart;

        result.patientRows.forEach((patient, idx) => {
            const row = ws.getRow(rowCursor);
            row.getCell(1).value = idx + 1;
            row.getCell(2).value = patient.maBenhAnList.join(', ');
            row.getCell(3).value = patient.hoTen;
            row.getCell(4).value = formatGenderLabel(patient.gioiTinh);
            row.getCell(5).value = patient.ngaySinh;
            row.getCell(6).value = patient.cccd || '';

            matrixServices.forEach((svc, sIdx) => {
                const colIdx = serviceStartCol + sIdx;
                const cell = row.getCell(colIdx);
                const state = patient.serviceCells[svc.id];

                if (!state || state.status === 'NOT_APPLICABLE') {
                    cell.value = 'x';
                    cell.alignment = { horizontal: 'center', vertical: 'middle' };
                } else if (state.status === 'MISSING') {
                    cell.value = 'x';
                    cell.alignment = { horizontal: 'center', vertical: 'middle' };
                    cell.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFFFFF00' },
                    };
                } else {
                    cell.value = state.amount ?? 0;
                    cell.numFmt = '#,##0';
                    cell.alignment = { horizontal: 'right', vertical: 'middle' };
                }
            });

            // TỔNG CỘNG (in-package) formula across G..serviceEndCol
            const totalCell = row.getCell(totalInPkgCol);
            if (matrixServices.length > 0) {
                const startSvcLetter = colNumberToLetter(serviceStartCol);
                const endSvcLetter = colNumberToLetter(serviceEndCol);
                totalCell.value = {
                    formula: `SUM(${startSvcLetter}${rowCursor}:${endSvcLetter}${rowCursor})`,
                    result: patient.totalPackageAmount,
                };
            } else {
                totalCell.value = patient.totalPackageAmount;
            }
            totalCell.numFmt = '#,##0';
            totalCell.font = { name: 'Times New Roman', size: 10, bold: true };
            totalCell.alignment = { horizontal: 'right', vertical: 'middle' };

            // PHÁT SINH NGOÀI GÓI + TIỀN NGOÀI GÓI
            const outNamesCell = row.getCell(outOfPkgNamesCol);
            outNamesCell.value = patient.outOfPackageServices
                .map((o) => `${o.tenDichVu} (${o.maDichVu})`)
                .join('; ');
            outNamesCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

            const outAmtCell = row.getCell(outOfPkgAmtCol);
            outAmtCell.value = patient.totalOutOfPackageAmount;
            outAmtCell.numFmt = '#,##0';
            outAmtCell.alignment = { horizontal: 'right', vertical: 'middle' };

            // Common styles & borders for A..F and all columns
            for (let c = 1; c <= lastCol; c++) {
                const cell = row.getCell(c);
                cell.border = BLACK_BORDER;
                if (c !== totalInPkgCol) {
                    cell.font = { name: 'Times New Roman', size: 10 };
                }
                if (c <= fixedInfoCols) {
                    cell.alignment = {
                        vertical: 'middle',
                        wrapText: true,
                        horizontal: c === 1 || c === 4 || c === 5 || c === 6 ? 'center' : 'left',
                    };
                }
            }

            rowCursor++;
        });

        // Bottom TỔNG CỘNG row
        const matrixDataEnd = rowCursor - 1;
        if (matrixDataEnd >= matrixDataStart) {
            const sumRow = ws.getRow(rowCursor);
            ws.mergeCells(`A${rowCursor}:F${rowCursor}`);
            sumRow.getCell(1).value = 'TỔNG CỘNG';
            sumRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };

            for (let c = serviceStartCol; c <= totalInPkgCol; c++) {
                const colLetter = colNumberToLetter(c);
                const cell = sumRow.getCell(c);
                cell.value = {
                    formula: `SUM(${colLetter}${matrixDataStart}:${colLetter}${matrixDataEnd})`,
                };
                cell.numFmt = '#,##0';
                cell.alignment = { horizontal: 'right', vertical: 'middle' };
            }

            const outAmtLetter = colNumberToLetter(outOfPkgAmtCol);
            const outSumCell = sumRow.getCell(outOfPkgAmtCol);
            outSumCell.value = {
                formula: `SUM(${outAmtLetter}${matrixDataStart}:${outAmtLetter}${matrixDataEnd})`,
                result: result.totalOutOfPackageAmount,
            };
            outSumCell.numFmt = '#,##0';
            outSumCell.alignment = { horizontal: 'right', vertical: 'middle' };

            sumRow.height = 24;
            for (let c = 1; c <= lastCol; c++) {
                const cell = sumRow.getCell(c);
                cell.font = { name: 'Times New Roman', size: 10.5, bold: true };
                cell.border = BLACK_BORDER;
            }
        }

        ws.autoFilter = {
            from: { row: 7, column: 1 },
            to: { row: 7, column: lastCol },
        };
        ws.views = [{ state: 'frozen', xSplit: 6, ySplit: 7 }];
    }

    // ---------------------------------------------------------
    // SHEET 5 (CẠNH RÀ SOÁT TỔNG HỢP): DỮ LIỆU HIS GỐC CỦA ĐƠN VỊ
    // ---------------------------------------------------------
    if (options.includeUnitHisSheet) {
        const ws = workbook.addWorksheet('HIS_Trong_Don_Vi');
        const cols =
            result.unitHisColumns.length > 0
                ? result.unitHisColumns
                : [
                      'STT',
                      'Mã bệnh nhân',
                      'Mã bệnh án',
                      'Họ tên',
                      'Ngày sinh',
                      'Giới tính',
                      'Mã dịch vụ',
                      'Dịch vụ',
                      'Số lượng',
                      'Giá viện phí',
                      'Khoa phòng thực hiện',
                      'Thanh toán',
                      'Thực hiện',
                  ];

        const statusColTitle = 'ĐỐI CHIẾU VỚI RÀ SOÁT / QUYẾT TOÁN';
        const allCols = [...cols, statusColTitle];

        ws.columns = allCols.map((colName, idx) => {
            if (idx === allCols.length - 1) return { width: 34 };
            const lower = colName.toLowerCase();
            let width = Math.min(36, Math.max(12, colName.length + 4));
            if (lower === 'stt' || lower === 'giới tính') width = 9;
            else if (lower.includes('dịch vụ') && !lower.includes('mã')) width = 34;
            else if (lower.includes('khoa phòng') || lower.includes('địa chỉ') || lower.includes('kết quả'))
                width = 30;
            else if (lower.includes('họ tên') || lower.includes('tên')) width = 24;
            else if (lower.includes('ngày')) width = 18;
            return { width };
        });

        const headerRow = ws.addRow(allCols);
        headerRow.height = 28;
        headerRow.eachCell({ includeEmpty: true }, (cell, colIdx) => {
            if (colIdx > allCols.length) return;
            cell.font = { name: 'Times New Roman', size: 10.5, bold: true };
            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: colIdx === allCols.length ? 'FFFEF08A' : 'FFE2E8F0' },
            };
            cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
            cell.border = BLACK_BORDER;
        });

        for (const r of result.unitHisRows) {
            const rowStatus = result.unitHisRowStatuses[r.id] || {
                flag: 'MATCHED' as const,
                label: 'Khớp trong gói',
            };
            const values = [
                ...cols.map((colName) => {
                    const rawVal = r.rawCells[colName];
                    if (rawVal === undefined || rawVal === null) return '';
                    return rawVal;
                }),
                rowStatus.label,
            ];

            let rowFillArgb: string | null = null;
            let statusFontColor = 'FF166534';
            let statusBold = false;
            switch (rowStatus.flag) {
                case 'NOT_DONE':
                    rowFillArgb = 'FFFEF08A';
                    statusFontColor = 'FF92400E';
                    statusBold = true;
                    break;
                case 'OUT_OF_PACKAGE':
                case 'OUT_OF_PACKAGE_NOT_DONE':
                    rowFillArgb = 'FFFCE7F3';
                    statusFontColor = 'FF9D174D';
                    statusBold = true;
                    break;
                case 'WRONG_GENDER':
                case 'PRICE_MISMATCH':
                    rowFillArgb = 'FFFFEDD5';
                    statusFontColor = 'FF9A3412';
                    statusBold = true;
                    break;
                case 'MATCHED':
                default:
                    break;
            }

            const excelRow = ws.addRow(values);
            excelRow.eachCell({ includeEmpty: true }, (cell, colIdx) => {
                if (colIdx > allCols.length) return;
                const isStatusCol = colIdx === allCols.length;
                const colName = cols[colIdx - 1] || '';
                const lower = colName.toLowerCase();

                cell.font = isStatusCol
                    ? {
                          name: 'Times New Roman',
                          size: 10,
                          bold: statusBold,
                          color: { argb: statusFontColor },
                      }
                    : { name: 'Times New Roman', size: 10 };
                cell.border = BLACK_BORDER;
                cell.alignment = {
                    vertical: 'middle',
                    wrapText: true,
                    horizontal: isStatusCol
                        ? 'left'
                        : typeof cell.value === 'number'
                          ? 'right'
                          : 'left',
                };
                if (rowFillArgb) {
                    cell.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: rowFillArgb },
                    };
                }
                if (
                    !isStatusCol &&
                    typeof cell.value === 'number' &&
                    (lower.includes('giá') || lower.includes('tiền'))
                ) {
                    cell.numFmt = '#,##0';
                }
            });
        }

        if (allCols.length > 0) {
            ws.autoFilter = {
                from: { row: 1, column: 1 },
                to: { row: 1, column: allCols.length },
            };
        }
        ws.views = [{ state: 'frozen', ySplit: 1 }];
    }

    // ---------------------------------------------------------
    // SHEET 6 (TÙY CHỌN): NGOÀI DS ĐƠN VỊ (HIS KHÁC)
    // ---------------------------------------------------------
    if (options.includeOutsideUnitSheet && result.outsideUnitPatients.length > 0) {
        const ws = workbook.addWorksheet('Ngoai_DS_Don_Vi');
        ws.columns = [
            { width: 8 },
            { width: 16 },
            { width: 18 },
            { width: 26 },
            { width: 13 },
            { width: 10 },
            { width: 18 },
            { width: 28 },
            { width: 12 },
            { width: 16 },
        ];
        const header = ws.addRow([
            'STT',
            'Mã bệnh nhân',
            'Mã bệnh án',
            'Họ tên',
            'Ngày sinh',
            'Giới tính',
            'CCCD / BHYT',
            'Địa chỉ',
            'Số DV HIS',
            'Tổng tiền HIS',
        ]);
        header.height = 24;
        header.eachCell((cell) => {
            cell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF475569' } };
            cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
            cell.border = BLACK_BORDER;
        });

        result.outsideUnitPatients.forEach((p, idx) => {
            const row = ws.addRow([
                idx + 1,
                p.maBenhNhan,
                p.maBenhAnList.join(', '),
                p.hoTen,
                p.ngaySinh,
                formatGenderLabel(p.gioiTinh),
                p.cccd || p.maBhyt,
                p.diaChi,
                p.serviceCount,
                p.totalAmount,
            ]);
            row.eachCell((cell, colIdx) => {
                cell.font = { name: 'Times New Roman', size: 10 };
                cell.border = THIN_BORDER;
                if (colIdx === 10) cell.numFmt = '#,##0';
            });
        });
        ws.views = [{ state: 'frozen', ySplit: 1 }];
    }

    const rawBuffer = await workbook.xlsx.writeBuffer();
    return new Uint8Array(rawBuffer);
}

/**
 * Xuất file Excel kết quả đối chiếu gồm:
 * - Sheet 1: Phụ lục 1 — Danh mục dịch vụ quyết toán (đúng 9 cột A..I theo mẫu ảnh, merge dọc mục I)
 * - Sheet 2: Chi tiết từng Bệnh nhân (chia nhiều hàng)
 * - Sheet 3: Cảnh báo & phát sinh ngoài gói
 * - Sheet 4: Bảng rà soát tổng hợp (Ma trận BN × Dịch vụ, có cột Phát sinh ngoài gói)
 * - Sheet 5 (ngay cạnh Rà soát tổng hợp): Dữ liệu HIS gốc đã lọc theo DS đơn vị
 */
export async function exportReconcileToExcel(
    result: ReconcileResult,
    exportColumns: ExportColumnOption[],
    options: ExcelSheetExportOptions
): Promise<void> {
    const bytes = await buildReconcileWorkbookBuffer(result, exportColumns, options);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const safeOrgSlug = result.organizationName
        ? `_${sanitizeExcelFileSlug(result.organizationName)}`
        : '';
    const outName =
        options.fileName ||
        `Doi_chieu_KSK${safeOrgSlug}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    saveAs(blob, outName);
}

/**
 * Xuất hàng loạt nhiều file Excel độc lập (mỗi nhóm = 1 file .xlsx) đóng gói thành 1 file .zip.
 */
export async function exportBatchReconcileToZip(
    items: { groupLabel: string; result: ReconcileResult }[],
    exportColumns: ExportColumnOption[],
    options: ExcelSheetExportOptions,
    zipFileName?: string
): Promise<number> {
    const usedNames = new Set<string>();
    const entries: ZipEntryInput[] = [];
    const dateSlug = new Date().toISOString().slice(0, 10);

    for (const item of items) {
        const bytes = await buildReconcileWorkbookBuffer(item.result, exportColumns, options);
        const rawSlug = sanitizeExcelFileSlug(item.groupLabel) || 'Nhom';
        let fileName = `Doi_chieu_KSK_${rawSlug}_${dateSlug}.xlsx`;
        let suffix = 2;
        while (usedNames.has(fileName.toLowerCase())) {
            fileName = `Doi_chieu_KSK_${rawSlug}_${suffix}_${dateSlug}.xlsx`;
            suffix += 1;
        }
        usedNames.add(fileName.toLowerCase());
        entries.push({ name: fileName, data: bytes });
    }

    const zipBlob = createZipBlob(entries);
    const outZipName = zipFileName || `Doi_chieu_KSK_Theo_Nhom_${dateSlug}.zip`;
    saveAs(zipBlob, outZipName);
    return entries.length;
}
