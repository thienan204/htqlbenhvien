import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { getCurrentUser } from '@/actions/auth';

const prisma = new PrismaClient();

// Hàm kiểm tra quyền xem / thao tác danh sách người dùng
async function checkUserAccess(action: 'VIEW' | 'EDIT' | 'DELETE' = 'VIEW') {
    const user = await getCurrentUser();
    if (!user) {
        throw new Error('Unauthorized');
    }
    // ADMIN có toàn quyền
    if (user.role === 'ADMIN') {
        return user;
    }
    // Kiểm tra quyền MENU_USERS hoặc users từ permissions
    const perms: any = user.permissions;
    if (Array.isArray(perms) && (perms.includes('*') || perms.includes('MENU_USERS') || perms.includes('users'))) {
        if (action === 'DELETE') {
            throw new Error('Unauthorized');
        }
        return user;
    }
    if (typeof perms === 'object' && perms) {
        const userPerm = perms.users || perms.MENU_USERS;
        if (userPerm) {
            if (action === 'VIEW' && (userPerm.VIEW || userPerm.EDIT || userPerm.DELETE)) return user;
            if (action === 'EDIT' && userPerm.EDIT) return user;
            if (action === 'DELETE' && userPerm.DELETE) return user;
        }
    }
    throw new Error('Unauthorized');
}

export async function GET() {
    try {
        await checkUserAccess('VIEW');
        const users = await prisma.user.findMany({
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                username: true,
                name: true,
                role: true,
                ma_khoa: true,
                staffId: true,
                telegram_id: true,
                userHIS: true,
                idHIS: true,
                isAvailable: true,
                isActive: true,
                dutyOrder: true,
                createdAt: true
            }
        });
        return NextResponse.json(users);
    } catch (error: any) {
        if (error.message === 'Unauthorized') return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        await checkUserAccess('EDIT');
        const body = await request.json();
        const { username, password, name, role, ma_khoa, telegram_id, staffId, userHIS, idHIS, isActive } = body;

        if (!username || !password || !role) {
            return NextResponse.json({ error: 'Thiếu thông tin bắt buộc (username, password, role)' }, { status: 400 });
        }

        // Check if username exists
        const existingUser = await prisma.user.findUnique({ where: { username } });
        if (existingUser) {
            return NextResponse.json({ error: 'Tên đăng nhập đã tồn tại' }, { status: 400 });
        }

        const normalizedUserHIS = typeof userHIS === 'string' && userHIS.trim() ? userHIS.trim() : null;
        if (normalizedUserHIS) {
            const existingUserHIS = await prisma.user.findFirst({
                where: { userHIS: { equals: normalizedUserHIS, mode: 'insensitive' } },
                select: { id: true }
            });
            if (existingUserHIS) {
                return NextResponse.json({ error: 'Tên đăng nhập HIS đã được liên kết với tài khoản khác' }, { status: 400 });
            }
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const newUser = await prisma.user.create({
            data: {
                username,
                password: hashedPassword,
                name,
                role,
                telegram_id: telegram_id || null,
                userHIS: normalizedUserHIS,
                idHIS: idHIS || null,
                staffId: staffId || null,
                isActive: isActive !== undefined ? isActive : true,
                ma_khoa: role === 'KHOA' ? ma_khoa : null
            },
            select: {
                id: true,
                username: true,
                name: true,
                role: true,
                userHIS: true,
                idHIS: true,
                staffId: true,
                ma_khoa: true
            }
        });

        return NextResponse.json(newUser, { status: 201 });
    } catch (error: any) {
        if (error.code === 'P2002') {
            const target = error.meta?.target as string[];
            if (target && target.includes('staffId')) {
                return NextResponse.json({ error: 'Nhân viên này đã được liên kết với tài khoản khác' }, { status: 400 });
            }
            if (target && target.includes('userHIS')) {
                return NextResponse.json({ error: 'Tên đăng nhập HIS đã được liên kết với tài khoản khác' }, { status: 400 });
            }
            if (target && target.includes('idHIS')) {
                return NextResponse.json({ error: 'ID HIS đã được liên kết với tài khoản khác' }, { status: 400 });
            }
        }
        if (error.message === 'Unauthorized') return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function PUT(request: Request) {
    try {
        await checkUserAccess('EDIT');
        const body = await request.json();
        const { id, username, password, name, role, ma_khoa, telegram_id, staffId, userHIS, idHIS, isActive } = body;

        if (!id) {
            return NextResponse.json({ error: 'Thiếu ID user cần cập nhật' }, { status: 400 });
        }

        const normalizedUserHIS = typeof userHIS === 'string' && userHIS.trim() ? userHIS.trim() : null;
        if (normalizedUserHIS) {
            const existingUserHIS = await prisma.user.findFirst({
                where: {
                    userHIS: { equals: normalizedUserHIS, mode: 'insensitive' },
                    id: { not: id }
                },
                select: { id: true }
            });
            if (existingUserHIS) {
                return NextResponse.json({ error: 'Tên đăng nhập HIS đã được liên kết với tài khoản khác' }, { status: 400 });
            }
        }

        const dataToUpdate: any = { username, name, role, ma_khoa: role === 'KHOA' ? ma_khoa : null, telegram_id: telegram_id || null, userHIS: normalizedUserHIS, idHIS: idHIS || null, staffId: staffId || null, isActive: isActive !== undefined ? isActive : true };

        // Nếu có nhập password mới thì hash và cập nhật
        if (password && password.trim() !== '') {
            dataToUpdate.password = await bcrypt.hash(password, 10);
        }

        const updatedUser = await prisma.user.update({
            where: { id },
            data: dataToUpdate,
            select: {
                id: true,
                username: true,
                name: true,
                role: true,
                userHIS: true,
                idHIS: true,
                staffId: true,
                ma_khoa: true
            }
        });

        return NextResponse.json(updatedUser);
    } catch (error: any) {
        // Handle unique constraint error if changing to an existing username
        if (error.code === 'P2002') {
            const target = error.meta?.target as string[];
            if (target && target.includes('staffId')) {
                return NextResponse.json({ error: 'Nhân viên này đã được liên kết với tài khoản khác' }, { status: 400 });
            }
            if (target && target.includes('userHIS')) {
                return NextResponse.json({ error: 'Tên đăng nhập HIS đã được liên kết với tài khoản khác' }, { status: 400 });
            }
            if (target && target.includes('idHIS')) {
                return NextResponse.json({ error: 'ID HIS đã được liên kết với tài khoản khác' }, { status: 400 });
            }
            return NextResponse.json({ error: 'Tên đăng nhập đã tồn tại' }, { status: 400 });
        }
        if (error.message === 'Unauthorized') return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function DELETE(request: Request) {
    try {
        await checkUserAccess('DELETE');
        const { searchParams } = new URL(request.url);
        const id = searchParams.get('id');

        if (!id) {
            return NextResponse.json({ error: 'Thiếu ID user cần xóa' }, { status: 400 });
        }

        await prisma.user.delete({
            where: { id }
        });

        return NextResponse.json({ success: true, message: 'Xóa user thành công' });
    } catch (error: any) {
        if (error.message === 'Unauthorized') return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
        return NextResponse.json({ error: 'Lỗi khi xóa user (có thể đang có dữ liệu liên kết)' }, { status: 500 });
    }
}
