import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/actions/auth';
import {
    BackupConfigUpdateInput,
    getBackupConfig,
    toPublicBackupConfig,
    updateBackupConfig,
} from '@/lib/backupService';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (user.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Chỉ Admin mới có quyền quản lý backup' }, { status: 403 });
        }

        const cfg = await getBackupConfig();
        return NextResponse.json({ success: true, config: toPublicBackupConfig(cfg) });
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Internal Server Error';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

export async function PUT(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (user.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Chỉ Admin mới có quyền thay đổi cấu hình backup' }, { status: 403 });
        }

        const body = (await req.json()) as BackupConfigUpdateInput;
        const updated = await updateBackupConfig(body);
        return NextResponse.json({ success: true, config: toPublicBackupConfig(updated) });
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Internal Server Error';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

