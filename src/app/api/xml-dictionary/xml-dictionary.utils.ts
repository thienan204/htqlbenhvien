import * as XLSX from 'xlsx';

export interface XmlDictionaryItem {
  stt: number;
  chiTieu: string;
  kieuDuLieu: string;
  kichThuocToiDa: string;
  dienGiai130: string;
  /** Giữ lại trường cũ để tương thích ngược với dữ liệu/màn hình cũ (lưu nội dung QĐ 3176 khi có) */
  dinhChinh4750: string;
  dienGiai4750?: string;
  dienGiai3176?: string;
  suaDoi3556?: string;
  dieuChinh: string;
}

export type XmlDictionaryMap = Record<string, XmlDictionaryItem[]>;

export const XML_TABLE_ORDER: readonly string[] = [
  'Check-in',
  'XML1',
  'XML2',
  'XML3',
  'XML4',
  'XML5',
  'XML6',
  'XML7',
  'XML8',
  'XML9',
  'XML10',
  'XML11',
  'XML12',
  'XML13',
  'XML14',
  'XML15',
];

export const XML_TABLE_LABELS: Record<string, string> = {
  'Check-in': 'Check-in (Trạng thái KCB)',
  XML1: 'XML1 (Tổng hợp KCB)',
  XML2: 'XML2 (Thuốc)',
  XML3: 'XML3 (DVKT, VTYT)',
  XML4: 'XML4 (Dịch vụ CLS)',
  XML5: 'XML5 (Diễn biến lâm sàng)',
  XML6: 'XML6 (HIV/AIDS)',
  XML7: 'XML7 (Giấy ra viện)',
  XML8: 'XML8 (Tóm tắt HSBA)',
  XML9: 'XML9 (Giấy chứng sinh)',
  XML10: 'XML10 (Nghỉ dưỡng thai)',
  XML11: 'XML11 (Nghỉ hưởng BHXH)',
  XML12: 'XML12 (Giám định y khoa)',
  XML13: 'XML13 (Phiếu chuyển CSKCB)',
  XML14: 'XML14 (Giấy hẹn khám lại)',
  XML15: 'XML15 (Quản lý điều trị Lao)',
};

export function createEmptyDictionary(): XmlDictionaryMap {
  const map: XmlDictionaryMap = {};
  for (const key of XML_TABLE_ORDER) {
    map[key] = [];
  }
  return map;
}

export function normalizeDictionaryOrder(input: XmlDictionaryMap): XmlDictionaryMap {
  const ordered: XmlDictionaryMap = {};
  for (const key of XML_TABLE_ORDER) {
    ordered[key] = Array.isArray(input[key]) ? input[key] : [];
  }
  for (const key of Object.keys(input)) {
    if (!(key in ordered) && Array.isArray(input[key])) {
      ordered[key] = input[key];
    }
  }
  return ordered;
}

export function mapSheetNameToXmlKey(sheetName: string): string | null {
  const normalized = sheetName.trim().toLowerCase();
  if (normalized.includes('check-in') || normalized.includes('checkin')) {
    return 'Check-in';
  }
  const xmlDirect = normalized.match(/^xml\s*(\d{1,2})$/i);
  if (xmlDirect) {
    return `XML${Number(xmlDirect[1])}`;
  }
  const bangMatch = normalized.match(/^bang\s*(\d{1,2})(?:\b|_)/i);
  if (bangMatch) {
    return `XML${Number(bangMatch[1])}`;
  }
  return null;
}

function cleanCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\r\n/g, '\n').trim();
}

export function deriveChangeTag(params: {
  explicitTag?: string;
  suaDoi3556?: string;
  dienGiai3176?: string;
  dienGiai4750?: string;
}): string {
  const explicit = (params.explicitTag || '').trim();
  if (explicit) return explicit;

  const s3556 = (params.suaDoi3556 || '').trim();
  if (s3556) {
    const lower = s3556.toLowerCase();
    if (lower.includes('để giá trị null')) return 'Để giá trị null (3556)';
    if (lower.startsWith('bổ sung mới')) return 'Mới (QĐ 3556)';
    if (lower.includes('tăng kích thước')) return 'Tăng kích thước (3556)';
    return 'Sửa đổi (QĐ 3556)';
  }

  const s3176 = (params.dienGiai3176 || '').trim();
  if (s3176) {
    const lower = s3176.toLowerCase();
    if (lower.startsWith('bổ sung mới')) return 'Mới (QĐ 3176)';
    return 'Sửa đổi (QĐ 3176)';
  }

  const s4750 = (params.dienGiai4750 || '').trim();
  if (s4750) {
    return 'QĐ 4750';
  }

  return '';
}

interface ColumnIndices {
  stt: number;
  chiTieu: number;
  kieuDuLieu: number;
  kichThuocToiDa: number;
  dienGiai130: number;
  dienGiai4750: number;
  dienGiai3176: number;
  suaDoi3556: number;
  dieuChinh: number;
}

function detectHeaderRowAndColumns(rows: unknown[][]): {
  headerRowIndex: number;
  cols: ColumnIndices;
} | null {
  const maxScan = Math.min(rows.length, 10);
  for (let r = 0; r < maxScan; r++) {
    const row = rows[r] || [];
    const headers = row.map((cell) => cleanCellText(cell).replace(/\s+/g, ' ').toLowerCase());
    const chiTieuIdx = headers.findIndex((h) => h === 'chỉ tiêu' || h === 'chi tieu');
    if (chiTieuIdx === -1) continue;

    const sttIdx = headers.findIndex((h) => h === 'stt');
    const kieuIdx = headers.findIndex((h) => h.includes('kiểu dữ liệu') || h.includes('kieu du lieu'));
    const ktIdx = headers.findIndex((h) => h.includes('kích thước') || h.includes('kich thuoc'));

    const idx130 = headers.findIndex((h) => h.includes('130'));
    const idx4750 = headers.findIndex((h) => h.includes('4750') && !h.includes('130/4750'));
    const idx3176 = headers.findIndex((h) => h.includes('3176'));
    const idxSuaDoi3556 = headers.findIndex(
      (h) =>
        (h === 'sửa đổi, bổ sung' || h.includes('3556')) &&
        !h.includes('4750') &&
        !h.includes('3176')
    );
    const idxDieuChinh = headers.findIndex((h) => h === 'điều chỉnh' || h.includes('ghi chú'));

    return {
      headerRowIndex: r,
      cols: {
        stt: sttIdx >= 0 ? sttIdx : 0,
        chiTieu: chiTieuIdx,
        kieuDuLieu: kieuIdx >= 0 ? kieuIdx : 2,
        kichThuocToiDa: ktIdx >= 0 ? ktIdx : 3,
        dienGiai130: idx130,
        dienGiai4750: idx4750,
        dienGiai3176: idx3176,
        suaDoi3556: idxSuaDoi3556,
        dieuChinh: idxDieuChinh,
      },
    };
  }
  return null;
}

export function parseStandardSheetRows(rows: unknown[][]): XmlDictionaryItem[] {
  const detected = detectHeaderRowAndColumns(rows);
  if (!detected) return [];

  const { headerRowIndex, cols } = detected;
  const items: XmlDictionaryItem[] = [];
  const seenFields = new Set<string>();

  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const rawStt = cleanCellText(row[cols.stt]);
    const chiTieu = cleanCellText(row[cols.chiTieu]);

    if (!chiTieu) continue;
    // Bỏ qua các dòng Ghi chú cuối bảng (ví dụ: "Ghi chú: ...", "- Ký hiệu ...")
    if (!/^[A-Z0-9_]+$/.test(chiTieu)) continue;
    const sttNum = Number(rawStt);
    if (!rawStt || Number.isNaN(sttNum) || sttNum <= 0) continue;

    // Tránh trùng key React nếu sheet có dòng trùng
    if (seenFields.has(chiTieu)) continue;
    seenFields.add(chiTieu);

    const kieuDuLieu = cleanCellText(row[cols.kieuDuLieu]) || 'Chuỗi';
    const kichThuocToiDa = cleanCellText(row[cols.kichThuocToiDa]);

    const text130 = cols.dienGiai130 >= 0 ? cleanCellText(row[cols.dienGiai130]) : '';
    const text4750 = cols.dienGiai4750 >= 0 ? cleanCellText(row[cols.dienGiai4750]) : '';
    const text3176 = cols.dienGiai3176 >= 0 ? cleanCellText(row[cols.dienGiai3176]) : '';
    const text3556 = cols.suaDoi3556 >= 0 ? cleanCellText(row[cols.suaDoi3556]) : '';
    const textDieuChinh = cols.dieuChinh >= 0 ? cleanCellText(row[cols.dieuChinh]) : '';

    // Với Bảng 13, 14, 15 (chỉ bắt đầu từ QĐ 4750 nên không có cột 130):
    // Nếu cột 130 không tồn tại và cột 4750 là diễn giải gốc, lưu vào dienGiai4750
    const dienGiai130 = text130;
    const dienGiai4750 = text4750;
    const dienGiai3176 = text3176;
    const suaDoi3556 = text3556;

    const dieuChinh = deriveChangeTag({
      explicitTag: textDieuChinh,
      suaDoi3556,
      dienGiai3176,
      dienGiai4750: cols.dienGiai130 >= 0 ? dienGiai4750 : '',
    });

    items.push({
      stt: sttNum,
      chiTieu,
      kieuDuLieu,
      kichThuocToiDa,
      dienGiai130,
      dinhChinh4750: dienGiai3176 || dienGiai4750,
      dienGiai4750,
      dienGiai3176,
      suaDoi3556,
      dieuChinh,
    });
  }

  items.sort((a, b) => a.stt - b.stt);
  return items;
}

export interface ParsedWorkbookResult {
  data: Partial<XmlDictionaryMap>;
  matchedSheets: Array<{ sheetName: string; xmlKey: string; count: number }>;
  isMultiSheetStandard: boolean;
  totalItems: number;
}

export function parseStandardWorkbook(
  workbook: XLSX.WorkBook,
  fallbackXmlKey?: string
): ParsedWorkbookResult {
  const data: Partial<XmlDictionaryMap> = {};
  const matchedSheets: Array<{ sheetName: string; xmlKey: string; count: number }> = [];

  for (const sheetName of workbook.SheetNames) {
    const mappedKey = mapSheetNameToXmlKey(sheetName);
    if (!mappedKey) continue;

    const ws = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    const items = parseStandardSheetRows(rows);
    if (items.length > 0) {
      data[mappedKey] = items;
      matchedSheets.push({ sheetName, xmlKey: mappedKey, count: items.length });
    }
  }

  if (matchedSheets.length > 0) {
    const totalItems = matchedSheets.reduce((sum, s) => sum + s.count, 0);
    return {
      data,
      matchedSheets,
      isMultiSheetStandard: matchedSheets.length > 1,
      totalItems,
    };
  }

  // Fallback: file mẫu đơn lẻ (1 sheet, tên sheet bất kỳ)
  if (fallbackXmlKey && workbook.SheetNames.length > 0) {
    const firstSheetName = workbook.SheetNames[0];
    const ws = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    const items = parseStandardSheetRows(rows);
    if (items.length > 0) {
      data[fallbackXmlKey] = items;
      matchedSheets.push({ sheetName: firstSheetName, xmlKey: fallbackXmlKey, count: items.length });
      return {
        data,
        matchedSheets,
        isMultiSheetStandard: false,
        totalItems: items.length,
      };
    }
  }

  return {
    data: {},
    matchedSheets: [],
    isMultiSheetStandard: false,
    totalItems: 0,
  };
}

export function buildTemplateWorkbook(xmlType: string, items: XmlDictionaryItem[]): XLSX.WorkBook {
  const rows =
    items.length > 0
      ? items.map((item) => ({
          STT: item.stt,
          'Chỉ tiêu': item.chiTieu,
          'Kiểu dữ liệu': item.kieuDuLieu,
          'Kích thước tối đa': item.kichThuocToiDa || '',
          'Diễn giải theo QĐ 130/QĐ-BYT': item.dienGiai130 || '',
          'Đính chính / Diễn giải theo QĐ 4750/QĐ-BYT': item.dienGiai4750 ?? '',
          'Nội dung diễn giải theo QĐ 3176/QĐ-BYT': item.dienGiai3176 ?? item.dinhChinh4750 ?? '',
          'Sửa đổi, bổ sung (QĐ 3556/QĐ-BYT)': item.suaDoi3556 ?? '',
          'Điều chỉnh': item.dieuChinh || '',
        }))
      : [
          {
            STT: 1,
            'Chỉ tiêu': 'MA_LK',
            'Kiểu dữ liệu': 'Chuỗi',
            'Kích thước tối đa': '100',
            'Diễn giải theo QĐ 130/QĐ-BYT': 'Mã liên kết',
            'Đính chính / Diễn giải theo QĐ 4750/QĐ-BYT': '',
            'Nội dung diễn giải theo QĐ 3176/QĐ-BYT': '',
            'Sửa đổi, bổ sung (QĐ 3556/QĐ-BYT)': '',
            'Điều chỉnh': '',
          },
        ];

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, xmlType);
  return workbook;
}

export interface ParsedJsonDictionaryResult {
  data: XmlDictionaryMap;
  tableCount: number;
  totalItems: number;
}

export function parseAndValidateDictionaryJson(
  rawText: string
): ParsedJsonDictionaryResult | null {
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }

    const sanitized: XmlDictionaryMap = createEmptyDictionary();
    let tableCount = 0;
    let totalItems = 0;

    for (const [key, rawList] of Object.entries(parsed)) {
      if (!Array.isArray(rawList)) return null;

      const items: XmlDictionaryItem[] = [];
      const seenFields = new Set<string>();

      for (let i = 0; i < rawList.length; i++) {
        const entry = rawList[i];
        if (typeof entry !== 'object' || entry === null) return null;

        const record = entry as Partial<XmlDictionaryItem>;
        const chiTieu = typeof record.chiTieu === 'string' ? record.chiTieu.trim() : '';
        if (!chiTieu) continue;
        if (seenFields.has(chiTieu)) continue;
        seenFields.add(chiTieu);

        const sttNum = Number(record.stt);
        const dienGiai4750 = cleanCellText(record.dienGiai4750);
        const dienGiai3176 = cleanCellText(record.dienGiai3176);
        const dinhChinh4750 = cleanCellText(record.dinhChinh4750) || dienGiai3176 || dienGiai4750;
        const suaDoi3556 = cleanCellText(record.suaDoi3556);

        items.push({
          stt: Number.isFinite(sttNum) && sttNum > 0 ? sttNum : i + 1,
          chiTieu,
          kieuDuLieu: cleanCellText(record.kieuDuLieu) || 'Chuỗi',
          kichThuocToiDa: cleanCellText(record.kichThuocToiDa),
          dienGiai130: cleanCellText(record.dienGiai130),
          dinhChinh4750,
          dienGiai4750,
          dienGiai3176,
          suaDoi3556,
          dieuChinh: deriveChangeTag({
            explicitTag: cleanCellText(record.dieuChinh),
            suaDoi3556,
            dienGiai3176,
            dienGiai4750,
          }),
        });
      }

      items.sort((a, b) => a.stt - b.stt);
      sanitized[key] = items;
      if (items.length > 0) {
        tableCount++;
        totalItems += items.length;
      }
    }

    return {
      data: normalizeDictionaryOrder(sanitized),
      tableCount,
      totalItems,
    };
  } catch {
    return null;
  }
}

