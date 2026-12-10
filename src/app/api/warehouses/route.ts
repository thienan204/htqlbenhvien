import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
    getEquipmentAuthContext,
    requireAuthResponse,
    requireManagerResponse,
} from '@/lib/equipment-management/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { searchParams } = new URL(req.url);
        const departmentId = searchParams.get('department_id');
        const warehouseType = searchParams.get('warehouse_type');
        const status = searchParams.get('status');

        const whereClause: Prisma.WarehouseWhereInput = {};
        if (!ctx.isEquipmentManager) {
            whereClause.department_id = ctx.ma_khoa || '__NO_DEPARTMENT__';
        } else if (departmentId && departmentId !== 'ALL') {
            whereClause.department_id = departmentId;
        }

        if (warehouseType && warehouseType !== 'ALL') {
            whereClause.warehouse_type = warehouseType;
        }
        if (status && status !== 'ALL') {
            whereClause.status = status;
        }

        const warehouses = await prisma.warehouse.findMany({
            where: whereClause,
            include: {
                department: {
                    select: { ma_khoa: true, ten_khoa: true, type: true },
                },
                storekeeper: {
                    select: { id: true, ho_ten: true, ma_nv: true },
                },
                _count: {
                    select: {
                        equipments: { where: { is_deleted: false } },
                    },
                },
            },
            orderBy: [{ warehouse_type: 'asc' }, { name: 'asc' }],
        });

        return NextResponse.json(warehouses);
    } catch (error) {
        console.error('Error fetching warehouses:', error);
        return NextResponse.json({ error: 'Lỗi tải danh sách kho' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const mgrErr = requireManagerResponse(ctx);
        if (mgrErr) return mgrErr;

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

        if (!code?.trim() || !name?.trim() || !department_id?.trim() || !warehouse_type?.trim()) {
            return NextResponse.json(
                { error: 'Thiếu thông tin bắt buộc (Mã kho, Tên kho, Khoa/Phòng, Loại kho).' },
                { status: 400 }
            );
        }

        const warehouse = await prisma.warehouse.create({
            data: {
                code: code.trim().toUpperCase(),
                name: name.trim(),
                department_id: department_id.trim(),
                warehouse_type: warehouse_type.trim(),
                room: room ? room.trim() : null,
                storekeeper_id: storekeeper_id || null,
                status: status || 'ACTIVE',
            },
            include: {
                department: { select: { ma_khoa: true, ten_khoa: true } },
                storekeeper: { select: { id: true, ho_ten: true } },
            },
        });

        return NextResponse.json(warehouse, { status: 201 });
    } catch (error: unknown) {
        console.error('Error creating warehouse:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2002') {
            return NextResponse.json({ error: 'Mã kho đã tồn tại' }, { status: 400 });
        }
        return NextResponse.json({ error: 'Lỗi khi tạo kho mới' }, { status: 500 });
    }
}
