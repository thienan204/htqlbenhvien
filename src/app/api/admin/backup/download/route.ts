import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/actions/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (user.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Chỉ Admin mới có quyền tải file backup' }, { status: 403 });
        }

        const id = req.nextUrl.searchParams.get('id') || '';
        const fileType = req.nextUrl.searchParams.get('fileType') || 'db';
        if (!id) {
            return NextResponse.json({ error: 'Thiếu ID bản sao lưu' }, { status: 400 });
        }

        const record = await prisma.backupLog.findUnique({ where: { id } });
        if (!record || !record.localPath) {
            return NextResponse.json({ error: 'Không tìm thấy bản sao lưu' }, { status: 404 });
        }

        const targetName = fileType === 'uploads' ? record.uploadsFileName : record.dbFileName;
        if (!targetName) {
            return NextResponse.json({ error: 'Bản sao lưu không chứa tệp này' }, { status: 404 });
        }

        const safeFileName = path.basename(targetName);
        const fullPath = path.join(record.localPath, safeFileName);
        if (!fs.existsSync(fullPath)) {
            return NextResponse.json({ error: 'Tệp backup không còn tồn tại trên máy chủ' }, { status: 404 });
        }

        const stat = await fsp.stat(fullPath);
        const nodeStream = fs.createReadStream(fullPath);
        const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;

        return new NextResponse(webStream, {
            status: 200,
            headers: {
                'Content-Type': 'application/gzip',
                'Content-Disposition': `attachment; filename="${record.backupFolder}_${safeFileName}"`,
                'Content-Length': String(stat.size),
            },
        });
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Internal Server Error';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

