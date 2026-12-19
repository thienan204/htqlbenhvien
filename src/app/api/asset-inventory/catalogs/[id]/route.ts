import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import {
    getChangedCatalogSyncFields,
    type LinkedSyncMode,
    syncCatalogToLinkedMau06,
} from '@/lib/asset-inventory/mau06-catalog-sync';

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
            sync_mode,
        } = body as Record<string, unknown> & { sync_mode?: LinkedSyncMode };

        const existing = await prisma.assetInventoryCatalog.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy danh mục chuẩn' }, { status: 404 });
        }

        const patchForSync: Record<string, unknown> = {
            standard_name: standard_name !== undefined ? String(standard_name).trim() : undefined,
            ten_bv: ten_bv !== undefined ? (ten_bv ? String(ten_bv).trim() : null) : undefined,
            ma_may_bhyt: ma_may_bhyt !== undefined ? (ma_may_bhyt ? String(ma_may_bhyt) : null) : undefined,
            ky_hieu: ky_hieu !== undefined ? (ky_hieu ? String(ky_hieu).trim() : null) : undefined,
            hang_sx: hang_sx !== undefined ? (hang_sx ? String(hang_sx).trim() : null) : undefined,
            nuoc_sx: nuoc_sx !== undefined ? (nuoc_sx ? String(nuoc_sx).trim() : null) : undefined,
            nam_sx: nam_sx !== undefined ? (nam_sx ? Number(nam_sx) || null : null) : undefined,
            so_luu_hanh: so_luu_hanh !== undefined ? (so_luu_hanh ? String(so_luu_hanh).trim() : null) : undefined,
            isActive: isActive !== undefined ? Boolean(isActive) : undefined,
        };

        const changedFields = existing.mau06_id
            ? getChangedCatalogSyncFields(existing as unknown as Record<string, unknown>, patchForSync)
            : [];

        const txResult = await prisma.$transaction(async (tx) => {
            if (existing.mau06_id && changedFields.length > 0 && !sync_mode) {
                const linkedMau06 = await tx.mau06Catalog.findUnique({
                    where: { id: existing.mau06_id },
                    select: { id: true, MA_MAY: true, TEN_TB: true, TEN_BV: true, isActive: true },
                });
                if (linkedMau06) {
                    return {
                        requiresSyncConfirm: true as const,
                        changedFields,
                        linkedMau06,
                    };
                }
            }

            const cat = await tx.assetInventoryCatalog.update({
                where: { id },
                data: {
                    standard_name: patchForSync.standard_name as string | undefined,
                    ten_bv: patchForSync.ten_bv as string | null | undefined,
                    ma_may_bhyt: patchForSync.ma_may_bhyt as string | null | undefined,
                    serial: serial !== undefined ? (serial ? String(serial).trim() : null) : undefined,
                    nguon_so_huu: nguon_so_huu !== undefined ? (nguon_so_huu ? String(nguon_so_huu).trim() : null) : undefined,
                    ky_hieu: patchForSync.ky_hieu as string | null | undefined,
                    hang_sx: patchForSync.hang_sx as string | null | undefined,
                    nuoc_sx: patchForSync.nuoc_sx as string | null | undefined,
                    nam_sx: patchForSync.nam_sx as number | null | undefined,
                    so_luu_hanh: patchForSync.so_luu_hanh as string | null | undefined,
                    loai_thiet_bi: loai_thiet_bi !== undefined ? (loai_thiet_bi ? String(loai_thiet_bi).trim() : null) : undefined,
                    vattu_hay_tb: vattu_hay_tb !== undefined ? (vattu_hay_tb ? String(vattu_hay_tb).trim() : null) : undefined,
                    ten_ketoan: ten_ketoan !== undefined ? (ten_ketoan ? String(ten_ketoan).trim() : null) : undefined,
                    asset_domain: asset_domain !== undefined ? String(asset_domain) : undefined,
                    group_name: group_name !== undefined ? (group_name as string | null) : undefined,
                    unit: unit !== undefined ? (unit as string | null) : undefined,
                    aliases: Array.isArray(aliases) ? aliases.filter(Boolean).map(String) : undefined,
                    description: description !== undefined ? (description as string | null) : undefined,
                    isActive: patchForSync.isActive as boolean | undefined,
                },
            });

            if (cat.system_category_id && (patchForSync.standard_name || patchForSync.isActive !== undefined)) {
                await tx.systemCategory.updateMany({
                    where: { id: cat.system_category_id },
                    data: {
                        ...(patchForSync.standard_name ? { name: String(patchForSync.standard_name) } : {}),
                        ...(patchForSync.isActive !== undefined ? { isActive: Boolean(patchForSync.isActive) } : {}),
                    },
                });
            }

            if (sync_items_domain && asset_domain) {
                await tx.assetInventoryItem.updateMany({
                    where: { catalog_id: id, session: { is_locked: false } },
                    data: { asset_domain: String(asset_domain) },
                });
            }

            let syncedMau06: Awaited<ReturnType<typeof syncCatalogToLinkedMau06>> = null;
            if (sync_mode === 'BOTH' && cat.mau06_id) {
                syncedMau06 = await syncCatalogToLinkedMau06(tx, cat);
            }

            return {
                requiresSyncConfirm: false as const,
                cat,
                syncedMau06,
            };
        });

        if (txResult.requiresSyncConfirm) {
            return NextResponse.json(
                {
                    requiresSyncConfirm: true,
                    changedFields: txResult.changedFields,
                    linkedMau06: txResult.linkedMau06,
                    message: `CẢNH BÁO BHYT: Danh mục này đang liên kết với Mẫu 06 (MA_MAY: ${txResult.linkedMau06.MA_MAY || 'Trống'}). Bạn có muốn tự động cập nhật thay đổi sang /mau06-catalog không?`,
                },
                { status: 409 }
            );
        }

        return NextResponse.json({
            ...txResult.cat,
            syncedMau06: txResult.syncedMau06,
        });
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

