import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/actions/auth';
import { LanConnectionInput, testLanConnection } from '@/lib/backupService';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (user.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Chỉ Admin mới có quyền kiểm tra kết nối LAN' }, { status: 403 });
        }

        const body = (await req.json()) as LanConnectionInput;
        const result = await testLanConnection(body);
        return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Internal Server Error';
        return NextResponse.json({ ok: false, message: msg }, { status: 500 });
    }
}

