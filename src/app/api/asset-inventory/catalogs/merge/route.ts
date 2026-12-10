import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export const dynamic = 'force-dynamic';

// GET: Thống kê các tên tài sản gốc đang có tại các khoa để Admin dễ gom nhóm
export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const yearParam = searchParams.get('year');
        const onlyUnmapped = searchParams.get('unmapped') === 'true';

        const where: any = {};
        if (yearParam) {
            where.session = { inventory_year: Number(yearParam) };
        }
        if (onlyUnmapped) {
            where.catalog_id = null;
        }

        const items = await prisma.assetInventoryItem.findMany({
            where,
            select: {
                id: true,
                ten_tscd: true,
                model: true,
                hang_nam_sx: true,
                asset_domain: true,
                catalog_id: true,
                kk_so_luong: true,
                ma_khoa: true,
                catalog: { select: { id: true, standard_name: true, asset_domain: true } },
                session: {
                    select: {
                        inventory_year: true,
                        is_locked: true,
                        department: { select: { ten_khoa: true } },
                    },
                },
            },
        });

        const groupMap = new Map<
            string,
            {
                key: string;
                ten_tscd: string;
                asset_domain: string;
                catalog_id: string | null;
                catalog_name: string | null;
                row_count: number;
                total_kk_qty: number;
                departments: Set<string>;
                models: Set<string>;
                has_locked: boolean;
            }
        >();

        items.forEach((it) => {
            const rawName = (it.ten_tscd || '').trim();
            const mapKey = `${rawName.toLowerCase()}__${it.catalog_id || 'NONE'}__${it.asset_domain}`;
            const cur = groupMap.get(mapKey) || {
                key: mapKey,
                ten_tscd: rawName,
                asset_domain: it.asset_domain,
                catalog_id: it.catalog_id,
                catalog_name: it.catalog?.standard_name || null,
                row_count: 0,
                total_kk_qty: 0,
                departments: new Set<string>(),
                models: new Set<string>(),
                has_locked: false,
            };

            cur.row_count += 1;
            cur.total_kk_qty += it.kk_so_luong || 0;
            cur.departments.add(it.session?.department?.ten_khoa || it.ma_khoa);
            if (it.model) cur.models.add(it.model);
            if (it.session?.is_locked) cur.has_locked = true;
            groupMap.set(mapKey, cur);
        });

        const result = Array.from(groupMap.values())
            .map((g) => ({
                key: g.key,
                ten_tscd: g.ten_tscd,
                asset_domain: g.asset_domain,
                catalog_id: g.catalog_id,
                catalog_name: g.catalog_name,
                row_count: g.row_count,
                total_kk_qty: g.total_kk_qty,
                department_count: g.departments.size,
                departments: Array.from(g.departments),
                models: Array.from(g.models),
                has_locked: g.has_locked,
            }))
            .sort((a, b) => b.department_count - a.department_count || a.ten_tscd.localeCompare(b.ten_tscd));

        return NextResponse.json(result);
    } catch (error) {
        console.error('Error fetching raw asset name groups:', error);
        return NextResponse.json({ error: 'Lỗi thống kê tên tài sản để gom nhóm' }, { status: 500 });
    }
}

// POST: Gộp nhiều tên biến thể ở các khoa về 1 Danh mục chuẩn duy nhất
export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json();
        const {
            source_names = [],
            target_catalog_id,
            new_catalog,
            year,
            include_locked = false,
        } = body;

        const cleanNames = (Array.isArray(source_names) ? source_names : [])
            .map((s: any) => String(s || '').trim())
            .filter(Boolean);

        if (cleanNames.length === 0) {
            return NextResponse.json({ error: 'Vui lòng chọn ít nhất 1 tên tài sản để gộp' }, { status: 400 });
        }

        if (!target_catalog_id && !new_catalog?.standard_name) {
            return NextResponse.json({ error: 'Vui lòng chọn danh mục chuẩn đích hoặc nhập tên danh mục mới' }, { status: 400 });
        }

        const result = await prisma.$transaction(async (tx) => {
            let targetCatalog;

            if (target_catalog_id) {
                targetCatalog = await tx.assetInventoryCatalog.findUnique({
                    where: { id: target_catalog_id },
                });
                if (!targetCatalog) {
                    throw new Error('Không tìm thấy danh mục chuẩn đích');
                }
                const mergedAliases = Array.from(new Set([...(targetCatalog.aliases || []), ...cleanNames]));
                targetCatalog = await tx.assetInventoryCatalog.update({
                    where: { id: targetCatalog.id },
                    data: { aliases: mergedAliases },
                });
            } else {
                const domain = new_catalog.asset_domain || 'HANH_CHINH';
                const stdName = String(new_catalog.standard_name).trim();
                const mergedAliases = Array.from(new Set([stdName, ...cleanNames]));
                targetCatalog = await tx.assetInventoryCatalog.create({
                    data: {
                        code: `${domain}_${Date.now().toString(36).toUpperCase()}`,
                        standard_name: stdName,
                        asset_domain: domain,
                        group_name: new_catalog.group_name || null,
                        unit: new_catalog.unit || null,
                        aliases: mergedAliases,
                    },
                });
            }

            const itemWhere: any = {
                ten_tscd: { in: cleanNames },
                session: {
                    ...(year ? { inventory_year: Number(year) } : {}),
                    ...(!include_locked ? { is_locked: false } : {}),
                },
            };

            const updateRes = await tx.assetInventoryItem.updateMany({
                where: itemWhere,
                data: {
                    catalog_id: targetCatalog.id,
                    asset_domain: targetCatalog.asset_domain,
                },
            });

            return {
                catalog: targetCatalog,
                updatedCount: updateRes.count,
            };
        });

        return NextResponse.json({
            message: `Đã gộp ${result.updatedCount} dòng tài sản vào danh mục "${result.catalog.standard_name}"`,
            ...result,
        });
    } catch (error: any) {
        console.error('Error merging catalogs:', error);
        return NextResponse.json({ error: error?.message || 'Lỗi khi gộp danh mục' }, { status: 500 });
    }
}

