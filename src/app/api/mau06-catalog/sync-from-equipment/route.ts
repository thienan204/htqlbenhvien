import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export const dynamic = 'force-dynamic';

// GET: Preview các thiết bị thuộc mảng VTYT sẽ xuất/cập nhật sang Mẫu 06
export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const idsParam = searchParams.get('ids');
        const selectedIds = idsParam ? idsParam.split(',').map((s) => s.trim()).filter(Boolean) : [];

        const vtytCat = await prisma.systemCategory.findUnique({
            where: { type_code: { type: 'DANH_MUC_THIET_BI', code: 'DM_VTYT' } },
        });

        const [equipments, mau06Rows] = await Promise.all([
            prisma.equipment.findMany({
                where: {
                    ...(selectedIds.length > 0
                        ? { id: { in: selectedIds } }
                        : vtytCat
                          ? { category_id: vtytCat.id }
                          : {}),
                },
                include: {
                    warehouse: { include: { department: true } },
                },
                orderBy: { createdAt: 'desc' },
            }),
            prisma.mau06Catalog.findMany({
                select: { id: true, MA_MAY: true, TEN_TB: true, TEN_BV: true },
            }),
        ]);

        const mau06ById = new Map(mau06Rows.map((m) => [m.id, m]));
        const mau06ByMaMay = new Map(mau06Rows.filter((m) => m.MA_MAY).map((m) => [m.MA_MAY!, m]));

        const rows = equipments.map((eq) => {
            const maMayOut = (eq.ma_may_bhyt || eq.ma_vttb || '').trim();
            const matched =
                (eq.mau06_id ? mau06ById.get(eq.mau06_id) : undefined) ||
                (maMayOut ? mau06ByMaMay.get(maMayOut) : undefined);

            return {
                equipment_id: eq.id,
                ma_vttb: eq.ma_vttb,
                ma_may_out: maMayOut,
                ten_vttb: eq.ten_vttb,
                ten_bv: eq.ten_bv || '',
                kyhieu: eq.kyhieu || '',
                serial: eq.serial || '',
                so_luu_hanh: eq.so_luu_hanh || '',
                ma_khoa: eq.warehouse?.department_id || null,
                ten_khoa: eq.warehouse?.department?.ten_khoa || eq.warehouse?.name || '',
                matched_mau06_id: matched?.id || null,
                old_mau06_ma_may: matched?.MA_MAY || null,
                action_type: matched ? 'UPDATE' : 'CREATE',
            };
        });

        return NextResponse.json({
            total: rows.length,
            createCount: rows.filter((r) => r.action_type === 'CREATE').length,
            updateCount: rows.filter((r) => r.action_type === 'UPDATE').length,
            rows,
        });
    } catch (error) {
        console.error('Error previewing Equipment -> Mau06 sync:', error);
        return NextResponse.json({ error: 'Lỗi xem trước đồng bộ sang Mẫu 06' }, { status: 500 });
    }
}

// POST: Đẩy ngược các thiết bị VT-TBYT sang bảng Mau06Catalog & MachineLocationHistory (giữ nguyên văn MA_MAY)
export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json().catch(() => ({}));
        const { equipment_ids } = body as { equipment_ids?: string[] };

        const vtytCat = await prisma.systemCategory.findUnique({
            where: { type_code: { type: 'DANH_MUC_THIET_BI', code: 'DM_VTYT' } },
        });

        const [equipments, sysCats, mau06Rows] = await Promise.all([
            prisma.equipment.findMany({
                where: {
                    ...(Array.isArray(equipment_ids) && equipment_ids.length > 0
                        ? { id: { in: equipment_ids } }
                        : vtytCat
                          ? { category_id: vtytCat.id }
                          : {}),
                },
                include: {
                    warehouse: true,
                },
            }),
            prisma.systemCategory.findMany({
                where: { type: { in: ['HANG_SAN_XUAT', 'NUOC_SAN_XUAT', 'LOAI_MAY'] } },
            }),
            prisma.mau06Catalog.findMany(),
        ]);

        if (equipments.length === 0) {
            return NextResponse.json({ error: 'Không có thiết bị nào để xuất sang Mẫu 06' }, { status: 400 });
        }

        const sysCatById = new Map(sysCats.map((c) => [c.id, c]));
        const mau06ById = new Map(mau06Rows.map((m) => [m.id, m]));
        const mau06ByMaMay = new Map(mau06Rows.filter((m) => m.MA_MAY).map((m) => [m.MA_MAY!, m]));

        const result = await prisma.$transaction(async (tx) => {
            let createdCount = 0;
            let updatedCount = 0;

            for (const eq of equipments) {
                // Giữ nguyên văn ma_may_bhyt (không tự ghép đè, giữ nguyên dấu cách)
                const maMayOut = eq.ma_may_bhyt ?? eq.ma_vttb;
                const mfgName = eq.manufacturer_id ? sysCatById.get(eq.manufacturer_id)?.name || null : null;
                const countryName = eq.country_id ? sysCatById.get(eq.country_id)?.name || null : null;
                const loaiMayCode = eq.type_id ? sysCatById.get(eq.type_id)?.code || null : null;
                const namSx = eq.production_year_id ? parseInt(eq.production_year_id, 10) || null : null;

                const cf = (eq.custom_fields && typeof eq.custom_fields === 'object' ? eq.custom_fields : {}) as Record<string, unknown>;

                const matched =
                    (eq.mau06_id ? mau06ById.get(eq.mau06_id) : undefined) ||
                    (maMayOut ? mau06ByMaMay.get(maMayOut) : undefined);

                let targetMau06Id: string;
                if (matched) {
                    const updatedM06 = await tx.mau06Catalog.update({
                        where: { id: matched.id },
                        data: {
                            MA_MAY: maMayOut,
                            TEN_TB: eq.ten_vttb,
                            TEN_BV: eq.ten_bv || matched.TEN_BV,
                            KY_HIEU: eq.kyhieu || matched.KY_HIEU,
                            CONGTY_SX: mfgName || matched.CONGTY_SX,
                            NUOC_SX: countryName ? countryName.slice(0, 100) : matched.NUOC_SX,
                            NAM_SX: namSx ?? matched.NAM_SX,
                            SO_LUU_HANH: eq.so_luu_hanh ? eq.so_luu_hanh.slice(0, 20) : matched.SO_LUU_HANH,
                            loai_may_code: loaiMayCode || matched.loai_may_code,
                            isActive: eq.status !== 'THANH_LY',
                        },
                    });
                    targetMau06Id = updatedM06.id;
                    updatedCount++;
                } else {
                    const createdM06 = await tx.mau06Catalog.create({
                        data: {
                            MA_MAY: maMayOut,
                            TEN_TB: eq.ten_vttb,
                            TEN_BV: eq.ten_bv || null,
                            KY_HIEU: eq.kyhieu || null,
                            CONGTY_SX: mfgName,
                            NUOC_SX: countryName ? countryName.slice(0, 100) : null,
                            NAM_SX: namSx,
                            NAM_SD: typeof cf.nam_sd === 'number' ? cf.nam_sd : null,
                            SO_LUU_HANH: eq.so_luu_hanh ? eq.so_luu_hanh.slice(0, 20) : null,
                            loai_may_code: loaiMayCode || (typeof cf.loai_may_code === 'string' ? cf.loai_may_code : null),
                            ma_dich_vu_thuc_hien:
                                typeof cf.ma_dich_vu_thuc_hien === 'string' ? cf.ma_dich_vu_thuc_hien : null,
                            isActive: eq.status !== 'THANH_LY',
                        },
                    });
                    targetMau06Id = createdM06.id;
                    createdCount++;
                }

                if (!eq.mau06_id) {
                    await tx.equipment.update({
                        where: { id: eq.id },
                        data: { mau06_id: targetMau06Id },
                    });
                }

                // Đồng bộ vị trí khoa sang MachineLocationHistory theo MA_MAY mới
                const maKhoa = eq.warehouse?.department_id;
                if (maMayOut && maKhoa) {
                    const currentActiveLoc = await tx.machineLocationHistory.findFirst({
                        where: { ma_may: maMayOut, den_ngay: null },
                    });
                    if (!currentActiveLoc) {
                        await tx.machineLocationHistory.create({
                            data: {
                                ma_may: maMayOut,
                                ma_khoa: maKhoa,
                                tu_ngay: new Date(),
                                den_ngay: null,
                            },
                        });
                    } else if (currentActiveLoc.ma_khoa !== maKhoa) {
                        const now = new Date();
                        await tx.machineLocationHistory.update({
                            where: { id: currentActiveLoc.id },
                            data: { den_ngay: now },
                        });
                        await tx.machineLocationHistory.create({
                            data: {
                                ma_may: maMayOut,
                                ma_khoa: maKhoa,
                                tu_ngay: now,
                                den_ngay: null,
                            },
                        });
                    }
                }
            }

            return { createdCount, updatedCount };
        });

        return NextResponse.json({
            message: `Đã đồng bộ sang Mẫu 06: tạo mới ${result.createdCount} máy, cập nhật ${result.updatedCount} máy.`,
            ...result,
        });
    } catch (error: unknown) {
        console.error('Error syncing Equipment to Mau06:', error);
        const message = error instanceof Error ? error.message : 'Lỗi khi đồng bộ sang Mẫu 06';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}

