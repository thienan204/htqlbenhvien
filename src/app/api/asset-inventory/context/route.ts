import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const ctx = await getInventoryUserContext();

        const [departments, staffList, yearRows] = await Promise.all([
            prisma.department.findMany({
                orderBy: { ten_khoa: 'asc' },
                select: {
                    ma_khoa: true,
                    ten_khoa: true,
                    ten_khoa_bv: true,
                    type: true,
                },
            }),
            prisma.staff.findMany({
                where: { ngay_nghi_viec: null },
                orderBy: { ho_ten: 'asc' },
                select: {
                    id: true,
                    ho_ten: true,
                    ma_khoa: true,
                    chuc_vu_ref: { select: { name: true } },
                    department: { select: { ten_khoa: true } },
                },
            }),
            prisma.assetInventorySession.findMany({
                distinct: ['inventory_year'],
                select: { inventory_year: true },
                orderBy: { inventory_year: 'desc' },
            }),
        ]);

        const currentYear = new Date().getFullYear();
        const yearSet = new Set<number>([currentYear, 2026, 2027, ...yearRows.map((y) => y.inventory_year)]);
        const availableYears = Array.from(yearSet).sort((a, b) => b - a);

        return NextResponse.json({
            userContext: {
                authenticated: !!ctx.user,
                userId: ctx.user?.id || null,
                username: ctx.user?.username || null,
                name: ctx.user?.name || ctx.user?.username || 'Khách',
                role: ctx.user?.role || null,
                isAdmin: ctx.isAdmin,
                ma_khoa: ctx.ma_khoa,
                ten_khoa: ctx.ten_khoa,
            },
            departments,
            staff: staffList.map((s) => ({
                id: s.id,
                ho_ten: s.ho_ten,
                ma_khoa: s.ma_khoa,
                chuc_vu: s.chuc_vu_ref?.name || '',
                ten_khoa: s.department?.ten_khoa || '',
            })),
            availableYears,
        });
    } catch (error) {
        console.error('Error loading asset inventory context:', error);
        return NextResponse.json({ error: 'Lỗi tải thông tin khởi tạo kiểm kê' }, { status: 500 });
    }
}

