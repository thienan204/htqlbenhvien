import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { authorizeMau06Action, normalizeMaDichVuList } from '../_auth';
import {
    findLinkedCatalogsForMau06,
    getChangedMau06SyncFields,
    type LinkedSyncMode,
    syncMau06ToLinkedCatalogs,
} from '@/lib/asset-inventory/mau06-catalog-sync';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const auth = await authorizeMau06Action(request, 'EDIT');
        if (auth.errorResponse) return auth.errorResponse;

        const { id } = await params;
        if (!id) return NextResponse.json({ error: 'Missing ID' }, { status: 400 });

        const body = await request.json();
        const syncMode = body.sync_mode as LinkedSyncMode | undefined;

        const existing = await prisma.mau06Catalog.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy bản ghi Mẫu 06' }, { status: 404 });
        }

        const updateData: Record<string, unknown> = {};
        if (body.isActive !== undefined) updateData.isActive = Boolean(body.isActive);
        if (body.STT !== undefined) updateData.STT = body.STT ? Number(body.STT) : null;
        if (body.TEN_TB !== undefined) updateData.TEN_TB = body.TEN_TB ? String(body.TEN_TB).trim() : null;
        if (body.KY_HIEU !== undefined) updateData.KY_HIEU = body.KY_HIEU ? String(body.KY_HIEU).trim() : null;
        if (body.CONGTY_SX !== undefined) updateData.CONGTY_SX = body.CONGTY_SX ? String(body.CONGTY_SX).trim() : null;
        if (body.NUOC_SX !== undefined) updateData.NUOC_SX = body.NUOC_SX ? String(body.NUOC_SX).trim().substring(0, 100) : null;
        if (body.NAM_SX !== undefined) updateData.NAM_SX = body.NAM_SX ? Number(body.NAM_SX) : null;
        if (body.NAM_SD !== undefined) updateData.NAM_SD = body.NAM_SD ? Number(body.NAM_SD) : null;
        if (body.MA_MAY !== undefined) updateData.MA_MAY = body.MA_MAY ? String(body.MA_MAY).trim() : null;
        if (body.TEN_BV !== undefined) updateData.TEN_BV = body.TEN_BV ? String(body.TEN_BV).trim() : null;
        if (body.SO_LUU_HANH !== undefined) updateData.SO_LUU_HANH = body.SO_LUU_HANH ? String(body.SO_LUU_HANH).trim().substring(0, 20) : null;
        if (body.HD_TU !== undefined) updateData.HD_TU = body.HD_TU ? String(body.HD_TU).trim().substring(0, 8) : null;
        if (body.HD_DEN !== undefined) updateData.HD_DEN = body.HD_DEN ? String(body.HD_DEN).trim().substring(0, 8) : null;
        if (body.TU_NGAY !== undefined) updateData.TU_NGAY = body.TU_NGAY ? String(body.TU_NGAY).trim().substring(0, 8) : null;
        if (body.DEN_NGAY !== undefined) updateData.DEN_NGAY = body.DEN_NGAY ? String(body.DEN_NGAY).trim().substring(0, 8) : null;
        if (body.MA_CSKCB !== undefined) updateData.MA_CSKCB = body.MA_CSKCB ? String(body.MA_CSKCB).trim().substring(0, 5) : null;
        if (body.loai_may_code !== undefined) updateData.loai_may_code = body.loai_may_code ? String(body.loai_may_code).trim() : null;
        if (body.ma_dich_vu_thuc_hien !== undefined) updateData.ma_dich_vu_thuc_hien = normalizeMaDichVuList(body.ma_dich_vu_thuc_hien);

        const changedFields = getChangedMau06SyncFields(
            existing as unknown as Record<string, unknown>,
            updateData
        );

        const txResult = await prisma.$transaction(async (tx) => {
            const linkedCatalogs = await findLinkedCatalogsForMau06(tx, {
                id: existing.id,
                MA_MAY: existing.MA_MAY,
            });

            if (linkedCatalogs.length > 0 && changedFields.length > 0 && !syncMode) {
                return {
                    requiresSyncConfirm: true as const,
                    changedFields,
                    linkedCatalogs: linkedCatalogs.map((c) => ({
                        id: c.id,
                        code: c.code,
                        standard_name: c.standard_name,
                        ma_may_bhyt: c.ma_may_bhyt,
                        isActive: c.isActive,
                    })),
                };
            }

            const updated = await tx.mau06Catalog.update({
                where: { id },
                data: updateData,
            });

            let syncedCatalogs: Awaited<ReturnType<typeof syncMau06ToLinkedCatalogs>> = [];
            if (syncMode === 'BOTH' && linkedCatalogs.length > 0) {
                syncedCatalogs = await syncMau06ToLinkedCatalogs(tx, updated, linkedCatalogs);
            }

            return {
                requiresSyncConfirm: false as const,
                updated,
                syncedCatalogCount: syncedCatalogs.length,
                syncedCatalogs,
            };
        });

        if (txResult.requiresSyncConfirm) {
            return NextResponse.json(
                {
                    requiresSyncConfirm: true,
                    changedFields: txResult.changedFields,
                    linkedCatalogs: txResult.linkedCatalogs,
                    message: `Thiết bị này đang liên kết với ${txResult.linkedCatalogs.length} mục trong Danh mục Thiết bị chuẩn (/equipment-management/catalog). Bạn có muốn tự động cập nhật thay đổi sang Danh mục chuẩn không?`,
                },
                { status: 409 }
            );
        }

        return NextResponse.json({
            ...txResult.updated,
            syncedCatalogCount: txResult.syncedCatalogCount,
            syncedCatalogs: txResult.syncedCatalogs,
        });
    } catch (error) {
        console.error('Error updating mau06 catalog record:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const auth = await authorizeMau06Action(request, 'DELETE');
        if (auth.errorResponse) return auth.errorResponse;

        const { id } = await params;
        if (!id) return NextResponse.json({ error: 'Missing ID' }, { status: 400 });

        const { searchParams } = new URL(request.url);
        const confirmUnlink = searchParams.get('confirm_unlink') === 'true';

        const existing = await prisma.mau06Catalog.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy bản ghi Mẫu 06' }, { status: 404 });
        }

        const txResult = await prisma.$transaction(async (tx) => {
            const linked = await tx.assetInventoryCatalog.findMany({
                where: { mau06_id: id },
                select: { id: true, code: true, standard_name: true },
            });

            if (linked.length > 0 && !confirmUnlink) {
                return {
                    requiresUnlinkConfirm: true as const,
                    linkedCatalogs: linked,
                };
            }

            if (linked.length > 0) {
                await tx.assetInventoryCatalog.updateMany({
                    where: { mau06_id: id },
                    data: { mau06_id: null },
                });
            }

            await tx.mau06Catalog.delete({ where: { id } });
            return {
                requiresUnlinkConfirm: false as const,
                unlinkedCatalogCount: linked.length,
            };
        });

        if (txResult.requiresUnlinkConfirm) {
            return NextResponse.json(
                {
                    requiresUnlinkConfirm: true,
                    linkedCatalogs: txResult.linkedCatalogs,
                    message: `Thiết bị này đang liên kết với ${txResult.linkedCatalogs.length} mục ở Danh mục chuẩn (/equipment-management/catalog). Nếu xóa khỏi Mẫu 06, hệ thống sẽ tự gỡ liên kết mau06_id (giữ nguyên Danh mục chuẩn và dữ liệu Kho).`,
                },
                { status: 409 }
            );
        }

        return NextResponse.json({ success: true, unlinkedCatalogCount: txResult.unlinkedCatalogCount });
    } catch (error) {
        console.error('Error deleting mau06 catalog record:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
