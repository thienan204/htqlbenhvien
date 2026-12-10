import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const domain = searchParams.get('domain');
        const yearParam = searchParams.get('year');

        const where: Prisma.AssetInventoryCatalogWhereInput = {};
        if (domain && domain !== 'ALL') {
            where.asset_domain = domain;
        }

        const catalogs = await prisma.assetInventoryCatalog.findMany({
            where,
            include: {
                items: {
                    where: yearParam ? { session: { inventory_year: Number(yearParam) } } : undefined,
                    select: {
                        id: true,
                        ma_khoa: true,
                        kt_so_luong: true,
                        kk_so_luong: true,
                        kk_nguyen_gia: true,
                        session: {
                            select: {
                                inventory_year: true,
                                department: { select: { ten_khoa: true } },
                            },
                        },
                    },
                },
            },
            orderBy: [{ asset_domain: 'asc' }, { standard_name: 'asc' }],
        });

        const formatted = catalogs.map((cat) => {
            const deptMap = new Map<string, { ma_khoa: string; ten_khoa: string; kk_so_luong: number; kt_so_luong: number; kk_nguyen_gia: number }>();
            let totalKtQty = 0;
            let totalKkQty = 0;
            let totalKkVal = 0;

            cat.items.forEach((it) => {
                totalKtQty += it.kt_so_luong || 0;
                totalKkQty += it.kk_so_luong || 0;
                totalKkVal += it.kk_nguyen_gia || 0;

                const cur = deptMap.get(it.ma_khoa) || {
                    ma_khoa: it.ma_khoa,
                    ten_khoa: it.session?.department?.ten_khoa || it.ma_khoa,
                    kk_so_luong: 0,
                    kt_so_luong: 0,
                    kk_nguyen_gia: 0,
                };
                cur.kk_so_luong += it.kk_so_luong || 0;
                cur.kt_so_luong += it.kt_so_luong || 0;
                cur.kk_nguyen_gia += it.kk_nguyen_gia || 0;
                deptMap.set(it.ma_khoa, cur);
            });

            return {
                id: cat.id,
                code: cat.code,
                standard_name: cat.standard_name,
                ten_bv: cat.ten_bv,
                ma_may_bhyt: cat.ma_may_bhyt,
                serial: cat.serial,
                nguon_so_huu: cat.nguon_so_huu,
                ky_hieu: cat.ky_hieu,
                hang_sx: cat.hang_sx,
                nuoc_sx: cat.nuoc_sx,
                nam_sx: cat.nam_sx,
                so_luu_hanh: cat.so_luu_hanh,
                mau06_id: cat.mau06_id,
                loai_thiet_bi: cat.loai_thiet_bi,
                vattu_hay_tb: cat.vattu_hay_tb,
                ten_ketoan: cat.ten_ketoan,
                asset_domain: cat.asset_domain,
                group_name: cat.group_name,
                unit: cat.unit,
                aliases: cat.aliases,
                description: cat.description,
                system_category_id: cat.system_category_id,
                isActive: cat.isActive,
                item_count: cat.items.length,
                department_count: deptMap.size,
                total_kt_qty: totalKtQty,
                total_kk_qty: totalKkQty,
                total_kk_nguyen_gia: totalKkVal,
                departments_breakdown: Array.from(deptMap.values()),
            };
        });

        return NextResponse.json(formatted);
    } catch (error) {
        console.error('Error fetching catalogs:', error);
        return NextResponse.json({ error: 'Lỗi tải danh mục tài sản chuẩn' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json();
        const {
            code,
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
        } = body;

        if (!standard_name || !String(standard_name).trim()) {
            return NextResponse.json({ error: 'Thiếu tên danh mục chuẩn' }, { status: 400 });
        }

        const domain = asset_domain || 'HANH_CHINH';
        const finalCode =
            (code && String(code).trim()) ||
            `${domain}_${Date.now().toString(36).toUpperCase()}`;

        const created = await prisma.assetInventoryCatalog.create({
            data: {
                code: finalCode,
                standard_name: String(standard_name).trim(),
                ten_bv: ten_bv ? String(ten_bv).trim() : null,
                ma_may_bhyt: ma_may_bhyt ? String(ma_may_bhyt) : null,
                serial: serial ? String(serial).trim() : null,
                nguon_so_huu: nguon_so_huu ? String(nguon_so_huu).trim() : null,
                ky_hieu: ky_hieu ? String(ky_hieu).trim() : null,
                hang_sx: hang_sx ? String(hang_sx).trim() : null,
                nuoc_sx: nuoc_sx ? String(nuoc_sx).trim() : null,
                nam_sx: nam_sx ? Number(nam_sx) || null : null,
                so_luu_hanh: so_luu_hanh ? String(so_luu_hanh).trim() : null,
                loai_thiet_bi: loai_thiet_bi ? String(loai_thiet_bi).trim() : null,
                vattu_hay_tb: vattu_hay_tb ? String(vattu_hay_tb).trim() : null,
                ten_ketoan: ten_ketoan ? String(ten_ketoan).trim() : null,
                asset_domain: domain,
                group_name: group_name || null,
                unit: unit || null,
                aliases: Array.isArray(aliases) ? aliases.filter(Boolean) : [String(standard_name).trim()],
                description: description || null,
            },
        });

        return NextResponse.json(created, { status: 201 });
    } catch (error: unknown) {
        console.error('Error creating catalog:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2002') {
            return NextResponse.json({ error: 'Mã danh mục chuẩn đã tồn tại' }, { status: 400 });
        }
        return NextResponse.json({ error: 'Lỗi tạo danh mục chuẩn' }, { status: 500 });
    }
}

