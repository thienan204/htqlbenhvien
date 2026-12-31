import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/actions/auth';
import { isBackupBusy } from '@/lib/backupService';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (user.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Chỉ Admin mới có quyền xem lịch sử backup' }, { status: 403 });
        }

        const rows = await prisma.backupLog.findMany({
            orderBy: { startedAt: 'desc' },
            take: 100,
        });

        const logs = rows.map((r) => {
            const dbExists =
                Boolean(r.localPath && r.dbFileName) &&
                fs.existsSync(path.join(r.localPath as string, r.dbFileName as string));
            const uploadsExists =
                Boolean(r.localPath && r.uploadsFileName) &&
                fs.existsSync(path.join(r.localPath as string, r.uploadsFileName as string));
            return {
                ...r,
                dbFileExists: dbExists,
                uploadsFileExists: uploadsExists,
            };
        });

        return NextResponse.json({
            success: true,
            isRunning: isBackupBusy(),
            logs,
        });
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Internal Server Error';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

