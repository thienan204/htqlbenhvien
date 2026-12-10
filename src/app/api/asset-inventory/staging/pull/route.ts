import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { canAccessDepartment, getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import { normalizeVietnameseText } from '@/lib/asset-inventory/excel';

export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json().catch(() => ({}));
        const {
            session_id,
            inventory_year,
            ma_khoa,
            overwrite_uncommitted = false,
        } = body as {
            session_id?: string;
            inventory_year?: number;
            ma_khoa?: string;
            overwrite_uncommitted?: boolean;
        };

        let sessions;
        if (session_id) {
            const one = await prisma.assetInventorySession.findUnique({
                where: { id: session_id },
                include: {
                    items: { orderBy: { row_order: 'asc' }, include: { catalog: true } },
                },
            });
            if (!one) {
                return NextResponse.json({ error: 'Không tìm thấy biên bản kiểm kê' }, { status: 404 });
            }
            if (!canAccessDepartment(ctx, one.ma_khoa)) {
                return NextResponse.json({ error: 'Không có quyền kéo dữ liệu của khoa khác' }, { status: 403 });
            }
            sessions = [one];
        } else {
            const targetYear = Number(inventory_year) || 2026;
            if (!ctx.isAdmin && (!ma_khoa || !canAccessDepartment(ctx, ma_khoa))) {
                return NextResponse.json({ error: 'Chỉ Admin mới có quyền kéo hàng loạt nhiều khoa' }, { status: 403 });
            }
            sessions = await prisma.assetInventorySession.findMany({
                where: {
                    inventory_year: targetYear,
                    batch_code: 'MAIN',
                    ...(ma_khoa && ma_khoa !== 'ALL' ? { ma_khoa } : {}),
                },
                include: {
                    items: { orderBy: { row_order: 'asc' }, include: { catalog: true } },
                },
            });
        }

        if (sessions.length === 0) {
            return NextResponse.json({ error: 'Chưa có biên bản kiểm kê nào để đưa vào Bảng Tạm' }, { status: 404 });
        }

        let createdCount = 0;
        let skippedCount = 0;

        await prisma.$transaction(async (tx) => {
            for (const sess of sessions) {
                if (overwrite_uncommitted) {
                    await tx.assetEquipmentStaging.deleteMany({
                        where: {
                            session_id: sess.id,
                            staging_status: { in: ['PENDING', 'CLEANED'] },
                        },
                    });
                }

                const existingRows = await tx.assetEquipmentStaging.findMany({
                    where: { session_id: sess.id },
                    select: { inventory_item_id: true },
                });
                const existingItemIds = new Set(existingRows.map((r) => r.inventory_item_id).filter(Boolean));

                const validItems = sess.items.filter((it) => (it.kk_so_luong || 0) > 0);
                const toCreate = validItems.filter((it) => !existingItemIds.has(it.id));
                skippedCount += validItems.length - toCreate.length;

                if (toCreate.length > 0) {
                    await tx.assetEquipmentStaging.createMany({
                        data: toCreate.map((it, idx) => {
                            const qty = Math.max(1, Math.round(it.kk_so_luong || 1));
                            const unitPrice =
                                qty > 0 && it.kk_nguyen_gia > 0
                                    ? Math.round(it.kk_nguyen_gia / qty)
                                    : it.kk_nguyen_gia || null;
                            const noteNorm = normalizeVietnameseText(it.ghi_chu || '');
                            const status = noteNorm.includes('hong') ? 'BAO_HONG' : 'DANG_SU_DUNG';

                            return {
                                session_id: sess.id,
                                inventory_item_id: it.id,
                                ma_khoa: sess.ma_khoa,
                                inventory_year: sess.inventory_year,
                                catalog_id: it.catalog_id,
                                asset_domain: it.asset_domain || 'HANH_CHINH',
                                group_name: it.group_name,
                                ten_goc: it.ten_tscd,
                                ten_vttb: it.catalog?.standard_name || it.ten_tscd,
                                kyhieu: it.model,
                                serial: it.serial_number,
                                hang_nam_sx: it.hang_nam_sx,
                                noi_su_dung: it.noi_su_dung,
                                quantity: qty,
                                dongia: unitPrice,
                                nguyen_gia: it.kk_nguyen_gia || 0,
                                gia_tri_con_lai: it.kk_gia_tri_con_lai || 0,
                                status,
                                ghi_chu: it.ghi_chu,
                                co_qd_giao_quan_ly: it.co_qd_giao_quan_ly,
                                split_qr_on_sync: Boolean(it.split_qr_on_sync),
                                staging_status: 'PENDING',
                                row_order: it.row_order ?? idx,
                            };
                        }),
                    });
                    createdCount += toCreate.length;
                }
            }
        });

        return NextResponse.json({
            message: `Đã đưa ${createdCount} mục từ ${sessions.length} biên bản vào Bảng Tạm Chuẩn hóa${skippedCount > 0 ? ` (bỏ qua ${skippedCount} mục đã có sẵn trong Bảng Tạm)` : ''}.`,
            createdCount,
            skippedCount,
            sessionCount: sessions.length,
        });
    } catch (error) {
        console.error('Error pulling into staging:', error);
        return NextResponse.json({ error: 'Lỗi khi đưa dữ liệu vào Bảng Tạm' }, { status: 500 });
    }
}

