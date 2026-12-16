import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/actions/auth';

const CONFIG_KEY = 'XML_ERRORS_ALLOW_BULK_DELETE';

export async function GET() {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        if (user.role !== 'ADMIN') {
            return NextResponse.json({ allowBulkDeleteAll: false });
        }

        const config = await prisma.systemConfig.findUnique({
            where: { key: CONFIG_KEY },
            select: { value: true },
        });

        return NextResponse.json({
            allowBulkDeleteAll: config?.value === 'true',
        });
    } catch (error: unknown) {
        console.error('Lỗi đọc cấu hình xml-errors:', error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : 'Internal Server Error' },
            { status: 500 }
        );
    }
}

export async function PUT(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (user.role !== 'ADMIN') {
            return NextResponse.json(
                { error: 'Chỉ Admin mới có quyền thay đổi cấu hình này' },
                { status: 403 }
            );
        }

        const body = await req.json();
        const allowBulkDeleteAll = Boolean(body?.allowBulkDeleteAll);

        await prisma.systemConfig.upsert({
            where: { key: CONFIG_KEY },
            update: { value: String(allowBulkDeleteAll) },
            create: {
                key: CONFIG_KEY,
                value: String(allowBulkDeleteAll),
                description: 'Cho phép Admin hiển thị nút Chọn tất cả & Xóa tất cả tại Danh sách lỗi XML',
            },
        });

        return NextResponse.json({ allowBulkDeleteAll });
    } catch (error: unknown) {
        console.error('Lỗi cập nhật cấu hình xml-errors:', error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : 'Internal Server Error' },
            { status: 500 }
        );
    }
}

