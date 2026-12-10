import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { canAccessDepartment, getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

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

        const existing = await prisma.assetInventoryItem.findUnique({
            where: { id },
            include: { session: true },
        });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy tài sản' }, { status: 404 });
        }
        if (!canAccessDepartment(ctx, existing.ma_khoa)) {
            return NextResponse.json({ error: 'Không có quyền sửa dữ liệu của khoa khác' }, { status: 403 });
        }
        if (existing.session.is_locked) {
            return NextResponse.json({ error: 'Biên bản đã KHÓA SỔ, không thể chỉnh sửa' }, { status: 403 });
        }

        const ktSl = body.kt_so_luong !== undefined ? Number(body.kt_so_luong) || 0 : existing.kt_so_luong;
        const ktNg = body.kt_nguyen_gia !== undefined ? Number(body.kt_nguyen_gia) || 0 : existing.kt_nguyen_gia;
        const ktGt = body.kt_gia_tri_con_lai !== undefined ? Number(body.kt_gia_tri_con_lai) || 0 : existing.kt_gia_tri_con_lai;
        const kkSl = body.kk_so_luong !== undefined ? Number(body.kk_so_luong) || 0 : existing.kk_so_luong;
        const kkNg = body.kk_nguyen_gia !== undefined ? Number(body.kk_nguyen_gia) || 0 : existing.kk_nguyen_gia;
        const kkGt = body.kk_gia_tri_con_lai !== undefined ? Number(body.kk_gia_tri_con_lai) || 0 : existing.kk_gia_tri_con_lai;

        const updated = await prisma.assetInventoryItem.update({
            where: { id },
            data: {
                catalog_id: body.catalog_id !== undefined ? body.catalog_id || null : undefined,
                asset_domain: body.asset_domain !== undefined ? body.asset_domain : undefined,
                group_name: body.group_name !== undefined ? body.group_name : undefined,
                stt: body.stt !== undefined ? body.stt : undefined,
                ten_tscd: body.ten_tscd !== undefined ? String(body.ten_tscd).trim() : undefined,
                model: body.model !== undefined ? body.model || null : undefined,
                serial_number: body.serial_number !== undefined ? body.serial_number || null : undefined,
                hang_nam_sx: body.hang_nam_sx !== undefined ? body.hang_nam_sx || null : undefined,
                noi_su_dung: body.noi_su_dung !== undefined ? body.noi_su_dung || null : undefined,
                kt_so_luong: ktSl,
                kt_nguyen_gia: ktNg,
                kt_gia_tri_con_lai: ktGt,
                kk_so_luong: kkSl,
                kk_nguyen_gia: kkNg,
                kk_gia_tri_con_lai: kkGt,
                cl_so_luong: kkSl - ktSl,
                cl_nguyen_gia: kkNg - ktNg,
                cl_gia_tri_con_lai: kkGt - ktGt,
                ghi_chu: body.ghi_chu !== undefined ? body.ghi_chu || null : undefined,
                co_qd_giao_quan_ly: body.co_qd_giao_quan_ly !== undefined ? body.co_qd_giao_quan_ly || null : undefined,
                split_qr_on_sync: body.split_qr_on_sync !== undefined ? Boolean(body.split_qr_on_sync) : undefined,
            },
            include: {
                catalog: { select: { id: true, code: true, standard_name: true, asset_domain: true } },
            },
        });

        return NextResponse.json(updated);
    } catch (error) {
        console.error('Error updating inventory item:', error);
        return NextResponse.json({ error: 'Lỗi cập nhật tài sản' }, { status: 500 });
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
        const existing = await prisma.assetInventoryItem.findUnique({
            where: { id },
            include: { session: true },
        });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy tài sản' }, { status: 404 });
        }
        if (!canAccessDepartment(ctx, existing.ma_khoa)) {
            return NextResponse.json({ error: 'Không có quyền xóa dữ liệu của khoa khác' }, { status: 403 });
        }
        if (existing.session.is_locked) {
            return NextResponse.json({ error: 'Biên bản đã KHÓA SỔ, không thể xóa' }, { status: 403 });
        }

        await prisma.assetInventoryItem.delete({ where: { id } });
        return NextResponse.json({ message: 'Đã xóa dòng tài sản' });
    } catch (error) {
        console.error('Error deleting inventory item:', error);
        return NextResponse.json({ error: 'Lỗi xóa tài sản' }, { status: 500 });
    }
}

