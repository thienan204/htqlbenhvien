import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getEquipmentAuthContext, requireAuthResponse } from '@/lib/equipment-management/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const [departments, warehouses, periodYears, ledgerYears] = await Promise.all([
            prisma.department.findMany({
                orderBy: { ten_khoa: 'asc' },
                select: { ma_khoa: true, ten_khoa: true, type: true },
            }),
            prisma.warehouse.findMany({
                where: {
                    status: 'ACTIVE',
                    ...(!ctx.isEquipmentManager
                        ? { department_id: ctx.ma_khoa || '__NO_DEPARTMENT__' }
                        : {}),
                },
                include: {
                    department: { select: { ma_khoa: true, ten_khoa: true } },
                },
                orderBy: [{ warehouse_type: 'asc' }, { name: 'asc' }],
            }),
            prisma.equipmentPeriodBalance.findMany({
                distinct: ['fiscal_year'],
                select: { fiscal_year: true },
            }),
            prisma.equipmentStockLedger.findMany({
                distinct: ['fiscal_year'],
                select: { fiscal_year: true },
            }),
        ]);

        const currentYear = new Date().getFullYear();
        const yearSet = new Set<number>([
            currentYear,
            currentYear + 1,
            2026,
            2027,
            ...periodYears.map((y) => y.fiscal_year),
            ...ledgerYears.map((y) => y.fiscal_year),
        ]);

        return NextResponse.json({
            userContext: {
                isAuthenticated: ctx.isAuthenticated,
                isAdmin: ctx.isAdmin,
                isEquipmentManager: ctx.isEquipmentManager,
                ma_khoa: ctx.ma_khoa,
                ten_khoa: ctx.ten_khoa,
                userDisplay: ctx.userDisplay,
            },
            departments,
            warehouses,
            availableYears: Array.from(yearSet).sort((a, b) => b - a),
        });
    } catch (error) {
        console.error('Error loading equipment context:', error);
        return NextResponse.json({ error: 'Lỗi tải ngữ cảnh Quản lý Thiết bị' }, { status: 500 });
    }
}

