import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireIpApproverUser } from '@/lib/ip-access/auth-helper';
import { isValidIpOrCidr, normalizeIp } from '@/lib/ip-access/ip-matcher';
import { getIpAccessPolicy, invalidateIpAccessPolicyCache } from '@/lib/ip-access/policy-service';

export async function GET() {
    const auth = await requireIpApproverUser();
    if (!auth.authorized) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    const rules = await prisma.allowedIpRule.findMany({
        orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    });

    return NextResponse.json({ rules });
}

export async function POST(request: NextRequest) {
    const auth = await requireIpApproverUser();
    if (!auth.authorized || !auth.user) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    try {
        const body = await request.json();
        const rawIp = typeof body?.ipOrCidr === 'string' ? body.ipOrCidr : '';
        const ipOrCidr = normalizeIp(rawIp);
        const label = typeof body?.label === 'string' ? body.label.trim() : '';
        const ruleType = body?.ruleType === 'TEMPORARY' ? 'TEMPORARY' : 'PERMANENT';
        const expiresAtRaw = body?.expiresAt ? new Date(body.expiresAt) : null;
        const note = typeof body?.note === 'string' ? body.note.trim() : null;

        if (!isValidIpOrCidr(ipOrCidr)) {
            return NextResponse.json(
                { error: 'Địa chỉ IP hoặc dải CIDR không hợp lệ (ví dụ hợp lệ: 123.18.206.22 hoặc 192.168.1.0/24).' },
                { status: 400 }
            );
        }

        if (!label) {
            return NextResponse.json({ error: 'Vui lòng nhập tên/mô tả cho địa chỉ IP này.' }, { status: 400 });
        }

        if (ruleType === 'TEMPORARY' && (!expiresAtRaw || Number.isNaN(expiresAtRaw.getTime()) || expiresAtRaw <= new Date())) {
            return NextResponse.json({ error: 'Thời điểm hết hạn của IP tạm thời không hợp lệ.' }, { status: 400 });
        }

        const existing = await prisma.allowedIpRule.findFirst({
            where: { ipOrCidr, isActive: true },
        });
        if (existing) {
            return NextResponse.json({ error: `IP/CIDR ${ipOrCidr} đã tồn tại trong danh sách đang hoạt động.` }, { status: 409 });
        }

        const created = await prisma.allowedIpRule.create({
            data: {
                ipOrCidr,
                label: label.slice(0, 120),
                ruleType,
                expiresAt: ruleType === 'TEMPORARY' ? expiresAtRaw : null,
                isActive: true,
                note: note ? note.slice(0, 400) : null,
                createdBy: auth.user.username,
            },
        });

        invalidateIpAccessPolicyCache();
        return NextResponse.json({ rule: created }, { status: 201 });
    } catch (error) {
        console.error('[IpAccessAdmin] Lỗi thêm IP rule:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi thêm IP.' }, { status: 500 });
    }
}

export async function PATCH(request: NextRequest) {
    const auth = await requireIpApproverUser();
    if (!auth.authorized) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    try {
        const body = await request.json();
        const id = typeof body?.id === 'string' ? body.id : '';
        if (!id) {
            return NextResponse.json({ error: 'Thiếu ID rule' }, { status: 400 });
        }

        const current = await prisma.allowedIpRule.findUnique({ where: { id } });
        if (!current) {
            return NextResponse.json({ error: 'Không tìm thấy rule IP' }, { status: 404 });
        }

        const nextIsActive = typeof body?.isActive === 'boolean' ? body.isActive : current.isActive;
        if (current.isActive && !nextIsActive) {
            const policy = await getIpAccessPolicy();
            if (policy.enabled) {
                const otherActiveCount = await prisma.allowedIpRule.count({
                    where: {
                        id: { not: id },
                        isActive: true,
                        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
                    },
                });
                if (otherActiveCount === 0) {
                    return NextResponse.json(
                        { error: 'Không thể tắt quy tắc IP cuối cùng khi chế độ giới hạn IP đang BẬT.' },
                        { status: 400 }
                    );
                }
            }
        }

        const nextIp = typeof body?.ipOrCidr === 'string' ? normalizeIp(body.ipOrCidr) : current.ipOrCidr;
        if (!isValidIpOrCidr(nextIp)) {
            return NextResponse.json({ error: 'Địa chỉ IP hoặc dải CIDR không hợp lệ.' }, { status: 400 });
        }

        const updated = await prisma.allowedIpRule.update({
            where: { id },
            data: {
                ipOrCidr: nextIp,
                label: typeof body?.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 120) : current.label,
                isActive: nextIsActive,
                note: typeof body?.note === 'string' ? body.note.trim().slice(0, 400) : current.note,
            },
        });

        invalidateIpAccessPolicyCache();
        return NextResponse.json({ rule: updated });
    } catch (error) {
        console.error('[IpAccessAdmin] Lỗi cập nhật IP rule:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi cập nhật IP.' }, { status: 500 });
    }
}

export async function DELETE(request: NextRequest) {
    const auth = await requireIpApproverUser();
    if (!auth.authorized) {
        return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    try {
        const id = request.nextUrl.searchParams.get('id') || '';
        if (!id) {
            return NextResponse.json({ error: 'Thiếu ID rule' }, { status: 400 });
        }

        const current = await prisma.allowedIpRule.findUnique({ where: { id } });
        if (!current) {
            return NextResponse.json({ error: 'Không tìm thấy rule IP' }, { status: 404 });
        }

        if (current.isActive) {
            const policy = await getIpAccessPolicy();
            if (policy.enabled) {
                const otherActiveCount = await prisma.allowedIpRule.count({
                    where: {
                        id: { not: id },
                        isActive: true,
                        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
                    },
                });
                if (otherActiveCount === 0) {
                    return NextResponse.json(
                        { error: 'Không thể xóa quy tắc IP cuối cùng khi chế độ giới hạn IP đang BẬT. Hãy tắt chế độ giới hạn IP trước.' },
                        { status: 400 }
                    );
                }
            }
        }

        await prisma.allowedIpRule.delete({ where: { id } });
        invalidateIpAccessPolicyCache();

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('[IpAccessAdmin] Lỗi xóa IP rule:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi xóa IP.' }, { status: 500 });
    }
}

