import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

interface SyncRowInput {
    [key: string]: unknown;
}

interface MissingCodeItem {
    maDichVu: string;
    tenDichVu: string;
    traKetQuaSau: boolean;
}

/**
 * Chuẩn hóa giá trị cột "Trả kết quả sau" từ file Excel (Có/Không, true/false, 1/0)
 */
function parseTraKqSauValue(raw: unknown): boolean | null {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'number') return raw === 1 ? true : raw === 0 ? false : null;

    const normalized = String(raw)
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

    if (!normalized) return null;
    if (['co', 'yes', 'true', '1', 'x', 'y', 'duoc'].includes(normalized)) return true;
    if (['khong', 'no', 'false', '0', 'n'].includes(normalized)) return false;
    return null;
}

function extractField(row: SyncRowInput, keys: string[]): unknown {
    for (const k of keys) {
        if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
            return row[k];
        }
    }
    // Fallback tìm theo tên cột không phân biệt hoa thường / khoảng trắng
    const rowEntries = Object.entries(row);
    for (const target of keys) {
        const normTarget = target.trim().toLowerCase();
        const found = rowEntries.find(([col]) => col.trim().toLowerCase() === normTarget);
        if (found && found[1] !== undefined && found[1] !== null && String(found[1]).trim() !== '') {
            return found[1];
        }
    }
    return undefined;
}

/**
 * POST /api/mau05-catalog/sync-tra-kq-sau
 * Chỉ cập nhật DUY NHẤT trường `tra_ket_qua_sau` theo MA_DICH_VU đang active,
 * tuyệt đối không ghi đè hay làm thay đổi bất kỳ thông tin nào khác của dịch vụ.
 */
export async function POST(request: Request) {
    try {
        const body = await request.json();
        const rawRows: SyncRowInput[] = Array.isArray(body?.rows)
            ? body.rows
            : Array.isArray(body)
              ? body
              : [];

        if (rawRows.length === 0) {
            return NextResponse.json(
                { success: false, error: 'Dữ liệu tải lên trống hoặc không đúng định dạng.' },
                { status: 400 }
            );
        }

        const parsedMap = new Map<string, { code: string; name: string; value: boolean }>();

        for (const row of rawRows) {
            const rawCode = extractField(row, ['Mã', 'MA_DICH_VU', 'Ma', 'Mã DVKT', 'Mã dịch vụ', 'Ma dich vu', 'code']);
            const code = rawCode ? String(rawCode).trim() : '';
            if (!code) continue;

            const rawFlag = extractField(row, [
                'Trả kết quả sau',
                'TRA_KET_QUA_SAU',
                'tra_ket_qua_sau',
                'Trả KQ sau',
                'Trả KQ sau ngày RV',
                'Tra ket qua sau',
                'Được trả sau',
            ]);
            const flag = parseTraKqSauValue(rawFlag);
            if (flag === null) continue;

            const rawName = extractField(row, ['Tên DVKT', 'TEN_DICH_VU', 'Ten DVKT', 'Tên dịch vụ', 'name']);
            const name = rawName ? String(rawName).trim() : '';

            parsedMap.set(code, { code, name, value: flag });
        }

        if (parsedMap.size === 0) {
            return NextResponse.json(
                {
                    success: false,
                    error: 'Không tìm thấy cặp cột hợp lệ ("Mã" / "MA_DICH_VU" và "Trả kết quả sau" chứa giá trị Có/Không).',
                },
                { status: 400 }
            );
        }

        // Lấy danh sách dịch vụ đang có trong DB để đối chiếu hiện trạng và chỉ update các mã có thay đổi
        const activeRecords: Array<{ id: string; MA_DICH_VU: string | null; tra_ket_qua_sau: boolean | null }> =
            await prisma.$queryRaw`
                SELECT id, "MA_DICH_VU", "tra_ket_qua_sau"
                FROM "Mau05Catalog"
                WHERE "isActive" = true AND "MA_DICH_VU" IS NOT NULL
            `;

        const dbCodeStateMap = new Map<string, boolean>();
        const allCodesInDb = new Set<string>();
        for (const r of activeRecords) {
            const c = r.MA_DICH_VU ? String(r.MA_DICH_VU).trim() : '';
            if (!c) continue;
            allCodesInDb.add(c);
            if (!dbCodeStateMap.has(c)) {
                dbCodeStateMap.set(c, Boolean(r.tra_ket_qua_sau));
            }
        }

        const codesToTrue: string[] = [];
        const codesToFalse: string[] = [];
        const missingCodes: MissingCodeItem[] = [];
        let unchangedCount = 0;

        for (const item of parsedMap.values()) {
            if (!allCodesInDb.has(item.code)) {
                missingCodes.push({
                    maDichVu: item.code,
                    tenDichVu: item.name,
                    traKetQuaSau: item.value,
                });
                continue;
            }

            const currentVal = dbCodeStateMap.get(item.code) ?? false;
            if (currentVal === item.value) {
                unchangedCount++;
            } else if (item.value) {
                codesToTrue.push(item.code);
            } else {
                codesToFalse.push(item.code);
            }
        }

        let updatedRowsCount = 0;
        const BATCH_SIZE = 500;

        await prisma.$transaction(async (tx) => {
            for (let i = 0; i < codesToTrue.length; i += BATCH_SIZE) {
                const batch = codesToTrue.slice(i, i + BATCH_SIZE);
                const affected = await tx.$executeRaw`
                    UPDATE "Mau05Catalog"
                    SET "tra_ket_qua_sau" = true, "updatedAt" = NOW()
                    WHERE "MA_DICH_VU" = ANY(${batch})
                `;
                updatedRowsCount += Number(affected || 0);
            }

            for (let i = 0; i < codesToFalse.length; i += BATCH_SIZE) {
                const batch = codesToFalse.slice(i, i + BATCH_SIZE);
                const affected = await tx.$executeRaw`
                    UPDATE "Mau05Catalog"
                    SET "tra_ket_qua_sau" = false, "updatedAt" = NOW()
                    WHERE "MA_DICH_VU" = ANY(${batch})
                `;
                updatedRowsCount += Number(affected || 0);
            }
        });

        return NextResponse.json({
            success: true,
            totalParsedCodes: parsedMap.size,
            updatedToTrueCount: codesToTrue.length,
            updatedToFalseCount: codesToFalse.length,
            unchangedCount,
            updatedRowsCount,
            missingInDbCount: missingCodes.length,
            missingCodes: missingCodes.slice(0, 100),
            message: `Đã cập nhật thành công trường "Trả kết quả sau" (${codesToTrue.length} mã bật Có, ${codesToFalse.length} mã tắt Không, ${unchangedCount} mã giữ nguyên). Toàn bộ dữ liệu khác được bảo toàn 100%.`,
        });
    } catch (error: unknown) {
        const errMsg = error instanceof Error ? error.message : 'Lỗi hệ thống khi cập nhật Trả kết quả sau';
        console.error('Error in sync-tra-kq-sau:', error);
        return NextResponse.json({ success: false, error: errMsg }, { status: 500 });
    }
}

