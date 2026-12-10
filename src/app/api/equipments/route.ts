import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
    getEquipmentAuthContext,
    requireAuthResponse,
    requireManagerResponse,
} from '@/lib/equipment-management/auth';
import { recordStockLedgerEntries } from '@/lib/equipment-management/ledger';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { searchParams } = new URL(req.url);
        const warehouseId = searchParams.get('warehouse_id');
        const departmentId = searchParams.get('department_id');
        const categoryId = searchParams.get('category_id');
        const catalogId = searchParams.get('catalog_id');
        const assetDomain = searchParams.get('asset_domain');
        const status = searchParams.get('status');
        const search = searchParams.get('search')?.trim();
        const availableOnly = searchParams.get('available_only') === 'true';

        const pageParam = searchParams.get('page');
        const pageSizeParam = searchParams.get('pageSize');

        const whereClause: Prisma.EquipmentWhereInput = {
            is_deleted: false,
        };

        if (warehouseId && warehouseId !== 'ALL') {
            whereClause.warehouse_id = warehouseId;
        }
        if (categoryId && categoryId !== 'ALL') {
            whereClause.category_id = categoryId;
        }
        if (catalogId && catalogId !== 'ALL') {
            whereClause.catalog_id = catalogId;
        }
        if (assetDomain && assetDomain !== 'ALL') {
            whereClause.asset_domain = assetDomain;
        }
        if (status && status !== 'ALL') {
            whereClause.status = status;
        }
        if (availableOnly) {
            whereClause.quantity = { gt: 0 };
            whereClause.status = { in: ['TRONG_KHO', 'DANG_SU_DUNG'] };
        }

        // Bắt buộc giới hạn theo khoa của user nếu không phải Admin/Phòng quản lý thiết bị
        if (!ctx.isEquipmentManager) {
            whereClause.warehouse = {
                department_id: ctx.ma_khoa || '__NO_DEPARTMENT__',
            };
        } else if (departmentId && departmentId !== 'ALL') {
            whereClause.warehouse = {
                department_id: departmentId,
            };
        }

        if (search) {
            whereClause.OR = [
                { ma_vttb: { contains: search, mode: 'insensitive' } },
                { ten_vttb: { contains: search, mode: 'insensitive' } },
                { ten_bv: { contains: search, mode: 'insensitive' } },
                { serial: { contains: search, mode: 'insensitive' } },
                { ma_may_bhyt: { contains: search, mode: 'insensitive' } },
                { kyhieu: { contains: search, mode: 'insensitive' } },
            ];
        }

        const includeClause = {
            warehouse: {
                select: {
                    id: true,
                    code: true,
                    name: true,
                    warehouse_type: true,
                    department_id: true,
                    department: { select: { ma_khoa: true, ten_khoa: true } },
                },
            },
            catalog: {
                select: { id: true, code: true, standard_name: true, asset_domain: true },
            },
        };

        if (pageParam) {
            const page = Math.max(1, Number(pageParam) || 1);
            const pageSize = Math.min(200, Math.max(10, Number(pageSizeParam) || 20));
            const skip = (page - 1) * pageSize;

            const [items, total, agg] = await Promise.all([
                prisma.equipment.findMany({
                    where: whereClause,
                    include: includeClause,
                    orderBy: { createdAt: 'desc' },
                    skip,
                    take: pageSize,
                }),
                prisma.equipment.count({ where: whereClause }),
                prisma.equipment.aggregate({
                    where: whereClause,
                    _sum: { quantity: true },
                }),
            ]);

            return NextResponse.json({
                items,
                total,
                page,
                pageSize,
                totalQuantity: agg._sum.quantity || 0,
            });
        }

        // Tương thích ngược với các màn hình hiện tại chưa bật phân trang
        const equipments = await prisma.equipment.findMany({
            where: whereClause,
            include: includeClause,
            orderBy: { createdAt: 'desc' },
            take: 2000,
        });

        return NextResponse.json(equipments);
    } catch (error) {
        console.error('Error fetching equipments:', error);
        return NextResponse.json({ error: 'Lỗi tải danh sách thiết bị' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const mgrErr = requireManagerResponse(ctx);
        if (mgrErr) return mgrErr;

        const body = await req.json();
        const {
            ma_vttb,
            ten_vttb,
            catalog_id,
            asset_domain,
            category_id,
            group_id,
            type_id,
            warehouse_id,
            status,
            quantity,
            serial,
            quanly_serial,
            kyhieu,
            donvitinh,
            dongia,
            vat,
            dongia_vat,
            ten_bv,
            ma_may_bhyt,
            nguon_so_huu,
            so_luu_hanh,
            mau06_id,
            vattu_hay_tb,
            ten_ketoan,
            bao_hanh,
            ngay_bdbh,
            ngay_ktbh,
            pp_tinh_khauhao,
            thoigian_khauhao,
            custom_fields,
        } = body as Record<string, unknown>;

        if (!ma_vttb || !warehouse_id) {
            return NextResponse.json(
                { error: 'Thiếu Mã thiết bị hoặc Kho lưu trữ.' },
                { status: 400 }
            );
        }

        const catId = typeof catalog_id === 'string' && catalog_id ? catalog_id : null;
        const catalogRecord = catId
            ? await prisma.assetInventoryCatalog.findUnique({ where: { id: catId } })
            : null;

        const finalName =
            (typeof ten_vttb === 'string' && ten_vttb.trim()) ||
            catalogRecord?.standard_name ||
            '';
        if (!finalName) {
            return NextResponse.json(
                { error: 'Vui lòng chọn từ Danh mục chuẩn hoặc nhập Tên thiết bị.' },
                { status: 400 }
            );
        }

        const qty = Math.max(1, Number(quantity) || 1);
        const priceVat =
            dongia_vat !== undefined && dongia_vat !== null
                ? Number(dongia_vat)
                : dongia !== undefined && dongia !== null
                  ? Number(dongia)
                  : null;
        const qrCode = crypto.randomUUID();
        const now = new Date();

        const equipment = await prisma.$transaction(async (tx) => {
            const created = await tx.equipment.create({
                data: {
                    ma_vttb: String(ma_vttb).trim(),
                    ten_vttb: finalName,
                    qr_code: qrCode,
                    catalog_id: catalogRecord?.id || null,
                    asset_domain:
                        (typeof asset_domain === 'string' && asset_domain) ||
                        catalogRecord?.asset_domain ||
                        null,
                    source_origin: 'NHAP_MOI',
                    opening_quantity: qty,
                    category_id: typeof category_id === 'string' ? category_id : null,
                    group_id: typeof group_id === 'string' ? group_id : null,
                    type_id: typeof type_id === 'string' ? type_id : null,
                    warehouse_id: String(warehouse_id),
                    status: typeof status === 'string' && status ? status : 'TRONG_KHO',
                    quantity: qty,
                    serial:
                        (typeof serial === 'string' && serial.trim()) ||
                        catalogRecord?.serial ||
                        null,
                    quanly_serial: Boolean(quanly_serial || serial || catalogRecord?.serial),
                    kyhieu:
                        (typeof kyhieu === 'string' && kyhieu.trim()) ||
                        catalogRecord?.ky_hieu ||
                        null,
                    donvitinh:
                        (typeof donvitinh === 'string' && donvitinh.trim()) ||
                        catalogRecord?.unit ||
                        null,
                    dongia: dongia !== undefined && dongia !== null ? Number(dongia) : null,
                    vat: vat !== undefined && vat !== null ? Number(vat) : null,
                    dongia_vat: priceVat,
                    ten_bv:
                        (typeof ten_bv === 'string' && ten_bv.trim()) ||
                        catalogRecord?.ten_bv ||
                        null,
                    ma_may_bhyt:
                        (typeof ma_may_bhyt === 'string' && ma_may_bhyt) ||
                        catalogRecord?.ma_may_bhyt ||
                        null,
                    nguon_so_huu:
                        (typeof nguon_so_huu === 'string' && nguon_so_huu.trim()) ||
                        catalogRecord?.nguon_so_huu ||
                        null,
                    so_luu_hanh:
                        (typeof so_luu_hanh === 'string' && so_luu_hanh.trim()) ||
                        catalogRecord?.so_luu_hanh ||
                        null,
                    mau06_id:
                        (typeof mau06_id === 'string' && mau06_id) ||
                        catalogRecord?.mau06_id ||
                        null,
                    vattu_hay_tb:
                        (typeof vattu_hay_tb === 'string' && vattu_hay_tb) ||
                        catalogRecord?.vattu_hay_tb ||
                        'THIET_BI',
                    ten_ketoan:
                        (typeof ten_ketoan === 'string' && ten_ketoan.trim()) ||
                        catalogRecord?.ten_ketoan ||
                        null,
                    bao_hanh: Boolean(bao_hanh),
                    ngay_bdbh: ngay_bdbh ? new Date(String(ngay_bdbh)) : null,
                    ngay_ktbh: ngay_ktbh ? new Date(String(ngay_ktbh)) : null,
                    pp_tinh_khauhao:
                        typeof pp_tinh_khauhao === 'string' ? pp_tinh_khauhao : null,
                    thoigian_khauhao:
                        thoigian_khauhao !== undefined && thoigian_khauhao !== null
                            ? Number(thoigian_khauhao)
                            : null,
                    custom_fields:
                        custom_fields && typeof custom_fields === 'object'
                            ? (custom_fields as Prisma.InputJsonValue)
                            : {},
                    created_by: ctx.userDisplay,
                },
            });

            await recordStockLedgerEntries(tx, [
                {
                    fiscal_year: now.getFullYear(),
                    tx_date: now,
                    warehouse_id: created.warehouse_id,
                    catalog_id: created.catalog_id,
                    equipment_id: created.id,
                    asset_domain: created.asset_domain,
                    ten_vttb: created.ten_vttb,
                    movement_type: 'NHAP_MOI',
                    qty_in: qty,
                    qty_out: 0,
                    qty_change: qty,
                    unit_price: priceVat,
                    total_value: priceVat !== null ? priceVat * qty : null,
                    note: 'Ghi nhận trực tiếp thiết bị vào kho',
                    created_by: ctx.userDisplay,
                },
            ]);

            return created;
        });

        return NextResponse.json(equipment, { status: 201 });
    } catch (error: unknown) {
        console.error('Error creating equipment:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2002') {
            return NextResponse.json({ error: 'Mã thiết bị hoặc QR Code đã tồn tại' }, { status: 400 });
        }
        return NextResponse.json({ error: 'Lỗi khi tạo thiết bị' }, { status: 500 });
    }
}
