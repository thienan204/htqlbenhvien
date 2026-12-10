import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { createDeleteSnapshot } from '@/lib/deleteProtection';
import {
    canReadDepartmentWarehouse,
    getEquipmentAuthContext,
    requireAuthResponse,
    requireManagerResponse,
} from '@/lib/equipment-management/auth';

const ALLOWED_EQUIPMENT_STATUSES = new Set([
    'TRONG_KHO',
    'DANG_SU_DUNG',
    'BAO_HONG',
    'THANH_LY',
]);

export async function GET(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { id } = await params;
        const equipment = await prisma.equipment.findUnique({
            where: { id },
            include: {
                warehouse: {
                    include: { department: true },
                },
                catalog: true,
                maintenanceLogs: {
                    orderBy: { createdAt: 'desc' },
                },
                stockLedgers: {
                    orderBy: { tx_date: 'desc' },
                    take: 50,
                    include: {
                        warehouse: { select: { name: true, code: true } },
                        voucher: { select: { voucher_code: true, type: true, sub_type: true } },
                    },
                },
            },
        });

        if (!equipment || equipment.is_deleted) {
            return NextResponse.json({ error: 'Không tìm thấy thiết bị' }, { status: 404 });
        }

        if (!canReadDepartmentWarehouse(ctx, equipment.warehouse?.department_id)) {
            return NextResponse.json(
                { error: 'Không có quyền xem thiết bị của khoa khác.' },
                { status: 403 }
            );
        }

        return NextResponse.json(equipment);
    } catch (error) {
        console.error('Error fetching equipment:', error);
        return NextResponse.json({ error: 'Lỗi tải thông tin thiết bị' }, { status: 500 });
    }
}

export async function PUT(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { id } = await params;
        const existing = await prisma.equipment.findUnique({
            where: { id },
            include: { warehouse: { select: { department_id: true } } },
        });

        if (!existing || existing.is_deleted) {
            return NextResponse.json({ error: 'Không tìm thấy thiết bị' }, { status: 404 });
        }

        if (!canReadDepartmentWarehouse(ctx, existing.warehouse?.department_id)) {
            return NextResponse.json(
                { error: 'Không có quyền thao tác thiết bị của khoa khác.' },
                { status: 403 }
            );
        }

        const body = (await req.json()) as Record<string, unknown>;

        // Hỗ trợ hành động Báo hỏng / Đưa vào dùng lại cho cả Khoa & Quản lý
        if (body.action === 'REPORT_BROKEN') {
            const issueDesc =
                typeof body.issue_description === 'string' && body.issue_description.trim()
                    ? body.issue_description.trim()
                    : 'Báo hỏng từ khoa/phòng';
            const updated = await prisma.$transaction(async (tx) => {
                await tx.maintenanceLog.create({
                    data: {
                        equipment_id: id,
                        reported_by: ctx.userDisplay,
                        reported_date: new Date(),
                        issue_description: issueDesc,
                        status: 'PENDING',
                    },
                });
                return tx.equipment.update({
                    where: { id },
                    data: {
                        status: 'BAO_HONG',
                        updated_by: ctx.userDisplay,
                    },
                });
            });
            return NextResponse.json(updated);
        }

        // User khoa thông thường chỉ được báo hỏng / cập nhật trạng thái sử dụng tại khoa, không sửa hồ sơ gốc
        if (!ctx.isEquipmentManager) {
            const nextStatus = typeof body.status === 'string' ? body.status : undefined;
            if (!nextStatus || !['DANG_SU_DUNG', 'BAO_HONG'].includes(nextStatus)) {
                return NextResponse.json(
                    { error: 'Tài khoản khoa chỉ được phép báo hỏng hoặc xác nhận đưa thiết bị vào sử dụng.' },
                    { status: 403 }
                );
            }
            const updated = await prisma.equipment.update({
                where: { id },
                data: {
                    status: nextStatus,
                    updated_by: ctx.userDisplay,
                },
            });
            return NextResponse.json(updated);
        }

        // Whitelist các trường hồ sơ được phép sửa (cấm ghi đè warehouse_id, quantity, qr_code, voucher_id ngoài luồng phiếu)
        const updatePayload: Prisma.EquipmentUpdateInput = {
            updated_by: ctx.userDisplay,
        };

        if (typeof body.ten_vttb === 'string' && body.ten_vttb.trim()) {
            updatePayload.ten_vttb = body.ten_vttb.trim();
        }
        if (body.ten_bv !== undefined) {
            updatePayload.ten_bv = body.ten_bv ? String(body.ten_bv).trim() : null;
        }
        if (body.serial !== undefined) {
            updatePayload.serial = body.serial ? String(body.serial).trim() : null;
        }
        if (body.quanly_serial !== undefined) {
            updatePayload.quanly_serial = Boolean(body.quanly_serial);
        }
        if (body.kyhieu !== undefined) {
            updatePayload.kyhieu = body.kyhieu ? String(body.kyhieu).trim() : null;
        }
        if (body.donvitinh !== undefined) {
            updatePayload.donvitinh = body.donvitinh ? String(body.donvitinh).trim() : null;
        }
        if (body.ma_may_bhyt !== undefined) {
            updatePayload.ma_may_bhyt = body.ma_may_bhyt ? String(body.ma_may_bhyt) : null;
        }
        if (body.nguon_so_huu !== undefined) {
            updatePayload.nguon_so_huu = body.nguon_so_huu ? String(body.nguon_so_huu).trim() : null;
        }
        if (body.so_luu_hanh !== undefined) {
            updatePayload.so_luu_hanh = body.so_luu_hanh ? String(body.so_luu_hanh).trim() : null;
        }
        if (body.ten_ketoan !== undefined) {
            updatePayload.ten_ketoan = body.ten_ketoan ? String(body.ten_ketoan).trim() : null;
        }
        if (body.bao_hanh !== undefined) {
            updatePayload.bao_hanh = Boolean(body.bao_hanh);
        }
        if (body.ngay_bdbh !== undefined) {
            updatePayload.ngay_bdbh = body.ngay_bdbh ? new Date(String(body.ngay_bdbh)) : null;
        }
        if (body.ngay_ktbh !== undefined) {
            updatePayload.ngay_ktbh = body.ngay_ktbh ? new Date(String(body.ngay_ktbh)) : null;
        }
        if (body.pp_tinh_khauhao !== undefined) {
            updatePayload.pp_tinh_khauhao = body.pp_tinh_khauhao ? String(body.pp_tinh_khauhao) : null;
        }
        if (body.thoigian_khauhao !== undefined) {
            updatePayload.thoigian_khauhao = body.thoigian_khauhao ? Number(body.thoigian_khauhao) : null;
        }
        if (typeof body.status === 'string' && ALLOWED_EQUIPMENT_STATUSES.has(body.status)) {
            updatePayload.status = body.status;
        }
        if (typeof body.catalog_id === 'string') {
            updatePayload.catalog = body.catalog_id
                ? { connect: { id: body.catalog_id } }
                : { disconnect: true };
        }
        if (body.asset_domain !== undefined) {
            updatePayload.asset_domain = body.asset_domain ? String(body.asset_domain) : null;
        }
        if (body.custom_fields && typeof body.custom_fields === 'object') {
            updatePayload.custom_fields = body.custom_fields as Prisma.InputJsonValue;
        }

        const equipment = await prisma.equipment.update({
            where: { id },
            data: updatePayload,
        });

        return NextResponse.json(equipment);
    } catch (error: unknown) {
        console.error('Error updating equipment:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2025') {
            return NextResponse.json({ error: 'Không tìm thấy thiết bị' }, { status: 404 });
        }
        if (prismaErr?.code === 'P2002') {
            return NextResponse.json({ error: 'Mã thiết bị đã tồn tại' }, { status: 400 });
        }
        return NextResponse.json({ error: 'Lỗi khi cập nhật thiết bị' }, { status: 500 });
    }
}

export async function DELETE(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const mgrErr = requireManagerResponse(ctx);
        if (mgrErr) return mgrErr;

        const { id } = await params;

        const equipment = await prisma.equipment.findUnique({
            where: { id },
            include: {
                _count: {
                    select: {
                        maintenanceLogs: true,
                        voucherDetails: true,
                        assetInventoryItems: true,
                    },
                },
                stockLedgers: {
                    select: { movement_type: true, qty_out: true },
                },
            },
        });

        if (!equipment || equipment.is_deleted) {
            return NextResponse.json({ error: 'Không tìm thấy thiết bị' }, { status: 404 });
        }

        const hasOutMovement = equipment.stockLedgers.some((l) => l.qty_out > 0);
        if (
            equipment.voucher_id ||
            equipment._count.voucherDetails > 0 ||
            equipment._count.maintenanceLogs > 0 ||
            equipment._count.assetInventoryItems > 0 ||
            hasOutMovement
        ) {
            return NextResponse.json(
                {
                    error:
                        'Không thể xóa vì thiết bị đã gắn với Phiếu kho, Kiểm kê hoặc Nhật ký bảo trì. Vui lòng lập phiếu Xuất thanh lý / Chuyển trạng thái để bảo toàn lịch sử.',
                },
                { status: 400 }
            );
        }

        await prisma.$transaction(async (tx) => {
            await createDeleteSnapshot({
                tx,
                tableName: 'Equipment',
                displayName: `Thiết bị ${equipment.ten_vttb} (${equipment.ma_vttb})`,
                actionType: 'BULK_DELETE',
                filterSummary: `id=${id}`,
                recordsCount: 1,
                data: equipment,
                user: ctx.user,
            });

            // Soft Delete để bảo toàn khóa ngoại & lịch sử sổ cái
            await tx.equipment.update({
                where: { id },
                data: {
                    is_deleted: true,
                    deleted_at: new Date(),
                    deleted_by: ctx.userDisplay,
                },
            });
        });

        return NextResponse.json({ message: 'Đã xóa mềm thiết bị thành công (đã lưu snapshot dự phòng).' });
    } catch (error: unknown) {
        console.error('Error deleting equipment:', error);
        return NextResponse.json({ error: 'Lỗi khi xóa thiết bị' }, { status: 500 });
    }
}
