import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export const dynamic = 'force-dynamic';

// GET: Xem trước các mục Danh mục chuẩn VTYT (AssetInventoryCatalog) sẽ đẩy sang Mau06Catalog
export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const idsParam = searchParams.get('ids');
        const onlyUnlinked = searchParams.get('only_unlinked') === 'true';

        const selectedIds = idsParam ? idsParam.split(',').map((s) => s.trim()).filter(Boolean) : [];

        const [catalogs, mau06Rows] = await Promise.all([
            prisma.assetInventoryCatalog.findMany({
                where: {
                    asset_domain: 'VTYT',
                    ...(selectedIds.length > 0 ? { id: { in: selectedIds } } : {}),
                    ...(onlyUnlinked ? { mau06_id: null } : {}),
                },
                orderBy: [{ standard_name: 'asc' }],
            }),
            prisma.mau06Catalog.findMany({
                select: {
                    id: true,
                    MA_MAY: true,
                    TEN_TB: true,
                    TEN_BV: true,
                    KY_HIEU: true,
                    CONGTY_SX: true,
                    isActive: true,
                },
            }),
        ]);

        const mau06ById = new Map(mau06Rows.map((m) => [m.id, m]));
        const mau06ByMaMay = new Map(mau06Rows.filter((m) => m.MA_MAY).map((m) => [m.MA_MAY!, m]));

        const rows = catalogs.map((cat) => {
            const matched =
                (cat.mau06_id ? mau06ById.get(cat.mau06_id) : undefined) ||
                (cat.ma_may_bhyt ? mau06ByMaMay.get(cat.ma_may_bhyt) : undefined);

            const maMayChanged = Boolean(
                matched && cat.ma_may_bhyt && matched.MA_MAY && matched.MA_MAY !== cat.ma_may_bhyt
            );

            return {
                catalog_id: cat.id,
                code: cat.code,
                standard_name: cat.standard_name,
                ten_bv: cat.ten_bv || '',
                ma_may_bhyt: cat.ma_may_bhyt || '',
                ky_hieu: cat.ky_hieu || '',
                hang_sx: cat.hang_sx || '',
                nuoc_sx: cat.nuoc_sx || '',
                nam_sx: cat.nam_sx,
                so_luu_hanh: cat.so_luu_hanh || '',
                isActive: cat.isActive,
                matched_mau06_id: matched?.id || null,
                old_mau06_ma_may: matched?.MA_MAY || null,
                old_mau06_ten_tb: matched?.TEN_TB || null,
                ma_may_changed: maMayChanged,
                action_type: matched ? 'UPDATE' : 'CREATE',
            };
        });

        return NextResponse.json({
            total: rows.length,
            createCount: rows.filter((r) => r.action_type === 'CREATE').length,
            updateCount: rows.filter((r) => r.action_type === 'UPDATE').length,
            maMayChangeCount: rows.filter((r) => r.ma_may_changed).length,
            rows,
        });
    } catch (error) {
        console.error('Error previewing Catalog -> Mau06 sync:', error);
        return NextResponse.json({ error: 'Lỗi xem trước đồng bộ sang Mẫu 06' }, { status: 500 });
    }
}

// POST: Đồng bộ từ Danh mục chuẩn VTYT (AssetInventoryCatalog) sang Mau06Catalog & gắn lại mau06_id
export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json().catch(() => ({}));
        const {
            catalog_ids,
            only_unlinked = false,
            update_existing = true,
        } = body as {
            catalog_ids?: string[];
            only_unlinked?: boolean;
            update_existing?: boolean;
        };

        const [catalogs, mau06Rows] = await Promise.all([
            prisma.assetInventoryCatalog.findMany({
                where: {
                    asset_domain: 'VTYT',
                    ...(Array.isArray(catalog_ids) && catalog_ids.length > 0 ? { id: { in: catalog_ids } } : {}),
                    ...(only_unlinked ? { mau06_id: null } : {}),
                },
                orderBy: [{ standard_name: 'asc' }],
            }),
            prisma.mau06Catalog.findMany({
                select: { id: true, MA_MAY: true, TEN_BV: true, KY_HIEU: true, CONGTY_SX: true, NUOC_SX: true, NAM_SX: true, SO_LUU_HANH: true },
            }),
        ]);

        if (catalogs.length === 0) {
            return NextResponse.json({ error: 'Không có danh mục VTYT nào để đẩy sang Mẫu 06' }, { status: 400 });
        }

        const mau06ById = new Map(mau06Rows.map((m) => [m.id, m]));
        const mau06ByMaMay = new Map(mau06Rows.filter((m) => m.MA_MAY).map((m) => [m.MA_MAY!, m]));

        const result = await prisma.$transaction(async (tx) => {
            let createdCount = 0;
            let updatedCount = 0;
            let skippedCount = 0;

            for (const cat of catalogs) {
                const matched =
                    (cat.mau06_id ? mau06ById.get(cat.mau06_id) : undefined) ||
                    (cat.ma_may_bhyt ? mau06ByMaMay.get(cat.ma_may_bhyt) : undefined);

                let targetMau06Id: string;
                if (matched) {
                    if (!update_existing) {
                        if (cat.mau06_id !== matched.id) {
                            await tx.assetInventoryCatalog.update({
                                where: { id: cat.id },
                                data: { mau06_id: matched.id },
                            });
                        }
                        skippedCount++;
                        continue;
                    }
                    const updatedM06 = await tx.mau06Catalog.update({
                        where: { id: matched.id },
                        data: {
                            TEN_TB: cat.standard_name,
                            TEN_BV: cat.ten_bv ?? matched.TEN_BV,
                            ...(cat.ma_may_bhyt ? { MA_MAY: cat.ma_may_bhyt } : {}),
                            KY_HIEU: cat.ky_hieu ?? matched.KY_HIEU,
                            CONGTY_SX: cat.hang_sx ?? matched.CONGTY_SX,
                            NUOC_SX: cat.nuoc_sx ? cat.nuoc_sx.slice(0, 100) : matched.NUOC_SX,
                            NAM_SX: cat.nam_sx ?? matched.NAM_SX,
                            SO_LUU_HANH: cat.so_luu_hanh ? cat.so_luu_hanh.slice(0, 20) : matched.SO_LUU_HANH,
                            isActive: cat.isActive,
                        },
                    });
                    targetMau06Id = updatedM06.id;
                    updatedCount++;
                } else {
                    const createdM06 = await tx.mau06Catalog.create({
                        data: {
                            MA_MAY: cat.ma_may_bhyt || null,
                            TEN_TB: cat.standard_name,
                            TEN_BV: cat.ten_bv || null,
                            KY_HIEU: cat.ky_hieu || null,
                            CONGTY_SX: cat.hang_sx || null,
                            NUOC_SX: cat.nuoc_sx ? cat.nuoc_sx.slice(0, 100) : null,
                            NAM_SX: cat.nam_sx ?? null,
                            SO_LUU_HANH: cat.so_luu_hanh ? cat.so_luu_hanh.slice(0, 20) : null,
                            isActive: cat.isActive,
                        },
                    });
                    targetMau06Id = createdM06.id;
                    createdCount++;
                }

                if (cat.mau06_id !== targetMau06Id) {
                    await tx.assetInventoryCatalog.update({
                        where: { id: cat.id },
                        data: { mau06_id: targetMau06Id },
                    });
                }
            }

            return { createdCount, updatedCount, skippedCount };
        });

        return NextResponse.json({
            message: `Đã đồng bộ Danh mục VTYT sang Mẫu 06: thêm mới ${result.createdCount}, cập nhật ${result.updatedCount}${result.skippedCount > 0 ? `, giữ nguyên ${result.skippedCount}` : ''}.`,
            ...result,
        });
    } catch (error: unknown) {
        console.error('Error syncing Catalog to Mau06:', error);
        const message = error instanceof Error ? error.message : 'Lỗi khi đẩy Danh mục VTYT sang Mẫu 06';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}

