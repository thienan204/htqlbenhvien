import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireIpApproverUser } from '@/lib/ip-access/auth-helper';

export async function GET() {
    const auth = await requireIpApproverUser();
    if (!auth.authorized) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    const logs = await prisma.ipBlockLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 150,
    });

    return NextResponse.json({ logs });
}

