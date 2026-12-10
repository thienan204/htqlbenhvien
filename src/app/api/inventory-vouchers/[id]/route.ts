import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { createDeleteSnapshot } from '@/lib/deleteProtection';
import {
    canReadDepartmentWarehouse,
    getEquipmentAuthContext,
    requireAuthResponse,
    requireManagerResponse,
} from '@/lib/equipment-management/auth';
import {
    enrichDetailFromCatalog,
    executeVoucherApproval,
    type VoucherDetailInput,
} from '@/lib/equipment-management/voucher-processor';

export async function GET(
    req: Request,
    props: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { id } = await props.params;
        const voucher = await prisma.inventoryVoucher.findUnique({
            where: { id },
            include: {
                from_warehouse: {
                    select: { id: true, name: true, code: true, department_id: true, department: { select: { ten_khoa: true } } },
                },
                to_warehouse: {
                    select: { id: true, name: true, code: true, department_id: true, department: { select: { ten_khoa: true } } },
                },
                details: {
                    include: {
                        catalog: { select: { id: true, code: true, standard_name: true, asset_domain: true } },
                    },
                },
            },
        });

        if (!voucher || voucher.is_deleted) {
            return NextResponse.json({ error: 'Không tìm thấy phiếu' }, { status: 404 });
        }

        const canRead =
            canReadDepartmentWarehouse(ctx, voucher.from_warehouse?.department_id) ||
            canReadDepartmentWarehouse(ctx, voucher.to_warehouse?.department_id);
        if (!canRead) {
            return NextResponse.json({ error: 'Không có quyền xem phiếu kho của khoa khác.' }, { status: 403 });
        }

        return NextResponse.json(voucher);
    } catch (error) {
        console.error('Error fetching voucher:', error);
        return NextResponse.json({ error: 'Lỗi tải chi tiết phiếu' }, { status: 500 });
    }
}

export async function PUT(
    req: Request,
    props: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const mgrErr = requireManagerResponse(ctx);
        if (mgrErr) return mgrErr;

        const { id } = await props.params;
        const body = await req.json();
        const { action, details, ...masterFields } = body as {
            action?: string;
            details?: VoucherDetailInput[];
            supplier_name?: string | null;
            document_number?: string | null;
            document_date?: string | null;
            deliverer_name?: string | null;
            deliverer_address?: string | null;
            received_date?: string | null;
            from_warehouse_id?: string | null;
            to_warehouse_id?: string | null;
            notes?: string | null;
            sub_type?: string | null;
            fiscal_year?: number | null;
        };

        const existing = await prisma.inventoryVoucher.findUnique({
            where: { id },
            include: { details: true },
        });

        if (!existing || existing.is_deleted) {
            return NextResponse.json({ error: 'Không tìm thấy phiếu' }, { status: 404 });
        }
        if (existing.status !== 'PENDING') {
            return NextResponse.json(
                { error: 'Phiếu đã duyệt/đã khóa, không thể chỉnh sửa. Hãy lập phiếu điều chỉnh hoặc hoàn trả.' },
                { status: 400 }
            );
        }

        if (action === 'APPROVE') {
            const result = await prisma.$transaction((tx) =>
                executeVoucherApproval(tx, existing, ctx.userDisplay)
            );
            return NextResponse.json({ message: 'Duyệt phiếu thành công', result });
        }

        const result = await prisma.$transaction(async (tx) => {
            const voucher = await tx.inventoryVoucher.update({
                where: { id },
                data: {
                    sub_type: masterFields.sub_type !== undefined ? masterFields.sub_type : undefined,
                    fiscal_year: masterFields.fiscal_year !== undefined ? masterFields.fiscal_year : undefined,
                    supplier_name: masterFields.supplier_name !== undefined ? masterFields.supplier_name : undefined,
                    document_number: masterFields.document_number !== undefined ? masterFields.document_number : undefined,
                    document_date:
                        masterFields.document_date !== undefined
                            ? masterFields.document_date
                                ? new Date(masterFields.document_date)
                                : null
                            : undefined,
                    deliverer_name: masterFields.deliverer_name !== undefined ? masterFields.deliverer_name : undefined,
                    deliverer_address:
                        masterFields.deliverer_address !== undefined ? masterFields.deliverer_address : undefined,
                    received_date:
                        masterFields.received_date !== undefined
                            ? masterFields.received_date
                                ? new Date(masterFields.received_date)
                                : null
                            : undefined,
                    from_warehouse_id:
                        masterFields.from_warehouse_id !== undefined ? masterFields.from_warehouse_id : undefined,
                    to_warehouse_id:
                        masterFields.to_warehouse_id !== undefined ? masterFields.to_warehouse_id : undefined,
                    notes: masterFields.notes !== undefined ? masterFields.notes : undefined,
                },
            });

            if (Array.isArray(details)) {
                await tx.inventoryVoucherDetail.deleteMany({ where: { voucher_id: id } });
                if (details.length > 0) {
                    const enriched = await enrichDetailFromCatalog(tx, details);
                    await tx.inventoryVoucherDetail.createMany({
                        data: enriched.map((d) => ({
                            voucher_id: id,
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
                }
            }

            return voucher;
        });

        return NextResponse.json({ message: 'Cập nhật phiếu thành công', result });
    } catch (error: unknown) {
        console.error('Error updating voucher:', error);
        const msg = error instanceof Error ? error.message : 'Lỗi khi cập nhật phiếu';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

export async function DELETE(
    req: Request,
    props: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const mgrErr = requireManagerResponse(ctx);
        if (mgrErr) return mgrErr;

        const { id } = await props.params;
        const existing = await prisma.inventoryVoucher.findUnique({
            where: { id },
            include: {
                details: true,
                _count: { select: { stockLedgers: true } },
            },
        });

        if (!existing || existing.is_deleted) {
            return NextResponse.json({ error: 'Không tìm thấy phiếu' }, { status: 404 });
        }

        // Phiếu đã APPROVED và đã ghi sổ cái không được xóa để bảo toàn lịch sử 10+ năm
        if (existing.status === 'APPROVED' || existing._count.stockLedgers > 0) {
            return NextResponse.json(
                {
                    error:
                        'Phiếu đã duyệt và ghi vào Sổ cái biến động kho nên không thể xóa. Hãy lập phiếu Thu hồi / Hoàn trả hoặc Điều chỉnh để bảo toàn lịch sử.',
                },
                { status: 400 }
            );
        }

        await prisma.$transaction(async (tx) => {
            await createDeleteSnapshot({
                tx,
                tableName: 'InventoryVoucher',
                displayName: `Phiếu nháp ${existing.voucher_code}`,
                actionType: 'BULK_DELETE',
                filterSummary: `id=${id}`,
                recordsCount: 1,
                data: existing,
                user: ctx.user,
            });

            await tx.inventoryVoucher.update({
                where: { id },
                data: {
                    status: 'CANCELLED',
                    is_deleted: true,
                    cancelled_by: ctx.userDisplay,
                    cancelled_at: new Date(),
                },
            });
        });

        return NextResponse.json({ message: 'Đã hủy phiếu nháp thành công (đã lưu snapshot dự phòng).' });
    } catch (error: unknown) {
        console.error('Error deleting voucher:', error);
        return NextResponse.json({ error: 'Lỗi khi hủy phiếu' }, { status: 500 });
    }
}
