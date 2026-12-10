import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { createDeleteSnapshot } from '@/lib/deleteProtection';
import {
    canReadDepartmentWarehouse,
    getEquipmentAuthContext,
    requireAuthResponse,
    requireManagerResponse,
} from '@/lib/equipment-management/auth';

export async function GET(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { id } = await params;
        const warehouse = await prisma.warehouse.findUnique({
            where: { id },
            include: {
                department: { select: { ma_khoa: true, ten_khoa: true } },
                storekeeper: { select: { id: true, ho_ten: true, ma_nv: true } },
            },
        });

        if (!warehouse) {
            return NextResponse.json({ error: 'Không tìm thấy kho' }, { status: 404 });
        }

        if (!canReadDepartmentWarehouse(ctx, warehouse.department_id)) {
            return NextResponse.json(
                { error: 'Không có quyền xem thông tin kho của khoa khác.' },
                { status: 403 }
            );
        }

        return NextResponse.json(warehouse);
    } catch (error) {
        console.error('Error fetching warehouse:', error);
        return NextResponse.json({ error: 'Lỗi tải thông tin kho' }, { status: 500 });
    }
}

export async function PUT(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const mgrErr = requireManagerResponse(ctx);
        if (mgrErr) return mgrErr;

        const { id } = await params;
        const body = await req.json();
        const { code, name, department_id, warehouse_type, room, storekeeper_id, status } = body as {
            code?: string;
            name?: string;
            department_id?: string;
            warehouse_type?: string;
            room?: string | null;
            storekeeper_id?: string | null;
            status?: string;
        };

        const warehouse = await prisma.warehouse.update({
            where: { id },
            data: {
                code: code !== undefined ? code.trim().toUpperCase() : undefined,
                name: name !== undefined ? name.trim() : undefined,
                department_id: department_id !== undefined ? department_id.trim() : undefined,
                warehouse_type: warehouse_type !== undefined ? warehouse_type.trim() : undefined,
                room: room !== undefined ? (room ? room.trim() : null) : undefined,
                storekeeper_id: storekeeper_id !== undefined ? storekeeper_id || null : undefined,
                status: status !== undefined ? status : undefined,
            },
        });

        return NextResponse.json(warehouse);
    } catch (error: unknown) {
        console.error('Error updating warehouse:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2025') {
            return NextResponse.json({ error: 'Không tìm thấy kho' }, { status: 404 });
        }
        if (prismaErr?.code === 'P2002') {
            return NextResponse.json({ error: 'Mã kho đã tồn tại' }, { status: 400 });
        }
        return NextResponse.json({ error: 'Lỗi cập nhật kho' }, { status: 500 });
    }
}

export async function DELETE(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const mgrErr = requireManagerResponse(ctx);
        if (mgrErr) return mgrErr;

        const { id } = await params;
        const existing = await prisma.warehouse.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy kho' }, { status: 404 });
        }

        const [equipmentCount, fromVoucherCount, toVoucherCount, ledgerCount, balanceCount] =
            await Promise.all([
                prisma.equipment.count({ where: { warehouse_id: id, is_deleted: false } }),
                prisma.inventoryVoucher.count({ where: { from_warehouse_id: id, is_deleted: false } }),
                prisma.inventoryVoucher.count({ where: { to_warehouse_id: id, is_deleted: false } }),
                prisma.equipmentStockLedger.count({ where: { warehouse_id: id } }),
                prisma.equipmentPeriodBalance.count({ where: { warehouse_id: id } }),
            ]);

        const voucherCount = fromVoucherCount + toVoucherCount;

        if (equipmentCount > 0 || voucherCount > 0 || ledgerCount > 0 || balanceCount > 0) {
            const msgParts: string[] = [];
            if (equipmentCount > 0) msgParts.push(`${equipmentCount} Thiết bị/Vật tư`);
            if (voucherCount > 0) msgParts.push(`${voucherCount} Phiếu kho`);
            if (ledgerCount > 0 || balanceCount > 0) msgParts.push('Dữ liệu sổ cái/chốt kỳ');
            return NextResponse.json(
                {
                    error: `Không thể xóa vì Kho này đang gắn với ${msgParts.join(', ')}. Hãy chuyển sang trạng thái Ngưng hoạt động thay vì xóa.`,
                },
                { status: 400 }
            );
        }

        await prisma.$transaction(async (tx) => {
            await createDeleteSnapshot({
                tx,
                tableName: 'Warehouse',
                displayName: `Kho ${existing.name} (${existing.code})`,
                actionType: 'BULK_DELETE',
                filterSummary: `id=${id}`,
                recordsCount: 1,
                data: existing,
                user: ctx.user,
            });
            await tx.warehouse.delete({ where: { id } });
        });

        return NextResponse.json({ message: 'Đã xóa kho thành công (đã lưu snapshot dự phòng).' });
    } catch (error: unknown) {
        console.error('Error deleting warehouse:', error);
        const prismaErr = error as { code?: string; message?: string };
        const errStr = String(prismaErr?.message || '');
        if (prismaErr?.code === 'P2003' || errStr.includes('foreign key constraint')) {
            return NextResponse.json(
                { error: 'Không thể xóa vì Kho này đang được tham chiếu bởi dữ liệu lịch sử!' },
                { status: 400 }
            );
        }
        return NextResponse.json({ error: 'Lỗi khi xóa kho' }, { status: 500 });
    }
}
