import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user || !ctx.isAdmin) {
            return NextResponse.json(
                { error: 'Chỉ Quản trị viên / Ban kiểm kê mới có quyền khóa/mở khóa toàn viện' },
                { status: 403 }
            );
        }

        const body = await req.json();
        const { inventory_year, action } = body;

        if (!inventory_year || !['LOCK', 'UNLOCK'].includes(action)) {
            return NextResponse.json({ error: 'Thiếu năm kiểm kê hoặc hành động không hợp lệ' }, { status: 400 });
        }

        const isLock = action === 'LOCK';
        const userDisplay = ctx.user.name || ctx.user.username;

        const res = await prisma.assetInventorySession.updateMany({
            where: { inventory_year: Number(inventory_year) },
            data: {
                is_locked: isLock,
                locked_at: isLock ? new Date() : null,
                locked_by: isLock ? userDisplay : null,
                ...(isLock ? { status: 'APPROVED' } : {}),
                updated_by: userDisplay,
            },
        });

        return NextResponse.json({
            message: `${isLock ? 'Đã khóa sổ' : 'Đã mở khóa'} ${res.count} biên bản năm ${inventory_year}`,
            count: res.count,
        });
    } catch (error) {
        console.error('Error bulk locking year:', error);
        return NextResponse.json({ error: 'Lỗi khi khóa/mở khóa theo năm' }, { status: 500 });
    }
}

