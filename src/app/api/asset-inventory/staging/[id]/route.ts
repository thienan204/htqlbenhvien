import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export async function PUT(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await params;
        const body = await req.json();

        const existing = await prisma.assetEquipmentStaging.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy dòng trong Bảng Tạm' }, { status: 404 });
        }

        if (existing.staging_status === 'COMMITTED' && body.action !== 'REOPEN') {
            return NextResponse.json(
                { error: 'Mục này đã lưu vào Kho chính thức, không thể sửa trên Bảng Tạm' },
                { status: 400 }
            );
        }

        const userDisplay = ctx.user.name || ctx.user.username;

        // Tách 1 dòng số lượng N thành N dòng số lượng 1 ngay trong Bảng Tạm để nhập Serial/Model riêng từng chiếc
        if (body.action === 'SPLIT_ROWS') {
            const qty = existing.quantity || 1;
            if (qty <= 1 || qty > 100) {
                return NextResponse.json(
                    { error: 'Chỉ tách được các dòng có số lượng từ 2 đến 100' },
                    { status: 400 }
                );
            }
            const perItemTotalPrice = existing.nguyen_gia ? Math.round(existing.nguyen_gia / qty) : 0;
            const perItemResidual = existing.gia_tri_con_lai ? Math.round(existing.gia_tri_con_lai / qty) : 0;

            await prisma.$transaction(async (tx) => {
                await tx.assetEquipmentStaging.update({
                    where: { id },
                    data: {
                        quantity: 1,
                        nguyen_gia: perItemTotalPrice,
                        gia_tri_con_lai: perItemResidual,
                        split_qr_on_sync: false,
                    },
                });

                const clones = [];
                for (let i = 1; i < qty; i++) {
                    clones.push({
                        session_id: existing.session_id,
                        inventory_item_id: existing.inventory_item_id,
                        ma_khoa: existing.ma_khoa,
                        inventory_year: existing.inventory_year,
                        catalog_id: existing.catalog_id,
                        asset_domain: existing.asset_domain,
                        group_name: existing.group_name,
                        ten_goc: existing.ten_goc,
                        ten_vttb: existing.ten_vttb,
                        kyhieu: existing.kyhieu,
                        serial: null,
                        hang_nam_sx: existing.hang_nam_sx,
                        donvitinh: existing.donvitinh,
                        noi_su_dung: existing.noi_su_dung,
                        quantity: 1,
                        dongia: existing.dongia,
                        nguyen_gia: perItemTotalPrice,
                        gia_tri_con_lai: perItemResidual,
                        status: existing.status,
                        ghi_chu: existing.ghi_chu,
                        co_qd_giao_quan_ly: existing.co_qd_giao_quan_ly,
                        split_qr_on_sync: false,
                        staging_status: existing.staging_status,
                        row_order: existing.row_order,
                    });
                }
                await tx.assetEquipmentStaging.createMany({ data: clones });
            });

            return NextResponse.json({ message: `Đã tách thành ${qty} dòng riêng trong Bảng Tạm` });
        }

        const nextCatalogId =
            body.catalog_id !== undefined ? body.catalog_id || null : existing.catalog_id;
        let nextStatus =
            body.staging_status !== undefined ? body.staging_status : existing.staging_status;

        // Nếu người dùng gỡ Danh mục chuẩn trên dòng Đã chuẩn hóa mà không truyền trạng thái, tự đưa về PENDING
        if (
            body.catalog_id !== undefined &&
            !nextCatalogId &&
            body.staging_status === undefined &&
            existing.staging_status === 'CLEANED'
        ) {
            nextStatus = 'PENDING';
        }

        if (nextStatus === 'CLEANED' && !nextCatalogId) {
            return NextResponse.json(
                {
                    error: 'Bắt buộc phải gắn "Danh mục chuẩn" (khai báo tại /equipment-management/catalog) trước khi đánh dấu Đã chuẩn hóa.',
                },
                { status: 400 }
            );
        }

        let resolvedCatalogName: string | undefined;
        let resolvedCatalogDomain: string | undefined;
        let resolvedCatalogModel: string | undefined;
        let resolvedCatalogBrandYear: string | undefined;
        if (body.catalog_id) {
            const foundCat = await prisma.assetInventoryCatalog.findUnique({
                where: { id: String(body.catalog_id) },
                select: {
                    id: true,
                    standard_name: true,
                    asset_domain: true,
                    ky_hieu: true,
                    hang_sx: true,
                    nam_sx: true,
                },
            });
            if (!foundCat) {
                return NextResponse.json(
                    { error: 'Danh mục chuẩn được chọn không tồn tại trong hệ thống' },
                    { status: 404 }
                );
            }
            resolvedCatalogName = foundCat.standard_name;
            resolvedCatalogDomain = foundCat.asset_domain;
            if (!existing.kyhieu && foundCat.ky_hieu) {
                resolvedCatalogModel = foundCat.ky_hieu;
            }
            const brandYear = [foundCat.hang_sx, foundCat.nam_sx].filter(Boolean).join(' - ');
            if (!existing.hang_nam_sx && brandYear) {
                resolvedCatalogBrandYear = brandYear;
            }
        }

        const updated = await prisma.assetEquipmentStaging.update({
            where: { id },
            data: {
                catalog_id: body.catalog_id !== undefined ? body.catalog_id || null : undefined,
                asset_domain:
                    body.asset_domain !== undefined ? body.asset_domain : resolvedCatalogDomain,
                group_name: body.group_name !== undefined ? body.group_name : undefined,
                ten_vttb:
                    resolvedCatalogName ??
                    (body.ten_vttb !== undefined ? String(body.ten_vttb).trim() : undefined),
                kyhieu:
                    body.kyhieu !== undefined ? body.kyhieu || null : resolvedCatalogModel,
                serial: body.serial !== undefined ? body.serial || null : undefined,
                hang_nam_sx:
                    body.hang_nam_sx !== undefined
                        ? body.hang_nam_sx || null
                        : resolvedCatalogBrandYear,
                donvitinh: body.donvitinh !== undefined ? body.donvitinh || null : undefined,
                noi_su_dung: body.noi_su_dung !== undefined ? body.noi_su_dung || null : undefined,
                quantity: body.quantity !== undefined ? Math.max(1, Number(body.quantity) || 1) : undefined,
                dongia: body.dongia !== undefined ? Number(body.dongia) || 0 : undefined,
                status: body.status !== undefined ? body.status : undefined,
                ghi_chu: body.ghi_chu !== undefined ? body.ghi_chu || null : undefined,
                split_qr_on_sync:
                    body.split_qr_on_sync !== undefined ? Boolean(body.split_qr_on_sync) : undefined,
                staging_status: nextStatus,
                cleaned_by:
                    nextStatus === 'CLEANED'
                        ? userDisplay
                        : nextStatus === 'PENDING'
                          ? null
                          : existing.cleaned_by,
                cleaned_at:
                    nextStatus === 'CLEANED'
                        ? new Date()
                        : nextStatus === 'PENDING'
                          ? null
                          : existing.cleaned_at,
            },
            include: {
                department: { select: { ma_khoa: true, ten_khoa: true } },
                catalog: { select: { id: true, code: true, standard_name: true, asset_domain: true } },
            },
        });

        return NextResponse.json(updated);
    } catch (error) {
        console.error('Error updating staging row:', error);
        return NextResponse.json({ error: 'Lỗi cập nhật dòng Bảng Tạm' }, { status: 500 });
    }
}

export async function DELETE(
    _req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await params;
        const existing = await prisma.assetEquipmentStaging.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy dòng trong Bảng Tạm' }, { status: 404 });
        }
        if (existing.staging_status === 'COMMITTED') {
            return NextResponse.json(
                { error: 'Mục này đã lưu vào Kho chính thức, không thể xóa từ Bảng Tạm' },
                { status: 400 }
            );
        }

        await prisma.assetEquipmentStaging.delete({ where: { id } });
        return NextResponse.json({ message: 'Đã xóa dòng khỏi Bảng Tạm' });
    } catch (error) {
        console.error('Error deleting staging row:', error);
        return NextResponse.json({ error: 'Lỗi xóa dòng Bảng Tạm' }, { status: 500 });
    }
}

