import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireIpApproverUser } from '@/lib/ip-access/auth-helper';
import { getIpAccessPolicy, invalidateIpAccessPolicyCache } from '@/lib/ip-access/policy-service';

export async function GET(request: NextRequest) {
    const auth = await requireIpApproverUser();
    if (!auth.authorized) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    const search = (request.nextUrl.searchParams.get('search') || '').trim();
    const policy = await getIpAccessPolicy();

    const users = await prisma.user.findMany({
        where: {
            isActive: true,
            ...(search
                ? {
                      OR: [
                          { username: { contains: search, mode: 'insensitive' } },
                          { name: { contains: search, mode: 'insensitive' } },
                          { staff: { ho_ten: { contains: search, mode: 'insensitive' } } },
                          { staff: { email: { contains: search, mode: 'insensitive' } } },
                      ],
                  }
                : {}),
        },
        select: {
            id: true,
            username: true,
            name: true,
            role: true,
            ma_khoa: true,
            bypassIpRestriction: true,
            staffId: true,
            staff: {
                select: {
                    id: true,
                    ho_ten: true,
                    ma_nv: true,
                    email: true,
                },
            },
        },
        orderBy: [{ role: 'asc' }, { username: 'asc' }],
        take: 200,
    });

    const formatted = users.map((u) => {
        const roleUpper = (u.role || '').toUpperCase();
        return {
            id: u.id,
            username: u.username,
            displayName: u.name || u.staff?.ho_ten || u.username,
            role: u.role,
            ma_khoa: u.ma_khoa,
            bypassIpRestriction: u.bypassIpRestriction,
            isBypassByRole: roleUpper === 'ADMIN' || policy.bypassRoles.includes(roleUpper),
            isApproverByRole: roleUpper === 'ADMIN' || policy.approverRoles.includes(roleUpper),
            staffId: u.staff?.id || null,
            ma_nv: u.staff?.ma_nv || null,
            staffEmail: u.staff?.email || '',
        };
    });

    return NextResponse.json({ users: formatted });
}

export async function PATCH(request: NextRequest) {
    const auth = await requireIpApproverUser();
    if (!auth.authorized) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    try {
        const body = await request.json();
        const userId = typeof body?.userId === 'string' ? body.userId : '';
        if (!userId) {
            return NextResponse.json({ error: 'Thiếu userId' }, { status: 400 });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true, staffId: true, bypassIpRestriction: true },
        });

        if (!user) {
            return NextResponse.json({ error: 'Không tìm thấy tài khoản' }, { status: 404 });
        }

        if (typeof body?.bypassIpRestriction === 'boolean') {
            await prisma.user.update({
                where: { id: userId },
                data: { bypassIpRestriction: body.bypassIpRestriction },
            });
        }

        if (typeof body?.staffEmail === 'string') {
            const trimmedEmail = body.staffEmail.trim();
            if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
                return NextResponse.json({ error: 'Định dạng Email không hợp lệ.' }, { status: 400 });
            }
            if (!user.staffId) {
                return NextResponse.json(
                    { error: 'Tài khoản này chưa liên kết với hồ sơ Nhân sự (Staff) nên chưa thể lưu Staff.email. Hãy dùng mục Email dự phòng hoặc gắn hồ sơ Staff.' },
                    { status: 400 }
                );
            }
            await prisma.staff.update({
                where: { id: user.staffId },
                data: { email: trimmedEmail || null },
            });
        }

        invalidateIpAccessPolicyCache();
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('[IpAccessAdmin] Lỗi cập nhật tài khoản/email:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi cập nhật thông tin.' }, { status: 500 });
    }
}

