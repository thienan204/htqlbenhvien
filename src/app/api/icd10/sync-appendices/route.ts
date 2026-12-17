import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUserFromRequest } from '@/actions/auth';

export const dynamic = 'force-dynamic';

export interface AppendixSyncItem {
    ma_chi_tiet: string;
    pl1: boolean;
    dk1: string | null;
    pl2: boolean;
    dk2: string | null;
    pl3: boolean;
    dk3: string | null;
    pl4: boolean;
    dk4: string | null;
}

export interface AppendixSyncPayload {
    version: string;
    exportedAt: string;
    summary: {
        total: number;
        pl1: number;
        pl2: number;
        pl3: number;
        pl4: number;
    };
    items: AppendixSyncItem[];
}

function cleanIcdKey(code: string): string {
    return String(code || '')
        .trim()
        .toUpperCase()
        .replace(/[†*]/g, '')
        .trim();
}

function normalizeCondition(val: unknown): string | null {
    if (typeof val !== 'string') return null;
    const trimmed = val.trim();
    return trimmed ? trimmed : null;
}

/**
 * GET /api/icd10/sync-appendices
 * Xuất gói dữ liệu Phụ lục 01–04 TT01/2025 (cờ + Tình trạng, điều kiện) từ DB hiện tại (chỉ ADMIN).
 */
export async function GET(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user || user.role !== 'ADMIN') {
            return NextResponse.json(
                { error: 'Chỉ tài khoản ADMIN mới được phép xuất gói đồng bộ Phụ lục ICD-10.' },
                { status: 403 }
            );
        }

        const rows = await prisma.icd10Catalog.findMany({
            where: {
                isActive: true,
                OR: [
                    { is_phu_luc_1_tt25: true },
                    { is_phu_luc_2_tt25: true },
                    { is_phu_luc_3_tt25: true },
                    { is_phu_luc_4_tt25: true },
                    { dk_phu_luc_1_tt25: { not: null } },
                    { dk_phu_luc_2_tt25: { not: null } },
                    { dk_phu_luc_3_tt25: { not: null } },
                    { dk_phu_luc_4_tt25: { not: null } },
                ],
            },
            orderBy: { ma_chi_tiet: 'asc' },
            select: {
                ma_chi_tiet: true,
                is_phu_luc_1_tt25: true,
                dk_phu_luc_1_tt25: true,
                is_phu_luc_2_tt25: true,
                dk_phu_luc_2_tt25: true,
                is_phu_luc_3_tt25: true,
                dk_phu_luc_3_tt25: true,
                is_phu_luc_4_tt25: true,
                dk_phu_luc_4_tt25: true,
            },
        });

        const items: AppendixSyncItem[] = rows.map(r => ({
            ma_chi_tiet: r.ma_chi_tiet,
            pl1: r.is_phu_luc_1_tt25,
            dk1: r.dk_phu_luc_1_tt25,
            pl2: r.is_phu_luc_2_tt25,
            dk2: r.dk_phu_luc_2_tt25,
            pl3: r.is_phu_luc_3_tt25,
            dk3: r.dk_phu_luc_3_tt25,
            pl4: r.is_phu_luc_4_tt25,
            dk4: r.dk_phu_luc_4_tt25,
        }));

        const payload: AppendixSyncPayload = {
            version: 'tt01-2025-v1',
            exportedAt: new Date().toISOString(),
            summary: {
                total: items.length,
                pl1: items.filter(i => i.pl1).length,
                pl2: items.filter(i => i.pl2).length,
                pl3: items.filter(i => i.pl3).length,
                pl4: items.filter(i => i.pl4).length,
            },
            items,
        };

        return NextResponse.json(payload);
    } catch (error) {
        console.error('Error exporting ICD10 appendices:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

/**
 * POST /api/icd10/sync-appendices
 * Nhận gói JSON đã export từ Local để cập nhật 8 cột Phụ lục 01–04 TT01/2025 lên DB Server (chỉ ADMIN).
 * Giữ nguyên toàn bộ danh mục ICD-10 gốc và các cờ TT06.
 */
export async function POST(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user || user.role !== 'ADMIN') {
            return NextResponse.json(
                { error: 'Chỉ tài khoản ADMIN mới được phép cập nhật Phụ lục ICD-10 lên hệ thống.' },
                { status: 403 }
            );
        }

        const body = (await request.json()) as Partial<AppendixSyncPayload> | null;
        if (!body || !Array.isArray(body.items) || body.items.length === 0) {
            return NextResponse.json(
                { error: 'Dữ liệu Import không hợp lệ hoặc danh sách items đang trống.' },
                { status: 400 }
            );
        }

        const validItems: AppendixSyncItem[] = [];
        for (const raw of body.items) {
            if (!raw || typeof raw !== 'object') continue;
            const code = typeof raw.ma_chi_tiet === 'string' ? raw.ma_chi_tiet.trim() : '';
            if (!code) continue;
            validItems.push({
                ma_chi_tiet: code,
                pl1: Boolean(raw.pl1),
                dk1: normalizeCondition(raw.dk1),
                pl2: Boolean(raw.pl2),
                dk2: normalizeCondition(raw.dk2),
                pl3: Boolean(raw.pl3),
                dk3: normalizeCondition(raw.dk3),
                pl4: Boolean(raw.pl4),
                dk4: normalizeCondition(raw.dk4),
            });
        }

        if (validItems.length === 0) {
            return NextResponse.json(
                { error: 'Không tìm thấy bản ghi mã ICD-10 hợp lệ trong file Import.' },
                { status: 400 }
            );
        }

        // Nạp danh mục mã hiện có trên server để khớp chính xác (hỗ trợ cả mã có/không dấu †*)
        const catalogRows = await prisma.icd10Catalog.findMany({
            where: { isActive: true },
            select: { id: true, ma_chi_tiet: true },
        });

        const exactMap = new Map<string, string>();
        const cleanMap = new Map<string, string[]>();
        for (const row of catalogRows) {
            const upper = row.ma_chi_tiet.trim().toUpperCase();
            exactMap.set(upper, row.id);
            const cleaned = cleanIcdKey(upper);
            if (!cleanMap.has(cleaned)) cleanMap.set(cleaned, []);
            cleanMap.get(cleaned)!.push(row.id);
        }

        // Gom nhóm cập nhật theo từng phụ lục (1..4)
        type PlNum = 1 | 2 | 3 | 4;
        const groupedUpdates: Record<PlNum, Map<string, string[]>> = {
            1: new Map(),
            2: new Map(),
            3: new Map(),
            4: new Map(),
        };

        const notFoundCodes: string[] = [];
        const matchedCodeSet = new Set<string>();

        for (const item of validItems) {
            const upper = item.ma_chi_tiet.toUpperCase();
            const exactId = exactMap.get(upper);
            const targetIds = exactId ? [exactId] : cleanMap.get(cleanIcdKey(upper)) || [];

            if (targetIds.length === 0) {
                notFoundCodes.push(item.ma_chi_tiet);
                continue;
            }
            matchedCodeSet.add(item.ma_chi_tiet);

            const entries: Array<[PlNum, boolean, string | null]> = [
                [1, item.pl1, item.dk1],
                [2, item.pl2, item.dk2],
                [3, item.pl3, item.dk3],
                [4, item.pl4, item.dk4],
            ];

            for (const [plNum, activeFlag, condText] of entries) {
                if (!activeFlag && !condText) continue;
                const key = `${activeFlag ? '1' : '0'}::${condText ?? '__NULL__'}`;
                const mapForPl = groupedUpdates[plNum];
                if (!mapForPl.has(key)) mapForPl.set(key, []);
                for (const id of targetIds) {
                    mapForPl.get(key)!.push(id);
                }
            }
        }

        if (matchedCodeSet.size === 0) {
            return NextResponse.json(
                { error: 'Không có mã bệnh nào trong file khớp với bảng Icd10Catalog trên server. Đã hủy cập nhật để bảo vệ dữ liệu.' },
                { status: 400 }
            );
        }

        const counts = await prisma.$transaction(
            async tx => {
                // 1. Reset 8 cột Phụ lục TT01/2025 cũ
                await tx.icd10Catalog.updateMany({
                    where: {
                        OR: [
                            { is_phu_luc_1_tt25: true },
                            { is_phu_luc_2_tt25: true },
                            { is_phu_luc_3_tt25: true },
                            { is_phu_luc_4_tt25: true },
                            { dk_phu_luc_1_tt25: { not: null } },
                            { dk_phu_luc_2_tt25: { not: null } },
                            { dk_phu_luc_3_tt25: { not: null } },
                            { dk_phu_luc_4_tt25: { not: null } },
                        ],
                    },
                    data: {
                        is_phu_luc_1_tt25: false,
                        is_phu_luc_2_tt25: false,
                        is_phu_luc_3_tt25: false,
                        is_phu_luc_4_tt25: false,
                        dk_phu_luc_1_tt25: null,
                        dk_phu_luc_2_tt25: null,
                        dk_phu_luc_3_tt25: null,
                        dk_phu_luc_4_tt25: null,
                    },
                });

                const updatedCounts: Record<PlNum, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
                const chunkSize = 500;

                for (const plNum of [1, 2, 3, 4] as PlNum[]) {
                    const flagField = `is_phu_luc_${plNum}_tt25`;
                    const condField = `dk_phu_luc_${plNum}_tt25`;
                    const groups = groupedUpdates[plNum];

                    for (const [key, rawIds] of groups.entries()) {
                        const sepIdx = key.indexOf('::');
                        const flagVal = key.slice(0, sepIdx) === '1';
                        const condRaw = key.slice(sepIdx + 2);
                        const condVal = condRaw === '__NULL__' ? null : condRaw;
                        const uniqueIds = Array.from(new Set(rawIds));

                        for (let i = 0; i < uniqueIds.length; i += chunkSize) {
                            const chunk = uniqueIds.slice(i, i + chunkSize);
                            const res = await tx.icd10Catalog.updateMany({
                                where: { id: { in: chunk } },
                                data: {
                                    [flagField]: flagVal,
                                    [condField]: condVal,
                                },
                            });
                            if (flagVal) {
                                updatedCounts[plNum] += res.count;
                            }
                        }
                    }
                }

                return updatedCounts;
            },
            { timeout: 60000 }
        );

        return NextResponse.json({
            success: true,
            summary: {
                receivedItems: validItems.length,
                matchedCodes: matchedCodeSet.size,
                notFoundCount: notFoundCodes.length,
                notFoundCodes: notFoundCodes.slice(0, 50),
                pl1: counts[1],
                pl2: counts[2],
                pl3: counts[3],
                pl4: counts[4],
            },
        });
    } catch (error) {
        console.error('Error importing ICD10 appendices:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

