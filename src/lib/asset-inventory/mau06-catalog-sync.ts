import { Prisma } from '@prisma/client';

export type LinkedSyncMode = 'BOTH' | 'ONLY_SOURCE';

export interface LinkedCatalogSummary {
    id: string;
    code: string;
    standard_name: string;
    ma_may_bhyt: string | null;
    isActive: boolean;
}

export interface LinkedMau06Summary {
    id: string;
    MA_MAY: string | null;
    TEN_TB: string | null;
    TEN_BV: string | null;
    isActive: boolean;
}

const MAU06_FIELD_LABELS: Record<string, string> = {
    TEN_TB: 'Tên thiết bị (TEN_TB)',
    TEN_BV: 'Tên Bệnh viện / HIS',
    MA_MAY: 'Mã máy BHYT (MA_MAY)',
    KY_HIEU: 'Ký hiệu / Model',
    CONGTY_SX: 'Hãng sản xuất',
    NUOC_SX: 'Nước sản xuất',
    NAM_SX: 'Năm sản xuất',
    SO_LUU_HANH: 'Số lưu hành',
    isActive: 'Trạng thái sử dụng',
};

const CATALOG_FIELD_LABELS: Record<string, string> = {
    standard_name: 'Tên chính (TEN_TB)',
    ten_bv: 'Tên Bệnh viện / HIS',
    ma_may_bhyt: 'Mã máy BHYT (MA_MAY)',
    ky_hieu: 'Ký hiệu / Model',
    hang_sx: 'Hãng sản xuất',
    nuoc_sx: 'Nước sản xuất',
    nam_sx: 'Năm sản xuất',
    so_luu_hanh: 'Số lưu hành',
    isActive: 'Trạng thái sử dụng',
};

function normVal(v: unknown): string | number | boolean | null {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v === 'boolean' || typeof v === 'number') return v;
    return String(v);
}

export function getChangedMau06SyncFields(
    current: Record<string, unknown>,
    patch: Record<string, unknown>
): string[] {
    const changed: string[] = [];
    for (const [key, label] of Object.entries(MAU06_FIELD_LABELS)) {
        if (patch[key] !== undefined && normVal(current[key]) !== normVal(patch[key])) {
            changed.push(label);
        }
    }
    return changed;
}

export function getChangedCatalogSyncFields(
    current: Record<string, unknown>,
    patch: Record<string, unknown>
): string[] {
    const changed: string[] = [];
    for (const [key, label] of Object.entries(CATALOG_FIELD_LABELS)) {
        if (patch[key] !== undefined && normVal(current[key]) !== normVal(patch[key])) {
            changed.push(label);
        }
    }
    return changed;
}

export async function findLinkedCatalogsForMau06(
    tx: Prisma.TransactionClient,
    mau06: { id: string; MA_MAY: string | null }
) {
    return tx.assetInventoryCatalog.findMany({
        where: {
            OR: [
                { mau06_id: mau06.id },
                ...(mau06.MA_MAY ? [{ ma_may_bhyt: mau06.MA_MAY, asset_domain: 'VTYT' }] : []),
            ],
        },
        select: {
            id: true,
            code: true,
            standard_name: true,
            ma_may_bhyt: true,
            isActive: true,
            aliases: true,
            system_category_id: true,
        },
    });
}

export async function syncMau06ToLinkedCatalogs(
    tx: Prisma.TransactionClient,
    updatedMau06: {
        id: string;
        TEN_TB: string | null;
        TEN_BV: string | null;
        MA_MAY: string | null;
        KY_HIEU: string | null;
        CONGTY_SX: string | null;
        NUOC_SX: string | null;
        NAM_SX: number | null;
        SO_LUU_HANH: string | null;
        loai_may_code: string | null;
        isActive: boolean;
    },
    linkedCatalogs: Array<{
        id: string;
        code: string;
        standard_name: string;
        aliases: string[];
        system_category_id: string | null;
    }>
): Promise<LinkedCatalogSummary[]> {
    const updatedList: LinkedCatalogSummary[] = [];
    const tenTb = (updatedMau06.TEN_TB || updatedMau06.MA_MAY || '').trim();

    for (const cat of linkedCatalogs) {
        const nextAliases = Array.from(
            new Set([
                ...(cat.aliases || []),
                ...(tenTb ? [tenTb] : []),
                ...(updatedMau06.TEN_BV ? [updatedMau06.TEN_BV] : []),
            ])
        );

        const nextCat = await tx.assetInventoryCatalog.update({
            where: { id: cat.id },
            data: {
                ...(tenTb ? { standard_name: tenTb } : {}),
                ten_bv: updatedMau06.TEN_BV,
                ma_may_bhyt: updatedMau06.MA_MAY,
                ky_hieu: updatedMau06.KY_HIEU,
                hang_sx: updatedMau06.CONGTY_SX,
                nuoc_sx: updatedMau06.NUOC_SX,
                nam_sx: updatedMau06.NAM_SX,
                so_luu_hanh: updatedMau06.SO_LUU_HANH,
                isActive: updatedMau06.isActive,
                mau06_id: updatedMau06.id,
                aliases: nextAliases,
            },
            select: {
                id: true,
                code: true,
                standard_name: true,
                ma_may_bhyt: true,
                isActive: true,
            },
        });

        if (cat.system_category_id && tenTb) {
            await tx.systemCategory.updateMany({
                where: { id: cat.system_category_id },
                data: {
                    name: tenTb,
                    isActive: updatedMau06.isActive,
                },
            });
        }

        updatedList.push(nextCat);
    }

    return updatedList;
}

export async function syncCatalogToLinkedMau06(
    tx: Prisma.TransactionClient,
    updatedCatalog: {
        mau06_id: string | null;
        standard_name: string;
        ten_bv: string | null;
        ma_may_bhyt: string | null;
        ky_hieu: string | null;
        hang_sx: string | null;
        nuoc_sx: string | null;
        nam_sx: number | null;
        so_luu_hanh: string | null;
        isActive: boolean;
    }
): Promise<LinkedMau06Summary | null> {
    if (!updatedCatalog.mau06_id) return null;

    const existingMau06 = await tx.mau06Catalog.findUnique({
        where: { id: updatedCatalog.mau06_id },
        select: { id: true, MA_MAY: true },
    });
    if (!existingMau06) return null;

    return tx.mau06Catalog.update({
        where: { id: existingMau06.id },
        data: {
            TEN_TB: updatedCatalog.standard_name,
            TEN_BV: updatedCatalog.ten_bv,
            ...(updatedCatalog.ma_may_bhyt !== null ? { MA_MAY: updatedCatalog.ma_may_bhyt } : {}),
            KY_HIEU: updatedCatalog.ky_hieu,
            CONGTY_SX: updatedCatalog.hang_sx,
            NUOC_SX: updatedCatalog.nuoc_sx ? updatedCatalog.nuoc_sx.slice(0, 100) : null,
            NAM_SX: updatedCatalog.nam_sx,
            SO_LUU_HANH: updatedCatalog.so_luu_hanh ? updatedCatalog.so_luu_hanh.slice(0, 20) : null,
            isActive: updatedCatalog.isActive,
        },
        select: {
            id: true,
            MA_MAY: true,
            TEN_TB: true,
            TEN_BV: true,
            isActive: true,
        },
    });
}

