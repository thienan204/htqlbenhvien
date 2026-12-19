import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import { normalizeVietnameseText } from '@/lib/asset-inventory/excel';
import {
    assertFiscalYearUnlocked,
    recordStockLedgerEntries,
    type LedgerEntryInput,
} from '@/lib/equipment-management/ledger';

const DOMAIN_TO_CATEGORY: Record<string, { code: string; name: string }> = {
    HANH_CHINH: { code: 'DM_HANH_CHINH', name: 'Thiết bị Hành chính / CCDC' },
    CNTT: { code: 'DM_CNTT', name: 'Thiết bị Công nghệ thông tin' },
    VTYT: { code: 'DM_VTYT', name: 'Vật tư - Thiết bị Y tế' },
    KHAC: { code: 'DM_KHAC', name: 'Tài sản khác' },
};

function sanitizeCodePart(input: string): string {
    return (
        normalizeVietnameseText(input)
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '')
            .slice(0, 10) || 'KHOA'
    );
}

function parseManufacturerAndYear(
    hangNamSx?: string | null,
    catalogHangSx?: string | null,
    catalogNamSx?: number | null
): { manufacturerName: string | null; productionYear: string | null } {
    const raw = (hangNamSx || '').trim();
    const yearMatch = raw.match(/\b(19|20)\d{2}\b/);
    const productionYear = yearMatch ? yearMatch[0] : catalogNamSx ? String(catalogNamSx) : null;
    let mfgPart = raw;
    if (yearMatch) {
        mfgPart = raw.replace(yearMatch[0], '').replace(/[-/,]+/g, ' ').trim();
    }
    if (!mfgPart && catalogHangSx) {
        mfgPart = catalogHangSx.trim();
    }
    return {
        manufacturerName: mfgPart || null,
        productionYear,
    };
}

export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json().catch(() => ({}));
        const {
            ids,
            ma_khoa,
            inventory_year = 2026,
            only_cleaned = true,
        } = body as {
            ids?: string[];
            ma_khoa?: string;
            inventory_year?: number;
            only_cleaned?: boolean;
        };

        const whereClause: Prisma.AssetEquipmentStagingWhereInput = {
            staging_status: only_cleaned ? 'CLEANED' : { in: ['PENDING', 'CLEANED'] },
        };
        if (Array.isArray(ids) && ids.length > 0) {
            whereClause.id = { in: ids };
            whereClause.staging_status = { in: ['PENDING', 'CLEANED'] };
        } else {
            whereClause.inventory_year = Number(inventory_year);
            if (ma_khoa && ma_khoa !== 'ALL') {
                whereClause.ma_khoa = ma_khoa;
            }
        }

        if (!ctx.isAdmin && ctx.ma_khoa) {
            whereClause.ma_khoa = ctx.ma_khoa;
        }

        const stagingRows = await prisma.assetEquipmentStaging.findMany({
            where: whereClause,
            include: {
                department: true,
                catalog: true,
            },
            orderBy: [{ ma_khoa: 'asc' }, { row_order: 'asc' }],
        });

        if (stagingRows.length === 0) {
            return NextResponse.json(
                {
                    error: only_cleaned
                        ? 'Chưa có dòng nào ở trạng thái "Đã chuẩn hóa" để lưu vào Kho. Hãy tick chọn dòng hoặc đánh dấu Đã chuẩn hóa trước.'
                        : 'Không có dòng nào hợp lệ trong Bảng Tạm để lưu vào Kho',
                },
                { status: 400 }
            );
        }

        const missingCatalogRows = stagingRows.filter((r) => !r.catalog_id || !r.catalog);
        if (missingCatalogRows.length > 0) {
            const sampleNames = missingCatalogRows
                .slice(0, 3)
                .map((r) => `"${r.ten_vttb || r.ten_goc}" (${r.department?.ten_khoa || r.ma_khoa})`)
                .join(', ');
            return NextResponse.json(
                {
                    error: `Có ${missingCatalogRows.length} mục chưa gắn Danh mục chuẩn (từ /equipment-management/catalog), chưa thể lưu vào Kho: ${sampleNames}${missingCatalogRows.length > 3 ? '...' : ''}. Vui lòng gắn Danh mục chuẩn trước.`,
                    missingCatalogIds: missingCatalogRows.map((r) => r.id),
                },
                { status: 400 }
            );
        }

        const userDisplay = ctx.user.name || ctx.user.username;

        const result = await prisma.$transaction(async (tx) => {
            // 1. Đảm bảo có đủ SystemCategory phân loại 3 nhóm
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

            // Đồng bộ Catalog sang NHOM_THIET_BI
            const catalogGroupIdMap = new Map<string, string>();
            for (const r of stagingRows) {
                if (r.catalog && !catalogGroupIdMap.has(r.catalog.id)) {
                    const sysGroup = await tx.systemCategory.upsert({
                        where: { type_code: { type: 'NHOM_THIET_BI', code: r.catalog.code } },
                        update: { name: r.catalog.standard_name },
                        create: {
                            type: 'NHOM_THIET_BI',
                            code: r.catalog.code,
                            name: r.catalog.standard_name,
                            isActive: true,
                        },
                    });
                    catalogGroupIdMap.set(r.catalog.id, sysGroup.id);
                }
            }

            // Đồng bộ danh mục Hãng sản xuất (HANG_SAN_XUAT)
            const existingMfgs = await tx.systemCategory.findMany({
                where: { type: 'HANG_SAN_XUAT' },
                select: { id: true, code: true, name: true },
            });
            const mfgByNormalizedName = new Map<string, string>();
            existingMfgs.forEach((m) => {
                mfgByNormalizedName.set(normalizeVietnameseText(m.name).toLowerCase(), m.id);
            });

            const resolveManufacturerId = async (mfgName: string | null): Promise<string | null> => {
                if (!mfgName) return null;
                const clean = mfgName.trim();
                if (!clean) return null;
                const normKey = normalizeVietnameseText(clean).toLowerCase();
                if (mfgByNormalizedName.has(normKey)) {
                    return mfgByNormalizedName.get(normKey)!;
                }
                const baseCode =
                    normalizeVietnameseText(clean)
                        .toUpperCase()
                        .replace(/[^A-Z0-9]+/g, '_')
                        .replace(/^_|_$/g, '')
                        .slice(0, 30) || 'HSX';
                const code = `HSX_${baseCode}_${Date.now().toString(36).slice(-3).toUpperCase()}`;
                const createdMfg = await tx.systemCategory.create({
                    data: {
                        type: 'HANG_SAN_XUAT',
                        code,
                        name: clean,
                        isActive: true,
                    },
                });
                mfgByNormalizedName.set(normKey, createdMfg.id);
                return createdMfg.id;
            };

            // Nhóm theo Khoa để tạo Kho & mã thiết bị
            const byDept = new Map<string, typeof stagingRows>();
            stagingRows.forEach((r) => {
                if (!byDept.has(r.ma_khoa)) byDept.set(r.ma_khoa, []);
                byDept.get(r.ma_khoa)!.push(r);
            });

            let createdCount = 0;
            const touchedSessionIds = new Set<string>();
            const deptNames: string[] = [];
            const ledgerEntries: LedgerEntryInput[] = [];

            for (const [deptCode, deptRows] of byDept.entries()) {
                const deptName = deptRows[0]?.department?.ten_khoa || deptCode;
                deptNames.push(deptName);

                let warehouse = await tx.warehouse.findFirst({
                    where: { department_id: deptCode, status: 'ACTIVE' },
                    orderBy: { createdAt: 'asc' },
                });

                if (!warehouse) {
                    const whCode = `KHO_${sanitizeCodePart(deptCode)}_${Date.now().toString(36).slice(-4).toUpperCase()}`;
                    warehouse = await tx.warehouse.create({
                        data: {
                            code: whCode,
                            name: `Kho ${deptName}`,
                            department_id: deptCode,
                            warehouse_type: 'KHO_KHOA',
                            status: 'ACTIVE',
                        },
                    });
                }

                const yearShort = String(deptRows[0].inventory_year).slice(-2);
                const deptClean = sanitizeCodePart(deptCode);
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

                for (const row of deptRows) {
                    const openingYear = row.inventory_year + 1;
                    await assertFiscalYearUnlocked(tx, openingYear, warehouse.id);
                    if (row.session_id) touchedSessionIds.add(row.session_id);
                    const qty = Math.max(1, Math.round(row.quantity || 1));
                    const categoryId =
                        domainCatIdMap.get(row.asset_domain) || domainCatIdMap.get('HANH_CHINH') || null;
                    const groupId = row.catalog_id ? catalogGroupIdMap.get(row.catalog_id) || null : null;
                    const unitPrice =
                        row.dongia ||
                        (row.nguyen_gia && qty > 0 ? Math.round(row.nguyen_gia / qty) : null);

                    const customFields = {
                        opening_inventory_year: row.inventory_year + 1,
                        synced_from_inventory_year: row.inventory_year,
                        synced_from_session_id: row.session_id,
                        synced_from_staging_id: row.id,
                        source_ten_tscd: row.ten_goc,
                        group_name: row.group_name,
                        hang_nam_sx: row.hang_nam_sx,
                        noi_su_dung: row.noi_su_dung,
                        ghi_chu: row.ghi_chu,
                        co_qd_giao_quan_ly: row.co_qd_giao_quan_ly,
                        kk_gia_tri_con_lai: row.gia_tri_con_lai,
                    };

                    const { manufacturerName, productionYear } = parseManufacturerAndYear(
                        row.hang_nam_sx,
                        row.catalog?.hang_sx,
                        row.catalog?.nam_sx
                    );
                    const manufacturerId = await resolveManufacturerId(manufacturerName);

                    const createdEqIds: string[] = [];
                        if (row.split_qr_on_sync && qty > 1 && qty <= 200) {
                        for (let i = 0; i < qty; i++) {
                            const eq = await tx.equipment.create({
                                data: {
                                    ma_vttb: nextMaVttb(),
                                    ten_vttb: row.ten_vttb,
                                    catalog_id: row.catalog_id || null,
                                    asset_domain: row.asset_domain || 'HANH_CHINH',
                                    source_origin: 'TON_DAU_KIEM_KE',
                                    opening_quantity: 1,
                                    ten_bv: row.ten_bv || null,
                                    ma_may_bhyt: row.ma_may_bhyt || null,
                                    nguon_so_huu: row.nguon_so_huu || null,
                                    so_luu_hanh: row.so_luu_hanh || null,
                                    mau06_id: row.mau06_id || null,
                                    qr_code: crypto.randomUUID(),
                                    category_id: categoryId,
                                    group_id: groupId,
                                    manufacturer_id: manufacturerId,
                                    production_year_id: productionYear,
                                    donvitinh: row.donvitinh || null,
                                    kyhieu: row.kyhieu || row.catalog?.ky_hieu || null,
                                    serial: i === 0 ? row.serial || null : null,
                                    quanly_serial: Boolean(row.serial),
                                    dongia: unitPrice,
                                    dongia_vat: unitPrice,
                                    vattu_hay_tb: 'THIET_BI',
                                    quantity: 1,
                                    status: row.status || 'DANG_SU_DUNG',
                                    warehouse_id: warehouse.id,
                                    created_by: userDisplay,
                                    custom_fields: { ...customFields, unit_index: i + 1, unit_total: qty },
                                },
                            });
                            createdEqIds.push(eq.id);
                            createdCount++;
                            ledgerEntries.push({
                                fiscal_year: row.inventory_year + 1,
                                tx_date: new Date(row.inventory_year + 1, 0, 1),
                                warehouse_id: warehouse.id,
                                catalog_id: row.catalog_id || null,
                                equipment_id: eq.id,
                                asset_domain: row.asset_domain || 'HANH_CHINH',
                                ten_vttb: row.ten_vttb,
                                movement_type: 'TON_DAU',
                                qty_in: 1,
                                qty_out: 0,
                                qty_change: 1,
                                unit_price: unitPrice,
                                total_value: unitPrice,
                                note: `Tồn đầu từ kiểm kê ${row.inventory_year}`,
                                created_by: userDisplay,
                            });
                        }
                    } else {
                        const eq = await tx.equipment.create({
                            data: {
                                ma_vttb: nextMaVttb(),
                                ten_vttb: row.ten_vttb,
                                catalog_id: row.catalog_id || null,
                                asset_domain: row.asset_domain || 'HANH_CHINH',
                                source_origin: 'TON_DAU_KIEM_KE',
                                opening_quantity: qty,
                                ten_bv: row.ten_bv || null,
                                ma_may_bhyt: row.ma_may_bhyt || null,
                                nguon_so_huu: row.nguon_so_huu || null,
                                so_luu_hanh: row.so_luu_hanh || null,
                                mau06_id: row.mau06_id || null,
                                qr_code: crypto.randomUUID(),
                                category_id: categoryId,
                                group_id: groupId,
                                manufacturer_id: manufacturerId,
                                production_year_id: productionYear,
                                donvitinh: row.donvitinh || null,
                                kyhieu: row.kyhieu || row.catalog?.ky_hieu || null,
                                serial: row.serial || null,
                                quanly_serial: Boolean(row.serial),
                                dongia: unitPrice,
                                dongia_vat: unitPrice,
                                vattu_hay_tb: 'THIET_BI',
                                quantity: qty,
                                status: row.status || 'DANG_SU_DUNG',
                                warehouse_id: warehouse.id,
                                created_by: userDisplay,
                                custom_fields: customFields,
                            },
                        });
                        createdEqIds.push(eq.id);
                        createdCount++;
                        ledgerEntries.push({
                            fiscal_year: row.inventory_year + 1,
                            tx_date: new Date(row.inventory_year + 1, 0, 1),
                            warehouse_id: warehouse.id,
                            catalog_id: row.catalog_id || null,
                            equipment_id: eq.id,
                            asset_domain: row.asset_domain || 'HANH_CHINH',
                            ten_vttb: row.ten_vttb,
                            movement_type: 'TON_DAU',
                            qty_in: qty,
                            qty_out: 0,
                            qty_change: qty,
                            unit_price: unitPrice,
                            total_value: unitPrice !== null ? unitPrice * qty : null,
                            note: `Tồn đầu từ kiểm kê ${row.inventory_year}`,
                            created_by: userDisplay,
                        });
                    }

                    await tx.assetEquipmentStaging.update({
                        where: { id: row.id },
                        data: {
                            staging_status: 'COMMITTED',
                            committed_equipment_ids: createdEqIds,
                            committed_at: new Date(),
                            committed_by: userDisplay,
                        },
                    });

                    if (row.inventory_item_id && createdEqIds.length > 0) {
                        await tx.assetInventoryItem.update({
                            where: { id: row.inventory_item_id },
                            data: {
                                equipment_id: createdEqIds[0],
                                synced_equipment_ids: createdEqIds,
                            },
                        });
                    }
                }
            }

            if (ledgerEntries.length > 0) {
                await recordStockLedgerEntries(tx, ledgerEntries);
            }

            if (touchedSessionIds.size > 0) {
                await tx.assetInventorySession.updateMany({
                    where: { id: { in: Array.from(touchedSessionIds) } },
                    data: { synced_to_equipment_at: new Date() },
                });
            }

            return {
                stagingRowsCommitted: stagingRows.length,
                equipmentCreatedCount: createdCount,
                deptCount: byDept.size,
                deptNames,
            };
        });

        return NextResponse.json({
            message: `Đã lưu chính thức ${result.stagingRowsCommitted} mục (${result.equipmentCreatedCount} thiết bị/mã QR) vào Kho của ${result.deptCount} khoa.`,
            ...result,
        });
    } catch (error: unknown) {
        console.error('Error committing staging to equipment:', error);
        const message = error instanceof Error ? error.message : 'Lỗi khi lưu từ Bảng Tạm vào Kho chính thức';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
