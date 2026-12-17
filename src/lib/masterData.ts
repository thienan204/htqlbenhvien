import prisma from '@/lib/prisma';
import { ValidationRule } from './validation';

export async function fetchMasterDataForRules(rules: ValidationRule[]): Promise<Record<string, Set<string>>> {
    const refs = new Set<string>();
    
    rules.forEach(rule => {
        if (!rule.active) return;
        
        const scanText = (text?: string) => {
            if (!text) return;
            // Scan for EXISTS_IN
            for (const match of text.matchAll(/EXISTS_IN\(\s*['"]([^'"]+)['"]/g)) {
                if (match[1]) refs.add(match[1]);
            }
            // Scan for CHECK_MISMATCH
            for (const match of text.matchAll(/CHECK_MISMATCH\(\s*['"]([^'"]+)['"]/g)) {
                if (match[1]) refs.add(match[1]);
            }
            // Scan for CHECK_PRICE_MISMATCH
            for (const match of text.matchAll(/CHECK_PRICE_MISMATCH_MAU03_04\(\s*['"]([^'"]+)['"]/g)) {
                if (match[1]) refs.add(match[1]);
            }
            if (text.includes('CHECK_MAU05_PRICE_MISMATCH')) {
                refs.add('Mau05_PRICE_MAP');
            }
            if (text.includes('CHECK_LOAI_KCB_TT25')) {
                refs.add('ICD10_PL1_TT25');
            }
        };

        scanText(rule.code);
        scanText(rule.mathExpression);
    });

    if (refs.size === 0) return {};

    const result: Record<string, Set<string>> = {};

    for (const ref of Array.from(refs)) {
        if (ref === 'Mau05_PRICE_MAP') {
            try {
                const data = await prisma.mau05Catalog.findMany({ select: { MA_DICH_VU: true, DON_GIA: true } });
                result[ref] = new Set(data.filter((d: any) => d.MA_DICH_VU).map((d: any) => `${d.MA_DICH_VU}:::${d.DON_GIA}`));
            } catch (e) {}
            continue;
        }

        if (ref === 'Mau05_REQUIRE_MACHINE' || ref === 'Mau05Catalog.BatBuocMaMay') {
            try {
                const data: any[] = await prisma.$queryRaw`
                    SELECT DISTINCT "MA_DICH_VU" 
                    FROM "Mau05Catalog" 
                    WHERE "isActive" = true AND "bat_buoc_co_ma_may" = true AND "MA_DICH_VU" IS NOT NULL
                `;
                result[ref] = new Set(data.map((d: any) => d.MA_DICH_VU ? String(d.MA_DICH_VU).trim() : '').filter(Boolean));
            } catch (e) {}
            continue;
        }

        if (ref === 'Mau05_TRA_KQ_SAU' || ref === 'Mau05Catalog.TraKqSau') {
            try {
                const data: any[] = await prisma.$queryRaw`
                    SELECT DISTINCT "MA_DICH_VU"
                    FROM "Mau05Catalog"
                    WHERE "isActive" = true AND "tra_ket_qua_sau" = true AND "MA_DICH_VU" IS NOT NULL
                `;
                result[ref] = new Set(data.map((d: any) => d.MA_DICH_VU ? String(d.MA_DICH_VU).trim() : '').filter(Boolean));
            } catch (e) {}
            continue;
        }

        if (ref === 'Mau06_MA_MAY' || ref === 'Mau06Catalog.MA_MAY' || ref === 'Mau06.MA_MAY') {
            try {
                const data: any[] = await prisma.$queryRaw`
                    SELECT DISTINCT "MA_MAY" 
                    FROM "Mau06Catalog" 
                    WHERE "isActive" = true AND "MA_MAY" IS NOT NULL
                `;
                result[ref] = new Set(data.map((d: any) => d.MA_MAY ? String(d.MA_MAY).trim() : '').filter(Boolean));
            } catch (e) {}
            continue;
        }
        
        if (ref === 'BedCatalog.MaKhoa_MaGiuong') {
            try {
                const data = await prisma.bedCatalog.findMany({ select: { ma_khoa: true, ma_giuong: true } });
                result[ref] = new Set(data.filter((d: any) => d.ma_khoa && d.ma_giuong).map((d: any) => `${d.ma_khoa}_${d.ma_giuong}`));
            } catch (e) {}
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
                result[ref] = new Set(validCCHNs);
            } catch (e) {}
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
                
                result[ref] = codes;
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
                result[ref] = new Set(validCCHNs);
            } catch (e) {}
            continue;
        }

        if (ref === 'ICD10_PL1_TT25' || ref === 'ICD10_PL2_TT01') {
            try {
                const isPl1 = ref === 'ICD10_PL1_TT25';
                const data = await prisma.icd10Catalog.findMany({
                    where: isPl1
                        ? { is_phu_luc_1_tt25: true, isActive: true }
                        : { is_phu_luc_2_tt25: true, isActive: true },
                    select: { ma_chi_tiet: true, ten_benh: true }
                });
                const codeSet = new Set<string>();
                for (const d of data) {
                    const raw = String(d.ma_chi_tiet || d.ten_benh || '').trim().toUpperCase();
                    if (!raw) continue;
                    codeSet.add(raw);
                    const clean = raw.replace(/[†*]/g, '').trim();
                    if (clean) codeSet.add(clean);
                }
                result[ref] = codeSet;
            } catch (e) {}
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
                        select: { [keyCol]: true, [relName]: { select: { [relCol]: true } } }
                    });
                    result[ref] = new Set(data.filter((d: any) => d[keyCol] && d[relName]).map((d: any) => `${d[keyCol]}:::${d[relName][relCol]}`));
                } else {
                    const data = await (prisma as any)[modelName].findMany({
                        select: { [keyCol]: true, [valCol]: true }
                    });
                    result[ref] = new Set(data.filter((d: any) => d[keyCol]).map((d: any) => `${d[keyCol]}:::${d[valCol]}`));
                }
            } else {
                const data = await (prisma as any)[modelName].findMany({ select: { [column]: true } });
                result[ref] = new Set(data.map((d: any) => d[column]).filter((v: any) => v !== null && v !== undefined).map(String));
            }
        } catch (err) {}
    }

    return result;
}
