import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';

const BASE_SELECT = {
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
    ma_qd_cu: true,
    tuyen_dieu_tri: true,
    ma_chuyen_khoa: true,
    dk_tuoi: true,
    dk_gioi_tinh: true,
    ghi_chu: true,
    isActive: true,
    createdAt: true,
    updatedAt: true,
} satisfies Prisma.Icd10CatalogSelect;

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const search = (searchParams.get('search') || '').trim();
        const chapter = (searchParams.get('chapter') || '').trim();

        // Boolean filters
        const isNotMain = searchParams.get('is_not_main_disease') === 'true';
        const notRecommendedMain = searchParams.get('not_recommended_main') === 'true';
        const reqSpecific = searchParams.get('requires_more_specific') === 'true';
        const deathCause = searchParams.get('is_death_cause_only') === 'true';
        const femaleOnly = searchParams.get('is_female_only') === 'true';
        const maleOnly = searchParams.get('is_male_only') === 'true';
        const isPhuLuc1TT25 = searchParams.get('is_phu_luc_1_tt25') === 'true';
        const isPhuLuc2TT25 = searchParams.get('is_phu_luc_2_tt25') === 'true';
        const isPhuLuc3TT25 = searchParams.get('is_phu_luc_3_tt25') === 'true';
        const isPhuLuc4TT25 = searchParams.get('is_phu_luc_4_tt25') === 'true';
        const hasAppendixCondition = searchParams.get('has_appendix_condition') === 'true';

        // Pagination (with safe bounds)
        const parsedPage = parseInt(searchParams.get('page') || '1', 10);
        const parsedLimit = parseInt(searchParams.get('limit') || '50', 10);
        const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
        const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(parsedLimit, 50000) : 50;
        const skip = (page - 1) * limit;

        const excludeFullData = searchParams.get('excludeFullData') === 'true' || limit > 200;

        const where: Prisma.Icd10CatalogWhereInput = {
            isActive: true,
        };

        const andConditions: Prisma.Icd10CatalogWhereInput[] = [];

        if (search) {
            andConditions.push({
                OR: [
                    { ma_chi_tiet: { contains: search, mode: 'insensitive' } },
                    { ten_chi_tiet: { contains: search, mode: 'insensitive' } },
                    { ma_benh: { contains: search, mode: 'insensitive' } },
                ],
            });
        }

        if (chapter) {
            andConditions.push({ ma_chuong: chapter });
        }

        if (isNotMain) andConditions.push({ is_not_main_disease: true });
        if (notRecommendedMain) andConditions.push({ not_recommended_main: true });
        if (reqSpecific) andConditions.push({ requires_more_specific: true });
        if (deathCause) andConditions.push({ is_death_cause_only: true });
        if (femaleOnly) andConditions.push({ is_female_only: true });
        if (maleOnly) andConditions.push({ is_male_only: true });
        if (isPhuLuc1TT25) andConditions.push({ is_phu_luc_1_tt25: true });
        if (isPhuLuc2TT25) andConditions.push({ is_phu_luc_2_tt25: true });
        if (isPhuLuc3TT25) andConditions.push({ is_phu_luc_3_tt25: true });
        if (isPhuLuc4TT25) andConditions.push({ is_phu_luc_4_tt25: true });
        if (hasAppendixCondition) {
            andConditions.push({
                OR: [
                    { dk_phu_luc_1_tt25: { not: null } },
                    { dk_phu_luc_2_tt25: { not: null } },
                    { dk_phu_luc_3_tt25: { not: null } },
                    { dk_phu_luc_4_tt25: { not: null } },
                ],
            });
        }

        if (andConditions.length > 0) {
            where.AND = andConditions;
        }

        const [total, rawData] = await Promise.all([
            prisma.icd10Catalog.count({ where }),
            prisma.icd10Catalog.findMany({
                where,
                skip,
                take: limit,
                orderBy: { ma_chi_tiet: 'asc' },
                select: excludeFullData ? BASE_SELECT : { ...BASE_SELECT, fullData: true },
            }),
        ]);

        const data = rawData as Array<(typeof rawData)[number] & { valid_children?: string[] }>;

        // Find valid child codes for parent codes requiring more specific codes
        const parents = data.filter(d => d.requires_more_specific).map(d => d.ma_chi_tiet);
        if (parents.length > 0) {
            const sortedParentsDesc = [...parents].sort((a, b) => b.length - a.length);
            const children = await prisma.icd10Catalog.findMany({
                where: {
                    isActive: true,
                    requires_more_specific: false,
                    OR: parents.map(p =>
                        p.includes('.')
                            ? { ma_chi_tiet: { startsWith: p }, NOT: { ma_chi_tiet: p } }
                            : { ma_chi_tiet: { startsWith: `${p}.` } }
                    ),
                },
                select: { ma_chi_tiet: true },
                orderBy: { ma_chi_tiet: 'asc' },
            });

            const childrenMap: Record<string, string[]> = {};
            for (const c of children) {
                const parent = sortedParentsDesc.find(p =>
                    p.includes('.')
                        ? c.ma_chi_tiet !== p && c.ma_chi_tiet.startsWith(p)
                        : c.ma_chi_tiet.startsWith(`${p}.`)
                );
                if (parent) {
                    if (!childrenMap[parent]) childrenMap[parent] = [];
                    childrenMap[parent].push(c.ma_chi_tiet);
                }
            }

            for (const d of data) {
                if (d.requires_more_specific && d.ma_chi_tiet && childrenMap[d.ma_chi_tiet]) {
                    d.valid_children = childrenMap[d.ma_chi_tiet];
                }
            }
        }

        return NextResponse.json({
            data,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            },
        });
    } catch (error) {
        console.error('Error fetching ICD10:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
