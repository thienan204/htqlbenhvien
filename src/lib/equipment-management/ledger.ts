import type { Prisma, PrismaClient } from '@prisma/client';
import prisma from '@/lib/prisma';
import { normalizeVietnameseText } from '@/lib/asset-inventory/excel';

export type LedgerMovementType =
    | 'TON_DAU'
    | 'NHAP_MOI'
    | 'CHUYEN_KHO_NHAP'
    | 'CHUYEN_KHO_XUAT'
    | 'XUAT_SU_DUNG'
    | 'THU_HOI'
    | 'THANH_LY'
    | 'DIEU_CHINH';

export interface LedgerEntryInput {
    fiscal_year: number;
    tx_date?: Date;
    warehouse_id: string;
    catalog_id?: string | null;
    equipment_id?: string | null;
    voucher_id?: string | null;
    asset_domain?: string | null;
    ten_vttb: string;
    movement_type: LedgerMovementType;
    qty_in?: number;
    qty_out?: number;
    qty_change: number;
    unit_price?: number | null;
    total_value?: number | null;
    note?: string | null;
    created_by?: string | null;
}

type DbLike = PrismaClient | Prisma.TransactionClient;

export function resolvePeriodItemKey(catalogId?: string | null, tenVttb?: string | null): string {
    if (catalogId && catalogId.trim()) {
        return catalogId.trim();
    }
    const norm = normalizeVietnameseText(tenVttb || 'UNKNOWN')
        .toUpperCase()
        .replace(/\s+/g, '_')
        .slice(0, 100);
    return `LEGACY:${norm || 'UNKNOWN'}`;
}

export function sanitizeCodePart(input: string): string {
    return (
        normalizeVietnameseText(input)
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '')
            .slice(0, 10) || 'KHOA'
    );
}

export async function recordStockLedgerEntries(
    db: DbLike,
    entries: LedgerEntryInput[]
): Promise<number> {
    if (!entries.length) return 0;

    const data: Prisma.EquipmentStockLedgerCreateManyInput[] = entries.map((e) => ({
        fiscal_year: e.fiscal_year,
        tx_date: e.tx_date || new Date(),
        warehouse_id: e.warehouse_id,
        catalog_id: e.catalog_id || null,
        equipment_id: e.equipment_id || null,
        voucher_id: e.voucher_id || null,
        asset_domain: e.asset_domain || null,
        ten_vttb: e.ten_vttb,
        movement_type: e.movement_type,
        qty_in: e.qty_in ?? 0,
        qty_out: e.qty_out ?? 0,
        qty_change: e.qty_change,
        unit_price: e.unit_price ?? null,
        total_value: e.total_value ?? null,
        note: e.note || null,
        created_by: e.created_by || null,
    }));

    const res = await db.equipmentStockLedger.createMany({ data });
    return res.count;
}

export async function ensureDepartmentWarehouse(
    db: DbLike,
    maKhoa: string,
    tenKhoa?: string | null
) {
    const existing = await db.warehouse.findFirst({
        where: { department_id: maKhoa, status: 'ACTIVE' },
        orderBy: { createdAt: 'asc' },
    });
    if (existing) return existing;

    const dept =
        tenKhoa ||
        (
            await db.department.findUnique({
                where: { ma_khoa: maKhoa },
                select: { ten_khoa: true },
            })
        )?.ten_khoa ||
        maKhoa;

    const code = `KHO_${sanitizeCodePart(maKhoa)}_${Date.now().toString(36).slice(-4).toUpperCase()}`;
    return db.warehouse.create({
        data: {
            code,
            name: `Kho ${dept}`,
            department_id: maKhoa,
            warehouse_type: 'KHO_KHOA',
            status: 'ACTIVE',
        },
    });
}

export async function assertFiscalYearUnlocked(
    db: DbLike,
    fiscalYear: number,
    warehouseId?: string | null
): Promise<void> {
    const locked = await db.equipmentPeriodBalance.findFirst({
        where: {
            fiscal_year: fiscalYear,
            is_locked: true,
            ...(warehouseId ? { warehouse_id: warehouseId } : {}),
        },
        select: { id: true, warehouse: { select: { name: true } } },
    });

    if (locked) {
        throw new Error(
            `Kỳ sổ năm ${fiscalYear}${locked.warehouse?.name ? ` (${locked.warehouse.name})` : ''} đã khóa sổ. Không thể phát sinh giao dịch làm thay đổi số liệu kỳ đã chốt.`
        );
    }
}

/**
 * Đồng bộ an toàn một lần cho các bản ghi Equipment cũ chưa có dòng nào trong EquipmentStockLedger.
 * Chỉ chạy trên những thiết bị có stockLedgers: { none: {} } để không ghi trùng.
 */
export async function backfillLegacyEquipmentsToLedger(): Promise<number> {
    const legacyEquipments = await prisma.equipment.findMany({
        where: {
            is_deleted: false,
            stockLedgers: { none: {} },
        },
        select: {
            id: true,
            ten_vttb: true,
            catalog_id: true,
            asset_domain: true,
            source_origin: true,
            warehouse_id: true,
            voucher_id: true,
            quantity: true,
            dongia_vat: true,
            dongia: true,
            custom_fields: true,
            createdAt: true,
            voucher: {
                select: { document_date: true, fiscal_year: true, sub_type: true },
            },
        },
    });

    if (legacyEquipments.length === 0) return 0;

    const entries: LedgerEntryInput[] = legacyEquipments.map((eq) => {
        const cf = (eq.custom_fields && typeof eq.custom_fields === 'object'
            ? eq.custom_fields
            : {}) as Record<string, unknown>;
        const openingYear =
            typeof cf.opening_inventory_year === 'number'
                ? cf.opening_inventory_year
                : eq.voucher?.fiscal_year || eq.createdAt.getFullYear();

        const isOpening =
            eq.source_origin === 'TON_DAU_KIEM_KE' ||
            typeof cf.synced_from_inventory_year === 'number' ||
            eq.voucher?.sub_type === 'KHAI_BAO_TON_DAU';

        const qty = Math.max(0, eq.quantity || 0);
        const unitPrice = eq.dongia_vat ?? eq.dongia ?? null;

        return {
            fiscal_year: openingYear,
            tx_date: eq.voucher?.document_date || eq.createdAt,
            warehouse_id: eq.warehouse_id,
            catalog_id: eq.catalog_id || null,
            equipment_id: eq.id,
            voucher_id: eq.voucher_id || null,
            asset_domain: eq.asset_domain || null,
            ten_vttb: eq.ten_vttb,
            movement_type: isOpening ? 'TON_DAU' : 'NHAP_MOI',
            qty_in: qty,
            qty_out: 0,
            qty_change: qty,
            unit_price: unitPrice,
            total_value: unitPrice !== null ? unitPrice * qty : null,
            note: 'Khởi tạo sổ cái từ dữ liệu thiết bị hiện có',
            created_by: 'SYSTEM_BACKFILL',
        };
    });

    return recordStockLedgerEntries(prisma, entries);
}

export interface NxtQueryOptions {
    fiscalYear: number;
    startDate?: Date | null;
    endDate?: Date | null;
    warehouseId?: string | null;
    departmentId?: string | null;
    assetDomain?: string | null;
    search?: string | null;
    groupByWarehouse?: boolean;
}

export interface NxtReportRow {
    row_key: string;
    warehouse_id: string;
    warehouse_code: string;
    warehouse_name: string;
    ma_khoa: string;
    ten_khoa: string;
    catalog_id: string | null;
    item_key: string;
    ten_vttb: string;
    ten_bv: string | null;
    ma_may_bhyt: string | null;
    asset_domain: string | null;
    don_vi: string;
    ton_dau: number;
    nhap_moi: number;
    nhap_chuyen_kho: number;
    nhap_trong_ky: number;
    xuat_chuyen_kho: number;
    xuat_thanh_ly: number;
    xuat_trong_ky: number;
    ton_cuoi: number;
    gia_tri_ton_cuoi: number;
}

export async function queryWarehouseNXTReport(opts: NxtQueryOptions): Promise<{
    rows: NxtReportRow[];
    isYearLocked: boolean;
}> {
    await backfillLegacyEquipmentsToLedger();

    const warehouseFilter: Prisma.WarehouseWhereInput = {};
    if (opts.warehouseId && opts.warehouseId !== 'ALL') {
        warehouseFilter.id = opts.warehouseId;
    }
    if (opts.departmentId && opts.departmentId !== 'ALL') {
        warehouseFilter.department_id = opts.departmentId;
    }

    const matchingWarehouses = await prisma.warehouse.findMany({
        where: warehouseFilter,
        select: {
            id: true,
            code: true,
            name: true,
            department_id: true,
            department: { select: { ten_khoa: true } },
        },
    });
    const whMap = new Map(matchingWarehouses.map((w) => [w.id, w]));
    const whIds = matchingWarehouses.map((w) => w.id);

    if (whIds.length === 0) {
        return { rows: [], isYearLocked: false };
    }

    const [periodBalances, ledgers] = await Promise.all([
        prisma.equipmentPeriodBalance.findMany({
            where: {
                fiscal_year: opts.fiscalYear,
                warehouse_id: { in: whIds },
            },
            include: {
                catalog: {
                    select: {
                        id: true,
                        standard_name: true,
                        ten_bv: true,
                        ma_may_bhyt: true,
                        unit: true,
                        asset_domain: true,
                    },
                },
            },
        }),
        prisma.equipmentStockLedger.findMany({
            where: {
                fiscal_year: opts.fiscalYear,
                warehouse_id: { in: whIds },
                ...(opts.assetDomain && opts.assetDomain !== 'ALL'
                    ? { asset_domain: opts.assetDomain }
                    : {}),
            },
            include: {
                catalog: {
                    select: {
                        id: true,
                        standard_name: true,
                        ten_bv: true,
                        ma_may_bhyt: true,
                        unit: true,
                        asset_domain: true,
                    },
                },
            },
            orderBy: { tx_date: 'asc' },
        }),
    ]);

    const isYearLocked = periodBalances.some((b) => b.is_locked);
    const map = new Map<string, NxtReportRow>();

    const getOrCreateRow = (params: {
        warehouse_id: string;
        catalog_id: string | null;
        ten_vttb: string;
        ten_bv?: string | null;
        ma_may_bhyt?: string | null;
        asset_domain?: string | null;
        don_vi?: string | null;
    }): NxtReportRow | null => {
        const wh = whMap.get(params.warehouse_id);
        if (!wh) return null;

        const itemKey = resolvePeriodItemKey(params.catalog_id, params.ten_vttb);
        const rowKey = opts.groupByWarehouse === false ? itemKey : `${params.warehouse_id}::${itemKey}`;

        const existing = map.get(rowKey);
        if (existing) return existing;

        const created: NxtReportRow = {
            row_key: rowKey,
            warehouse_id: opts.groupByWarehouse === false ? 'ALL' : wh.id,
            warehouse_code: opts.groupByWarehouse === false ? 'ALL' : wh.code,
            warehouse_name: opts.groupByWarehouse === false ? 'Toàn viện' : wh.name,
            ma_khoa: opts.groupByWarehouse === false ? 'ALL' : wh.department_id,
            ten_khoa: opts.groupByWarehouse === false ? 'Toàn viện' : wh.department?.ten_khoa || wh.department_id,
            catalog_id: params.catalog_id,
            item_key: itemKey,
            ten_vttb: params.ten_vttb,
            ten_bv: params.ten_bv || null,
            ma_may_bhyt: params.ma_may_bhyt || null,
            asset_domain: params.asset_domain || null,
            don_vi: params.don_vi || 'Cái',
            ton_dau: 0,
            nhap_moi: 0,
            nhap_chuyen_kho: 0,
            nhap_trong_ky: 0,
            xuat_chuyen_kho: 0,
            xuat_thanh_ly: 0,
            xuat_trong_ky: 0,
            ton_cuoi: 0,
            gia_tri_ton_cuoi: 0,
        };
        map.set(rowKey, created);
        return created;
    };

    // 1. Nạp Tồn đầu từ EquipmentPeriodBalance (chuyển từ năm trước sang)
    for (const bal of periodBalances) {
        if (opts.assetDomain && opts.assetDomain !== 'ALL' && bal.asset_domain !== opts.assetDomain) {
            continue;
        }
        const row = getOrCreateRow({
            warehouse_id: bal.warehouse_id,
            catalog_id: bal.catalog_id,
            ten_vttb: bal.catalog?.standard_name || bal.ten_vttb,
            ten_bv: bal.catalog?.ten_bv || null,
            ma_may_bhyt: bal.catalog?.ma_may_bhyt || null,
            asset_domain: bal.asset_domain || bal.catalog?.asset_domain || null,
            don_vi: bal.donvitinh || bal.catalog?.unit || 'Cái',
        });
        if (!row) continue;
        row.ton_dau += bal.opening_qty;
        if (bal.closing_value > 0 && bal.closing_qty > 0 && bal.opening_qty === bal.closing_qty) {
            row.gia_tri_ton_cuoi += bal.closing_value;
        }
    }

    // 2. Cộng trừ các dòng Sổ cái trong năm
    for (const l of ledgers) {
        const row = getOrCreateRow({
            warehouse_id: l.warehouse_id,
            catalog_id: l.catalog_id,
            ten_vttb: l.catalog?.standard_name || l.ten_vttb,
            ten_bv: l.catalog?.ten_bv || null,
            ma_may_bhyt: l.catalog?.ma_may_bhyt || null,
            asset_domain: l.asset_domain || l.catalog?.asset_domain || null,
            don_vi: l.catalog?.unit || 'Cái',
        });
        if (!row) continue;

        const txDate = new Date(l.tx_date);
        const beforePeriod = opts.startDate ? txDate < opts.startDate : false;
        const afterPeriod = opts.endDate ? txDate > opts.endDate : false;
        if (afterPeriod) continue;

        if (l.movement_type === 'TON_DAU') {
            row.ton_dau += l.qty_change;
        } else if (beforePeriod) {
            row.ton_dau += l.qty_change;
        } else {
            if (l.qty_in > 0) {
                row.nhap_trong_ky += l.qty_in;
                if (l.movement_type === 'CHUYEN_KHO_NHAP' || l.movement_type === 'THU_HOI') {
                    row.nhap_chuyen_kho += l.qty_in;
                } else {
                    row.nhap_moi += l.qty_in;
                }
            }
            if (l.qty_out > 0) {
                row.xuat_trong_ky += l.qty_out;
                if (l.movement_type === 'CHUYEN_KHO_XUAT') {
                    row.xuat_chuyen_kho += l.qty_out;
                } else {
                    row.xuat_thanh_ly += l.qty_out;
                }
            }
        }

        if (l.unit_price && l.qty_change !== 0) {
            row.gia_tri_ton_cuoi += l.unit_price * l.qty_change;
        }
    }

    const searchLower = opts.search?.trim().toLowerCase() || '';
    const rows = Array.from(map.values())
        .map((r) => ({
            ...r,
            ton_cuoi: r.ton_dau + r.nhap_trong_ky - r.xuat_trong_ky,
            gia_tri_ton_cuoi: Math.max(0, r.gia_tri_ton_cuoi),
        }))
        .filter((r) => {
            if (!searchLower) return true;
            return (
                r.ten_vttb.toLowerCase().includes(searchLower) ||
                (r.ten_bv || '').toLowerCase().includes(searchLower) ||
                (r.ma_may_bhyt || '').toLowerCase().includes(searchLower) ||
                r.warehouse_name.toLowerCase().includes(searchLower)
            );
        })
        .sort((a, b) => a.ten_vttb.localeCompare(b.ten_vttb, 'vi'));

    return { rows, isYearLocked };
}

