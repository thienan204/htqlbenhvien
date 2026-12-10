import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import {
    AssetDomain,
    ColumnMappingIndices,
    ExcelColumnCandidate,
    ExportInventorySessionInput,
    InventoryItemDTO,
    InventoryMappableField,
    ParsedInventoryExcelDTO,
    ParseExcelOptions,
    TeamMemberDTO,
} from './types';

function getCellText(cell: ExcelJS.Cell): string {
    if (!cell || cell.value === null || cell.value === undefined) return '';
    const val: unknown = cell.value;

    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
        return String(val).trim();
    }
    if (val instanceof Date) {
        return val.toLocaleDateString('vi-VN');
    }
    if (typeof val === 'object') {
        const obj = val as { richText?: Array<{ text?: string }>; result?: unknown; text?: unknown };
        if (Array.isArray(obj.richText)) {
            return obj.richText.map((rt) => rt.text || '').join('').trim();
        }
        if (obj.result !== undefined && obj.result !== null) {
            return String(obj.result).trim();
        }
        if (obj.text !== undefined) {
            return String(obj.text).trim();
        }
    }
    return String(cell.text || '').trim();
}

function cellToText(cell: ExcelJS.Cell): string {
    if (!cell) return '';
    const direct = getCellText(cell);
    if (direct) return direct;
    if (cell.isMerged && cell.master && cell.master.address !== cell.address) {
        return getCellText(cell.master);
    }
    return '';
}

function colIndexToLetter(index: number): string {
    let n = index;
    let res = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        res = String.fromCharCode(65 + rem) + res;
        n = Math.floor((n - 1) / 26);
    }
    return res || 'A';
}

function cellToNumber(cell: ExcelJS.Cell): number {
    if (!cell || cell.value === null || cell.value === undefined) return 0;
    const val: unknown = cell.value;

    if (typeof val === 'number') {
        return Number.isFinite(val) ? val : 0;
    }
    if (typeof val === 'object' && val !== null && 'result' in val) {
        const res = Number((val as { result?: unknown }).result);
        return Number.isFinite(res) ? res : 0;
    }
    const raw = cellToText(cell).replace(/\s+/g, '').replace(/,/g, '');
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeVietnameseText(input: string): string {
    return (input || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

export function inferAssetDomain(
    groupName?: string | null,
    itemName?: string | null,
    model?: string | null,
    hangNamSx?: string | null
): AssetDomain {
    const groupNorm = normalizeVietnameseText(groupName || '');
    const textNorm = normalizeVietnameseText(`${groupName || ''} ${itemName || ''} ${model || ''} ${hangNamSx || ''}`);

    const itemNorm = normalizeVietnameseText(itemName || '');
    // Nội thất văn phòng (bàn vi tính, ghế...) thuộc Hành chính
    if (/^(ban |ghe |tu |gia |ke |sofa)/.test(itemNorm)) {
        return 'HANH_CHINH';
    }

    const cnttKeywords = [
        'cntt', 'cong nghe thong tin', 'may tinh', 'may vi tinh', 'vi tinh',
        'man hinh', 'man hinh', 'ban phim', 'chuot', 'may in', 'laptop',
        'switch', 'router', 'wifi', 'may scan', 'scanner', 'ups', 'bo luu dien',
        'may chieu', 'server', 'may chu', 'camera', 'photocopy', 'canon', 'lbp',
        'asus', 'dell', 'lenovo', 'fpt', 'thanh giong', 'dau doc', 'barcode',
    ];
    if (cnttKeywords.some((kw) => textNorm.includes(kw))) {
        return 'CNTT';
    }

    const vtytKeywords = [
        'y te', 'tbyt', 'vtyt', 'trang thiet bi y te', 'may tho', 'monitor',
        'sieu am', 'x-quang', 'x quang', 'dien tim', 'bom tiem', 'truyen dich',
        'huyet ap', 'ong nghe', 'noi soi', 'ly tam', 'xet nghiem', 'giuong benh',
        'cang cuu thuong', 'binh oxy', 'may hut dich', 'nhiet ke', 'spo2',
        'tu say', 'noi hap', 'khu khuan', 'phau thuat', 'mo ', 'cap cuu',
        'may do', 'dien nao', 'chay than', 'loc mau',
    ];
    if (vtytKeywords.some((kw) => textNorm.includes(kw))) {
        return 'VTYT';
    }

    const hcKeywords = [
        'cong cu', 'dung cu', 'hanh chinh', 'van phong', 'ghe', 'ban ', 'tu ',
        'gia sat', 'ke sat', 'sofa', 'quat', 'dieu hoa', 'thung dung rac',
        'bang ghi', 'tivi', 'tu lanh', 'binh nong lanh', 'cay nuoc', 'may giat',
        'rem', 'ket sat',
    ];
    if (hcKeywords.some((kw) => groupNorm.includes(kw) || textNorm.includes(kw))) {
        return 'HANH_CHINH';
    }

    return 'HANH_CHINH';
}

function parseMemberRow(row: ExcelJS.Row): TeamMemberDTO | null {
    const colTexts: string[] = [];
    for (let c = 1; c <= 17; c++) {
        const txt = cellToText(row.getCell(c));
        if (txt) colTexts.push(txt);
    }
    const joined = colTexts.join(' | ');
    if (!joined) return null;

    const normJoined = normalizeVietnameseText(joined);
    if (!normJoined.includes('ong') && !normJoined.includes('ba') && !normJoined.includes('chuc vu') && !normJoined.includes('dai dien')) {
        return null;
    }

    // Col A..E (1..5): "- Ông : <Họ tên>" hoặc "- Bà : <Họ tên>"
    let title_prefix = 'Ông';
    let full_name = '';
    for (let c = 1; c <= 5; c++) {
        const cell = row.getCell(c);
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) continue;
        const val = cellToText(cell);
        if (!val) continue;
        const m = val.match(/^[-–•]?\s*(Ông|Bà|ông|bà)\s*:?\s*(.*)$/i);
        if (m) {
            title_prefix = m[1].toLowerCase().includes('bà') ? 'Bà' : 'Ông';
            full_name = (m[2] || '').trim();
        } else if (!full_name && c > 1) {
            full_name = val;
        }
    }

    // Col F..I (6..9): "Chức vụ : ..."
    let position = '';
    for (let c = 6; c <= 9; c++) {
        const cell = row.getCell(c);
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) continue;
        const val = cellToText(cell);
        if (!val) continue;
        const m = val.match(/Chức\s*vụ\s*:?\s*(.*)$/i);
        if (m) {
            position = (m[1] || '').trim();
            break;
        }
    }

    // Col J..L (10..12): "Đại diện : ..." + tên đơn vị
    let department_name = '';
    for (let c = 10; c <= 12; c++) {
        const cell = row.getCell(c);
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) continue;
        const val = cellToText(cell);
        if (!val) continue;
        if (/Đại\s*diện/i.test(val)) {
            const after = val.replace(/.*Đại\s*diện\s*:?\s*/i, '').trim();
            if (after) department_name = after;
        } else {
            department_name = department_name ? `${department_name} ${val}`.trim() : val;
        }
    }

    // Col M..Q (13..17): Vai trò ("Trưởng Đoàn", "Thư ký", "Ủy viên")
    let role_in_team = 'Ủy viên';
    for (let c = 13; c <= 17; c++) {
        const cell = row.getCell(c);
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) continue;
        const val = cellToText(cell);
        if (val) {
            role_in_team = val;
            break;
        }
    }

    return {
        title_prefix,
        full_name,
        position: position || '',
        department_name: department_name || '',
        role_in_team,
    };
}

function isSttHeader(norm: string): boolean {
    return norm === 'stt' || norm === 'tt' || norm === 'so tt' || norm === 'stt.' || norm === 'so thu tu';
}

function isNameHeader(norm: string): boolean {
    if (!norm) return false;
    const keywords = [
        'ten tscd',
        'ten tai san',
        'ten thiet bi',
        'ten trang thiet bi',
        'ten ccdc',
        'ten cong cu',
        'ten dung cu',
        'ten vat tu',
        'ten hang',
        'ten goi',
        'noi dung',
        'danh muc tai san',
        'ten ts',
    ];
    if (keywords.some((k) => norm.includes(k))) return true;
    return norm === 'tscd' || norm === 'ccdc' || norm === 'tscd, ccdc';
}

function findTableHeaderInWorksheet(
    worksheet: ExcelJS.Worksheet
): { headerRowNumber: number; sttCol: number; nameCol: number } | null {
    const maxScanRow = Math.min(worksheet.rowCount || 200, 120);
    const maxScanCol = Math.min(worksheet.columnCount || 20, 8);

    for (let r = 1; r <= maxScanRow; r++) {
        const row = worksheet.getRow(r);
        for (let c = 1; c <= maxScanCol; c++) {
            const cNorm = normalizeVietnameseText(cellToText(row.getCell(c)));
            if (!isSttHeader(cNorm)) continue;

            // Tìm cột Tên trong 3 cột kế tiếp trên cùng dòng hoặc dòng liền dưới (trường hợp merge dọc)
            const nextRow = r + 1 <= maxScanRow ? worksheet.getRow(r + 1) : null;
            for (let nc = c + 1; nc <= c + 3; nc++) {
                const sameRowName = normalizeVietnameseText(cellToText(row.getCell(nc)));
                if (isNameHeader(sameRowName)) {
                    return { headerRowNumber: r, sttCol: c, nameCol: nc };
                }
                if (nextRow) {
                    const nextRowName = normalizeVietnameseText(cellToText(nextRow.getCell(nc)));
                    if (isNameHeader(nextRowName)) {
                        return { headerRowNumber: r, sttCol: c, nameCol: nc };
                    }
                }
            }
        }
    }
    return null;
}

function detectColumnMapping(
    worksheet: ExcelJS.Worksheet,
    headerRowNumber: number,
    headerEndRow: number,
    sttCol: number,
    nameCol: number
): {
    autoMap: ColumnMappingIndices;
    candidates: ExcelColumnCandidate[];
} {
    const maxCol = Math.min(Math.max(worksheet.columnCount || 17, 17), 35);
    const autoMap: ColumnMappingIndices = {
        stt: sttCol,
        ten_tscd: nameCol,
    };

    const unprefixedQtyCols: number[] = [];
    const unprefixedPriceCols: number[] = [];
    const unprefixedRemainCols: number[] = [];
    const candidates: ExcelColumnCandidate[] = [];

    for (let c = 1; c <= maxCol; c++) {
        const labelParts: string[] = [];
        for (let hr = headerRowNumber; hr <= headerEndRow; hr++) {
            const txt = cellToText(worksheet.getRow(hr).getCell(c)).replace(/\s+/g, ' ').trim();
            if (txt && !labelParts.some((p) => normalizeVietnameseText(p) === normalizeVietnameseText(txt))) {
                labelParts.push(txt);
            }
        }

        const headerLabel = labelParts.join(' / ');
        const norm = normalizeVietnameseText(headerLabel);

        // Lấy tối đa 3 giá trị mẫu bên dưới header để hiển thị cho người dùng dễ kiểm tra
        const sampleValues: string[] = [];
        for (let sr = headerEndRow + 1; sr <= Math.min((worksheet.rowCount || 0), headerEndRow + 8); sr++) {
            const val = cellToText(worksheet.getRow(sr).getCell(c));
            if (val && val.length <= 40 && !(val.length === 1 && /^[A-Z]$/i.test(val))) {
                if (!sampleValues.includes(val)) sampleValues.push(val);
            }
            if (sampleValues.length >= 2) break;
        }

        if (headerLabel || sampleValues.length > 0) {
            candidates.push({
                colIndex: c,
                colLetter: colIndexToLetter(c),
                headerLabel: headerLabel || `(Cột ${colIndexToLetter(c)})`,
                sampleValues,
            });
        }

        if (c === sttCol || c === nameCol || !norm) continue;

        const hasKt = norm.includes('ke toan') || norm.includes('so sach');
        const hasKk = norm.includes('kiem ke') || norm.includes('so kiem') || norm.includes('thuc te');
        const hasCl = norm.includes('chenh leh') || norm.includes('chenh lech');

        const isQty = norm.includes('so luong') || norm === 'sl' || norm.endsWith(' sl');
        const isOrigPrice = norm.includes('nguyen gia');
        const isRemainVal = norm.includes('gia tri con lai') || norm.includes('gtcl') || norm.endsWith('con lai');

        if (hasKt) {
            if (isQty && !autoMap.kt_so_luong) autoMap.kt_so_luong = c;
            else if (isOrigPrice && !autoMap.kt_nguyen_gia) autoMap.kt_nguyen_gia = c;
            else if (isRemainVal && !autoMap.kt_gia_tri_con_lai) autoMap.kt_gia_tri_con_lai = c;
            continue;
        }
        if (hasKk) {
            if (isQty && !autoMap.kk_so_luong) autoMap.kk_so_luong = c;
            else if (isOrigPrice && !autoMap.kk_nguyen_gia) autoMap.kk_nguyen_gia = c;
            else if (isRemainVal && !autoMap.kk_gia_tri_con_lai) autoMap.kk_gia_tri_con_lai = c;
            continue;
        }
        if (hasCl) {
            if (isQty && !autoMap.cl_so_luong) autoMap.cl_so_luong = c;
            else if (isOrigPrice && !autoMap.cl_nguyen_gia) autoMap.cl_nguyen_gia = c;
            else if (isRemainVal && !autoMap.cl_gia_tri_con_lai) autoMap.cl_gia_tri_con_lai = c;
            continue;
        }

        if (isQty) {
            unprefixedQtyCols.push(c);
            continue;
        }
        if (isOrigPrice) {
            unprefixedPriceCols.push(c);
            continue;
        }
        if (isRemainVal) {
            unprefixedRemainCols.push(c);
            continue;
        }

        if (
            (norm.includes('model') || norm === 'mode' || norm.endsWith(' mode') || norm.includes('ky hieu')) &&
            !autoMap.model
        ) {
            autoMap.model = c;
        } else if (
            (norm === 'sn' || norm.endsWith(' sn') || norm.includes('serial') || norm.includes('seri')) &&
            !autoMap.serial_number
        ) {
            autoMap.serial_number = c;
        } else if (
            (norm.includes('hang sx') || norm.includes('nam sx') || norm.includes('hang - nam') || norm.includes('nuoc sx')) &&
            !autoMap.hang_nam_sx
        ) {
            autoMap.hang_nam_sx = c;
        } else if (
            (norm.includes('noi su dung') || norm.includes('vi tri') || norm.includes('phong su dung')) &&
            !autoMap.noi_su_dung
        ) {
            autoMap.noi_su_dung = c;
        } else if ((norm.includes('ghi chu') || norm === 'note') && !autoMap.ghi_chu) {
            autoMap.ghi_chu = c;
        } else if (
            (norm.includes('qd') || norm.includes('quyet dinh') || norm.includes('giao quan ly')) &&
            !autoMap.co_qd_giao_quan_ly
        ) {
            autoMap.co_qd_giao_quan_ly = c;
        }
    }

    // Fallback các cột Số lượng / Nguyên giá / Giá trị còn lại không ghi tiền tố nhóm
    const qtyTargets: InventoryMappableField[] = ['kt_so_luong', 'kk_so_luong', 'cl_so_luong'];
    for (const c of unprefixedQtyCols) {
        const slot = qtyTargets.find((k) => !autoMap[k]);
        if (slot) autoMap[slot] = c;
    }
    const priceTargets: InventoryMappableField[] = ['kt_nguyen_gia', 'kk_nguyen_gia', 'cl_nguyen_gia'];
    for (const c of unprefixedPriceCols) {
        const slot = priceTargets.find((k) => !autoMap[k]);
        if (slot) autoMap[slot] = c;
    }
    const remainTargets: InventoryMappableField[] = ['kt_gia_tri_con_lai', 'kk_gia_tri_con_lai', 'cl_gia_tri_con_lai'];
    for (const c of unprefixedRemainCols) {
        const slot = remainTargets.find((k) => !autoMap[k]);
        if (slot) autoMap[slot] = c;
    }

    return { autoMap, candidates };
}

async function loadWorkbookFlexible(buffer: Buffer | ArrayBuffer): Promise<ExcelJS.Workbook> {
    const rawBuf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(rawBuf as unknown as Parameters<ExcelJS.Xlsx['load']>[0]);
        if (workbook.worksheets.length > 0) return workbook;
    } catch {
        // Fallback sang SheetJS cho định dạng .xls cũ hoặc xlsx đặc biệt
    }

    const xlsWb = XLSX.read(rawBuf, { type: 'buffer' });
    const convertedBuf = XLSX.write(xlsWb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const fallbackWorkbook = new ExcelJS.Workbook();
    await fallbackWorkbook.xlsx.load(convertedBuf as unknown as Parameters<ExcelJS.Xlsx['load']>[0]);
    return fallbackWorkbook;
}

export async function parseInventoryExcelBuffer(
    buffer: Buffer | ArrayBuffer,
    options?: ParseExcelOptions
): Promise<ParsedInventoryExcelDTO> {
    const workbook = await loadWorkbookFlexible(buffer);

    if (workbook.worksheets.length === 0) {
        throw new Error('Không tìm thấy sheet dữ liệu trong file Excel.');
    }

    const availableSheets = workbook.worksheets
        .filter((ws) => ws.state !== 'veryHidden')
        .map((ws) => ws.name);

    const prioritizedSheets: ExcelJS.Worksheet[] = [];
    const seenSheet = new Set<string>();
    const pushSheet = (ws?: ExcelJS.Worksheet) => {
        if (ws && !seenSheet.has(ws.name)) {
            seenSheet.add(ws.name);
            prioritizedSheets.push(ws);
        }
    };

    if (options?.sheetName) {
        pushSheet(workbook.getWorksheet(options.sheetName));
    }
    pushSheet(workbook.getWorksheet('Biên Bản'));
    workbook.worksheets.forEach((ws) => {
        const n = normalizeVietnameseText(ws.name);
        if (n.includes('bien ban') || n.includes('sua lai') || n.includes('kiem ke') || n.includes('kk')) {
            pushSheet(ws);
        }
    });
    workbook.worksheets.filter((ws) => ws.state === 'visible').forEach(pushSheet);
    workbook.worksheets.forEach(pushSheet);

    let worksheet: ExcelJS.Worksheet | undefined;
    let foundHeader: { headerRowNumber: number; sttCol: number; nameCol: number } | null = null;

    for (const ws of prioritizedSheets) {
        const found = findTableHeaderInWorksheet(ws);
        if (found) {
            worksheet = ws;
            foundHeader = found;
            break;
        }
    }

    if (!worksheet || !foundHeader) {
        throw new Error(
            `Không tìm thấy bảng dữ liệu kiểm kê (thiếu dòng tiêu đề cột "STT" và "Tên TSCĐ/Tài sản/CCDC"). Đã kiểm tra các sheet: ${availableSheets.join(', ')}`
        );
    }

    const { headerRowNumber, sttCol, nameCol } = foundHeader;
    const warnings: string[] = [];
    let unit_name = 'Bệnh viện đa khoa tỉnh Lạng Sơn';
    let department_label = '';
    let inventory_time = '';
    let inventory_year = new Date().getFullYear();
    let team_name = '';
    const members: TeamMemberDTO[] = [];

    let committeeStartRow = -1;
    const maxRow = worksheet.rowCount || 200;

    // Đọc thông tin phần đầu biên bản phía trên dòng header
    for (let r = 1; r < headerRowNumber; r++) {
        const row = worksheet.getRow(r);
        const c1 = cellToText(row.getCell(sttCol));
        const c2 = cellToText(row.getCell(nameCol));
        const c1Norm = normalizeVietnameseText(c1);

        if (c1Norm.startsWith('don vi')) {
            const extracted = c1.replace(/^Đơn\s*vị\s*:?\s*/i, '').trim();
            if (extracted) unit_name = extracted;
        }

        if (c1Norm.startsWith('bo phan') || c1Norm.startsWith('khoa') || c1Norm.startsWith('phong')) {
            const deptFromA = c1.replace(/^(Bộ\s*phận|Khoa\/?Phòng)\s*:?\s*/i, '').trim();
            const deptFromB = c2.replace(/^(Bộ\s*phận|Khoa\/?Phòng)\s*:?\s*/i, '').trim();

            if (deptFromA && deptFromB && normalizeVietnameseText(deptFromA) !== normalizeVietnameseText(deptFromB)) {
                department_label = deptFromB;
                warnings.push(
                    `Phát hiện 2 tên bộ phận ở dòng ${r} ("${deptFromA}" và "${deptFromB}"), hệ thống tạm chọn "${deptFromB}". Vui lòng kiểm tra lại đúng Khoa/Phòng trước khi lưu.`
                );
            } else {
                department_label = deptFromB || deptFromA;
            }
        }

        if (c1Norm.includes('thoi diem kiem ke')) {
            inventory_time = c1.replace(/^Thời\s*điểm\s*kiểm\s*kê\s*/i, '').trim();
            const yearMatch = c1.match(/(20\d{2})/);
            if (yearMatch) {
                inventory_year = Number(yearMatch[1]);
            }
        }

        if (c1Norm.includes('kiem ke gom') || (c1Norm.startsWith('doan') && c1Norm.includes('gom'))) {
            team_name = c1
                .replace(/\s*kiểm\s*kê\s*gồm\s*:?\s*/i, '')
                .replace(/\s*gồm\s*:?\s*/i, '')
                .trim();
            committeeStartRow = r + 1;
        }
    }

    // Đọc danh sách thành viên đoàn kiểm kê
    if (committeeStartRow > 0) {
        for (let r = committeeStartRow; r < headerRowNumber; r++) {
            const row = worksheet.getRow(r);
            const c1Norm = normalizeVietnameseText(cellToText(row.getCell(sttCol)));
            if (c1Norm.includes('da kiem ke')) break;
            const parsedMember = parseMemberRow(row);
            if (parsedMember) {
                members.push({ ...parsedMember, member_order: members.length });
            }
        }
    }

    // Xác định phạm vi tầng tiêu đề (1, 2 hoặc 3 dòng tiêu đề merge) và dòng bắt đầu dữ liệu
    let headerEndRow = headerRowNumber;
    for (let r = headerRowNumber + 1; r <= Math.min(headerRowNumber + 3, maxRow); r++) {
        const row = worksheet.getRow(r);
        const sText = cellToText(row.getCell(sttCol));
        const nText = cellToText(row.getCell(nameCol));

        // Dừng ngay khi gặp dòng chỉ mục chữ cái (A | B | C...) hoặc dữ liệu đầu tiên
        if (/^[A-Z]$/i.test(sText) && /^[A-Z]$/i.test(nText)) {
            break;
        }
        if (/^\d+$/.test(sText)) {
            break;
        }

        // Kiểm tra xem dòng này có chứa tiêu đề phụ không (Model/SN/Số lượng/Nguyên giá...)
        const rowJoined = [];
        for (let c = 1; c <= Math.min(worksheet.columnCount || 17, 25); c++) {
            const t = normalizeVietnameseText(cellToText(row.getCell(c)));
            if (t) rowJoined.push(t);
        }
        const joinedStr = rowJoined.join(' ');
        if (
            joinedStr.includes('model') ||
            joinedStr.includes('mode') ||
            joinedStr.includes('so luong') ||
            joinedStr.includes('nguyen gia') ||
            joinedStr.includes('con lai') ||
            joinedStr.includes('hang sx') ||
            joinedStr.includes('serial') ||
            joinedStr === 'sn' ||
            joinedStr.includes(' sn ') ||
            joinedStr.includes('stt') ||
            joinedStr.includes('ten tscd')
        ) {
            headerEndRow = r;
        } else {
            break;
        }
    }

    let dataStartRow = headerEndRow + 1;
    if (dataStartRow <= maxRow) {
        const maybeGuideRow = worksheet.getRow(dataStartRow);
        const g1 = cellToText(maybeGuideRow.getCell(sttCol));
        const g2 = cellToText(maybeGuideRow.getCell(nameCol));
        if (/^[A-Z]$/i.test(g1) && /^[A-Z]$/i.test(g2)) {
            dataStartRow++;
        }
    }

    const { autoMap, candidates } = detectColumnMapping(
        worksheet,
        headerRowNumber,
        headerEndRow,
        sttCol,
        nameCol
    );

    const colMap: ColumnMappingIndices = {
        ...autoMap,
        ...(options?.columnOverrides || {}),
    };

    if (!colMap.kk_so_luong && colMap.kt_so_luong) {
        warnings.push(
            'Không phát hiện cột Số lượng Kiểm kê riêng hoặc chưa có cột Kiểm kê; hệ thống chỉ đọc được Số lượng theo sổ Kế toán.'
        );
    }

    const readText = (row: ExcelJS.Row, col?: number) => (col ? cellToText(row.getCell(col)) : '');
    const readNum = (row: ExcelJS.Row, col?: number) => (col ? cellToNumber(row.getCell(col)) : 0);

    const items: InventoryItemDTO[] = [];
    let currentGroupName = 'CHƯA PHÂN NHÓM';
    let lastItemStt = '';
    let lastItemName = '';

    for (let r = dataStartRow; r <= maxRow; r++) {
        const row = worksheet.getRow(r);
        let stt = readText(row, colMap.stt);
        let ten_tscd = readText(row, colMap.ten_tscd);
        const model = readText(row, colMap.model);
        const serial_number = readText(row, colMap.serial_number);
        const hang_nam_sx = readText(row, colMap.hang_nam_sx);
        const noi_su_dung = readText(row, colMap.noi_su_dung);

        const kt_so_luong = readNum(row, colMap.kt_so_luong);
        const kt_nguyen_gia = readNum(row, colMap.kt_nguyen_gia);
        const kt_gia_tri_con_lai = readNum(row, colMap.kt_gia_tri_con_lai);

        const kk_so_luong = readNum(row, colMap.kk_so_luong);
        const kk_nguyen_gia = readNum(row, colMap.kk_nguyen_gia);
        const kk_gia_tri_con_lai = readNum(row, colMap.kk_gia_tri_con_lai);

        let cl_so_luong = readNum(row, colMap.cl_so_luong);
        let cl_nguyen_gia = readNum(row, colMap.cl_nguyen_gia);
        let cl_gia_tri_con_lai = readNum(row, colMap.cl_gia_tri_con_lai);

        const ghi_chu = readText(row, colMap.ghi_chu);
        const co_qd_giao_quan_ly = readText(row, colMap.co_qd_giao_quan_ly);

        const tenNorm = normalizeVietnameseText(ten_tscd);
        const sttNorm = normalizeVietnameseText(stt);

        // Dừng khi gặp dòng Tổng/Cộng hoặc chữ ký cuối trang
        if (
            tenNorm === 'cong' ||
            tenNorm === 'tong cong' ||
            sttNorm === 'cong' ||
            sttNorm === 'tong cong' ||
            sttNorm.includes('doan kiem ke')
        ) {
            break;
        }

        const hasAnyNumbers =
            kt_so_luong !== 0 ||
            kt_nguyen_gia !== 0 ||
            kt_gia_tri_con_lai !== 0 ||
            kk_so_luong !== 0 ||
            kk_nguyen_gia !== 0 ||
            kk_gia_tri_con_lai !== 0;

        // Bỏ qua dòng hoàn toàn trống
        if (!stt && !ten_tscd && !model && !serial_number && !noi_su_dung && !hasAnyNumbers && !ghi_chu) {
            continue;
        }

        // Nhận diện dòng tiêu đề nhóm (VD: "Loại I: ...", hoặc hàng merge ngang lặp cùng 1 chuỗi như "I. Tài sản cố định:")
        const normSttText = normalizeVietnameseText(stt);
        const normNameText = normalizeVietnameseText(ten_tscd);
        const isMergedGroupBanner =
            Boolean(normNameText) &&
            !hasAnyNumbers &&
            (normSttText === normNameText ||
                normalizeVietnameseText(model) === normNameText ||
                normalizeVietnameseText(serial_number) === normNameText ||
                normalizeVietnameseText(noi_su_dung) === normNameText);

        if (
            isMergedGroupBanner ||
            (ten_tscd && !stt && !model && !serial_number && !noi_su_dung && !hasAnyNumbers && !ghi_chu)
        ) {
            currentGroupName = ten_tscd;
            lastItemStt = '';
            lastItemName = '';
            continue;
        }

        // Hỗ trợ dòng con của ô gộp dọc nếu Excel không lặp lại STT/Tên TSCĐ
        if (!ten_tscd && (noi_su_dung || hasAnyNumbers || model || serial_number) && lastItemName) {
            ten_tscd = lastItemName;
            if (!stt) stt = lastItemStt;
        }

        if (!ten_tscd) continue;

        lastItemStt = stt || lastItemStt;
        lastItemName = ten_tscd;

        if (!colMap.cl_so_luong || (cl_so_luong === 0 && kk_so_luong !== kt_so_luong)) {
            cl_so_luong = kk_so_luong - kt_so_luong;
        }
        if (!colMap.cl_nguyen_gia || (cl_nguyen_gia === 0 && kk_nguyen_gia !== kt_nguyen_gia)) {
            cl_nguyen_gia = kk_nguyen_gia - kt_nguyen_gia;
        }
        if (!colMap.cl_gia_tri_con_lai || (cl_gia_tri_con_lai === 0 && kk_gia_tri_con_lai !== kt_gia_tri_con_lai)) {
            cl_gia_tri_con_lai = kk_gia_tri_con_lai - kt_gia_tri_con_lai;
        }

        items.push({
            temp_id: `row_${r}_${items.length}`,
            stt: stt || String(items.length + 1),
            ten_tscd,
            model: model || null,
            serial_number: serial_number || null,
            hang_nam_sx: hang_nam_sx || null,
            noi_su_dung: noi_su_dung || null,
            group_name: currentGroupName,
            asset_domain: inferAssetDomain(currentGroupName, ten_tscd, model, hang_nam_sx),
            kt_so_luong,
            kt_nguyen_gia,
            kt_gia_tri_con_lai,
            kk_so_luong,
            kk_nguyen_gia,
            kk_gia_tri_con_lai,
            cl_so_luong,
            cl_nguyen_gia,
            cl_gia_tri_con_lai,
            ghi_chu: ghi_chu || null,
            co_qd_giao_quan_ly: co_qd_giao_quan_ly || null,
            split_qr_on_sync: false,
            row_order: items.length,
        });
    }

    return {
        unit_name,
        department_label,
        inventory_time,
        inventory_year,
        team_name: team_name || 'Đoàn kiểm kê',
        members,
        items,
        warnings,
        sheet_name: worksheet.name,
        available_sheets: availableSheets,
        column_mapping: colMap,
        detected_columns: candidates,
    };
}

function makeUniqueSheetName(raw: string, usedNames: Set<string>): string {
    const cleaned = (raw || 'Sheet')
        .replace(/[\\/?*[\]:]/g, '_')
        .trim()
        .slice(0, 28) || 'Sheet';
    let candidate = cleaned;
    let idx = 2;
    while (usedNames.has(candidate.toLowerCase())) {
        candidate = `${cleaned.slice(0, 25)}_${idx++}`;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
}

export function appendInventorySessionSheet(
    workbook: ExcelJS.Workbook,
    sheetName: string,
    input: ExportInventorySessionInput
): ExcelJS.Worksheet {
    const ws = workbook.addWorksheet(sheetName);

    const colWidths = [
        10.4, 26, 8.3, 7.4, 12.6, 13.7,
        8.5, 11.5, 11.5,
        8.5, 11.5, 11.5,
        8.5, 11.5, 11.5,
        14, 15,
    ];
    ws.columns = colWidths.map((width) => ({ width }));

    const baseFont: Partial<ExcelJS.Font> = { name: 'Times New Roman', size: 11 };
    const thinBorder: Partial<ExcelJS.Borders> = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
    };

    // Dòng 1: Đơn vị
    ws.getCell('A1').value = `Đơn vị : ${input.unit_name || 'Bệnh viện đa khoa tỉnh Lạng Sơn'}`;
    ws.getCell('A1').font = { ...baseFont, bold: true, size: 12 };

    // Dòng 2: Bộ phận
    ws.getCell('A2').value = `Bộ phận: ${input.department_name}`;
    ws.getCell('A2').font = { ...baseFont, bold: true, size: 12 };

    // Dòng 4: Tiêu đề
    ws.mergeCells('A4:Q4');
    ws.getCell('A4').value = 'BIÊN BẢN KIỂM KÊ TÀI SẢN CỐ ĐỊNH';
    ws.getCell('A4').font = { ...baseFont, bold: true, size: 14 };
    ws.getCell('A4').alignment = { horizontal: 'center', vertical: 'middle' };

    // Dòng 6: Thời điểm kiểm kê
    const timeText = input.inventory_time
        ? `Thời điểm kiểm kê ${input.inventory_time}`
        : `Thời điểm kiểm kê năm ${input.inventory_year}`;
    ws.getCell('A6').value = timeText;
    ws.getCell('A6').font = { ...baseFont, italic: true };

    // Dòng 7: Tên đoàn
    const rawTeam = (input.team_name || 'Đoàn kiểm kê').trim();
    ws.getCell('A7').value = /kiểm\s*kê/i.test(rawTeam)
        ? `${rawTeam} gồm:`
        : `${rawTeam} kiểm kê gồm:`;
    ws.getCell('A7').font = { ...baseFont, bold: true };

    // Danh sách thành viên
    const membersToRender: TeamMemberDTO[] =
        input.members && input.members.length > 0
            ? input.members
            : [{ title_prefix: 'Ông', full_name: '', position: '', department_name: '', role_in_team: 'Trưởng Đoàn' }];

    let currentRow = 8;
    membersToRender.forEach((m) => {
        ws.getCell(currentRow, 1).value = `- ${m.title_prefix || 'Ông'} : ${m.full_name || ''}`;
        ws.getCell(currentRow, 1).font = baseFont;

        ws.getCell(currentRow, 6).value = `Chức vụ : ${m.position || ''}`;
        ws.getCell(currentRow, 6).font = baseFont;

        ws.mergeCells(currentRow, 10, currentRow, 11);
        ws.getCell(currentRow, 10).value = 'Đại diện : ';
        ws.getCell(currentRow, 10).font = baseFont;

        ws.mergeCells(currentRow, 12, currentRow, 14);
        ws.getCell(currentRow, 12).value = m.department_name || '';
        ws.getCell(currentRow, 12).font = baseFont;

        ws.mergeCells(currentRow, 15, currentRow, 17);
        ws.getCell(currentRow, 15).value = m.role_in_team || 'Ủy viên';
        ws.getCell(currentRow, 15).font = { ...baseFont, bold: m.role_in_team?.toLowerCase().includes('trưởng') };
        currentRow++;
    });

    // Dòng dẫn vào bảng
    ws.getCell(currentRow, 1).value = 'Đã kiểm kê TSCĐ, CCDC kết quả như sau:';
    ws.getCell(currentRow, 1).font = { ...baseFont, italic: true };
    currentRow++;

    // Header 2 tầng
    const h1 = currentRow;
    const h2 = currentRow + 1;
    const h3 = currentRow + 2;

    ws.mergeCells(h1, 1, h2, 1); // STT
    ws.mergeCells(h1, 2, h2, 2); // Tên TSCĐ
    ws.mergeCells(h1, 3, h1, 5); // Mã số
    ws.mergeCells(h1, 6, h2, 6); // Nơi sử dụng
    ws.mergeCells(h1, 7, h1, 9); // Theo sổ kế toán
    ws.mergeCells(h1, 10, h1, 12); // Theo sổ kiểm kê
    ws.mergeCells(h1, 13, h1, 15); // Chênh lệch
    ws.mergeCells(h1, 16, h2, 16); // Ghi chú
    ws.mergeCells(h1, 17, h2, 17); // QĐ giao

    ws.getCell(h1, 1).value = 'STT';
    ws.getCell(h1, 2).value = 'Tên TSCĐ';
    ws.getCell(h1, 3).value = 'Mã số';
    ws.getCell(h1, 6).value = 'Nơi sử dụng';
    ws.getCell(h1, 7).value = 'Theo sổ kế toán';
    ws.getCell(h1, 10).value = 'Theo sổ kiểm kê';
    ws.getCell(h1, 13).value = 'Chênh lệch';
    ws.getCell(h1, 16).value = 'Ghi chú';
    ws.getCell(h1, 17).value = 'Đã có QĐ giao quản lý tài sản hay chưa (Đối với các trang thiết bị y tế)';

    ws.getCell(h2, 3).value = 'Model';
    ws.getCell(h2, 4).value = 'SN';
    ws.getCell(h2, 5).value = 'Hãng SX-Năm SX';
    ws.getCell(h2, 7).value = 'Số lượng';
    ws.getCell(h2, 8).value = 'Nguyên giá';
    ws.getCell(h2, 9).value = 'Giá trị còn lại';
    ws.getCell(h2, 10).value = 'Số lượng';
    ws.getCell(h2, 11).value = 'Nguyên giá';
    ws.getCell(h2, 12).value = 'Giá trị còn lại';
    ws.getCell(h2, 13).value = 'Số lượng';
    ws.getCell(h2, 14).value = 'Nguyên giá';
    ws.getCell(h2, 15).value = 'Giá trị còn lại';

    const colLabels = ['A', 'B', 'C', 'D', 'E', 'F', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, ''];
    colLabels.forEach((lbl, idx) => {
        ws.getCell(h3, idx + 1).value = lbl;
    });

    for (let r = h1; r <= h3; r++) {
        const row = ws.getRow(r);
        row.height = r === h1 ? 26 : r === h2 ? 28 : 18;
        for (let c = 1; c <= 17; c++) {
            const cell = row.getCell(c);
            cell.font = { ...baseFont, bold: true, size: r === h3 ? 10 : 11 };
            cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
            cell.border = thinBorder;
        }
    }

    currentRow = h3 + 1;

    // Nhóm các items theo group_name giữ nguyên thứ tự xuất hiện
    const groupedOrder: string[] = [];
    const groupMap = new Map<string, typeof input.items>();
    input.items.forEach((item) => {
        const g = (item.group_name || 'CHƯA PHÂN NHÓM').trim();
        if (!groupMap.has(g)) {
            groupedOrder.push(g);
            groupMap.set(g, []);
        }
        groupMap.get(g)!.push(item);
    });

    let sumKtSl = 0, sumKtNg = 0, sumKtGt = 0;
    let sumKkSl = 0, sumKkNg = 0, sumKkGt = 0;
    let sumClSl = 0, sumClNg = 0, sumClGt = 0;
    let itemSeq = 1;

    groupedOrder.forEach((groupTitle) => {
        const groupRow = ws.getRow(currentRow);
        groupRow.getCell(2).value = groupTitle;
        for (let c = 1; c <= 17; c++) {
            const cell = groupRow.getCell(c);
            cell.font = { ...baseFont, bold: true };
            cell.border = thinBorder;
            if (c === 2) cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
        }
        currentRow++;

        const list = groupMap.get(groupTitle) || [];
        list.forEach((item) => {
            const row = ws.getRow(currentRow);
            const displayName =
                input.use_standard_name && item.catalog?.standard_name
                    ? item.catalog.standard_name
                    : item.ten_tscd;

            row.getCell(1).value = itemSeq++;
            row.getCell(2).value = displayName;
            row.getCell(3).value = item.model || '';
            row.getCell(4).value = item.serial_number || '';
            row.getCell(5).value = item.hang_nam_sx || '';
            row.getCell(6).value = item.noi_su_dung || '';

            row.getCell(7).value = item.kt_so_luong || null;
            row.getCell(8).value = item.kt_nguyen_gia || null;
            row.getCell(9).value = item.kt_gia_tri_con_lai || null;

            row.getCell(10).value = item.kk_so_luong || null;
            row.getCell(11).value = item.kk_nguyen_gia || null;
            row.getCell(12).value = item.kk_gia_tri_con_lai || null;

            row.getCell(13).value = item.cl_so_luong || null;
            row.getCell(14).value = item.cl_nguyen_gia || null;
            row.getCell(15).value = item.cl_gia_tri_con_lai || null;

            row.getCell(16).value = item.ghi_chu || '';
            row.getCell(17).value = item.co_qd_giao_quan_ly || '';

            sumKtSl += item.kt_so_luong || 0;
            sumKtNg += item.kt_nguyen_gia || 0;
            sumKtGt += item.kt_gia_tri_con_lai || 0;
            sumKkSl += item.kk_so_luong || 0;
            sumKkNg += item.kk_nguyen_gia || 0;
            sumKkGt += item.kk_gia_tri_con_lai || 0;
            sumClSl += item.cl_so_luong || 0;
            sumClNg += item.cl_nguyen_gia || 0;
            sumClGt += item.cl_gia_tri_con_lai || 0;

            for (let c = 1; c <= 17; c++) {
                const cell = row.getCell(c);
                cell.font = baseFont;
                cell.border = thinBorder;
                if (c === 1) {
                    cell.alignment = { horizontal: 'center', vertical: 'middle' };
                } else if (c >= 7 && c <= 15) {
                    cell.alignment = { horizontal: 'right', vertical: 'middle' };
                    cell.numFmt = '#,##0';
                } else {
                    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
                }
            }
            currentRow++;
        });
    });

    // Dòng Cộng
    const totalRow = ws.getRow(currentRow);
    totalRow.getCell(2).value = 'Cộng';
    totalRow.getCell(7).value = sumKtSl;
    totalRow.getCell(8).value = sumKtNg;
    totalRow.getCell(9).value = sumKtGt;
    totalRow.getCell(10).value = sumKkSl;
    totalRow.getCell(11).value = sumKkNg;
    totalRow.getCell(12).value = sumKkGt;
    totalRow.getCell(13).value = sumClSl;
    totalRow.getCell(14).value = sumClNg;
    totalRow.getCell(15).value = sumClGt;

    for (let c = 1; c <= 17; c++) {
        const cell = totalRow.getCell(c);
        cell.font = { ...baseFont, bold: true };
        cell.border = thinBorder;
        if (c >= 7 && c <= 15) {
            cell.alignment = { horizontal: 'right', vertical: 'middle' };
            cell.numFmt = '#,##0';
        } else {
            cell.alignment = { horizontal: c === 2 ? 'center' : 'left', vertical: 'middle' };
        }
    }
    currentRow += 2;

    // Phần ngày tháng và chữ ký
    const d = input.inventory_date ? new Date(input.inventory_date) : new Date();
    const dayStr = String(d.getDate()).padStart(2, '0');
    const monthStr = String(d.getMonth() + 1).padStart(2, '0');
    const yearStr = d.getFullYear();

    ws.mergeCells(currentRow, 11, currentRow, 17);
    ws.getCell(currentRow, 11).value = `Lạng Sơn, Ngày ${dayStr} Tháng ${monthStr} Năm ${yearStr}`;
    ws.getCell(currentRow, 11).font = { ...baseFont, italic: true };
    ws.getCell(currentRow, 11).alignment = { horizontal: 'center' };
    currentRow++;

    ws.mergeCells(currentRow, 1, currentRow, 6);
    ws.getCell(currentRow, 1).value = 'Đoàn kiểm kê';
    ws.getCell(currentRow, 1).font = { ...baseFont, bold: true };
    ws.getCell(currentRow, 1).alignment = { horizontal: 'center' };

    ws.mergeCells(currentRow, 8, currentRow, 10);
    ws.getCell(currentRow, 8).value = 'Kế toán';
    ws.getCell(currentRow, 8).font = { ...baseFont, bold: true };
    ws.getCell(currentRow, 8).alignment = { horizontal: 'center' };

    ws.mergeCells(currentRow, 12, currentRow, 17);
    ws.getCell(currentRow, 12).value = 'Trưởng Ban kiểm kê';
    ws.getCell(currentRow, 12).font = { ...baseFont, bold: true };
    ws.getCell(currentRow, 12).alignment = { horizontal: 'center' };
    currentRow++;

    ws.mergeCells(currentRow, 1, currentRow, 6);
    ws.getCell(currentRow, 1).value = '(Ký, họ tên)';
    ws.getCell(currentRow, 1).font = { ...baseFont, italic: true };
    ws.getCell(currentRow, 1).alignment = { horizontal: 'center' };

    ws.mergeCells(currentRow, 8, currentRow, 10);
    ws.getCell(currentRow, 8).value = '(Ký, họ tên)';
    ws.getCell(currentRow, 8).font = { ...baseFont, italic: true };
    ws.getCell(currentRow, 8).alignment = { horizontal: 'center' };

    ws.mergeCells(currentRow, 12, currentRow, 17);
    ws.getCell(currentRow, 12).value = '(Ký, họ tên)';
    ws.getCell(currentRow, 12).font = { ...baseFont, italic: true };
    ws.getCell(currentRow, 12).alignment = { horizontal: 'center' };

    return ws;
}

export async function exportInventoryExcelBuffer(input: ExportInventorySessionInput): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    appendInventorySessionSheet(workbook, 'Biên Bản', input);
    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out);
}

export interface ExportMultiDeptDomainInput {
    inventory_year: number;
    asset_domain: AssetDomain | 'ALL';
    batch_code?: string;
    use_standard_name?: boolean;
    split_by_dept?: boolean;
    sessions: Array<ExportInventorySessionInput & { ma_khoa: string }>;
}

const DOMAIN_DISPLAY_LABEL: Record<string, string> = {
    ALL: 'Tất cả mảng (HC + CNTT + VTYT)',
    CNTT: 'Thiết bị Công nghệ Thông tin (CNTT)',
    VTYT: 'Vật tư - Thiết bị Y tế (VTYT)',
    HANH_CHINH: 'Thiết bị Hành chính / CCDC',
    KHAC: 'Tài sản khác',
};

export async function exportInventoryByDomainExcelBuffer(
    input: ExportMultiDeptDomainInput
): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const baseFont: Partial<ExcelJS.Font> = { name: 'Times New Roman', size: 11 };
    const thinBorder: Partial<ExcelJS.Borders> = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
    };

    const domainLabel = DOMAIN_DISPLAY_LABEL[input.asset_domain] || input.asset_domain;

    // 1. Sheet Tổng hợp Toàn viện
    const wsAll = workbook.addWorksheet('Tổng hợp Toàn viện');
    wsAll.columns = [
        { width: 7 },   // STT
        { width: 12 },  // Mã khoa
        { width: 28 },  // Khoa / Phòng
        { width: 16 },  // Phân loại
        { width: 22 },  // Nhóm biên bản
        { width: 32 },  // Tên TSCĐ gốc
        { width: 32 },  // Tên chuẩn hóa
        { width: 14 },  // Model
        { width: 16 },  // SN
        { width: 18 },  // Hãng - Năm SX
        { width: 20 },  // Nơi sử dụng
        { width: 10 },  // KT SL
        { width: 15 },  // KT Nguyên giá
        { width: 15 },  // KT GTCL
        { width: 10 },  // KK SL
        { width: 15 },  // KK Nguyên giá
        { width: 15 },  // KK GTCL
        { width: 10 },  // CL SL
        { width: 22 },  // Ghi chú
        { width: 16 },  // Đã có QĐ
    ];

    wsAll.mergeCells('A1:T1');
    wsAll.getCell('A1').value = `BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN — BÁO CÁO KIỂM KÊ NĂM ${input.inventory_year}`;
    wsAll.getCell('A1').font = { ...baseFont, bold: true, size: 14 };
    wsAll.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

    wsAll.mergeCells('A2:T2');
    wsAll.getCell('A2').value = `Mảng tài sản: ${domainLabel} | Đợt: ${input.batch_code || 'MAIN'} | Tổng số khoa có dữ liệu: ${input.sessions.length}`;
    wsAll.getCell('A2').font = { ...baseFont, italic: true, size: 11 };
    wsAll.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };

    const headersAll = [
        'STT',
        'Mã khoa',
        'Khoa / Phòng',
        'Phân loại',
        'Nhóm biên bản',
        'Tên TSCĐ (Gốc)',
        'Tên Chuẩn hóa',
        'Model',
        'SN / Serial',
        'Hãng - Năm SX',
        'Nơi sử dụng',
        'KT: SL',
        'KT: Nguyên giá',
        'KT: GT còn lại',
        'KK: SL',
        'KK: Nguyên giá',
        'KK: GT còn lại',
        'Chênh lệch SL',
        'Ghi chú',
        'Đã có QĐ',
    ];

    const headerRow = wsAll.getRow(4);
    headerRow.height = 28;
    headersAll.forEach((h, i) => {
        const cell = headerRow.getCell(i + 1);
        cell.value = h;
        cell.font = { ...baseFont, bold: true, color: { argb: 'FF1E293B' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = thinBorder;
    });

    let rIdx = 5;
    let seq = 1;
    let sumKtSl = 0, sumKtNg = 0, sumKtGt = 0;
    let sumKkSl = 0, sumKkNg = 0, sumKkGt = 0;
    let sumClSl = 0;

    interface DeptStatRow {
        ma_khoa: string;
        ten_khoa: string;
        itemCount: number;
        ktSl: number;
        kkSl: number;
        clSl: number;
        kkNg: number;
    }
    const deptStats: DeptStatRow[] = [];

    interface StdStatRow {
        name: string;
        domain: AssetDomain;
        depts: Set<string>;
        ktSl: number;
        kkSl: number;
        kkNg: number;
    }
    const stdMap = new Map<string, StdStatRow>();

    input.sessions.forEach((sess) => {
        let dItemCount = 0, dKtSl = 0, dKkSl = 0, dClSl = 0, dKkNg = 0;

        sess.items.forEach((it) => {
            const stdName = it.catalog?.standard_name || '';
            const exportName =
                input.use_standard_name && stdName ? stdName : it.ten_tscd;

            const row = wsAll.getRow(rIdx++);
            row.getCell(1).value = seq++;
            row.getCell(2).value = sess.ma_khoa;
            row.getCell(3).value = sess.department_name;
            row.getCell(4).value = DOMAIN_DISPLAY_LABEL[it.asset_domain] || it.asset_domain;
            row.getCell(5).value = it.group_name || '';
            row.getCell(6).value = exportName;
            row.getCell(7).value = stdName;
            row.getCell(8).value = it.model || '';
            row.getCell(9).value = it.serial_number || '';
            row.getCell(10).value = it.hang_nam_sx || '';
            row.getCell(11).value = it.noi_su_dung || '';
            row.getCell(12).value = it.kt_so_luong || 0;
            row.getCell(13).value = it.kt_nguyen_gia || 0;
            row.getCell(14).value = it.kt_gia_tri_con_lai || 0;
            row.getCell(15).value = it.kk_so_luong || 0;
            row.getCell(16).value = it.kk_nguyen_gia || 0;
            row.getCell(17).value = it.kk_gia_tri_con_lai || 0;
            row.getCell(18).value = it.cl_so_luong || 0;
            row.getCell(19).value = it.ghi_chu || '';
            row.getCell(20).value = it.co_qd_giao_quan_ly || '';

            for (let c = 1; c <= 20; c++) {
                const cell = row.getCell(c);
                cell.font = baseFont;
                cell.border = thinBorder;
                if (c === 1 || c === 2) {
                    cell.alignment = { horizontal: 'center', vertical: 'middle' };
                } else if (c >= 12 && c <= 18) {
                    cell.alignment = { horizontal: 'right', vertical: 'middle' };
                    cell.numFmt = '#,##0';
                } else {
                    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
                }
            }

            const ktSl = it.kt_so_luong || 0;
            const ktNg = it.kt_nguyen_gia || 0;
            const ktGt = it.kt_gia_tri_con_lai || 0;
            const kkSl = it.kk_so_luong || 0;
            const kkNg = it.kk_nguyen_gia || 0;
            const kkGt = it.kk_gia_tri_con_lai || 0;
            const clSl = it.cl_so_luong || 0;

            sumKtSl += ktSl; sumKtNg += ktNg; sumKtGt += ktGt;
            sumKkSl += kkSl; sumKkNg += kkNg; sumKkGt += kkGt;
            sumClSl += clSl;

            dItemCount++; dKtSl += ktSl; dKkSl += kkSl; dClSl += clSl; dKkNg += kkNg;

            const groupKeyName = stdName || it.ten_tscd;
            const mapKey = `${it.asset_domain}::${normalizeVietnameseText(groupKeyName)}`;
            const curStd = stdMap.get(mapKey) || {
                name: groupKeyName,
                domain: it.asset_domain,
                depts: new Set<string>(),
                ktSl: 0,
                kkSl: 0,
                kkNg: 0,
            };
            curStd.depts.add(sess.department_name);
            curStd.ktSl += ktSl;
            curStd.kkSl += kkSl;
            curStd.kkNg += kkNg;
            stdMap.set(mapKey, curStd);
        });

        deptStats.push({
            ma_khoa: sess.ma_khoa,
            ten_khoa: sess.department_name,
            itemCount: dItemCount,
            ktSl: dKtSl,
            kkSl: dKkSl,
            clSl: dClSl,
            kkNg: dKkNg,
        });
    });

    const totalRowAll = wsAll.getRow(rIdx);
    totalRowAll.getCell(3).value = 'TỔNG CỘNG TOÀN VIỆN';
    totalRowAll.getCell(12).value = sumKtSl;
    totalRowAll.getCell(13).value = sumKtNg;
    totalRowAll.getCell(14).value = sumKtGt;
    totalRowAll.getCell(15).value = sumKkSl;
    totalRowAll.getCell(16).value = sumKkNg;
    totalRowAll.getCell(17).value = sumKkGt;
    totalRowAll.getCell(18).value = sumClSl;
    for (let c = 1; c <= 20; c++) {
        const cell = totalRowAll.getCell(c);
        cell.font = { ...baseFont, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        cell.border = thinBorder;
        if (c >= 12 && c <= 18) {
            cell.alignment = { horizontal: 'right', vertical: 'middle' };
            cell.numFmt = '#,##0';
        }
    }

    // 2. Sheet Thống kê theo Khoa
    const wsDept = workbook.addWorksheet('Thống kê theo Khoa');
    wsDept.columns = [
        { width: 7 }, { width: 14 }, { width: 32 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 18 },
    ];
    wsDept.mergeCells('A1:H1');
    wsDept.getCell('A1').value = `THỐNG KÊ THEO KHOA / PHÒNG — NĂM ${input.inventory_year} (${domainLabel})`;
    wsDept.getCell('A1').font = { ...baseFont, bold: true, size: 13 };
    wsDept.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

    const deptHeaders = ['STT', 'Mã khoa', 'Khoa / Phòng', 'Số đầu mục', 'KT: Tổng SL', 'KK: Tổng SL', 'Chênh lệch SL', 'KK: Tổng Nguyên giá'];
    const dhRow = wsDept.getRow(3);
    dhRow.height = 24;
    deptHeaders.forEach((h, i) => {
        const cell = dhRow.getCell(i + 1);
        cell.value = h;
        cell.font = { ...baseFont, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = thinBorder;
    });

    let dr = 4;
    deptStats.forEach((d, idx) => {
        const row = wsDept.getRow(dr++);
        row.getCell(1).value = idx + 1;
        row.getCell(2).value = d.ma_khoa;
        row.getCell(3).value = d.ten_khoa;
        row.getCell(4).value = d.itemCount;
        row.getCell(5).value = d.ktSl;
        row.getCell(6).value = d.kkSl;
        row.getCell(7).value = d.clSl;
        row.getCell(8).value = d.kkNg;
        for (let c = 1; c <= 8; c++) {
            const cell = row.getCell(c);
            cell.font = baseFont;
            cell.border = thinBorder;
            if (c <= 2) cell.alignment = { horizontal: 'center', vertical: 'middle' };
            else if (c >= 4) {
                cell.alignment = { horizontal: 'right', vertical: 'middle' };
                cell.numFmt = '#,##0';
            }
        }
    });

    const deptTotalRow = wsDept.getRow(dr);
    deptTotalRow.getCell(3).value = 'TỔNG CỘNG';
    deptTotalRow.getCell(4).value = deptStats.reduce((s, d) => s + d.itemCount, 0);
    deptTotalRow.getCell(5).value = sumKtSl;
    deptTotalRow.getCell(6).value = sumKkSl;
    deptTotalRow.getCell(7).value = sumClSl;
    deptTotalRow.getCell(8).value = sumKkNg;
    for (let c = 1; c <= 8; c++) {
        const cell = deptTotalRow.getCell(c);
        cell.font = { ...baseFont, bold: true };
        cell.border = thinBorder;
        if (c >= 4) {
            cell.alignment = { horizontal: 'right', vertical: 'middle' };
            cell.numFmt = '#,##0';
        }
    }

    // 3. Sheet Gom theo Danh mục chuẩn
    const wsStd = workbook.addWorksheet('Gom theo Tên thiết bị');
    wsStd.columns = [
        { width: 7 }, { width: 38 }, { width: 18 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 18 }, { width: 40 },
    ];
    wsStd.mergeCells('A1:H1');
    wsStd.getCell('A1').value = `TỔNG HỢP THEO TÊN THIẾT BỊ CHUẨN — NĂM ${input.inventory_year} (${domainLabel})`;
    wsStd.getCell('A1').font = { ...baseFont, bold: true, size: 13 };
    wsStd.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

    const stdHeaders = ['STT', 'Tên thiết bị / Danh mục chuẩn', 'Phân loại', 'Số Khoa có', 'KT: Tổng SL', 'KK: Tổng SL', 'KK: Nguyên giá', 'Các Khoa / Phòng'];
    const shRow = wsStd.getRow(3);
    shRow.height = 24;
    stdHeaders.forEach((h, i) => {
        const cell = shRow.getCell(i + 1);
        cell.value = h;
        cell.font = { ...baseFont, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = thinBorder;
    });

    const sortedStd = Array.from(stdMap.values()).sort((a, b) => b.kkSl - a.kkSl);
    let sr = 4;
    sortedStd.forEach((st, idx) => {
        const row = wsStd.getRow(sr++);
        row.getCell(1).value = idx + 1;
        row.getCell(2).value = st.name;
        row.getCell(3).value = DOMAIN_DISPLAY_LABEL[st.domain] || st.domain;
        row.getCell(4).value = st.depts.size;
        row.getCell(5).value = st.ktSl;
        row.getCell(6).value = st.kkSl;
        row.getCell(7).value = st.kkNg;
        row.getCell(8).value = Array.from(st.depts).join(', ');
        for (let c = 1; c <= 8; c++) {
            const cell = row.getCell(c);
            cell.font = baseFont;
            cell.border = thinBorder;
            if (c === 1) cell.alignment = { horizontal: 'center', vertical: 'middle' };
            else if (c >= 4 && c <= 7) {
                cell.alignment = { horizontal: 'right', vertical: 'middle' };
                cell.numFmt = '#,##0';
            } else {
                cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
            }
        }
    });

    // 4. Tùy chọn: Tách mỗi Khoa 1 Sheet theo đúng mẫu Biên Bản
    if (input.split_by_dept) {
        const usedSheetNames = new Set(workbook.worksheets.map((w) => w.name.toLowerCase()));
        input.sessions.forEach((sess) => {
            if (sess.items.length === 0) return;
            const sName = makeUniqueSheetName(sess.department_name || sess.ma_khoa, usedSheetNames);
            appendInventorySessionSheet(workbook, sName, sess);
        });
    }

    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out);
}
