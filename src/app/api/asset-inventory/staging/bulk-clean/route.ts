import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json();
        const {
            ids = [],
            ten_vttb,
            catalog_id,
            new_catalog_name,
            asset_domain,
            mark_cleaned = true,
        } = body as {
            ids: string[];
            ten_vttb?: string;
            catalog_id?: string | null;
            new_catalog_name?: string;
            asset_domain?: string;
            mark_cleaned?: boolean;
        };

        if (!Array.isArray(ids) || ids.length === 0) {
            return NextResponse.json({ error: 'Vui lòng chọn ít nhất 1 dòng trong Bảng Tạm' }, { status: 400 });
        }

        const userDisplay = ctx.user.name || ctx.user.username;

        const result = await prisma.$transaction(async (tx) => {
            const targetRows = await tx.assetEquipmentStaging.findMany({
                where: { id: { in: ids }, staging_status: { not: 'COMMITTED' } },
                select: { id: true, ten_goc: true, asset_domain: true },
            });

            if (targetRows.length === 0) {
                throw new Error('Không có dòng hợp lệ (chưa lưu vào kho) để chuẩn hóa');
            }

            let resolvedCatalogId = catalog_id || null;
            let resolvedName = ten_vttb ? ten_vttb.trim() : '';
            let resolvedDomain = asset_domain;

            if (new_catalog_name && new_catalog_name.trim()) {
                const domain = resolvedDomain || targetRows[0].asset_domain || 'HANH_CHINH';
                const stdName = new_catalog_name.trim();
                const aliases = Array.from(new Set([stdName, ...targetRows.map((r) => r.ten_goc)]));
                const createdCat = await tx.assetInventoryCatalog.create({
                    data: {
                        code: `${domain}_${Date.now().toString(36).toUpperCase()}`,
                        standard_name: stdName,
                        asset_domain: domain,
                        aliases,
                    },
                });
                resolvedCatalogId = createdCat.id;
                if (!resolvedName) resolvedName = createdCat.standard_name;
                resolvedDomain = createdCat.asset_domain;
            } else if (resolvedCatalogId) {
                const foundCat = await tx.assetInventoryCatalog.findUnique({ where: { id: resolvedCatalogId } });
                if (foundCat) {
                    const mergedAliases = Array.from(
                        new Set([...(foundCat.aliases || []), ...targetRows.map((r) => r.ten_goc)])
                    );
                    await tx.assetInventoryCatalog.update({
                        where: { id: foundCat.id },
                        data: { aliases: mergedAliases },
                    });
                    if (!resolvedName) resolvedName = foundCat.standard_name;
                    if (!resolvedDomain) resolvedDomain = foundCat.asset_domain;
                }
            }

            const updateData: Prisma.AssetEquipmentStagingUncheckedUpdateManyInput = {};
            if (resolvedName) updateData.ten_vttb = resolvedName;
            if (resolvedCatalogId !== undefined) updateData.catalog_id = resolvedCatalogId;
            if (resolvedDomain) updateData.asset_domain = resolvedDomain;
            if (mark_cleaned) {
                updateData.staging_status = 'CLEANED';
                updateData.cleaned_by = userDisplay;
                updateData.cleaned_at = new Date();
            }

            const updated = await tx.assetEquipmentStaging.updateMany({
                where: { id: { in: targetRows.map((r) => r.id) } },
                data: updateData,
            });

            return { count: updated.count, standardName: resolvedName || null };
        });

        return NextResponse.json({
            message: `Đã chuẩn hóa ${result.count} dòng trong Bảng Tạm${result.standardName ? ` thành "${result.standardName}"` : ''}.`,
            ...result,
        });
    } catch (error: unknown) {
        console.error('Error bulk cleaning staging:', error);
        const message = error instanceof Error ? error.message : 'Lỗi chuẩn hóa hàng loạt';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
