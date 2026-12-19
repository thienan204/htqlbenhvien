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
            ky_hieu,
            hang_sx,
            asset_domain,
            mark_cleaned = true,
        } = body as {
            ids: string[];
            ten_vttb?: string;
            catalog_id?: string | null;
            new_catalog_name?: string;
            ky_hieu?: string;
            hang_sx?: string;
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
                select: {
                    id: true,
                    ten_goc: true,
                    asset_domain: true,
                    catalog_id: true,
                    kyhieu: true,
                    hang_nam_sx: true,
                },
            });

            if (targetRows.length === 0) {
                throw new Error('Không có dòng hợp lệ (chưa lưu vào kho) để chuẩn hóa');
            }

            let resolvedCatalogId = catalog_id || null;
            let resolvedName = '';
            let resolvedDomain = asset_domain;
            let resolvedCatalogModel: string | null = null;
            let resolvedCatalogBrandYear: string | null = null;
            let catalogCreated = false;

            if (new_catalog_name && new_catalog_name.trim()) {
                const domain = resolvedDomain || targetRows[0].asset_domain || 'HANH_CHINH';
                const stdName = new_catalog_name.trim();
                const incomingAliases = targetRows.map((r) => r.ten_goc);
                const cleanModel = ky_hieu?.trim() || null;
                const cleanBrand = hang_sx?.trim() || null;

                // Tái sử dụng nếu đã có danh mục cùng tên trong mảng chuyên môn để tránh trùng danh mục
                const existingCat = await tx.assetInventoryCatalog.findFirst({
                    where: {
                        standard_name: { equals: stdName, mode: 'insensitive' },
                        asset_domain: domain,
                    },
                });

                if (existingCat) {
                    const mergedAliases = Array.from(
                        new Set([...(existingCat.aliases || []), stdName, ...incomingAliases])
                    );
                    const updatedCat = await tx.assetInventoryCatalog.update({
                        where: { id: existingCat.id },
                        data: {
                            aliases: mergedAliases,
                            ...(cleanModel && !existingCat.ky_hieu ? { ky_hieu: cleanModel } : {}),
                            ...(cleanBrand && !existingCat.hang_sx ? { hang_sx: cleanBrand } : {}),
                        },
                    });
                    resolvedCatalogId = updatedCat.id;
                    resolvedName = updatedCat.standard_name;
                    resolvedDomain = updatedCat.asset_domain;
                    resolvedCatalogModel = updatedCat.ky_hieu || null;
                    resolvedCatalogBrandYear =
                        [updatedCat.hang_sx, updatedCat.nam_sx].filter(Boolean).join(' - ') || null;
                } else {
                    const aliases = Array.from(new Set([stdName, ...incomingAliases]));
                    const createdCat = await tx.assetInventoryCatalog.create({
                        data: {
                            code: `${domain}_${Date.now().toString(36).toUpperCase()}`,
                            standard_name: stdName,
                            asset_domain: domain,
                            ky_hieu: cleanModel,
                            hang_sx: cleanBrand,
                            aliases,
                        },
                    });
                    resolvedCatalogId = createdCat.id;
                    resolvedName = createdCat.standard_name;
                    resolvedDomain = createdCat.asset_domain;
                    resolvedCatalogModel = createdCat.ky_hieu || null;
                    resolvedCatalogBrandYear =
                        [createdCat.hang_sx, createdCat.nam_sx].filter(Boolean).join(' - ') || null;
                    catalogCreated = true;
                }
            } else if (resolvedCatalogId) {
                const foundCat = await tx.assetInventoryCatalog.findUnique({ where: { id: resolvedCatalogId } });
                if (!foundCat) {
                    throw new Error('Danh mục chuẩn được chọn không tồn tại trong /equipment-management/catalog');
                }
                const mergedAliases = Array.from(
                    new Set([...(foundCat.aliases || []), ...targetRows.map((r) => r.ten_goc)])
                );
                await tx.assetInventoryCatalog.update({
                    where: { id: foundCat.id },
                    data: { aliases: mergedAliases },
                });
                resolvedName = foundCat.standard_name;
                if (!resolvedDomain) resolvedDomain = foundCat.asset_domain;
                resolvedCatalogModel = foundCat.ky_hieu || null;
                resolvedCatalogBrandYear =
                    [foundCat.hang_sx, foundCat.nam_sx].filter(Boolean).join(' - ') || null;
            } else if (ten_vttb && ten_vttb.trim()) {
                throw new Error(
                    'Không hỗ trợ chuẩn hóa tên tự do ngoài Danh mục chuẩn. Vui lòng chọn Danh mục từ /equipment-management/catalog hoặc tạo Danh mục chuẩn mới.'
                );
            } else if (mark_cleaned) {
                const missingCount = targetRows.filter((r) => !r.catalog_id).length;
                if (missingCount > 0) {
                    throw new Error(
                        `Có ${missingCount} dòng chưa gắn Danh mục chuẩn (trong /equipment-management/catalog). Vui lòng gắn Danh mục chuẩn trước khi đánh dấu Đã chuẩn hóa.`
                    );
                }
            }

            const updateData: Prisma.AssetEquipmentStagingUncheckedUpdateManyInput = {};
            if (resolvedName) updateData.ten_vttb = resolvedName;
            if (resolvedCatalogId) updateData.catalog_id = resolvedCatalogId;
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

            // Auto-fill Model & Hãng/Năm SX từ Danh mục chuẩn chỉ cho những dòng đang bị trống
            if (resolvedCatalogModel) {
                const emptyModelIds = targetRows.filter((r) => !r.kyhieu).map((r) => r.id);
                if (emptyModelIds.length > 0) {
                    await tx.assetEquipmentStaging.updateMany({
                        where: { id: { in: emptyModelIds } },
                        data: { kyhieu: resolvedCatalogModel },
                    });
                }
            }
            if (resolvedCatalogBrandYear) {
                const emptyBrandIds = targetRows.filter((r) => !r.hang_nam_sx).map((r) => r.id);
                if (emptyBrandIds.length > 0) {
                    await tx.assetEquipmentStaging.updateMany({
                        where: { id: { in: emptyBrandIds } },
                        data: { hang_nam_sx: resolvedCatalogBrandYear },
                    });
                }
            }

            return { count: updated.count, standardName: resolvedName || null, catalogCreated };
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
