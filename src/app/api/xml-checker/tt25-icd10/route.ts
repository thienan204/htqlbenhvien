import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const rows = await prisma.icd10Catalog.findMany({
            where: {
                is_phu_luc_1_tt25: true,
                isActive: true,
            },
            select: {
                ma_chi_tiet: true,
                ten_chi_tiet: true,
                ma_benh: true,
                ten_benh: true,
            },
        });

        const map: Record<string, string> = {};
        const codeSet = new Set<string>();

        for (const row of rows) {
            const rawCode = row.ma_chi_tiet || row.ten_benh || '';
            const code = String(rawCode).trim().toUpperCase();
            if (!code) continue;

            codeSet.add(code);
            const name =
                (row.ten_chi_tiet && String(row.ten_chi_tiet).trim()) ||
                (row.ma_benh && String(row.ma_benh).trim()) ||
                code;
            if (!map[code]) {
                map[code] = name;
            }
        }

        const codes = Array.from(codeSet).sort();

        return NextResponse.json({
            success: true,
            total: codes.length,
            codes,
            map,
        });
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        console.error('Error fetching TT25 Phu luc I ICD-10 list:', error);
        return NextResponse.json(
            { success: false, error: message, total: 0, codes: [], map: {} },
            { status: 500 }
        );
    }
}

