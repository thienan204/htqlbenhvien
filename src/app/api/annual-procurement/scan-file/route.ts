import { NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import { basename, extname, join } from 'path';
import { getProcurementUserContext } from '@/lib/annual-procurement/auth-helper';

export const dynamic = 'force-dynamic';

const MIME_MAP: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.xls': 'application/vnd.ms-excel',
};

export async function GET(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const rawName = searchParams.get('name');
        if (!rawName) {
            return NextResponse.json({ error: 'Thiếu tên file' }, { status: 400 });
        }

        // Chặn path traversal bằng basename
        const safeFileName = basename(rawName);
        const filePath = join(process.cwd(), 'public', 'uploads', 'annual-procurement', safeFileName);
        const fileBuffer = await readFile(filePath);
        const ext = extname(safeFileName).toLowerCase();
        const contentType = MIME_MAP[ext] || 'application/octet-stream';

        return new NextResponse(fileBuffer, {
            status: 200,
            headers: {
                'Content-Type': contentType,
                'Cache-Control': 'private, max-age=3600',
            },
        });
    } catch {
        return NextResponse.json({ error: 'Không tìm thấy file' }, { status: 404 });
    }
}

