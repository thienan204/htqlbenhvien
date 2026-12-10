import crypto from 'crypto';
import type { InventoryVoucher, InventoryVoucherDetail, Prisma } from '@prisma/client';
import {
    assertFiscalYearUnlocked,
    type LedgerEntryInput,
    recordStockLedgerEntries,
} from '@/lib/equipment-management/ledger';

export type VoucherWithDetails = InventoryVoucher & {
    details: InventoryVoucherDetail[];
};

export interface VoucherDetailInput {
    catalog_id?: string | null;
    equipment_id?: string | null;
    asset_domain?: string | null;
    ten_vttb: string;
    ten_bv?: string | null;
    ma_may_bhyt?: string | null;
    nguon_so_huu?: string | null;
    so_luu_hanh?: string | null;
    mau06_id?: string | null;
    kyhieu?: string | null;
    donvitinh?: string | null;
    category_id?: string | null;
    group_id?: string | null;
    type_id?: string | null;
    quantity?: number;
    dongia?: number | null;
    vat?: number | null;
    dongia_vat?: number | null;
    thanh_tien?: number | null;
    manufacturer_id?: string | null;
    country_id?: string | null;
    funding_source_id?: string | null;
    is_auto_generate?: boolean;
    serial_numbers?: string | null;
}

export async function enrichDetailFromCatalog(
    tx: Prisma.TransactionClient,
    details: VoucherDetailInput[]
): Promise<VoucherDetailInput[]> {
    const catIds = Array.from(
        new Set(details.map((d) => d.catalog_id).filter((id): id is string => Boolean(id)))
    );
    if (catIds.length === 0) return details;

    const catalogs = await tx.assetInventoryCatalog.findMany({
        where: { id: { in: catIds } },
    });
    const catMap = new Map(catalogs.map((c) => [c.id, c]));

    return details.map((d) => {
        if (!d.catalog_id) return d;
        const cat = catMap.get(d.catalog_id);
        if (!cat) return d;
        return {
            ...d,
            ten_vttb: d.ten_vttb?.trim() || cat.standard_name,
            asset_domain: d.asset_domain || cat.asset_domain,
            ten_bv: d.ten_bv ?? cat.ten_bv,
            ma_may_bhyt: d.ma_may_bhyt ?? cat.ma_may_bhyt,
            nguon_so_huu: d.nguon_so_huu ?? cat.nguon_so_huu,
            so_luu_hanh: d.so_luu_hanh ?? cat.so_luu_hanh,
            mau06_id: d.mau06_id ?? cat.mau06_id,
            kyhieu: d.kyhieu ?? cat.ky_hieu,
            donvitinh: d.donvitinh ?? cat.unit,
        };
    });
}

export async function executeVoucherApproval(
    tx: Prisma.TransactionClient,
    voucher: VoucherWithDetails,
    approverDisplay: string
): Promise<InventoryVoucher> {
    const txDate = voucher.document_date || voucher.received_date || voucher.createdAt || new Date();
    const fiscalYear = voucher.fiscal_year || txDate.getFullYear();

    await assertFiscalYearUnlocked(tx, fiscalYear, voucher.from_warehouse_id);
    await assertFiscalYearUnlocked(tx, fiscalYear, voucher.to_warehouse_id);

    const updatedVoucher = await tx.inventoryVoucher.update({
        where: { id: voucher.id },
        data: {
            status: 'APPROVED',
            fiscal_year: fiscalYear,
            approved_by: approverDisplay,
            approved_at: new Date(),
        },
    });

    const ledgerEntries: LedgerEntryInput[] = [];

    // 1. NHẬP MỚI / KHAI BÁO TỒN ĐẦU / NHẬP HOÀN TRẢ KHÔNG QUA EQUIPMENT_ID CŨ
    if (
        voucher.type === 'NHAP_KHO' &&
        (voucher.sub_type === 'NHAP_MOI' ||
            voucher.sub_type === 'KHAI_BAO_TON_DAU' ||
            (voucher.sub_type === 'NHAP_HOAN_TRA' && !voucher.details.some((d) => d.equipment_id)))
    ) {
        if (!voucher.to_warehouse_id) {
            throw new Error('Phiếu nhập kho bắt buộc phải chọn Kho nhận.');
        }

        const isOpening = voucher.sub_type === 'KHAI_BAO_TON_DAU';
        const isReturn = voucher.sub_type === 'NHAP_HOAN_TRA';
        const sourceOrigin = isOpening ? 'TON_DAU_KIEM_KE' : 'NHAP_MOI';
        const movementType = isOpening ? 'TON_DAU' : isReturn ? 'THU_HOI' : 'NHAP_MOI';

        for (const d of voucher.details) {
            const qty = Math.max(1, d.quantity || 1);
            const unitPrice = d.dongia_vat ?? d.dongia ?? null;

            if (d.is_auto_generate) {
                const serials = d.serial_numbers
                    ? d.serial_numbers
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean)
                    : [];
                for (let i = 0; i < qty; i++) {
                    const eq = await tx.equipment.create({
                        data: {
                            ma_vttb: `${voucher.voucher_code}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
                            ten_vttb: d.ten_vttb,
                            qr_code: crypto.randomUUID(),
                            catalog_id: d.catalog_id || null,
                            asset_domain: d.asset_domain || null,
                            source_origin: sourceOrigin,
                            opening_quantity: isOpening ? 1 : 0,
                            category_id: d.category_id,
                            group_id: d.group_id,
                            type_id: d.type_id,
                            manufacturer_id: d.manufacturer_id,
                            country_id: d.country_id,
                            funding_source_id: d.funding_source_id,
                            donvitinh: d.donvitinh,
                            kyhieu: d.kyhieu,
                            ten_bv: d.ten_bv,
                            ma_may_bhyt: d.ma_may_bhyt,
                            nguon_so_huu: d.nguon_so_huu,
                            so_luu_hanh: d.so_luu_hanh,
                            mau06_id: d.mau06_id,
                            serial: serials[i] || null,
                            quanly_serial: true,
                            dongia: d.dongia,
                            vat: d.vat,
                            dongia_vat: d.dongia_vat,
                            quantity: 1,
                            status: 'TRONG_KHO',
                            warehouse_id: voucher.to_warehouse_id,
                            vattu_hay_tb: 'THIET_BI',
                            voucher_id: voucher.id,
                            created_by: approverDisplay,
                        },
                    });

                    ledgerEntries.push({
                        fiscal_year: fiscalYear,
                        tx_date: txDate,
                        warehouse_id: voucher.to_warehouse_id,
                        catalog_id: d.catalog_id,
                        equipment_id: eq.id,
                        voucher_id: voucher.id,
                        asset_domain: d.asset_domain,
                        ten_vttb: d.ten_vttb,
                        movement_type: movementType,
                        qty_in: 1,
                        qty_out: 0,
                        qty_change: 1,
                        unit_price: unitPrice,
                        total_value: unitPrice,
                        note: `Phiếu ${voucher.voucher_code}`,
                        created_by: approverDisplay,
                    });
                }
            } else {
                const eq = await tx.equipment.create({
                    data: {
                        ma_vttb: `${voucher.voucher_code}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
                        ten_vttb: d.ten_vttb,
                        qr_code: crypto.randomUUID(),
                        catalog_id: d.catalog_id || null,
                        asset_domain: d.asset_domain || null,
                        source_origin: sourceOrigin,
                        opening_quantity: isOpening ? qty : 0,
                        category_id: d.category_id,
                        group_id: d.group_id,
                        type_id: d.type_id,
                        manufacturer_id: d.manufacturer_id,
                        country_id: d.country_id,
                        funding_source_id: d.funding_source_id,
                        donvitinh: d.donvitinh,
                        kyhieu: d.kyhieu,
                        ten_bv: d.ten_bv,
                        ma_may_bhyt: d.ma_may_bhyt,
                        nguon_so_huu: d.nguon_so_huu,
                        so_luu_hanh: d.so_luu_hanh,
                        mau06_id: d.mau06_id,
                        serial: d.serial_numbers || null,
                        quanly_serial: false,
                        dongia: d.dongia,
                        vat: d.vat,
                        dongia_vat: d.dongia_vat,
                        quantity: qty,
                        status: 'TRONG_KHO',
                        warehouse_id: voucher.to_warehouse_id,
                        vattu_hay_tb: 'VAT_TU',
                        voucher_id: voucher.id,
                        created_by: approverDisplay,
                    },
                });

                ledgerEntries.push({
                    fiscal_year: fiscalYear,
                    tx_date: txDate,
                    warehouse_id: voucher.to_warehouse_id,
                    catalog_id: d.catalog_id,
                    equipment_id: eq.id,
                    voucher_id: voucher.id,
                    asset_domain: d.asset_domain,
                    ten_vttb: d.ten_vttb,
                    movement_type: movementType,
                    qty_in: qty,
                    qty_out: 0,
                    qty_change: qty,
                    unit_price: unitPrice,
                    total_value: unitPrice !== null ? unitPrice * qty : null,
                    note: `Phiếu ${voucher.voucher_code}`,
                    created_by: approverDisplay,
                });
            }
        }
    }

    // 2. XUẤT CHUYỂN KHO HOẶC NHẬP HOÀN TRẢ CÓ CHỌN THIẾT BỊ TỪ KHO NGUỒN
    else if (voucher.sub_type === 'XUAT_CHUYEN_KHO' || voucher.sub_type === 'NHAP_HOAN_TRA') {
        if (!voucher.from_warehouse_id || !voucher.to_warehouse_id) {
            throw new Error('Phiếu chuyển kho / hoàn trả bắt buộc phải có Kho xuất và Kho nhận.');
        }
        if (voucher.from_warehouse_id === voucher.to_warehouse_id) {
            throw new Error('Kho xuất và Kho nhận không được trùng nhau.');
        }

        for (const d of voucher.details) {
            if (!d.equipment_id) {
                throw new Error(`Dòng "${d.ten_vttb}" chưa chọn thiết bị thực tế từ kho nguồn.`);
            }
            const qty = Math.max(1, d.quantity || 1);
            const eq = await tx.equipment.findUnique({ where: { id: d.equipment_id } });
            if (!eq || eq.is_deleted || eq.warehouse_id !== voucher.from_warehouse_id) {
                throw new Error(`Thiết bị "${d.ten_vttb}" không còn tồn tại trong kho nguồn.`);
            }
            if (eq.quantity < qty) {
                throw new Error(`Số lượng tồn kho của "${eq.ten_vttb}" (${eq.quantity}) không đủ để xuất ${qty}.`);
            }

            const unitPrice = eq.dongia_vat ?? eq.dongia ?? d.dongia_vat ?? d.dongia ?? null;
            const resolvedCatalogId = d.catalog_id || eq.catalog_id || null;
            const resolvedDomain = d.asset_domain || eq.asset_domain || null;

            let targetEquipmentId = eq.id;

            if (eq.quanly_serial || eq.quantity === qty) {
                // Chuyển nguyên thiết bị (hoặc hết số lượng của dòng) sang kho nhận
                const resUpdate = await tx.equipment.updateMany({
                    where: {
                        id: eq.id,
                        warehouse_id: voucher.from_warehouse_id,
                        quantity: { gte: qty },
                        is_deleted: false,
                    },
                    data: {
                        warehouse_id: voucher.to_warehouse_id,
                        status: voucher.sub_type === 'NHAP_HOAN_TRA' ? 'TRONG_KHO' : 'DANG_SU_DUNG',
                        source_origin: 'CHUYEN_KHO',
                        updated_by: approverDisplay,
                    },
                });
                if (resUpdate.count === 0) {
                    throw new Error(`Xung đột dữ liệu tồn kho cho thiết bị "${eq.ten_vttb}". Vui lòng thử lại.`);
                }
            } else {
                // Tách một phần số lượng sang kho nhận
                const decRes = await tx.equipment.updateMany({
                    where: {
                        id: eq.id,
                        warehouse_id: voucher.from_warehouse_id,
                        quantity: { gte: qty },
                        is_deleted: false,
                    },
                    data: {
                        quantity: { decrement: qty },
                        updated_by: approverDisplay,
                    },
                });
                if (decRes.count === 0) {
                    throw new Error(`Số lượng tồn không đủ cho vật tư "${eq.ten_vttb}".`);
                }

                const newEq = await tx.equipment.create({
                    data: {
                        ma_vttb: `${voucher.voucher_code}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
                        ten_vttb: eq.ten_vttb,
                        qr_code: crypto.randomUUID(),
                        catalog_id: eq.catalog_id,
                        asset_domain: eq.asset_domain,
                        source_origin: 'CHUYEN_KHO',
                        opening_quantity: 0,
                        category_id: eq.category_id,
                        group_id: eq.group_id,
                        type_id: eq.type_id,
                        manufacturer_id: eq.manufacturer_id,
                        country_id: eq.country_id,
                        production_year_id: eq.production_year_id,
                        funding_source_id: eq.funding_source_id,
                        donvitinh: eq.donvitinh,
                        vattu_hay_tb: eq.vattu_hay_tb,
                        kyhieu: eq.kyhieu,
                        serial: eq.serial,
                        quanly_serial: false,
                        dongia: eq.dongia,
                        vat: eq.vat,
                        dongia_vat: eq.dongia_vat,
                        ten_bv: eq.ten_bv,
                        ma_may_bhyt: eq.ma_may_bhyt,
                        nguon_so_huu: eq.nguon_so_huu,
                        so_luu_hanh: eq.so_luu_hanh,
                        mau06_id: eq.mau06_id,
                        custom_fields: eq.custom_fields ? JSON.parse(JSON.stringify(eq.custom_fields)) : {},
                        warehouse_id: voucher.to_warehouse_id,
                        quantity: qty,
                        status: voucher.sub_type === 'NHAP_HOAN_TRA' ? 'TRONG_KHO' : 'DANG_SU_DUNG',
                        voucher_id: voucher.id,
                        created_by: approverDisplay,
                    },
                });
                targetEquipmentId = newEq.id;
            }

            ledgerEntries.push(
                {
                    fiscal_year: fiscalYear,
                    tx_date: txDate,
                    warehouse_id: voucher.from_warehouse_id,
                    catalog_id: resolvedCatalogId,
                    equipment_id: eq.id,
                    voucher_id: voucher.id,
                    asset_domain: resolvedDomain,
                    ten_vttb: eq.ten_vttb,
                    movement_type: 'CHUYEN_KHO_XUAT',
                    qty_in: 0,
                    qty_out: qty,
                    qty_change: -qty,
                    unit_price: unitPrice,
                    total_value: unitPrice !== null ? unitPrice * qty : null,
                    note: `Chuyển kho theo phiếu ${voucher.voucher_code}`,
                    created_by: approverDisplay,
                },
                {
                    fiscal_year: fiscalYear,
                    tx_date: txDate,
                    warehouse_id: voucher.to_warehouse_id,
                    catalog_id: resolvedCatalogId,
                    equipment_id: targetEquipmentId,
                    voucher_id: voucher.id,
                    asset_domain: resolvedDomain,
                    ten_vttb: eq.ten_vttb,
                    movement_type: voucher.sub_type === 'NHAP_HOAN_TRA' ? 'THU_HOI' : 'CHUYEN_KHO_NHAP',
                    qty_in: qty,
                    qty_out: 0,
                    qty_change: qty,
                    unit_price: unitPrice,
                    total_value: unitPrice !== null ? unitPrice * qty : null,
                    note: `Nhận chuyển kho theo phiếu ${voucher.voucher_code}`,
                    created_by: approverDisplay,
                }
            );
        }
    }

    // 3. XUẤT ĐƯA VÀO SỬ DỤNG TẠI CHỖ (trong cùng Kho/Khoa)
    else if (voucher.sub_type === 'XUAT_SU_DUNG') {
        for (const d of voucher.details) {
            if (!d.equipment_id) {
                throw new Error(`Dòng "${d.ten_vttb}" chưa chọn thiết bị từ kho nguồn.`);
            }
            const qty = Math.max(1, d.quantity || 1);
            const eq = await tx.equipment.findUnique({ where: { id: d.equipment_id } });
            if (!eq || eq.is_deleted || eq.quantity < qty) {
                throw new Error(`Số lượng khả dụng của "${d.ten_vttb}" không đủ.`);
            }

            if (eq.quanly_serial || eq.quantity === qty) {
                await tx.equipment.update({
                    where: { id: eq.id },
                    data: { status: 'DANG_SU_DUNG', updated_by: approverDisplay },
                });
            } else {
                await tx.equipment.update({
                    where: { id: eq.id },
                    data: { quantity: { decrement: qty }, updated_by: approverDisplay },
                });
                await tx.equipment.create({
                    data: {
                        ma_vttb: `${voucher.voucher_code}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
                        ten_vttb: eq.ten_vttb,
                        qr_code: crypto.randomUUID(),
                        catalog_id: eq.catalog_id,
                        asset_domain: eq.asset_domain,
                        source_origin: eq.source_origin,
                        category_id: eq.category_id,
                        group_id: eq.group_id,
                        type_id: eq.type_id,
                        manufacturer_id: eq.manufacturer_id,
                        country_id: eq.country_id,
                        funding_source_id: eq.funding_source_id,
                        donvitinh: eq.donvitinh,
                        vattu_hay_tb: eq.vattu_hay_tb,
                        kyhieu: eq.kyhieu,
                        quanly_serial: false,
                        dongia: eq.dongia,
                        vat: eq.vat,
                        dongia_vat: eq.dongia_vat,
                        ten_bv: eq.ten_bv,
                        ma_may_bhyt: eq.ma_may_bhyt,
                        nguon_so_huu: eq.nguon_so_huu,
                        so_luu_hanh: eq.so_luu_hanh,
                        mau06_id: eq.mau06_id,
                        warehouse_id: eq.warehouse_id,
                        quantity: qty,
                        status: 'DANG_SU_DUNG',
                        voucher_id: voucher.id,
                        created_by: approverDisplay,
                    },
                });
            }

            ledgerEntries.push({
                fiscal_year: fiscalYear,
                tx_date: txDate,
                warehouse_id: eq.warehouse_id,
                catalog_id: d.catalog_id || eq.catalog_id,
                equipment_id: eq.id,
                voucher_id: voucher.id,
                asset_domain: d.asset_domain || eq.asset_domain,
                ten_vttb: eq.ten_vttb,
                movement_type: 'XUAT_SU_DUNG',
                qty_in: 0,
                qty_out: 0,
                qty_change: 0,
                unit_price: eq.dongia_vat ?? eq.dongia ?? null,
                total_value: null,
                note: `Đưa ${qty} vào sử dụng tại khoa (Phiếu ${voucher.voucher_code})`,
                created_by: approverDisplay,
            });
        }
    }

    // 4. XUẤT TRẢ NCC / XUẤT THANH LÝ (Giảm thực tế tồn kho)
    else if (voucher.sub_type === 'XUAT_TRA_NCC' || voucher.sub_type === 'XUAT_THANH_LY') {
        for (const d of voucher.details) {
            if (!d.equipment_id) {
                throw new Error(`Dòng "${d.ten_vttb}" chưa chọn thiết bị từ kho nguồn.`);
            }
            const qty = Math.max(1, d.quantity || 1);
            const eq = await tx.equipment.findUnique({ where: { id: d.equipment_id } });
            if (!eq || eq.is_deleted || eq.quantity < qty) {
                throw new Error(`Số lượng tồn của "${d.ten_vttb}" không đủ để xuất.`);
            }

            const unitPrice = eq.dongia_vat ?? eq.dongia ?? null;

            if (eq.quanly_serial || eq.quantity === qty) {
                const upd = await tx.equipment.updateMany({
                    where: { id: eq.id, quantity: { gte: qty }, is_deleted: false },
                    data: {
                        quantity: 0,
                        status: 'THANH_LY',
                        updated_by: approverDisplay,
                    },
                });
                if (upd.count === 0) {
                    throw new Error(`Không thể xuất thiết bị "${eq.ten_vttb}" do tồn đã thay đổi.`);
                }
            } else {
                const dec = await tx.equipment.updateMany({
                    where: { id: eq.id, quantity: { gte: qty }, is_deleted: false },
                    data: {
                        quantity: { decrement: qty },
                        updated_by: approverDisplay,
                    },
                });
                if (dec.count === 0) {
                    throw new Error(`Số lượng tồn không đủ cho vật tư "${eq.ten_vttb}".`);
                }
            }

            ledgerEntries.push({
                fiscal_year: fiscalYear,
                tx_date: txDate,
                warehouse_id: eq.warehouse_id,
                catalog_id: d.catalog_id || eq.catalog_id,
                equipment_id: eq.id,
                voucher_id: voucher.id,
                asset_domain: d.asset_domain || eq.asset_domain,
                ten_vttb: eq.ten_vttb,
                movement_type: 'THANH_LY',
                qty_in: 0,
                qty_out: qty,
                qty_change: -qty,
                unit_price: unitPrice,
                total_value: unitPrice !== null ? unitPrice * qty : null,
                note: `Xuất ${voucher.sub_type === 'XUAT_TRA_NCC' ? 'trả NCC' : 'thanh lý'} (Phiếu ${voucher.voucher_code})`,
                created_by: approverDisplay,
            });
        }
    }

    if (ledgerEntries.length > 0) {
        await recordStockLedgerEntries(tx, ledgerEntries);
    }

    return updatedVoucher;
}

