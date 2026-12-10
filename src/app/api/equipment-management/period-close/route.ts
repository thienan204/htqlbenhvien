import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
    getEquipmentAuthContext,
    requireAuthResponse,
    requireManagerResponse,
} from '@/lib/equipment-management/auth';
import { queryWarehouseNXTReport } from '@/lib/equipment-management/ledger';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { searchParams } = new URL(req.url);
        const fiscalYear = Number(searchParams.get('fiscalYear')) || new Date().getFullYear();
        const warehouseId = searchParams.get('warehouse_id');

        const { rows, isYearLocked } = await queryWarehouseNXTReport({
            fiscalYear,
            warehouseId,
            departmentId: !ctx.isEquipmentManager ? ctx.ma_khoa || '__NO_DEPARTMENT__' : undefined,
            groupByWarehouse: true,
        });

        const lockStats = await prisma.equipmentPeriodBalance.groupBy({
            by: ['fiscal_year', 'is_locked'],
            _count: { id: true },
            orderBy: { fiscal_year: 'desc' },
        });

        return NextResponse.json({
            fiscalYear,
            isYearLocked,
            previewRows: rows,
            lockHistory: lockStats.map((s) => ({
                fiscal_year: s.fiscal_year,
                is_locked: s.is_locked,
                record_count: s._count.id,
            })),
        });
    } catch (error) {
        console.error('Error previewing period close:', error);
        return NextResponse.json({ error: 'Lỗi tải thông tin chốt kỳ kho' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const mgrErr = requireManagerResponse(ctx);
        if (mgrErr) return mgrErr;

        const body = await req.json();
        const { fiscalYear, action = 'LOCK_AND_CARRY_FORWARD' } = body as {
            fiscalYear?: number;
            action?: 'LOCK_AND_CARRY_FORWARD' | 'UNLOCK';
        };

        const targetYear = Number(fiscalYear);
        if (!targetYear || targetYear < 2020 || targetYear > 2100) {
            return NextResponse.json({ error: 'Năm tài chính không hợp lệ' }, { status: 400 });
        }

        if (action === 'UNLOCK') {
            if (!ctx.isAdmin) {
                return NextResponse.json(
                    { error: 'Chỉ Admin mới có quyền mở khóa kỳ sổ đã chốt.' },
                    { status: 403 }
                );
            }
            const res = await prisma.equipmentPeriodBalance.updateMany({
                where: { fiscal_year: targetYear },
                data: { is_locked: false },
            });
            return NextResponse.json({
                message: `Đã mở khóa sổ năm ${targetYear} (${res.count} dòng tồn kỳ).`,
            });
        }

        const { rows } = await queryWarehouseNXTReport({
            fiscalYear: targetYear,
            groupByWarehouse: true,
        });

        const now = new Date();
        const nextYear = targetYear + 1;

        const result = await prisma.$transaction(async (tx) => {
            let lockedCount = 0;
            let carriedCount = 0;

            for (const row of rows) {
                await tx.equipmentPeriodBalance.upsert({
                    where: {
                        fiscal_year_warehouse_id_item_key: {
                            fiscal_year: targetYear,
                            warehouse_id: row.warehouse_id,
                            item_key: row.item_key,
                        },
                    },
                    update: {
                        catalog_id: row.catalog_id,
                        ten_vttb: row.ten_vttb,
                        asset_domain: row.asset_domain,
                        donvitinh: row.don_vi,
                        opening_qty: row.ton_dau,
                        total_in_qty: row.nhap_trong_ky,
                        total_out_qty: row.xuat_trong_ky,
                        closing_qty: row.ton_cuoi,
                        closing_value: row.gia_tri_ton_cuoi,
                        is_locked: true,
                        locked_at: now,
                        locked_by: ctx.userDisplay,
                        source_note: `Chốt kỳ năm ${targetYear}`,
                    },
                    create: {
                        fiscal_year: targetYear,
                        warehouse_id: row.warehouse_id,
                        catalog_id: row.catalog_id,
                        item_key: row.item_key,
                        ten_vttb: row.ten_vttb,
                        asset_domain: row.asset_domain,
                        donvitinh: row.don_vi,
                        opening_qty: row.ton_dau,
                        total_in_qty: row.nhap_trong_ky,
                        total_out_qty: row.xuat_trong_ky,
                        closing_qty: row.ton_cuoi,
                        closing_value: row.gia_tri_ton_cuoi,
                        is_locked: true,
                        locked_at: now,
                        locked_by: ctx.userDisplay,
                        source_note: `Chốt kỳ năm ${targetYear}`,
                    },
                });
                lockedCount++;

                // Kết chuyển tồn cuối > 0 sang Tồn đầu năm kế tiếp (chỉ khi năm sau chưa bị khóa)
                if (row.ton_cuoi > 0) {
                    const existingNext = await tx.equipmentPeriodBalance.findUnique({
                        where: {
                            fiscal_year_warehouse_id_item_key: {
                                fiscal_year: nextYear,
                                warehouse_id: row.warehouse_id,
                                item_key: row.item_key,
                            },
                        },
                        select: { is_locked: true },
                    });

                    if (!existingNext?.is_locked) {
                        await tx.equipmentPeriodBalance.upsert({
                            where: {
                                fiscal_year_warehouse_id_item_key: {
                                    fiscal_year: nextYear,
                                    warehouse_id: row.warehouse_id,
                                    item_key: row.item_key,
                                },
                            },
                            update: {
                                catalog_id: row.catalog_id,
                                ten_vttb: row.ten_vttb,
                                asset_domain: row.asset_domain,
                                donvitinh: row.don_vi,
                                opening_qty: row.ton_cuoi,
                                source_note: `Kết chuyển tồn cuối từ năm ${targetYear}`,
                            },
                            create: {
                                fiscal_year: nextYear,
                                warehouse_id: row.warehouse_id,
                                catalog_id: row.catalog_id,
                                item_key: row.item_key,
                                ten_vttb: row.ten_vttb,
                                asset_domain: row.asset_domain,
                                donvitinh: row.don_vi,
                                opening_qty: row.ton_cuoi,
                                closing_qty: row.ton_cuoi,
                                closing_value: row.gia_tri_ton_cuoi,
                                is_locked: false,
                                source_note: `Kết chuyển tồn cuối từ năm ${targetYear}`,
                            },
                        });
                        carriedCount++;
                    }
                }
            }

            return { lockedCount, carriedCount };
        });

        return NextResponse.json({
            message: `Đã khóa sổ năm ${targetYear} (${result.lockedCount} mặt hàng) và kết chuyển ${result.carriedCount} mặt hàng sang Tồn đầu năm ${nextYear}.`,
            ...result,
            fiscalYear: targetYear,
            nextYear,
        });
    } catch (error) {
        console.error('Error closing fiscal year:', error);
        const msg = error instanceof Error ? error.message : 'Lỗi khi chốt sổ cuối năm';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}

