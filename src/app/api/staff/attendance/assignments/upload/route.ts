import { NextResponse } from 'next/server';
import { mkdir, writeFile } from 'fs/promises';
import { extname, join } from 'path';
import { getCurrentUserFromRequest } from '@/actions/auth';
import { getAttendanceUserPermissions } from '../../assignmentHelper';

const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx', '.xls', '.xlsx'];
const MAX_BYTES = 15 * 1024 * 1024; // 15MB

export async function POST(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const perms = getAttendanceUserPermissions(user);
        if (!perms.isLeader) {
            return NextResponse.json({ error: 'Chỉ lãnh đạo khoa/phòng hoặc TCCB mới được tải file Quyết định lên!' }, { status: 403 });
        }

        const formData = await request.formData();
        const file = formData.get('file') as File | null;

        if (!file) {
            return NextResponse.json({ error: 'Không tìm thấy tệp đính kèm' }, { status: 400 });
        }

        if (file.size > MAX_BYTES) {
            return NextResponse.json({ error: 'Dung lượng tệp vượt quá 15MB' }, { status: 400 });
        }

        const fileExt = extname(file.name || '').toLowerCase();
        if (!fileExt || !ALLOWED_EXTENSIONS.includes(fileExt)) {
            return NextResponse.json({
                error: `Định dạng "${fileExt || 'không rõ'}" không hợp lệ. Chấp nhận: ${ALLOWED_EXTENSIONS.join(', ')}`,
            }, { status: 400 });
        }

        const bytes = await file.arrayBuffer();
        const buffer = Buffer.from(bytes);

        const safeOriginal = (file.name || 'quyet-dinh').replace(/[^a-zA-Z0-9.\-_]/g, '_');
        const filename = `${Date.now()}-${safeOriginal}`;
        const uploadDir = join(process.cwd(), 'public', 'uploads', 'attendance-decisions');

        await mkdir(uploadDir, { recursive: true });
        await writeFile(join(uploadDir, filename), buffer);

        return NextResponse.json({
            success: true,
            url: `/uploads/attendance-decisions/${filename}`,
            name: file.name,
            size: file.size,
        });
    } catch (error: any) {
        console.error('Lỗi upload file Quyết định:', error);
        return NextResponse.json({ error: error.message || 'Lỗi tải file Quyết định lên máy chủ' }, { status: 500 });
    }
}

