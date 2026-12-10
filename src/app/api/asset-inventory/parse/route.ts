import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { normalizeVietnameseText, parseInventoryExcelBuffer } from '@/lib/asset-inventory/excel';

export async function POST(req: Request) {
    try {
        const formData = await req.formData();
        const file = formData.get('file') as File | null;

        if (!file) {
            return NextResponse.json({ error: 'Vui lòng chọn file Excel (.xlsx)' }, { status: 400 });
        }

        const arrayBuffer = await file.arrayBuffer();
        const parsed = await parseInventoryExcelBuffer(Buffer.from(arrayBuffer));

        const [departments, catalogs, teams] = await Promise.all([
            prisma.department.findMany({
                select: { ma_khoa: true, ten_khoa: true, ten_khoa_bv: true },
            }),
            prisma.assetInventoryCatalog.findMany({
                where: { isActive: true },
                select: { id: true, standard_name: true, asset_domain: true, aliases: true },
            }),
            prisma.assetInventoryTeam.findMany({
                where: { inventory_year: parsed.inventory_year, isActive: true },
                include: { members: { orderBy: { member_order: 'asc' } } },
            }),
        ]);

        // Đối chiếu tên khoa từ file với bảng Department
        let matched_ma_khoa: string | null = null;
        if (parsed.department_label) {
            const labelNorm = normalizeVietnameseText(parsed.department_label);
            const exact = departments.find(
                (d) =>
                    normalizeVietnameseText(d.ten_khoa) === labelNorm ||
                    (d.ten_khoa_bv && normalizeVietnameseText(d.ten_khoa_bv) === labelNorm)
            );
            const fuzzy =
                exact ||
                departments.find(
                    (d) =>
                        labelNorm.includes(normalizeVietnameseText(d.ten_khoa)) ||
                        normalizeVietnameseText(d.ten_khoa).includes(labelNorm)
                );
            if (fuzzy) matched_ma_khoa = fuzzy.ma_khoa;
        }

        // Đối chiếu Đoàn kiểm kê
        const teamNorm = normalizeVietnameseText(parsed.team_name);
        const matchedTeam =
            teams.find((t) => normalizeVietnameseText(t.team_name) === teamNorm) ||
            (matched_ma_khoa
                ? teams.find((t) => t.assigned_departments.includes(matched_ma_khoa!))
                : undefined);

        // Tự động ánh xạ Danh mục chuẩn thông qua aliases & standard_name
        const aliasLookup = new Map<string, { id: string; standard_name: string; asset_domain: any }>();
        catalogs.forEach((cat) => {
            aliasLookup.set(normalizeVietnameseText(cat.standard_name), {
                id: cat.id,
                standard_name: cat.standard_name,
                asset_domain: cat.asset_domain,
            });
            (cat.aliases || []).forEach((al) => {
                aliasLookup.set(normalizeVietnameseText(al), {
                    id: cat.id,
                    standard_name: cat.standard_name,
                    asset_domain: cat.asset_domain,
                });
            });
        });

        const enrichedItems = parsed.items.map((item) => {
            const normName = normalizeVietnameseText(item.ten_tscd);
            const normWithModel = item.model
                ? normalizeVietnameseText(`${item.ten_tscd} ${item.model}`)
                : '';
            const normWithBrand = item.hang_nam_sx
                ? normalizeVietnameseText(`${item.ten_tscd} ${item.hang_nam_sx}`)
                : '';

            const matchedCat =
                aliasLookup.get(normName) ||
                (normWithModel ? aliasLookup.get(normWithModel) : undefined) ||
                (normWithBrand ? aliasLookup.get(normWithBrand) : undefined);

            if (matchedCat) {
                return {
                    ...item,
                    catalog_id: matchedCat.id,
                    catalog_name: matchedCat.standard_name,
                    asset_domain: matchedCat.asset_domain,
                };
            }
            return item;
        });

        return NextResponse.json({
            ...parsed,
            file_name: file.name,
            matched_ma_khoa,
            matched_team_id: matchedTeam?.id || null,
            matched_team: matchedTeam || null,
            items: enrichedItems,
        });
    } catch (error: any) {
        console.error('Error parsing inventory excel:', error);
        return NextResponse.json(
            { error: error?.message || 'Không thể đọc file Excel kiểm kê' },
            { status: 400 }
        );
    }
}

