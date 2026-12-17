import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Trả về danh mục ICD-10 thuộc Phụ lục II Thông tư 01/2025/TT-BYT
 * (cột is_phu_luc_2_tt25 và dk_phu_luc_2_tt25 trong Icd10Catalog)
 * để đối chiếu mã đối tượng KCB cấp cơ bản (1.13, 1.14, 1.15, 1.16)
 */
export async function GET() {
    try {
        const rows = await prisma.icd10Catalog.findMany({
            where: {
                is_phu_luc_2_tt25: true,
                isActive: true,
            },
            select: {
                ma_chi_tiet: true,
                ten_chi_tiet: true,
                ma_benh: true,
                ten_benh: true,
                dk_phu_luc_2_tt25: true,
            },
        });

        const map: Record<string, string> = {};
        const conditionMap: Record<string, string> = {};
        const codeSet = new Set<string>();

        for (const row of rows) {
            const rawCode = row.ma_chi_tiet || row.ten_benh || '';
            const code = String(rawCode).trim().toUpperCase();
            if (!code) continue;

            const normalizedCode = code.replace(/[†*]/g, '').trim();
            const keys = normalizedCode && normalizedCode !== code ? [code, normalizedCode] : [code];

            const name =
                (row.ten_chi_tiet && String(row.ten_chi_tiet).trim()) ||
                (row.ma_benh && String(row.ma_benh).trim()) ||
                code;
            const cond = row.dk_phu_luc_2_tt25 ? String(row.dk_phu_luc_2_tt25).trim() : '';

            for (const k of keys) {
                codeSet.add(k);
                if (!map[k]) map[k] = name;
                if (cond && !conditionMap[k]) conditionMap[k] = cond;
            }
        }

        const codes = Array.from(codeSet).sort();

        return NextResponse.json({
            success: true,
            total: codes.length,
            codes,
            map,
            conditionMap,
        });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        console.error('Error fetching TT01 Phu luc II ICD-10 list:', error);
        return NextResponse.json(
            { success: false, error: message, total: 0, codes: [], map: {}, conditionMap: {} },
            { status: 500 }
        );
    }
}
