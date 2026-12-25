import { NextResponse } from 'next/server';
import { extname, join } from 'path';
import mammoth from 'mammoth';
import * as cheerio from 'cheerio';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import WordExtractor from 'word-extractor';
import prisma from '@/lib/prisma';
import { getProcurementUserContext } from '@/lib/annual-procurement/auth-helper';
import {
    matchDepartmentFromText,
    parseRawTextToProcurementResult,
    stripVietnameseAccents,
} from '@/lib/annual-procurement/normalize';
import { getOcrSettingsInternal } from '@/lib/annual-procurement/ocr-settings';
import type {
    DepartmentOptionDTO,
    ParsedPaperResultDTO,
    ProcurementItemDTO,
} from '@/lib/annual-procurement/types';

export const dynamic = 'force-dynamic';

const VISION_PROMPT = `Bạn là trợ lý số hóa biểu mẫu hành chính bệnh viện Việt Nam.
Hãy đọc ảnh chụp bảng "DỰ TRÙ THIẾT BỊ TIN HỌC / VẬT TƯ" và trả về DUY NHẤT một JSON object hợp lệ (không markdown, không giải thích) theo cấu trúc sau:
{
  "ten_khoa": "Tên khoa phòng trên tiêu đề (vd: KHOA Y HỌC CỔ TRUYỀN)",
  "year": 2027,
  "reportDate": "YYYY-MM-DD hoặc null",
  "preparerName": "Họ tên NGƯỜI LẬP BIỂU hoặc null",
  "deptHeadName": "Họ tên PHỤ TRÁCH KHOA hoặc null",
  "items": [
    {
      "itemName": "Tên hàng",
      "unit": "Đơn vị tính (vd: Cái, Hộp)",
      "requestedQty": 1,
      "purpose": "Mục đích sử dụng",
      "reason": "Lý do dự trù",
      "note": "Ghi chú"
    }
  ]
}`;

function parseJsonFromAiText(raw: string): Record<string, unknown> | null {
    const trimmed = (raw || '').trim();
    const cleaned = trimmed
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
    try {
        return JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start >= 0 && end > start) {
            try {
                return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
            } catch {
                return null;
            }
        }
        return null;
    }
}

function normalizeAiParsedPayload(
    jsonObj: Record<string, unknown>,
    departments: DepartmentOptionDTO[],
    defaultYear: number,
    engineUsed: string
): ParsedPaperResultDTO {
    const tenKhoaRaw = typeof jsonObj.ten_khoa === 'string' ? jsonObj.ten_khoa.trim() : null;
    const matchedDept = tenKhoaRaw ? matchDepartmentFromText(tenKhoaRaw, departments) : null;
    const rawItems = Array.isArray(jsonObj.items) ? jsonObj.items : [];
    const items: ProcurementItemDTO[] = rawItems
        .map((entry, idx) => {
            const obj = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
            const itemName = String(obj.itemName || '').trim();
            if (!itemName) return null;
            return {
                rowOrder: idx,
                itemName,
                unit: String(obj.unit || 'Cái').trim() || 'Cái',
                requestedQty: Math.max(1, Math.round(Number(obj.requestedQty) || 1)),
                purpose: obj.purpose ? String(obj.purpose).trim() : '',
                reason: obj.reason ? String(obj.reason).trim() : '',
                note: obj.note ? String(obj.note).trim() : '',
            } as ProcurementItemDTO;
        })
        .filter((x): x is ProcurementItemDTO => x !== null);

    const warnings: string[] = [];
    if (!matchedDept) {
        warnings.push('AI chưa khớp chắc chắn tên Khoa trong danh mục bệnh viện, vui lòng kiểm tra lại ô Khoa/Phòng.');
    }
    if (items.length === 0) {
        warnings.push('Không trích xuất được dòng hàng nào từ ảnh.');
    }

    return {
        ten_khoa_detected: matchedDept?.ten_khoa || tenKhoaRaw,
        matched_ma_khoa: matchedDept?.ma_khoa || null,
        year_detected: Number(jsonObj.year) || defaultYear,
        reportDate_detected: typeof jsonObj.reportDate === 'string' ? jsonObj.reportDate : null,
        preparerName_detected: typeof jsonObj.preparerName === 'string' ? jsonObj.preparerName : null,
        deptHeadName_detected: typeof jsonObj.deptHeadName === 'string' ? jsonObj.deptHeadName : null,
        rawText: JSON.stringify(jsonObj, null, 2),
        engineUsed,
        items,
        warnings,
    };
}

async function callVisionProvider(
    imageBase64: string,
    mimeType: string,
    departments: DepartmentOptionDTO[],
    defaultYear: number
): Promise<ParsedPaperResultDTO> {
    const settings = await getOcrSettingsInternal();

    if (settings.provider === 'GEMINI') {
        if (!settings.apiKey) {
            throw new Error('Chưa cấu hình Gemini API Key trong phần Cài đặt OCR/Vision');
        }
        const model = settings.modelName || 'gemini-2.0-flash';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.apiKey)}`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [
                    {
                        parts: [
                            { text: VISION_PROMPT },
                            {
                                inline_data: {
                                    mime_type: mimeType,
                                    data: imageBase64,
                                },
                            },
                        ],
                    },
                ],
                generationConfig: { temperature: 0.1 },
            }),
        });
        if (!res.ok) {
            const errText = await res.text();
            throw new Error(`Gemini Vision lỗi (${res.status}): ${errText.slice(0, 200)}`);
        }
        const data = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const parsed = parseJsonFromAiText(text);
        if (!parsed) {
            throw new Error('Gemini trả về dữ liệu không đúng định dạng JSON');
        }
        return normalizeAiParsedPayload(parsed, departments, defaultYear, `Gemini (${model})`);
    }

    // INTERNAL_OLLAMA_VISION hoặc OPENAI_COMPATIBLE
    const endpoint = settings.endpointUrl;
    if (!endpoint) {
        throw new Error('Chưa cấu hình Endpoint URL cho AI Vision');
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (settings.apiKey) {
        headers.Authorization = `Bearer ${settings.apiKey}`;
    }

    const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            model: settings.modelName || 'qwen2.5vl:7b',
            temperature: 0.1,
            messages: [
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: VISION_PROMPT },
                        {
                            type: 'image_url',
                            image_url: { url: `data:${mimeType};base64,${imageBase64}` },
                        },
                    ],
                },
            ],
        }),
    });

    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`AI Vision Endpoint lỗi (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content || '';
    const parsed = parseJsonFromAiText(content);
    if (!parsed) {
        throw new Error('AI Vision trả về kết quả không phải JSON hợp lệ');
    }
    return normalizeAiParsedPayload(
        parsed,
        departments,
        defaultYear,
        `${settings.provider} (${settings.modelName})`
    );
}

export async function POST(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const departments = await prisma.department.findMany({
            orderBy: { ten_khoa: 'asc' },
            select: { ma_khoa: true, ten_khoa: true, ten_khoa_bv: true, type: true },
        });
        const defaultYear = new Date().getFullYear() + 1;

        const contentType = req.headers.get('content-type') || '';

        // 1. Nhận rawText từ Browser Tesseract OCR hoặc dán trực tiếp
        if (contentType.includes('application/json')) {
            const body = (await req.json()) as {
                rawText?: string;
                year?: number;
                engineUsed?: string;
            };
            const rawText = body.rawText || '';
            const parsed = parseRawTextToProcurementResult(rawText, departments, body.year || defaultYear);
            const result: ParsedPaperResultDTO = {
                ...parsed,
                rawText,
                engineUsed: body.engineUsed || 'OCR Cục bộ (Tesseract.js)',
            };
            return NextResponse.json(result);
        }

        // 2. Nhận file upload (.docx, .xlsx, .pdf, hoặc ảnh)
        const formData = await req.formData();
        const file = formData.get('file') as File | null;
        const yearParam = Number(formData.get('year')) || defaultYear;
        const modeOverride = String(formData.get('mode') || 'AUTO');

        if (!file) {
            return NextResponse.json({ error: 'Thiếu tệp cần bóc tách' }, { status: 400 });
        }

        const ext = extname(file.name || '').toLowerCase();
        const buffer = Buffer.from(await file.arrayBuffer());

function extractItemsFromHtmlTables(html: string): ProcurementItemDTO[] {
    const $ = cheerio.load(html);
    const items: ProcurementItemDTO[] = [];

    $('table').each((_, tbl) => {
        const rows = $(tbl).find('tr');
        let isDataTable = false;
        rows.each((rIdx, tr) => {
            const cells = $(tr)
                .find('th, td')
                .map((__, td) => $(td).text().replace(/\s+/g, ' ').trim())
                .get();
            const rowJoined = stripVietnameseAccents(cells.join(' '));
            if (rowJoined.includes('ten hang') && (rowJoined.includes('don vi') || rowJoined.includes('so luong'))) {
                isDataTable = true;
                return;
            }
            if (!isDataTable && rIdx === 0 && cells.length >= 4 && /^\d+$/.test(cells[0])) {
                isDataTable = true;
            }
            if (isDataTable && cells.length >= 3) {
                const hasLeadingStt = /^\d{1,3}[.)]?$/.test(cells[0]);
                const offset = hasLeadingStt ? 1 : 0;
                const itemName = cells[offset] || '';
                if (!itemName) return;
                const unit = cells[offset + 1] || 'Cái';
                const qty = Math.max(1, Number(String(cells[offset + 2] || '1').replace(/[^\d]/g, '')) || 1);
                items.push({
                    rowOrder: items.length,
                    itemName,
                    unit,
                    requestedQty: qty,
                    purpose: cells[offset + 3] || '',
                    reason: cells[offset + 4] || '',
                    note: cells[offset + 5] || '',
                });
            }
        });
    });

    return items;
}

function extractItemsFromSheetRows(rows: string[][]): { items: ProcurementItemDTO[]; rawText: string } {
    const linesText: string[] = [];
    const items: ProcurementItemDTO[] = [];
    let headerFound = false;

    for (const values of rows) {
        if (values.every((v) => !v)) continue;
        linesText.push(values.join('\t'));

        const joined = stripVietnameseAccents(values.join(' '));
        if (joined.includes('ten hang') && (joined.includes('don vi') || joined.includes('so luong'))) {
            headerFound = true;
            continue;
        }
        if (headerFound && values.length >= 3) {
            const hasStt = /^\d{1,3}[.)]?$/.test(values[0]);
            const offset = hasStt ? 1 : 0;
            const itemName = values[offset] || '';
            if (!itemName) continue;
            items.push({
                rowOrder: items.length,
                itemName,
                unit: values[offset + 1] || 'Cái',
                requestedQty: Math.max(1, Number(String(values[offset + 2] || '1').replace(/[^\d]/g, '')) || 1),
                purpose: values[offset + 3] || '',
                reason: values[offset + 4] || '',
                note: values[offset + 5] || '',
            });
        }
    }

    return { items, rawText: linesText.join('\n') };
}

        // 2A. File Word .docx hoặc .doc (nội bộ 100%)
        if (ext === '.docx' || ext === '.doc') {
            // Nếu là .doc dạng HTML/XML (xuất từ web hoặc Word Save as Web Page)
            const headSample = buffer.subarray(0, 600).toString('utf8');
            const isHtmlDoc =
                ext === '.doc' &&
                (/<html|<!doctype|<table|xmlns:w=/i.test(headSample) || headSample.trimStart().startsWith('<'));
            const isZipDocx = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b; // "PK"

            if (isHtmlDoc) {
                const htmlStr = buffer.toString('utf8');
                const items = extractItemsFromHtmlTables(htmlStr);
                const $ = cheerio.load(htmlStr);
                const plainText = $('body').text().replace(/[ \t]+/g, ' ').trim();
                const textParsed = parseRawTextToProcurementResult(plainText, departments, yearParam);
                const finalItems = items.length > 0 ? items : textParsed.items;
                return NextResponse.json({
                    ...textParsed,
                    rawText: plainText,
                    engineUsed: 'Đọc trực tiếp Word HTML (.doc) nội bộ',
                    items: finalItems,
                    warnings: finalItems.length === 0 ? ['Không tìm thấy bảng 7 cột trong file .doc.'] : textParsed.warnings,
                } satisfies ParsedPaperResultDTO);
            }

            if (ext === '.docx' || isZipDocx) {
                const [htmlRes, textRes] = await Promise.all([
                    mammoth.convertToHtml({ buffer }),
                    mammoth.extractRawText({ buffer }),
                ]);
                const items = extractItemsFromHtmlTables(htmlRes.value);
                const textParsed = parseRawTextToProcurementResult(textRes.value, departments, yearParam);
                const finalItems = items.length > 0 ? items : textParsed.items;
                return NextResponse.json({
                    ...textParsed,
                    rawText: textRes.value,
                    engineUsed: 'Đọc trực tiếp Word (.docx) nội bộ',
                    items: finalItems,
                    warnings: finalItems.length === 0 ? ['Không tìm thấy bảng 7 cột trong file Word.'] : textParsed.warnings,
                } satisfies ParsedPaperResultDTO);
            }

            // Word 97-2003 nhị phân OLE2 (.doc) -> đọc bằng word-extractor
            const extractor = new WordExtractor();
            const doc = await extractor.extract(buffer);
            const rawBody = doc.getBody() || '';
            const textParsed = parseRawTextToProcurementResult(rawBody, departments, yearParam);
            return NextResponse.json({
                ...textParsed,
                rawText: rawBody,
                engineUsed: 'Đọc trực tiếp Word 97-2003 (.doc) nội bộ',
            } satisfies ParsedPaperResultDTO);
        }

        // 2B. File Excel .xlsx hoặc .xls (nội bộ 100%)
        if (ext === '.xlsx' || ext === '.xls') {
            let sheetRows: string[][] = [];

            if (ext === '.xlsx') {
                const workbook = new ExcelJS.Workbook();
                const uint8 = new Uint8Array(buffer);
                await workbook.xlsx.load(uint8.buffer);
                const ws = workbook.worksheets[0];
                if (!ws) {
                    return NextResponse.json({ error: 'File Excel không có sheet dữ liệu' }, { status: 400 });
                }
                ws.eachRow((row) => {
                    const values = (row.values as Array<unknown>)
                        .slice(1)
                        .map((v) => String(v ?? '').replace(/\s+/g, ' ').trim());
                    sheetRows.push(values);
                });
            } else {
                const wb = XLSX.read(buffer, { type: 'buffer' });
                const firstSheet = wb.SheetNames[0];
                if (!firstSheet) {
                    return NextResponse.json({ error: 'File Excel (.xls) không có sheet dữ liệu' }, { status: 400 });
                }
                const rawMatrix = XLSX.utils.sheet_to_json<Array<unknown>>(wb.Sheets[firstSheet], {
                    header: 1,
                    defval: '',
                });
                sheetRows = rawMatrix.map((row) =>
                    row.map((v) => String(v ?? '').replace(/\s+/g, ' ').trim())
                );
            }

            const { items, rawText } = extractItemsFromSheetRows(sheetRows);
            const textParsed = parseRawTextToProcurementResult(rawText, departments, yearParam);
            const finalItems = items.length > 0 ? items : textParsed.items;
            return NextResponse.json({
                ...textParsed,
                rawText,
                engineUsed: `Đọc trực tiếp Excel (${ext}) nội bộ`,
                items: finalItems,
            } satisfies ParsedPaperResultDTO);
        }

        // 2C. File PDF có lớp text (nội bộ 100%)
        if (ext === '.pdf') {
            const nodeMod = process.getBuiltinModule?.('module') as
                | { createRequire: (filename: string) => NodeRequire }
                | undefined;
            if (!nodeMod?.createRequire) {
                return NextResponse.json(
                    { error: 'Môi trường Node chưa hỗ trợ nạp PDF parser động' },
                    { status: 500 }
                );
            }
            const nativeRequire = nodeMod.createRequire(join(process.cwd(), 'package.json'));
            const pdfModuleName = ['pdf', 'parse'].join('-');
            const { PDFParse } = nativeRequire(pdfModuleName) as {
                PDFParse: new (opts: { data: Uint8Array }) => {
                    getText: () => Promise<{ text?: string }>;
                    destroy: () => Promise<void>;
                };
            };
            const parser = new PDFParse({ data: new Uint8Array(buffer) });
            const textResult = await parser.getText();
            await parser.destroy();
            const rawText = textResult.text || '';
            const parsed = parseRawTextToProcurementResult(rawText, departments, yearParam);
            if (rawText.trim().length < 25) {
                parsed.warnings.unshift('File PDF này có thể là PDF dạng ảnh scan (không có lớp chữ). Hãy chụp/xuất thành ảnh JPG/PNG để đọc OCR.');
            }
            return NextResponse.json({
                ...parsed,
                rawText,
                engineUsed: 'Đọc PDF nội bộ (pdf-parse)',
            } satisfies ParsedPaperResultDTO);
        }

        // 2D. File ảnh (.jpg, .jpeg, .png, .webp)
        if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
            const settings = await getOcrSettingsInternal();
            if (modeOverride === 'BROWSER_OCR' || settings.provider === 'LOCAL_BROWSER_OCR') {
                return NextResponse.json({
                    requireBrowserOcr: true,
                    provider: settings.provider,
                });
            }

            const mimeMap: Record<string, string> = {
                '.jpg': 'image/jpeg',
                '.jpeg': 'image/jpeg',
                '.png': 'image/png',
                '.webp': 'image/webp',
            };
            const result = await callVisionProvider(
                buffer.toString('base64'),
                mimeMap[ext] || 'image/jpeg',
                departments,
                yearParam
            );
            return NextResponse.json(result);
        }

        return NextResponse.json({ error: `Chưa hỗ trợ định dạng ${ext}` }, { status: 400 });
    } catch (error) {
        const msg = error instanceof Error ? error.message : 'Lỗi đọc tài liệu';
        console.error('POST parse-document error:', error);
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

