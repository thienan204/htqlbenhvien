import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getEquipmentAuthContext, requireAuthResponse } from '@/lib/equipment-management/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { searchParams } = new URL(req.url);
        const startDate = searchParams.get('startDate');
        const endDate = searchParams.get('endDate');
        const warehouseId = searchParams.get('warehouse_id');
        const search = searchParams.get('search')?.trim();
        const reportType = searchParams.get('reportType') || 'summary';

        const voucherFilter: Prisma.InventoryVoucherWhereInput = {
            type: 'NHAP_KHO',
            status: 'APPROVED',
            is_deleted: false,
        };

        if (startDate || endDate) {
            voucherFilter.document_date = {};
            if (startDate) {
                voucherFilter.document_date.gte = new Date(startDate);
            }
            if (endDate) {
                const end = new Date(endDate);
                end.setDate(end.getDate() + 1);
                voucherFilter.document_date.lt = end;
            }
        }

        if (!ctx.isEquipmentManager) {
            voucherFilter.to_warehouse = {
                department_id: ctx.ma_khoa || '__NO_DEPARTMENT__',
            };
        } else if (warehouseId && warehouseId !== 'ALL') {
            voucherFilter.to_warehouse_id = warehouseId;
        }

        if (reportType === 'summary') {
            const whereDetail: Prisma.InventoryVoucherDetailWhereInput = {
                voucher: voucherFilter,
                ...(search
                    ? {
                          OR: [
                              { ten_vttb: { contains: search, mode: 'insensitive' } },
                              { voucher: { supplier_name: { contains: search, mode: 'insensitive' } } },
                              { voucher: { voucher_code: { contains: search, mode: 'insensitive' } } },
                          ],
                      }
                    : {}),
            };

            const details = await prisma.inventoryVoucherDetail.findMany({
                where: whereDetail,
                include: {
                    voucher: {
                        select: {
                            voucher_code: true,
                            document_date: true,
                            supplier_name: true,
                            to_warehouse: { select: { name: true } },
                        },
                    },
                },
                orderBy: { voucher: { document_date: 'desc' } },
                take: 2000,
            });

            return NextResponse.json(
                details.map((d) => ({
                    id: d.id,
                    document_date: d.voucher?.document_date,
                    voucher_code: d.voucher?.voucher_code,
                    ten_vttb: d.ten_vttb,
                    warehouse_name: d.voucher?.to_warehouse?.name || '',
                    supplier_name: d.voucher?.supplier_name || '',
                    quantity: d.quantity,
                    dongia_vat: d.dongia_vat,
                    thanh_tien: d.thanh_tien,
                }))
            );
        }

        const whereEq: Prisma.EquipmentWhereInput = {
            is_deleted: false,
            voucher_id: { not: null },
            voucher: voucherFilter,
            ...(search
                ? {
                      OR: [
                          { ten_vttb: { contains: search, mode: 'insensitive' } },
                          { ma_vttb: { contains: search, mode: 'insensitive' } },
                          { serial: { contains: search, mode: 'insensitive' } },
                          { voucher: { supplier_name: { contains: search, mode: 'insensitive' } } },
                      ],
                  }
                : {}),
        };

        const equipments = await prisma.equipment.findMany({
            where: whereEq,
            include: {
                voucher: {
                    select: {
                        voucher_code: true,
                        document_date: true,
                        supplier_name: true,
                        to_warehouse: { select: { name: true } },
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
            take: 2000,
        });

        return NextResponse.json(
            equipments.map((d) => ({
                id: d.id,
                document_date: d.voucher?.document_date,
                voucher_code: d.voucher?.voucher_code,
                ma_vttb: d.ma_vttb,
                ten_vttb: d.ten_vttb,
                serial: d.serial || '',
                warehouse_name: d.voucher?.to_warehouse?.name || '',
                supplier_name: d.voucher?.supplier_name || '',
                quantity: d.quantity,
                dongia_vat: d.dongia_vat,
                thanh_tien: (d.dongia_vat || 0) * (d.quantity || 1),
            }))
        );
    } catch (error) {
        console.error('Error generating import report:', error);
        return NextResponse.json({ error: 'Lỗi tải báo cáo nhập kho' }, { status: 500 });
    }
}
