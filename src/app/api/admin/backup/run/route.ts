import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/actions/auth';
import { retryLanCopyForLog, runBackupNow } from '@/lib/backupService';

export const dynamic = 'force-dynamic';

interface RunBackupBody {
    mode?: 'BACKUP' | 'RETRY_LAN';
    includeUploads?: boolean;
    logId?: string;
}

export async function POST(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (user.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Chỉ Admin mới có quyền chạy sao lưu hệ thống' }, { status: 403 });
        }

        const body = (await req.json().catch(() => ({}))) as RunBackupBody;
        if (body.mode === 'RETRY_LAN') {
            if (!body.logId) {
                return NextResponse.json({ error: 'Thiếu logId để copy lại sang LAN' }, { status: 400 });
            }
            const log = await retryLanCopyForLog(body.logId);
            return NextResponse.json({ success: true, log });
        }

        const log = await runBackupNow({
            triggerType: 'MANUAL',
            includeUploads: body.includeUploads,
            triggeredBy: user.username || user.name || user.id,
        });

        return NextResponse.json({ success: true, log });
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Backup thất bại';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

