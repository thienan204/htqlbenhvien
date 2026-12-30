import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/actions/auth';

const CONFIG_KEY = 'XML_ERRORS_ALLOW_BULK_DELETE';
const ROUTING_CONFIG_KEY = 'XML_ERRORS_DEFAULT_ROUTING_CONFIG';

export type XmlErrorAuditType =
    | 'MACHINE_AUDIT'
    | 'BED_DAYS_AUDIT'
    | 'KCB_TYPE_AUDIT'
    | 'PL5_AUDIT'
    | 'DETAILED_REPORT';

export type XmlErrorRoutingTarget = 'DEPT' | 'IT_ONLY';

export type XmlErrorDefaultRoutingMap = Record<XmlErrorAuditType, XmlErrorRoutingTarget>;

const DEFAULT_ROUTING_MAP: XmlErrorDefaultRoutingMap = {
    MACHINE_AUDIT: 'DEPT',
    BED_DAYS_AUDIT: 'DEPT',
    KCB_TYPE_AUDIT: 'DEPT',
    PL5_AUDIT: 'DEPT',
    DETAILED_REPORT: 'DEPT',
};

const VALID_AUDIT_TYPES: XmlErrorAuditType[] = [
    'MACHINE_AUDIT',
    'BED_DAYS_AUDIT',
    'KCB_TYPE_AUDIT',
    'PL5_AUDIT',
    'DETAILED_REPORT',
];

function parseRoutingConfig(rawValue?: string | null): XmlErrorDefaultRoutingMap {
    const result: XmlErrorDefaultRoutingMap = { ...DEFAULT_ROUTING_MAP };
    if (!rawValue) return result;
    try {
        const parsed = JSON.parse(rawValue);
        if (parsed && typeof parsed === 'object') {
            for (const key of VALID_AUDIT_TYPES) {
                const v = (parsed as Record<string, unknown>)[key];
                if (v === 'DEPT' || v === 'IT_ONLY') {
                    result[key] = v;
                }
            }
        }
    } catch {
        // Fallback to safe defaults if stored JSON is invalid
    }
    return result;
}

export async function GET() {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const configs = await prisma.systemConfig.findMany({
            where: { key: { in: [CONFIG_KEY, ROUTING_CONFIG_KEY] } },
            select: { key: true, value: true },
        });

        const bulkDeleteRow = configs.find((c) => c.key === CONFIG_KEY);
        const routingRow = configs.find((c) => c.key === ROUTING_CONFIG_KEY);

        const isAdmin = user.role === 'ADMIN';
        const canConfigureRouting = user.role === 'ADMIN' || user.role === 'CNTT';
        const canBulkDistribute = user.role === 'ADMIN' || Boolean(user.isITLeader);

        return NextResponse.json({
            allowBulkDeleteAll: isAdmin ? bulkDeleteRow?.value === 'true' : false,
            defaultRouting: parseRoutingConfig(routingRow?.value),
            canConfigureRouting,
            canBulkDistribute,
        });
    } catch (error: unknown) {
        console.error('Lỗi đọc cấu hình xml-errors:', error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : 'Internal Server Error' },
            { status: 500 }
        );
    }
}

export async function PUT(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const isAdmin = user.role === 'ADMIN';
        const canConfigureRouting = user.role === 'ADMIN' || user.role === 'CNTT';

        const body = await req.json();
        const hasBulkDelete = body && Object.prototype.hasOwnProperty.call(body, 'allowBulkDeleteAll');
        const hasRouting = body && Object.prototype.hasOwnProperty.call(body, 'defaultRouting');

        if (hasBulkDelete && !isAdmin) {
            return NextResponse.json(
                { error: 'Chỉ Admin mới có quyền thay đổi cấu hình Xóa tất cả' },
                { status: 403 }
            );
        }

        if (hasRouting && !canConfigureRouting) {
            return NextResponse.json(
                { error: 'Chỉ Admin hoặc CNTT mới có quyền thay đổi cấu hình phân luồng xử lý' },
                { status: 403 }
            );
        }

        if (hasBulkDelete) {
            const allowBulkDeleteAll = Boolean(body.allowBulkDeleteAll);
            await prisma.systemConfig.upsert({
                where: { key: CONFIG_KEY },
                update: { value: String(allowBulkDeleteAll) },
                create: {
                    key: CONFIG_KEY,
                    value: String(allowBulkDeleteAll),
                    description: 'Cho phép Admin hiển thị nút Chọn tất cả & Xóa tất cả tại Danh sách lỗi XML',
                },
            });
        }

        if (hasRouting && body.defaultRouting && typeof body.defaultRouting === 'object') {
            const existingRow = await prisma.systemConfig.findUnique({
                where: { key: ROUTING_CONFIG_KEY },
                select: { value: true },
            });
            const merged = parseRoutingConfig(existingRow?.value);
            for (const key of VALID_AUDIT_TYPES) {
                const nextVal = (body.defaultRouting as Record<string, unknown>)[key];
                if (nextVal === 'DEPT' || nextVal === 'IT_ONLY') {
                    merged[key] = nextVal;
                }
            }

            await prisma.systemConfig.upsert({
                where: { key: ROUTING_CONFIG_KEY },
                update: { value: JSON.stringify(merged) },
                create: {
                    key: ROUTING_CONFIG_KEY,
                    value: JSON.stringify(merged),
                    title: 'Cấu hình phân luồng mặc định khi lưu lỗi XML',
                    description: 'Quy định mặc định khi lưu lỗi cho từng loại đối soát: DEPT (Khoa phòng xử lý) hoặc IT_ONLY (CNTT chia việc, ẩn với Khoa)',
                    module: 'BHYT',
                    dataType: 'JSON',
                },
            });
        }

        const updatedConfigs = await prisma.systemConfig.findMany({
            where: { key: { in: [CONFIG_KEY, ROUTING_CONFIG_KEY] } },
            select: { key: true, value: true },
        });
        const bulkDeleteRow = updatedConfigs.find((c) => c.key === CONFIG_KEY);
        const routingRow = updatedConfigs.find((c) => c.key === ROUTING_CONFIG_KEY);

        return NextResponse.json({
            allowBulkDeleteAll: isAdmin ? bulkDeleteRow?.value === 'true' : false,
            defaultRouting: parseRoutingConfig(routingRow?.value),
            canConfigureRouting,
        });
    } catch (error: unknown) {
        console.error('Lỗi cập nhật cấu hình xml-errors:', error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : 'Internal Server Error' },
            { status: 500 }
        );
    }
}
