import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
    getEquipmentAuthContext,
    requireAuthResponse,
    requireManagerResponse,
} from '@/lib/equipment-management/auth';
import {
    enrichDetailFromCatalog,
    executeVoucherApproval,
    type VoucherDetailInput,
} from '@/lib/equipment-management/voucher-processor';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { searchParams } = new URL(req.url);
        const type = searchParams.get('type');
        const subType = searchParams.get('sub_type');
        const warehouseId = searchParams.get('warehouse_id');
        const fiscalYear = searchParams.get('fiscal_year');
        const status = searchParams.get('status');
        const pageParam = searchParams.get('page');
        const pageSizeParam = searchParams.get('pageSize');

        const whereClause: Prisma.InventoryVoucherWhereInput = {
            is_deleted: false,
        };
        if (type) whereClause.type = type;
        if (subType) whereClause.sub_type = subType;
        if (status && status !== 'ALL') whereClause.status = status;
        if (fiscalYear) whereClause.fiscal_year = Number(fiscalYear);

        if (!ctx.isEquipmentManager) {
            const deptCondition: Prisma.InventoryVoucherWhereInput = {
                OR: [
                    { from_warehouse: { department_id: ctx.ma_khoa || '__NO_DEPARTMENT__' } },
                    { to_warehouse: { department_id: ctx.ma_khoa || '__NO_DEPARTMENT__' } },
                ],
            };
            whereClause.AND = [deptCondition];
        } else if (warehouseId && warehouseId !== 'ALL') {
            whereClause.OR = [{ from_warehouse_id: warehouseId }, { to_warehouse_id: warehouseId }];
        }

        const includeClause = {
            from_warehouse: {
                select: { id: true, name: true, code: true, department: { select: { ma_khoa: true, ten_khoa: true } } },
            },
            to_warehouse: {
                select: { id: true, name: true, code: true, department: { select: { ma_khoa: true, ten_khoa: true } } },
            },
            details: true,
        };

        if (pageParam) {
            const page = Math.max(1, Number(pageParam) || 1);
            const pageSize = Math.min(200, Math.max(10, Number(pageSizeParam) || 20));
            const skip = (page - 1) * pageSize;

            const [items, total] = await Promise.all([
                prisma.inventoryVoucher.findMany({
                    where: whereClause,
                    include: includeClause,
                    orderBy: { createdAt: 'desc' },
                    skip,
                    take: pageSize,
                }),
                prisma.inventoryVoucher.count({ where: whereClause }),
            ]);
            return NextResponse.json({ items, total, page, pageSize });
        }

        const vouchers = await prisma.inventoryVoucher.findMany({
            where: whereClause,
            include: includeClause,
            orderBy: { createdAt: 'desc' },
            take: 1000,
        });

        return NextResponse.json(vouchers);
    } catch (error) {
        console.error('Error fetching vouchers:', error);
        return NextResponse.json({ error: 'Lỗi tải danh sách phiếu kho' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const mgrErr = requireManagerResponse(ctx);
        if (mgrErr) return mgrErr;

        const body = await req.json();
        const {
            voucher_code,
            type,
            sub_type,
            fiscal_year,
            supplier_name,
            document_number,
            document_date,
            deliverer_name,
            deliverer_address,
            received_date,
            from_warehouse_id,
            to_warehouse_id,
            notes,
            details,
            status = 'PENDING',
        } = body as {
            voucher_code: string;
            type: string;
            sub_type?: string;
            fiscal_year?: number;
            supplier_name?: string;
            document_number?: string;
            document_date?: string | null;
            deliverer_name?: string;
            deliverer_address?: string;
            received_date?: string | null;
            from_warehouse_id?: string | null;
            to_warehouse_id?: string | null;
            notes?: string | null;
            details?: VoucherDetailInput[];
            status?: string;
        };

        if (!voucher_code?.trim() || !type?.trim()) {
            return NextResponse.json({ error: 'Thiếu Mã phiếu hoặc Loại phiếu.' }, { status: 400 });
        }
        if (!Array.isArray(details) || details.length === 0) {
            return NextResponse.json({ error: 'Phiếu phải có ít nhất 1 dòng chi tiết.' }, { status: 400 });
        }

        const parsedDocDate = document_date ? new Date(document_date) : null;
        const parsedRecDate = received_date ? new Date(received_date) : null;
        const resolvedYear =
            fiscal_year ||
            parsedDocDate?.getFullYear() ||
            parsedRecDate?.getFullYear() ||
            new Date().getFullYear();

        const result = await prisma.$transaction(async (tx) => {
            const enrichedDetails = await enrichDetailFromCatalog(tx, details);

            const voucher = await tx.inventoryVoucher.create({
                data: {
                    voucher_code: voucher_code.trim(),
                    type: type.trim(),
                    sub_type: sub_type || null,
                    fiscal_year: resolvedYear,
                    supplier_name: supplier_name || null,
                    document_number: document_number || null,
                    document_date: parsedDocDate,
                    deliverer_name: deliverer_name || null,
                    deliverer_address: deliverer_address || null,
                    received_date: parsedRecDate,
                    from_warehouse_id: from_warehouse_id || null,
                    to_warehouse_id: to_warehouse_id || null,
                    notes: notes || null,
                    created_by: ctx.userDisplay,
                    status: 'PENDING',
                },
            });

            await tx.inventoryVoucherDetail.createMany({
                data: enrichedDetails.map((d) => ({
                    voucher_id: voucher.id,
                    catalog_id: d.catalog_id || null,
                    equipment_id: d.equipment_id || null,
                    asset_domain: d.asset_domain || null,
                    ten_vttb: d.ten_vttb,
                    ten_bv: d.ten_bv || null,
                    ma_may_bhyt: d.ma_may_bhyt || null,
                    nguon_so_huu: d.nguon_so_huu || null,
                    so_luu_hanh: d.so_luu_hanh || null,
                    mau06_id: d.mau06_id || null,
                    kyhieu: d.kyhieu || null,
                    donvitinh: d.donvitinh || null,
                    category_id: d.category_id || null,
                    group_id: d.group_id || null,
                    type_id: d.type_id || null,
                    quantity: Math.max(1, d.quantity || 1),
                    dongia: d.dongia ?? null,
                    vat: d.vat ?? null,
                    dongia_vat: d.dongia_vat ?? null,
                    thanh_tien: d.thanh_tien ?? null,
                    manufacturer_id: d.manufacturer_id || null,
                    country_id: d.country_id || null,
                    funding_source_id: d.funding_source_id || null,
                    serial_numbers: d.serial_numbers || null,
                    is_auto_generate: d.is_auto_generate !== undefined ? d.is_auto_generate : true,
                })),
            });

            const fullVoucher = await tx.inventoryVoucher.findUniqueOrThrow({
                where: { id: voucher.id },
                include: { details: true },
            });

            if (status === 'APPROVED') {
                return executeVoucherApproval(tx, fullVoucher, ctx.userDisplay);
            }

            return fullVoucher;
        });

        return NextResponse.json(result, { status: 201 });
    } catch (error: unknown) {
        console.error('Error creating inventory voucher:', error);
        const prismaErr = error as { code?: string; message?: string };
        if (prismaErr?.code === 'P2002') {
            return NextResponse.json({ error: 'Mã phiếu đã tồn tại' }, { status: 400 });
        }
        return NextResponse.json(
            { error: prismaErr?.message || 'Lỗi khi tạo phiếu kho' },
            { status: 500 }
        );
    }
}
