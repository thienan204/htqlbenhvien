import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        let refs = searchParams.getAll('refs').filter(Boolean);
        // Fallback for older clients that might still send delimited string
        if (refs.length === 1 && (refs[0].includes('|') || refs[0].includes(',')) && !refs[0].startsWith('Staff_CCHN_By_')) {
            // Only split if it's not a Staff_CCHN pattern that legitimately contains commas/pipes
            refs = refs[0].split(/[|,]/).filter(Boolean);
        }
        
        const result: Record<string, string[]> = {};

        for (const ref of refs) {
            if (ref === 'Mau05_PRICE_MAP') {
                try {
                    const data = await prisma.mau05Catalog.findMany({
                        select: { MA_DICH_VU: true, DON_GIA: true }
                    });
                    result[ref] = data
                        .filter((d: any) => d.MA_DICH_VU !== null && d.MA_DICH_VU !== undefined)
                        .map((d: any) => `${d.MA_DICH_VU}:::${d.DON_GIA}`);
                } catch (err: any) {
                    console.error('Error fetching Mau05_PRICE_MAP:', err.message);
                }
                continue;
            }

            if (ref === 'Mau05_REQUIRE_MACHINE' || ref === 'Mau05Catalog.BatBuocMaMay') {
                try {
                    const data: any[] = await prisma.$queryRaw`
                        SELECT DISTINCT "MA_DICH_VU" 
                        FROM "Mau05Catalog" 
                        WHERE "isActive" = true AND "bat_buoc_co_ma_may" = true AND "MA_DICH_VU" IS NOT NULL
                    `;
                    result[ref] = data
                        .map((d: any) => d.MA_DICH_VU ? String(d.MA_DICH_VU).trim() : '')
                        .filter(Boolean);
                } catch (err: any) {
                    console.error('Error fetching Mau05_REQUIRE_MACHINE:', err.message);
                }
                continue;
            }

            if (ref === 'Mau05_TRA_KQ_SAU' || ref === 'Mau05Catalog.TraKqSau') {
                try {
                    const data: any[] = await prisma.$queryRaw`
                        SELECT DISTINCT "MA_DICH_VU"
                        FROM "Mau05Catalog"
                        WHERE "isActive" = true AND "tra_ket_qua_sau" = true AND "MA_DICH_VU" IS NOT NULL
                    `;
                    result[ref] = data
                        .map((d: any) => d.MA_DICH_VU ? String(d.MA_DICH_VU).trim() : '')
                        .filter(Boolean);
                } catch (err: any) {
                    console.error('Error fetching Mau05_TRA_KQ_SAU:', err.message);
                }
                continue;
            }

            if (ref === 'Mau06_MA_MAY' || ref === 'Mau06Catalog.MA_MAY' || ref === 'Mau06.MA_MAY') {
                try {
                    const data: any[] = await prisma.$queryRaw`
                        SELECT DISTINCT "MA_MAY" 
                        FROM "Mau06Catalog" 
                        WHERE "isActive" = true AND "MA_MAY" IS NOT NULL
                    `;
                    result[ref] = data
                        .map((d: any) => d.MA_MAY ? String(d.MA_MAY).trim() : '')
                        .filter(Boolean);
                } catch (err: any) {
                    console.error('Error fetching Mau06_MA_MAY:', err.message);
                }
                continue;
            }
            
            if (ref === 'BedCatalog.MaKhoa_MaGiuong') {
                try {
                    const data = await prisma.bedCatalog.findMany({
                        select: { ma_khoa: true, ma_giuong: true }
                    });
                    result[ref] = data
                        .filter((d: any) => d.ma_khoa && d.ma_giuong)
                        .map((d: any) => `${d.ma_khoa}_${d.ma_giuong}`);
                } catch (err: any) {
                    console.error('Error fetching BedCatalog.MaKhoa_MaGiuong:', err.message);
                }
                continue;
            }

            if (ref.startsWith('Staff_CCHN_By_ChucDanh:')) {
                try {
                    const codesStr = ref.split(':')[1];
                    if (!codesStr) continue;
                    
                    const codes = codesStr.split(/[,|]/).map(c => c.trim()).filter(Boolean);
                    
                    const data = await prisma.practicingCertificate.findMany({
                        select: {
                            so_cchn: true,
                            staff: {
                                select: {
                                    chuc_danh_ref: {
                                        select: { code: true }
                                    }
                                }
                            }
                        }
                    });
                    
                    const validCCHNs = data
                        .filter((d: any) => d.staff && d.staff.chuc_danh_ref && codes.includes(d.staff.chuc_danh_ref.code))
                        .map((d: any) => d.so_cchn);
                    result[ref] = validCCHNs;
                } catch (err: any) {
                    console.error('Error fetching Staff_CCHN_By_ChucDanh:', err.message);
                }
                continue;
            }

            if (ref === 'Staff_All_Codes') {
                try {
                    const staff = await prisma.staff.findMany({ select: { ma_nv: true } });
                    const cchn = await prisma.practicingCertificate.findMany({ select: { so_cchn: true } });
                    
                    const codes = new Set([
                        ...staff.map(s => s.ma_nv),
                        ...cchn.map(c => c.so_cchn)
                    ].filter(Boolean));
                    
                    result[ref] = Array.from(codes);
                } catch (err: any) {
                    console.error('Error fetching Staff_All_Codes:', err.message);
                }
                continue;
            }

            if (ref.startsWith('Staff_CCHN_By_TrinhDo:')) {
                try {
                    const codesStr = ref.split(':')[1];
                    if (!codesStr) continue;
                    
                    const codes = codesStr.split(/[,|]/).map(c => c.trim()).filter(Boolean);
                    
                    const data = await prisma.practicingCertificate.findMany({
                        select: {
                            so_cchn: true,
                            staff: {
                                select: {
                                    trinh_do_ref: {
                                        select: { code: true }
                                    }
                                }
                            }
                        }
                    });
                    
                    const validCCHNs = data
                        .filter((d: any) => d.staff && d.staff.trinh_do_ref && codes.includes(d.staff.trinh_do_ref.code))
                        .map((d: any) => d.so_cchn);
                    result[ref] = validCCHNs;
                } catch (err: any) {
                    console.error('Error fetching Staff_CCHN_By_TrinhDo:', err.message);
                }
                continue;
            }

            if (ref === 'ICD10_PL1_TT25') {
                try {
                    const data = await prisma.icd10Catalog.findMany({
                        where: { is_phu_luc_1_tt25: true, isActive: true },
                        select: { ma_chi_tiet: true, ten_benh: true }
                    });
                    result[ref] = Array.from(
                        new Set(
                            data
                                .map((d) => String(d.ma_chi_tiet || d.ten_benh || '').trim().toUpperCase())
                                .filter(Boolean)
                        )
                    );
                } catch (err: any) {
                    console.error('Error fetching ICD10_PL1_TT25:', err.message);
                }
                continue;
            }

            if (ref === 'ICD10_PL2_TT01') {
                try {
                    const data = await prisma.icd10Catalog.findMany({
                        where: { is_phu_luc_2_tt25: true, isActive: true },
                        select: { ma_chi_tiet: true, ten_benh: true }
                    });
                    result[ref] = Array.from(
                        new Set(
                            data
                                .map((d) => String(d.ma_chi_tiet || d.ten_benh || '').trim().toUpperCase())
                                .filter(Boolean)
                        )
                    );
                } catch (err: any) {
                    console.error('Error fetching ICD10_PL2_TT01:', err.message);
                }
                continue;
            }

            const [table, column] = ref.split('.');
            if (!table || !column) continue;

            const modelName = table.charAt(0).toLowerCase() + table.slice(1);
            if (typeof (prisma as any)[modelName] !== 'object') continue;

            try {
                if (column.includes(':')) {
                    const [keyCol, valCol] = column.split(':');
                    
                    if (valCol.includes('.')) {
                        const [relName, relCol] = valCol.split('.');
                        const data = await (prisma as any)[modelName].findMany({
                            select: { 
                                [keyCol]: true, 
                                [relName]: { select: { [relCol]: true } } 
                            }
                        });
                        result[ref] = data
                            .filter((d: any) => d[keyCol] !== null && d[keyCol] !== undefined && d[relName] !== null && d[relName] !== undefined)
                            .map((d: any) => `${d[keyCol]}:::${d[relName][relCol]}`);
                    } else {
                        const data = await (prisma as any)[modelName].findMany({
                            select: { [keyCol]: true, [valCol]: true }
                        });
                        
                        result[ref] = data
                            .filter((d: any) => d[keyCol] !== null && d[keyCol] !== undefined)
                            .map((d: any) => `${d[keyCol]}:::${d[valCol]}`);
                    }
                } else {
                    const data = await (prisma as any)[modelName].findMany({
                        select: { [column]: true }
                    });
                    
                    // map values, filter nulls, and ensure they are strings
                    result[ref] = data
                        .map((d: any) => d[column])
                        .filter((v: any) => v !== null && v !== undefined)
                        .map(String);
                }
            } catch (err: any) {
                console.error(`Error fetching dynamic master data for ${table}.${column}:`, err.message);
                // Continue to next ref
            }
        }

        return NextResponse.json(result, {
            headers: {
                'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate'
            }
        });
    } catch (error: any) {
        console.error('Error in dynamic master API:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
