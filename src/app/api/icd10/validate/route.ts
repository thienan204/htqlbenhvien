import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const rawCodes: unknown = body?.codes;

        if (!Array.isArray(rawCodes) || rawCodes.length === 0) {
            return NextResponse.json({ data: {} });
        }

        const uniqueCodes = Array.from(
            new Set(rawCodes.filter((c): c is string => typeof c === 'string' && c.trim() !== '').map(c => c.trim()))
        );

        if (uniqueCodes.length === 0) {
            return NextResponse.json({ data: {} });
        }

        const catalogData = await prisma.icd10Catalog.findMany({
            where: {
                isActive: true,
                ma_chi_tiet: { in: uniqueCodes },
            },
            select: {
                id: true,
                ma_chuong: true,
                ten_chuong: true,
                ma_nhom: true,
                ten_nhom: true,
                ma_loai: true,
                ten_loai: true,
                ma_benh: true,
                ten_benh: true,
                ma_chi_tiet: true,
                ten_chi_tiet: true,
                is_not_main_disease: true,
                not_recommended_main: true,
                requires_more_specific: true,
                is_death_cause_only: true,
                is_female_only: true,
                is_male_only: true,
                is_phu_luc_1_tt25: true,
                is_phu_luc_2_tt25: true,
                is_phu_luc_3_tt25: true,
                is_phu_luc_4_tt25: true,
                dk_phu_luc_1_tt25: true,
                dk_phu_luc_2_tt25: true,
                dk_phu_luc_3_tt25: true,
                dk_phu_luc_4_tt25: true,
                ghi_chu: true,
                isActive: true,
            },
        });

        const codeMap: Record<string, (typeof catalogData)[number] & { found: true } | { found: false }> = {};

        for (const item of catalogData) {
            codeMap[item.ma_chi_tiet] = {
                found: true,
                ...item,
            };
        }

        for (const code of uniqueCodes) {
            if (!codeMap[code]) {
                codeMap[code] = { found: false };
            }
        }

        return NextResponse.json({ data: codeMap });
    } catch (error) {
        console.error('Error validating ICD10 codes:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
