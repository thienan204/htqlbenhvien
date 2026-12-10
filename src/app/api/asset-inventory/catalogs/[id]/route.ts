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
        const {
            standard_name,
            ten_bv,
            ma_may_bhyt,
            serial,
            nguon_so_huu,
            ky_hieu,
            hang_sx,
            nuoc_sx,
            nam_sx,
            so_luu_hanh,
            loai_thiet_bi,
            vattu_hay_tb,
            ten_ketoan,
            asset_domain,
            group_name,
            unit,
            aliases,
            description,
            isActive,
            sync_items_domain,
        } = body;

        const updated = await prisma.$transaction(async (tx) => {
            const cat = await tx.assetInventoryCatalog.update({
                where: { id },
                data: {
                    standard_name: standard_name !== undefined ? String(standard_name).trim() : undefined,
                    ten_bv: ten_bv !== undefined ? (ten_bv ? String(ten_bv).trim() : null) : undefined,
                    ma_may_bhyt: ma_may_bhyt !== undefined ? (ma_may_bhyt ? String(ma_may_bhyt) : null) : undefined,
                    serial: serial !== undefined ? (serial ? String(serial).trim() : null) : undefined,
                    nguon_so_huu: nguon_so_huu !== undefined ? (nguon_so_huu ? String(nguon_so_huu).trim() : null) : undefined,
                    ky_hieu: ky_hieu !== undefined ? (ky_hieu ? String(ky_hieu).trim() : null) : undefined,
                    hang_sx: hang_sx !== undefined ? (hang_sx ? String(hang_sx).trim() : null) : undefined,
                    nuoc_sx: nuoc_sx !== undefined ? (nuoc_sx ? String(nuoc_sx).trim() : null) : undefined,
                    nam_sx: nam_sx !== undefined ? (nam_sx ? Number(nam_sx) || null : null) : undefined,
                    so_luu_hanh: so_luu_hanh !== undefined ? (so_luu_hanh ? String(so_luu_hanh).trim() : null) : undefined,
                    loai_thiet_bi: loai_thiet_bi !== undefined ? (loai_thiet_bi ? String(loai_thiet_bi).trim() : null) : undefined,
                    vattu_hay_tb: vattu_hay_tb !== undefined ? (vattu_hay_tb ? String(vattu_hay_tb).trim() : null) : undefined,
                    ten_ketoan: ten_ketoan !== undefined ? (ten_ketoan ? String(ten_ketoan).trim() : null) : undefined,
                    asset_domain: asset_domain !== undefined ? asset_domain : undefined,
                    group_name: group_name !== undefined ? group_name : undefined,
                    unit: unit !== undefined ? unit : undefined,
                    aliases: Array.isArray(aliases) ? aliases.filter(Boolean) : undefined,
                    description: description !== undefined ? description : undefined,
                    isActive: isActive !== undefined ? Boolean(isActive) : undefined,
                },
            });

            if (sync_items_domain && asset_domain) {
                await tx.assetInventoryItem.updateMany({
                    where: { catalog_id: id, session: { is_locked: false } },
                    data: { asset_domain },
                });
            }

            return cat;
        });

        return NextResponse.json(updated);
    } catch (error: unknown) {
        console.error('Error updating catalog:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2025') {
            return NextResponse.json({ error: 'Không tìm thấy danh mục chuẩn' }, { status: 404 });
        }
        return NextResponse.json({ error: 'Lỗi cập nhật danh mục chuẩn' }, { status: 500 });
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
        await prisma.assetInventoryCatalog.delete({ where: { id } });
        return NextResponse.json({ message: 'Đã xóa danh mục chuẩn' });
    } catch (error: unknown) {
        console.error('Error deleting catalog:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2025') {
            return NextResponse.json({ error: 'Không tìm thấy danh mục chuẩn' }, { status: 404 });
        }
        return NextResponse.json({ error: 'Lỗi xóa danh mục chuẩn' }, { status: 500 });
    }
}

