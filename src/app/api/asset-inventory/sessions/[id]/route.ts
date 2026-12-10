import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { canAccessDepartment, getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export const dynamic = 'force-dynamic';

export async function GET(
    _req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getInventoryUserContext();
        const { id } = await params;

        const session = await prisma.assetInventorySession.findUnique({
            where: { id },
            include: {
                department: true,
                team: { include: { members: { orderBy: { member_order: 'asc' } } } },
                items: {
                    orderBy: [{ row_order: 'asc' }, { createdAt: 'asc' }],
                    include: {
                        catalog: { select: { id: true, code: true, standard_name: true, asset_domain: true } },
                    },
                },
            },
        });

        if (!session) {
            return NextResponse.json({ error: 'Không tìm thấy biên bản kiểm kê' }, { status: 404 });
        }

        if (ctx.user && !canAccessDepartment(ctx, session.ma_khoa)) {
            return NextResponse.json({ error: 'Không có quyền truy cập biên bản của khoa khác' }, { status: 403 });
        }

        return NextResponse.json(session);
    } catch (error) {
        console.error('Error fetching session detail:', error);
        return NextResponse.json({ error: 'Lỗi tải chi tiết biên bản' }, { status: 500 });
    }
}

export async function PUT(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await params;
        const body = await req.json();

        const existing = await prisma.assetInventorySession.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy biên bản' }, { status: 404 });
        }

        if (!canAccessDepartment(ctx, existing.ma_khoa)) {
            return NextResponse.json({ error: 'Không có quyền sửa biên bản của khoa khác' }, { status: 403 });
        }

        const userDisplay = ctx.user.name || ctx.user.username;

        // Xử lý khóa / mở khóa sổ
        if (body.action === 'LOCK') {
            const updated = await prisma.assetInventorySession.update({
                where: { id },
                data: {
                    is_locked: true,
                    locked_at: new Date(),
                    locked_by: userDisplay,
                    status: 'APPROVED',
                    updated_by: userDisplay,
                },
            });
            return NextResponse.json(updated);
        }

        if (body.action === 'UNLOCK') {
            if (!ctx.isAdmin) {
                return NextResponse.json(
                    { error: 'Chỉ Quản trị viên hoặc Ban kiểm kê mới có quyền mở khóa sổ' },
                    { status: 403 }
                );
            }
            const updated = await prisma.assetInventorySession.update({
                where: { id },
                data: {
                    is_locked: false,
                    locked_at: null,
                    locked_by: null,
                    updated_by: userDisplay,
                },
            });
            return NextResponse.json(updated);
        }

        if (existing.is_locked) {
            return NextResponse.json(
                { error: 'Biên bản này đã KHÓA SỔ, không thể chỉnh sửa.' },
                { status: 403 }
            );
        }

        const nextYear =
            body.inventory_year !== undefined ? Number(body.inventory_year) : existing.inventory_year;

        if (nextYear !== existing.inventory_year) {
            const conflict = await prisma.assetInventorySession.findFirst({
                where: {
                    id: { not: id },
                    ma_khoa: existing.ma_khoa,
                    inventory_year: nextYear,
                    batch_code: existing.batch_code,
                },
                select: { id: true },
            });
            if (conflict) {
                return NextResponse.json(
                    { error: `Khoa đã có biên bản đợt ${existing.batch_code} trong năm ${nextYear}.` },
                    { status: 400 }
                );
            }
        }

        const updated = await prisma.assetInventorySession.update({
            where: { id },
            data: {
                inventory_year: body.inventory_year !== undefined ? nextYear : undefined,
                batch_name: body.batch_name !== undefined ? body.batch_name : undefined,
                team_id: body.team_id !== undefined ? body.team_id : undefined,
                team_name: body.team_name !== undefined ? body.team_name : undefined,
                members: body.members !== undefined ? body.members : undefined,
                unit_name: body.unit_name !== undefined ? body.unit_name : undefined,
                department_label: body.department_label !== undefined ? body.department_label : undefined,
                inventory_time: body.inventory_time !== undefined ? body.inventory_time : undefined,
                inventory_date: body.inventory_date ? new Date(body.inventory_date) : undefined,
                status: body.status !== undefined ? body.status : undefined,
                updated_by: userDisplay,
            },
            include: {
                department: true,
                items: { orderBy: { row_order: 'asc' }, include: { catalog: true } },
            },
        });

        return NextResponse.json(updated);
    } catch (error) {
        console.error('Error updating session:', error);
        return NextResponse.json({ error: 'Lỗi cập nhật biên bản' }, { status: 500 });
    }
}

export async function DELETE(
    _req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await params;
        const existing = await prisma.assetInventorySession.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy biên bản' }, { status: 404 });
        }

        if (!canAccessDepartment(ctx, existing.ma_khoa)) {
            return NextResponse.json({ error: 'Không có quyền xóa biên bản của khoa khác' }, { status: 403 });
        }

        if (existing.is_locked) {
            return NextResponse.json(
                { error: 'Biên bản đã KHÓA SỔ, không thể xóa.' },
                { status: 403 }
            );
        }

        await prisma.assetInventorySession.delete({ where: { id } });
        return NextResponse.json({ message: 'Đã xóa biên bản kiểm kê' });
    } catch (error) {
        console.error('Error deleting session:', error);
        return NextResponse.json({ error: 'Lỗi xóa biên bản' }, { status: 500 });
    }
}

