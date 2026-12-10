import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import { normalizeVietnameseText } from '@/lib/asset-inventory/excel';

function sanitizeCodePart(input: string): string {
    return (
        normalizeVietnameseText(input)
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '')
            .slice(0, 10) || 'KHOA'
    );
}

// Dọn các thiết bị được sinh từ đồng bộ Kiểm kê (KKxx_...) của khoa chưa có phiếu nhập hay bảo trì để thử nghiệm lại qua Bảng Tạm
export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json().catch(() => ({}));
        const { ma_khoa, inventory_year = 2026 } = body as { ma_khoa?: string; inventory_year?: number };

        if (!ma_khoa || ma_khoa === 'ALL') {
            if (!ctx.isAdmin) {
                return NextResponse.json({ error: 'Vui lòng chọn Khoa/Phòng cần thu hồi' }, { status: 400 });
            }
        } else if (!ctx.isAdmin && ctx.ma_khoa !== ma_khoa) {
            return NextResponse.json({ error: 'Không có quyền thao tác khoa khác' }, { status: 403 });
        }

        const yearShort = String(inventory_year).slice(-2);
        const prefix =
            ma_khoa && ma_khoa !== 'ALL'
                ? `KK${yearShort}_${sanitizeCodePart(ma_khoa)}_`
                : `KK${yearShort}_`;

        const candidates = await prisma.equipment.findMany({
            where: {
                ma_vttb: { startsWith: prefix },
                voucher_id: null,
                ...(ma_khoa && ma_khoa !== 'ALL' ? { warehouse: { department_id: ma_khoa } } : {}),
            },
            include: {
                _count: { select: { maintenanceLogs: true } },
            },
        });

        const deletableIds = candidates
            .filter((e) => e._count.maintenanceLogs === 0)
            .map((e) => e.id);

        if (deletableIds.length === 0) {
            return NextResponse.json({
                message: 'Không có thiết bị đồng bộ nào đủ điều kiện thu hồi',
                deletedCount: 0,
            });
        }

        await prisma.$transaction(async (tx) => {
            await tx.equipmentStockLedger.deleteMany({
                where: { equipment_id: { in: deletableIds }, voucher_id: null },
            });
            await tx.equipment.deleteMany({ where: { id: { in: deletableIds } } });

            // Đưa các dòng staging đã commit tương ứng về trạng thái CLEANED để chuẩn hóa/lưu lại nếu cần
            await tx.assetEquipmentStaging.updateMany({
                where: {
                    inventory_year: Number(inventory_year),
                    ...(ma_khoa && ma_khoa !== 'ALL' ? { ma_khoa } : {}),
                    staging_status: 'COMMITTED',
                },
                data: {
                    staging_status: 'CLEANED',
                    committed_equipment_ids: [],
                    committed_at: null,
                    committed_by: null,
                },
            });

            await tx.assetInventorySession.updateMany({
                where: {
                    inventory_year: Number(inventory_year),
                    ...(ma_khoa && ma_khoa !== 'ALL' ? { ma_khoa } : {}),
                },
                data: { synced_to_equipment_at: null },
            });
        });

        return NextResponse.json({
            message: `Đã thu hồi ${deletableIds.length} thiết bị đồng bộ (mã ${prefix}*) khỏi Kho chính thức.`,
            deletedCount: deletableIds.length,
        });
    } catch (error) {
        console.error('Error cleaning up synced equipment:', error);
        return NextResponse.json({ error: 'Lỗi khi thu hồi thiết bị đã đồng bộ' }, { status: 500 });
    }
}

