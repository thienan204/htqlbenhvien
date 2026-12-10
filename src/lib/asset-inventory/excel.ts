import ExcelJS from 'exceljs';
import {
    AssetDomain,
    ExportInventorySessionInput,
    InventoryItemDTO,
    ParsedInventoryExcelDTO,
    TeamMemberDTO,
} from './types';

function cellToText(cell: ExcelJS.Cell): string {
    if (!cell || cell.value === null || cell.value === undefined) return '';
    const val: any = cell.value;

    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
        return String(val).trim();
    }
    if (val instanceof Date) {
        return val.toLocaleDateString('vi-VN');
    }
    if (typeof val === 'object') {
        if ('richText' in val && Array.isArray(val.richText)) {
            return val.richText.map((rt: any) => rt.text || '').join('').trim();
        }
        if ('result' in val && val.result !== undefined && val.result !== null) {
            return String(val.result).trim();
        }
        if ('text' in val && val.text !== undefined) {
            return String(val.text).trim();
        }
    }
    return String(cell.text || '').trim();
}

function cellToNumber(cell: ExcelJS.Cell): number {
    if (!cell || cell.value === null || cell.value === undefined) return 0;
    const val: any = cell.value;

    if (typeof val === 'number') {
        return Number.isFinite(val) ? val : 0;
    }
    if (typeof val === 'object' && 'result' in val) {
        const res = Number(val.result);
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

export async function parseInventoryExcelBuffer(
    buffer: Buffer | ArrayBuffer
): Promise<ParsedInventoryExcelDTO> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);

    const worksheet =
        workbook.getWorksheet('Biên Bản') ||
        workbook.worksheets.find((ws) => normalizeVietnameseText(ws.name).includes('bien ban')) ||
        workbook.worksheets[0];

    if (!worksheet) {
        throw new Error('Không tìm thấy sheet dữ liệu trong file Excel.');
    }

    const warnings: string[] = [];
    let unit_name = 'Bệnh viện đa khoa tỉnh Lạng Sơn';
    let department_label = '';
    let inventory_time = '';
    let inventory_year = new Date().getFullYear();
    let team_name = '';
    const members: TeamMemberDTO[] = [];

    let headerRowNumber = -1;
    let committeeStartRow = -1;

    const maxRow = worksheet.rowCount || 200;

    for (let r = 1; r <= Math.min(maxRow, 50); r++) {
        const row = worksheet.getRow(r);
        const c1 = cellToText(row.getCell(1));
        const c2 = cellToText(row.getCell(2));
        const c1Norm = normalizeVietnameseText(c1);
        const c2Norm = normalizeVietnameseText(c2);

        if (c1Norm.startsWith('don vi')) {
            const extracted = c1.replace(/^Đơn\s*vị\s*:?\s*/i, '').trim();
            if (extracted) unit_name = extracted;
        }

        if (c1Norm.startsWith('bo phan') || c1Norm.startsWith('khoa') || c1Norm.startsWith('phong')) {
            const deptFromA = c1.replace(/^(Bộ\s*phận|Khoa\/?Phòng)\s*:?\s*/i, '').trim();
            const deptFromB = c2.replace(/^(Bộ\s*phận|Khoa\/?Phòng)\s*:?\s*/i, '').trim();

            if (deptFromA && deptFromB && normalizeVietnameseText(deptFromA) !== normalizeVietnameseText(deptFromB)) {
                // Trong file mẫu, ô B2 ghi đè lên ô A2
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

        if (c1Norm === 'stt' && (c2Norm.includes('ten tscd') || c2Norm.includes('ten tai san') || c2Norm.includes('ten thiet bi'))) {
            headerRowNumber = r;
            break;
        }
    }

    if (headerRowNumber === -1) {
        throw new Error('Không tìm thấy bảng dữ liệu kiểm kê (thiếu dòng tiêu đề cột "STT" và "Tên TSCĐ").');
    }

    // Đọc danh sách thành viên đoàn kiểm kê
    if (committeeStartRow > 0) {
        for (let r = committeeStartRow; r < headerRowNumber; r++) {
            const row = worksheet.getRow(r);
            const c1Norm = normalizeVietnameseText(cellToText(row.getCell(1)));
            if (c1Norm.includes('da kiem ke')) break;
            const parsedMember = parseMemberRow(row);
            if (parsedMember) {
                members.push({ ...parsedMember, member_order: members.length });
            }
        }
    }

    // Tìm dòng bắt đầu dữ liệu (bỏ qua dòng sub-header và dòng ký hiệu A, B, C... 1, 2, 3...)
    let dataStartRow = headerRowNumber + 1;
    for (let r = headerRowNumber + 1; r <= Math.min(headerRowNumber + 4, maxRow); r++) {
        const row = worksheet.getRow(r);
        const c1 = cellToText(row.getCell(1));
        const c2 = cellToText(row.getCell(2));
        const c3 = cellToText(row.getCell(3));
        const c7 = cellToText(row.getCell(7));
        const c1Norm = normalizeVietnameseText(c1);
        const c2Norm = normalizeVietnameseText(c2);

        if (c1 === 'A' && c2 === 'B') {
            dataStartRow = r + 1;
            break;
        }
        if (
            c3 === 'Model' ||
            c7 === 'Số lượng' ||
            c1Norm === 'stt' ||
            c2Norm.includes('ten tscd')
        ) {
            dataStartRow = r + 1;
        }
    }

    const items: InventoryItemDTO[] = [];
    let currentGroupName = 'CHƯA PHÂN NHÓM';

    for (let r = dataStartRow; r <= maxRow; r++) {
        const row = worksheet.getRow(r);
        const stt = cellToText(row.getCell(1));
        const ten_tscd = cellToText(row.getCell(2));
        const model = cellToText(row.getCell(3));
        const serial_number = cellToText(row.getCell(4));
        const hang_nam_sx = cellToText(row.getCell(5));
        const noi_su_dung = cellToText(row.getCell(6));

        const kt_so_luong = cellToNumber(row.getCell(7));
        const kt_nguyen_gia = cellToNumber(row.getCell(8));
        const kt_gia_tri_con_lai = cellToNumber(row.getCell(9));

        const kk_so_luong = cellToNumber(row.getCell(10));
        const kk_nguyen_gia = cellToNumber(row.getCell(11));
        const kk_gia_tri_con_lai = cellToNumber(row.getCell(12));

        let cl_so_luong = cellToNumber(row.getCell(13));
        let cl_nguyen_gia = cellToNumber(row.getCell(14));
        let cl_gia_tri_con_lai = cellToNumber(row.getCell(15));

        const ghi_chu = cellToText(row.getCell(16));
        const co_qd_giao_quan_ly = cellToText(row.getCell(17));

        const tenNorm = normalizeVietnameseText(ten_tscd);
        const sttNorm = normalizeVietnameseText(stt);

        // Dừng khi gặp dòng Tổng/Cộng hoặc chữ ký cuối trang
        if (
            tenNorm === 'cong' ||
            tenNorm === 'tong cong' ||
            sttNorm === 'cong' ||
            sttNorm === 'tong cong' ||
            sttNorm.includes('doan kiem ke') ||
            normalizeVietnameseText(cellToText(row.getCell(11))).includes('lang son')
        ) {
            break;
        }

        // Bỏ qua dòng hoàn toàn trống
        if (!stt && !ten_tscd && !model && !serial_number && kk_so_luong === 0 && kt_so_luong === 0) {
            continue;
        }

        // Nhận diện dòng tiêu đề nhóm (VD: "CÔNG CỤ, DỤNG CỤ", "THIẾT BỊ VĂN PHÒNG")
        const hasAnyNumbers =
            kt_so_luong !== 0 ||
            kt_nguyen_gia !== 0 ||
            kt_gia_tri_con_lai !== 0 ||
            kk_so_luong !== 0 ||
            kk_nguyen_gia !== 0 ||
            kk_gia_tri_con_lai !== 0;

        if (ten_tscd && !stt && !model && !serial_number && !noi_su_dung && !hasAnyNumbers && !ghi_chu) {
            currentGroupName = ten_tscd;
            continue;
        }

        if (!ten_tscd) continue;

        if (cl_so_luong === 0 && kk_so_luong !== kt_so_luong) {
            cl_so_luong = kk_so_luong - kt_so_luong;
        }
        if (cl_nguyen_gia === 0 && kk_nguyen_gia !== kt_nguyen_gia) {
            cl_nguyen_gia = kk_nguyen_gia - kt_nguyen_gia;
        }
        if (cl_gia_tri_con_lai === 0 && kk_gia_tri_con_lai !== kt_gia_tri_con_lai) {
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
    };
}

export async function exportInventoryExcelBuffer(input: ExportInventorySessionInput): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet('Biên Bản');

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

    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out);
}
