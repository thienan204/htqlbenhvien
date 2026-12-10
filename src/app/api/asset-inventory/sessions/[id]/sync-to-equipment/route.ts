import { NextResponse } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { canAccessDepartment, getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import { normalizeVietnameseText } from '@/lib/asset-inventory/excel';
import { recordStockLedgerEntries, type LedgerEntryInput } from '@/lib/equipment-management/ledger';

const DOMAIN_TO_CATEGORY: Record<string, { code: string; name: string }> = {
    HANH_CHINH: { code: 'DM_HANH_CHINH', name: 'Thiết bị Hành chính / CCDC' },
    CNTT: { code: 'DM_CNTT', name: 'Thiết bị Công nghệ thông tin' },
    VTYT: { code: 'DM_VTYT', name: 'Vật tư - Thiết bị Y tế' },
    KHAC: { code: 'DM_KHAC', name: 'Tài sản khác' },
};

function sanitizeCodePart(input: string): string {
    return normalizeVietnameseText(input)
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '')
        .slice(0, 10) || 'KHOA';
}

export async function POST(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await params;
        const body = await req.json().catch(() => ({}));
        const selectedItemIds: string[] | undefined = Array.isArray(body.item_ids) ? body.item_ids : undefined;
        const splitMap: Record<string, boolean> = body.split_map && typeof body.split_map === 'object' ? body.split_map : {};
        const targetWarehouseId: string | undefined = body.warehouse_id;

        const session = await prisma.assetInventorySession.findUnique({
            where: { id },
            include: {
                department: true,
                items: {
                    orderBy: { row_order: 'asc' },
                    include: { catalog: true },
                },
            },
        });

        if (!session) {
            return NextResponse.json({ error: 'Không tìm thấy biên bản kiểm kê' }, { status: 404 });
        }
        if (!canAccessDepartment(ctx, session.ma_khoa)) {
            return NextResponse.json({ error: 'Không có quyền đồng bộ dữ liệu của khoa khác' }, { status: 403 });
        }

        const itemsToSync = session.items.filter((it) => {
            if (selectedItemIds && selectedItemIds.length > 0 && !selectedItemIds.includes(it.id)) {
                return false;
            }
            return (it.kk_so_luong || 0) > 0;
        });

        if (itemsToSync.length === 0) {
            return NextResponse.json(
                { error: 'Không có tài sản nào có số lượng kiểm kê > 0 để đồng bộ' },
                { status: 400 }
            );
        }

        const result = await prisma.$transaction(async (tx) => {
            // 1. Đảm bảo có danh mục chuẩn trong SystemCategory (DANH_MUC_THIET_BI & NHOM_THIET_BI)
            const domainCatIdMap = new Map<string, string>();
            for (const [domainKey, meta] of Object.entries(DOMAIN_TO_CATEGORY)) {
                const sysCat = await tx.systemCategory.upsert({
                    where: { type_code: { type: 'DANH_MUC_THIET_BI', code: meta.code } },
                    update: {},
                    create: {
                        type: 'DANH_MUC_THIET_BI',
                        code: meta.code,
                        name: meta.name,
                        isActive: true,
                    },
                });
                domainCatIdMap.set(domainKey, sysCat.id);
            }

            // Đồng bộ các danh mục chuẩn (Catalog) sang NHOM_THIET_BI trong SystemCategory
            const catalogGroupIdMap = new Map<string, string>();
            for (const it of itemsToSync) {
                if (it.catalog && !catalogGroupIdMap.has(it.catalog.id)) {
                    const sysGroup = await tx.systemCategory.upsert({
                        where: { type_code: { type: 'NHOM_THIET_BI', code: it.catalog.code } },
                        update: { name: it.catalog.standard_name },
                        create: {
                            type: 'NHOM_THIET_BI',
                            code: it.catalog.code,
                            name: it.catalog.standard_name,
                            isActive: true,
                        },
                    });
                    catalogGroupIdMap.set(it.catalog.id, sysGroup.id);

                    if (!it.catalog.system_category_id) {
                        await tx.assetInventoryCatalog.update({
                            where: { id: it.catalog.id },
                            data: { system_category_id: sysGroup.id },
                        });
                    }
                }
            }

            // 2. Khớp hoặc tự tạo Kho của khoa (Warehouse)
            let warehouse = targetWarehouseId
                ? await tx.warehouse.findUnique({ where: { id: targetWarehouseId } })
                : await tx.warehouse.findFirst({
                      where: { department_id: session.ma_khoa, status: 'ACTIVE' },
                      orderBy: { createdAt: 'asc' },
                  });

            if (!warehouse) {
                const whCode = `KHO_${sanitizeCodePart(session.ma_khoa)}_${Date.now().toString(36).slice(-4).toUpperCase()}`;
                warehouse = await tx.warehouse.create({
                    data: {
                        code: whCode,
                        name: `Kho ${session.department?.ten_khoa || session.ma_khoa}`,
                        department_id: session.ma_khoa,
                        warehouse_type: 'KHO_KHOA',
                        status: 'ACTIVE',
                    },
                });
            }

            const yearShort = String(session.inventory_year).slice(-2);
            const deptClean = sanitizeCodePart(session.ma_khoa);
            const codePrefix = `KK${yearShort}_${deptClean}_`;

            const existingCodesRows = await tx.equipment.findMany({
                where: { ma_vttb: { startsWith: codePrefix } },
                select: { ma_vttb: true },
            });
            const usedCodes = new Set(existingCodesRows.map((e) => e.ma_vttb));
            let seq = existingCodesRows.length + 1;

            const nextMaVttb = () => {
                while (true) {
                    const candidate = `${codePrefix}${String(seq).padStart(4, '0')}`;
                    seq++;
                    if (!usedCodes.has(candidate)) {
                        usedCodes.add(candidate);
                        return candidate;
                    }
                }
            };

            let createdCount = 0;
            let updatedCount = 0;
            const ledgerEntries: LedgerEntryInput[] = [];
            const actorName = ctx.user?.name || ctx.user?.username || 'SYSTEM';

            for (const item of itemsToSync) {
                const shouldSplit =
                    splitMap[item.id] !== undefined ? Boolean(splitMap[item.id]) : Boolean(item.split_qr_on_sync);
                const qty = Math.max(1, Math.round(item.kk_so_luong || 1));
                const displayName = item.catalog?.standard_name || item.ten_tscd;
                const categoryId = domainCatIdMap.get(item.asset_domain) || domainCatIdMap.get('HANH_CHINH') || null;
                const groupId = item.catalog_id ? catalogGroupIdMap.get(item.catalog_id) || null : null;

                const noteNorm = normalizeVietnameseText(item.ghi_chu || '');
                const status = noteNorm.includes('hong') ? 'BAO_HONG' : 'DANG_SU_DUNG';
                const unitPrice = qty > 0 && item.kk_nguyen_gia > 0 ? Math.round(item.kk_nguyen_gia / qty) : item.kk_nguyen_gia || null;

                const customFields = {
                    opening_inventory_year: session.inventory_year + 1,
                    synced_from_inventory_year: session.inventory_year,
                    synced_from_session_id: session.id,
                    source_ten_tscd: item.ten_tscd,
                    group_name: item.group_name,
                    hang_nam_sx: item.hang_nam_sx,
                    noi_su_dung: item.noi_su_dung,
                    ghi_chu: item.ghi_chu,
                    co_qd_giao_quan_ly: item.co_qd_giao_quan_ly,
                    kk_gia_tri_con_lai: item.kk_gia_tri_con_lai,
                };

                const existingSyncedIds = (item.synced_equipment_ids && item.synced_equipment_ids.length > 0)
                    ? item.synced_equipment_ids
                    : item.equipment_id
                        ? [item.equipment_id]
                        : [];

                // Kiểm tra các ID cũ còn tồn tại trong bảng Equipment không
                const existingEquipments = existingSyncedIds.length > 0
                    ? await tx.equipment.findMany({
                          where: { id: { in: existingSyncedIds } },
                          select: { id: true },
                      })
                    : [];
                const aliveIds = existingEquipments.map((e) => e.id);

                if (shouldSplit && qty > 1 && qty <= 200) {
                    // Cách A (Tách từng thiết bị riêng lẻ để in QR riêng)
                    const newSyncedIds: string[] = [];

                    for (let i = 0; i < qty; i++) {
                        const existingId = aliveIds[i];
                        if (existingId) {
                            await tx.equipment.update({
                                where: { id: existingId },
                                data: {
                                    ten_vttb: displayName,
                                    category_id: categoryId,
                                    group_id: groupId,
                                    kyhieu: item.model || null,
                                    serial: i === 0 ? item.serial_number || null : null,
                                    dongia: unitPrice,
                                    dongia_vat: unitPrice,
                                    quantity: 1,
                                    status,
                                    warehouse_id: warehouse.id,
                                    custom_fields: { ...customFields, unit_index: i + 1, unit_total: qty },
                                },
                            });
                            newSyncedIds.push(existingId);
                            updatedCount++;
                        } else {
                            const eq = await tx.equipment.create({
                                data: {
                                    ma_vttb: nextMaVttb(),
                                    ten_vttb: displayName,
                                    catalog_id: item.catalog_id || null,
                                    asset_domain: item.asset_domain || 'HANH_CHINH',
                                    source_origin: 'TON_DAU_KIEM_KE',
                                    opening_quantity: 1,
                                    qr_code: crypto.randomUUID(),
                                    category_id: categoryId,
                                    group_id: groupId,
                                    kyhieu: item.model || null,
                                    serial: i === 0 ? item.serial_number || null : null,
                                    quanly_serial: Boolean(item.serial_number),
                                    dongia: unitPrice,
                                    dongia_vat: unitPrice,
                                    vattu_hay_tb: item.asset_domain === 'VTYT' ? 'THIET_BI' : 'THIET_BI',
                                    quantity: 1,
                                    status,
                                    warehouse_id: warehouse.id,
                                    created_by: actorName,
                                    custom_fields: { ...customFields, unit_index: i + 1, unit_total: qty },
                                },
                            });
                            newSyncedIds.push(eq.id);
                            createdCount++;
                            ledgerEntries.push({
                                fiscal_year: session.inventory_year + 1,
                                tx_date: new Date(session.inventory_year + 1, 0, 1),
                                warehouse_id: warehouse.id,
                                catalog_id: item.catalog_id || null,
                                equipment_id: eq.id,
                                asset_domain: item.asset_domain || 'HANH_CHINH',
                                ten_vttb: displayName,
                                movement_type: 'TON_DAU',
                                qty_in: 1,
                                qty_out: 0,
                                qty_change: 1,
                                unit_price: unitPrice,
                                total_value: unitPrice,
                                note: `Tồn đầu từ kiểm kê ${session.inventory_year}`,
                                created_by: actorName,
                            });
                        }
                    }

                    await tx.assetInventoryItem.update({
                        where: { id: item.id },
                        data: {
                            split_qr_on_sync: true,
                            equipment_id: newSyncedIds[0] || null,
                            synced_equipment_ids: newSyncedIds,
                        },
                    });
                } else {
                    // Cách A (Mặc định: 1 dòng thiết bị với quantity = số lượng kiểm kê)
                    const primaryId = aliveIds[0];
                    if (primaryId) {
                        await tx.equipment.update({
                            where: { id: primaryId },
                            data: {
                                ten_vttb: displayName,
                                category_id: categoryId,
                                group_id: groupId,
                                kyhieu: item.model || null,
                                serial: item.serial_number || null,
                                dongia: unitPrice,
                                dongia_vat: unitPrice,
                                quantity: qty,
                                status,
                                warehouse_id: warehouse.id,
                                custom_fields: customFields,
                            },
                        });
                        await tx.assetInventoryItem.update({
                            where: { id: item.id },
                            data: {
                                split_qr_on_sync: false,
                                equipment_id: primaryId,
                                synced_equipment_ids: [primaryId],
                            },
                        });
                        updatedCount++;
                    } else {
                        const eq = await tx.equipment.create({
                            data: {
                                ma_vttb: nextMaVttb(),
                                ten_vttb: displayName,
                                catalog_id: item.catalog_id || null,
                                asset_domain: item.asset_domain || 'HANH_CHINH',
                                source_origin: 'TON_DAU_KIEM_KE',
                                opening_quantity: qty,
                                qr_code: crypto.randomUUID(),
                                category_id: categoryId,
                                group_id: groupId,
                                kyhieu: item.model || null,
                                serial: item.serial_number || null,
                                quanly_serial: Boolean(item.serial_number),
                                dongia: unitPrice,
                                dongia_vat: unitPrice,
                                vattu_hay_tb: 'THIET_BI',
                                quantity: qty,
                                status,
                                warehouse_id: warehouse.id,
                                created_by: actorName,
                                custom_fields: customFields,
                            },
                        });
                        await tx.assetInventoryItem.update({
                            where: { id: item.id },
                            data: {
                                split_qr_on_sync: false,
                                equipment_id: eq.id,
                                synced_equipment_ids: [eq.id],
                            },
                        });
                        createdCount++;
                        ledgerEntries.push({
                            fiscal_year: session.inventory_year + 1,
                            tx_date: new Date(session.inventory_year + 1, 0, 1),
                            warehouse_id: warehouse.id,
                            catalog_id: item.catalog_id || null,
                            equipment_id: eq.id,
                            asset_domain: item.asset_domain || 'HANH_CHINH',
                            ten_vttb: displayName,
                            movement_type: 'TON_DAU',
                            qty_in: qty,
                            qty_out: 0,
                            qty_change: qty,
                            unit_price: unitPrice,
                            total_value: unitPrice !== null ? unitPrice * qty : null,
                            note: `Tồn đầu từ kiểm kê ${session.inventory_year}`,
                            created_by: actorName,
                        });
                    }
                }
            }

            if (ledgerEntries.length > 0) {
                await recordStockLedgerEntries(tx, ledgerEntries);
            }

            await tx.assetInventorySession.update({
                where: { id: session.id },
                data: { synced_to_equipment_at: new Date() },
            });

            return {
                warehouseName: warehouse.name,
                createdCount,
                updatedCount,
                totalSyncedItems: itemsToSync.length,
            };
        });

        return NextResponse.json({
            message: `Đồng bộ thành công vào ${result.warehouseName}: tạo mới ${result.createdCount} thiết bị, cập nhật ${result.updatedCount} thiết bị.`,
            ...result,
        });
    } catch (error: unknown) {
        console.error('Error syncing inventory to equipment:', error);
        const message = error instanceof Error ? error.message : 'Lỗi khi đồng bộ sang Quản lý Thiết bị';
        return NextResponse.json(
            { error: message },
            { status: 500 }
        );
    }
}

