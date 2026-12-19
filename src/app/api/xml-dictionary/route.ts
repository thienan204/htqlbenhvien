import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import * as XLSX from 'xlsx';
import {
  XmlDictionaryItem,
  XmlDictionaryMap,
  createEmptyDictionary,
  normalizeDictionaryOrder,
  parseStandardWorkbook,
} from './xml-dictionary.utils';

const DATA_FILE = path.join(process.cwd(), 'data', 'xml-dictionary.json');
const STANDARD_EXCEL_FILE = path.join(
  process.cwd(),
  'mau',
  'quyetdinh3176',
  '261116_Chuan du lieu dau ra (sua 3176)_Final.xlsx'
);

interface SyncActionBody {
  action: 'sync-standard';
}

function isSyncActionBody(body: unknown): body is SyncActionBody {
  return (
    typeof body === 'object' &&
    body !== null &&
    'action' in body &&
    (body as { action?: unknown }).action === 'sync-standard'
  );
}

function isValidDictionaryMap(body: unknown): body is XmlDictionaryMap {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return false;
  }
  for (const value of Object.values(body)) {
    if (!Array.isArray(value)) return false;
    for (const item of value) {
      if (typeof item !== 'object' || item === null) return false;
      const candidate = item as Partial<XmlDictionaryItem>;
      if (typeof candidate.chiTieu !== 'string' || !candidate.chiTieu.trim()) {
        return false;
      }
    }
  }
  return true;
}

async function readData(): Promise<XmlDictionaryMap> {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (isValidDictionaryMap(parsed)) {
      return normalizeDictionaryOrder(parsed);
    }
    return createEmptyDictionary();
  } catch (error: unknown) {
    const errCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (errCode === 'ENOENT') {
      return createEmptyDictionary();
    }
    throw error;
  }
}

async function writeData(data: XmlDictionaryMap): Promise<void> {
  const dataDir = path.dirname(DATA_FILE);
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Đã xảy ra lỗi không xác định.';
}

export async function GET() {
  try {
    const data = await readData();
    return NextResponse.json(data);
  } catch (error: unknown) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body: unknown = await req.json();

    if (isSyncActionBody(body)) {
      const fileBuffer = await fs.readFile(STANDARD_EXCEL_FILE);
      const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
      const parsed = parseStandardWorkbook(workbook);

      if (parsed.totalItems === 0) {
        return NextResponse.json(
          { error: 'Không đọc được dữ liệu chỉ tiêu từ file chuẩn QĐ 3556/3176.' },
          { status: 400 }
        );
      }

      const merged: XmlDictionaryMap = createEmptyDictionary();
      for (const [key, items] of Object.entries(parsed.data)) {
        if (items) {
          merged[key] = items;
        }
      }

      const normalized = normalizeDictionaryOrder(merged);
      await writeData(normalized);

      return NextResponse.json({
        success: true,
        message: `Đã đồng bộ ${parsed.totalItems} chỉ tiêu từ ${parsed.matchedSheets.length} bảng chuẩn.`,
        data: normalized,
        matchedSheets: parsed.matchedSheets,
        totalItems: parsed.totalItems,
      });
    }

    if (!isValidDictionaryMap(body)) {
      return NextResponse.json(
        { error: 'Dữ liệu gửi lên không đúng định dạng từ điển XML.' },
        { status: 400 }
      );
    }

    const normalized = normalizeDictionaryOrder(body);
    await writeData(normalized);

    return NextResponse.json({ success: true, message: 'Đã lưu thành công.' });
  } catch (error: unknown) {
    return NextResponse.json({ error: getErrorMessage(error) }, { status: 500 });
  }
}
