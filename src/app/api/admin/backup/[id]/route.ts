import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/actions/auth';

export const dynamic = 'force-dynamic';

export async function DELETE(
    _req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (user.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Chỉ Admin mới có quyền xóa bản sao lưu' }, { status: 403 });
        }

        const { id } = await context.params;
        const record = await prisma.backupLog.findUnique({ where: { id } });
        if (!record) {
            return NextResponse.json({ error: 'Không tìm thấy bản ghi backup' }, { status: 404 });
        }

        if (record.localPath && fs.existsSync(record.localPath)) {
            await fsp.rm(record.localPath, { recursive: true, force: true });
        }

        await prisma.backupLog.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Internal Server Error';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

