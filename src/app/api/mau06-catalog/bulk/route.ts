import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { authorizeMau06Action, normalizeMaDichVuList } from '../_auth';
import { createDeleteSnapshot, SnapshotLimitError } from '@/lib/deleteProtection';
import type { LinkedSyncMode } from '@/lib/asset-inventory/mau06-catalog-sync';

export async function PUT(request: Request) {
    try {
        const auth = await authorizeMau06Action(request, 'EDIT');
        if (auth.errorResponse) return auth.errorResponse;

        const { ids, isActive, ma_dich_vu_thuc_hien, mergeMode, sync_mode } = (await request.json()) as {
            ids: string[];
            isActive?: boolean;
            ma_dich_vu_thuc_hien?: unknown;
            mergeMode?: string;
            sync_mode?: LinkedSyncMode;
        };
        
        if (!Array.isArray(ids) || ids.length === 0) {
            return NextResponse.json({ error: 'Invalid input, ids must be a non-empty array' }, { status: 400 });
        }

        // Nếu gắn hàng loạt Mã dịch vụ thực hiện cho các thiết bị đã chọn
        if (ma_dich_vu_thuc_hien !== undefined) {
            const incomingCodes = normalizeMaDichVuList(ma_dich_vu_thuc_hien);
            if (mergeMode === 'APPEND' && incomingCodes) {
                const incomingArr = incomingCodes.split(',').map(s => s.trim()).filter(Boolean);
                const records = await prisma.mau06Catalog.findMany({
                    where: { id: { in: ids } },
                    select: { id: true, ma_dich_vu_thuc_hien: true }
                });
                await prisma.$transaction(
                    records.map(rec => {
                        const existingArr = rec.ma_dich_vu_thuc_hien
                            ? rec.ma_dich_vu_thuc_hien.split(/[;,\n]+/).map(s => s.trim()).filter(Boolean)
                            : [];
                        const merged = normalizeMaDichVuList([...existingArr, ...incomingArr]);
                        return prisma.mau06Catalog.update({
                            where: { id: rec.id },
                            data: { ma_dich_vu_thuc_hien: merged }
                        });
                    })
                );
                return NextResponse.json({ success: true, count: records.length });
            }

            const result = await prisma.mau06Catalog.updateMany({
                where: { id: { in: ids } },
                data: { ma_dich_vu_thuc_hien: incomingCodes }
            });
            return NextResponse.json({ success: true, count: result.count });
        }

        const linkedCatalogs = await prisma.assetInventoryCatalog.findMany({
            where: { mau06_id: { in: ids } },
            select: { id: true, code: true, standard_name: true, system_category_id: true },
        });

        if (linkedCatalogs.length > 0 && !sync_mode) {
            return NextResponse.json(
                {
                    requiresSyncConfirm: true,
                    linkedCatalogs,
                    message: `Có ${linkedCatalogs.length} mục trong Danh mục Thiết bị chuẩn đang liên kết với các dòng đã chọn. Bạn có muốn tự động cập nhật trạng thái hoạt động sang Danh mục chuẩn không?`,
                },
                { status: 409 }
            );
        }

        const txResult = await prisma.$transaction(async (tx) => {
            const updated = await tx.mau06Catalog.updateMany({
                where: { id: { in: ids } },
                data: { isActive: Boolean(isActive) },
            });

            let syncedCatalogCount = 0;
            if (sync_mode === 'BOTH' && linkedCatalogs.length > 0) {
                const catUpdate = await tx.assetInventoryCatalog.updateMany({
                    where: { id: { in: linkedCatalogs.map((c) => c.id) } },
                    data: { isActive: Boolean(isActive) },
                });
                syncedCatalogCount = catUpdate.count;
                const sysIds = linkedCatalogs.map((c) => c.system_category_id).filter((x): x is string => Boolean(x));
                if (sysIds.length > 0) {
                    await tx.systemCategory.updateMany({
                        where: { id: { in: sysIds } },
                        data: { isActive: Boolean(isActive) },
                    });
                }
            }

            return { count: updated.count, syncedCatalogCount };
        });

        return NextResponse.json({ success: true, ...txResult });
    } catch (error) {
        console.error('Error in bulk update:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function DELETE(request: Request) {
    try {
        const auth = await authorizeMau06Action(request, 'DELETE');
        if (auth.errorResponse) return auth.errorResponse;

        const { ids, confirm_unlink } = (await request.json()) as {
            ids: string[];
            confirm_unlink?: boolean;
        };
        
        if (!Array.isArray(ids) || ids.length === 0) {
            return NextResponse.json({ error: 'Danh sách ID không hợp lệ' }, { status: 400 });
        }

        const linkedCatalogs = await prisma.assetInventoryCatalog.findMany({
            where: { mau06_id: { in: ids } },
            select: { id: true, code: true, standard_name: true },
        });
        if (linkedCatalogs.length > 0 && !confirm_unlink) {
            return NextResponse.json(
                {
                    requiresUnlinkConfirm: true,
                    linkedCatalogs,
                    message: `Có ${linkedCatalogs.length} mục ở Danh mục chuẩn (/equipment-management/catalog) đang liên kết với các thiết bị này. Khi xóa khỏi Mẫu 06, hệ thống sẽ gỡ liên kết mau06_id (không xóa Danh mục chuẩn).`,
                },
                { status: 409 }
            );
        }

        const result = await prisma.$transaction(
            async (tx) => {
                const targetRows = await tx.mau06Catalog.findMany({ where: { id: { in: ids } } });
                const snap = await createDeleteSnapshot({
                    tx,
                    tableName: 'Mau06Catalog',
                    displayName: `Mẫu 06 (Xóa ${targetRows.length} thiết bị đã chọn)`,
                    actionType: 'BULK_DELETE',
                    filterSummary: `${ids.length} dòng đã chọn`,
                    recordsCount: targetRows.length,
                    data: targetRows,
                    user: auth.user,
                });
                if (linkedCatalogs.length > 0) {
                    await tx.assetInventoryCatalog.updateMany({
                        where: { mau06_id: { in: ids } },
                        data: { mau06_id: null },
                    });
                }
                const deleted = await tx.mau06Catalog.deleteMany({
                    where: { id: { in: ids } }
                });
                return { count: deleted.count, unlinkedCatalogCount: linkedCatalogs.length, snapshotId: snap.snapshotId };
            },
            { timeout: 30000 }
        );

        return NextResponse.json({ success: true, ...result });
    } catch (error) {
        console.error('Error in bulk delete mau06 catalog:', error);
        if (error instanceof SnapshotLimitError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
