import { NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import { basename, join } from 'path';

export const dynamic = 'force-dynamic';

export async function GET(
    _req: Request,
    context: { params: Promise<{ file: string }> }
) {
    try {
        const { file } = await context.params;
        const safeName = basename(file || '');
        if (safeName !== 'vie.traineddata.gz' && safeName !== 'vie.traineddata') {
            return NextResponse.json({ error: 'Not found' }, { status: 404 });
        }

        const filePath = join(
            process.cwd(),
            'src',
            'lib',
            'annual-procurement',
            'tessdata',
            'vie.traineddata.gz'
        );
        const buf = await readFile(filePath);

        return new NextResponse(buf, {
            status: 200,
            headers: {
                'Content-Type': 'application/gzip',
                'Cache-Control': 'public, max-age=31536000, immutable',
            },
        });
    } catch {
        return NextResponse.json({ error: 'Không tìm thấy tệp dữ liệu OCR' }, { status: 404 });
    }
}

