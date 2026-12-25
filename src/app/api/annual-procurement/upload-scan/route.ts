import { NextResponse } from 'next/server';
import { mkdir, writeFile } from 'fs/promises';
import { extname, join } from 'path';
import { getProcurementUserContext } from '@/lib/annual-procurement/auth-helper';

export const dynamic = 'force-dynamic';

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.doc', '.docx', '.xls', '.xlsx']);
const MAX_SIZE_BYTES = 15 * 1024 * 1024;

export async function POST(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const formData = await req.formData();
        const file = formData.get('file') as File | null;
        if (!file) {
            return NextResponse.json({ error: 'Không tìm thấy tệp tải lên' }, { status: 400 });
        }

        if (file.size > MAX_SIZE_BYTES) {
            return NextResponse.json({ error: 'Dung lượng tệp vượt quá 15MB' }, { status: 400 });
        }

        const ext = extname(file.name || '').toLowerCase();
        if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
            return NextResponse.json(
                { error: 'Định dạng không hỗ trợ. Chấp nhận: JPG, PNG, WEBP, PDF, DOCX, XLSX' },
                { status: 400 }
            );
        }

        const safeName = (file.name || 'scan')
            .replace(/[^a-zA-Z0-9.\-_]/g, '_')
            .slice(-80);
        const filename = `${Date.now()}-${safeName}`;
        const uploadDir = join(process.cwd(), 'public', 'uploads', 'annual-procurement');
        await mkdir(uploadDir, { recursive: true });

        const buffer = Buffer.from(await file.arrayBuffer());
        await writeFile(join(uploadDir, filename), buffer);

        return NextResponse.json({
            success: true,
            filename,
            name: file.name,
            size: file.size,
            ext,
            url: `/api/annual-procurement/scan-file?name=${encodeURIComponent(filename)}`,
        });
    } catch (error) {
        console.error('Upload scan error:', error);
        return NextResponse.json({ error: 'Lỗi tải file bản giấy' }, { status: 500 });
    }
}

