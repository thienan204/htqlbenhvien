import { NextResponse } from 'next/server';
import { getEquipmentAuthContext, requireAuthResponse } from '@/lib/equipment-management/auth';
import { queryWarehouseNXTReport } from '@/lib/equipment-management/ledger';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getEquipmentAuthContext(req);
        const authErr = requireAuthResponse(ctx);
        if (authErr) return authErr;

        const { searchParams } = new URL(req.url);
        const startDateParam = searchParams.get('startDate');
        const endDateParam = searchParams.get('endDate');
        const fiscalYearParam = searchParams.get('fiscalYear');
        const warehouseId = searchParams.get('warehouse_id');
        const departmentId = searchParams.get('department_id');
        const assetDomain = searchParams.get('asset_domain');
        const search = searchParams.get('search');
        const groupByWarehouse = searchParams.get('groupByWarehouse') !== 'false';
        const includeMeta = searchParams.get('includeMeta') === 'true';
        const pageParam = searchParams.get('page');
        const pageSizeParam = searchParams.get('pageSize');

        const startDate = startDateParam ? new Date(startDateParam) : null;
        const endDate = endDateParam ? new Date(endDateParam) : null;
        if (endDate) {
            endDate.setHours(23, 59, 59, 999);
        }

        const fiscalYear =
            Number(fiscalYearParam) ||
            (startDate ? startDate.getFullYear() : new Date().getFullYear());

        const effectiveDeptId = !ctx.isEquipmentManager
            ? ctx.ma_khoa || '__NO_DEPARTMENT__'
            : departmentId;

        const { rows, isYearLocked } = await queryWarehouseNXTReport({
            fiscalYear,
            startDate,
            endDate,
            warehouseId,
            departmentId: effectiveDeptId,
            assetDomain,
            search,
            groupByWarehouse,
        });

        if (!includeMeta) {
            return NextResponse.json(rows);
        }

        const summary = rows.reduce(
            (acc, r) => {
                acc.ton_dau += r.ton_dau;
                acc.nhap_trong_ky += r.nhap_trong_ky;
                acc.xuat_trong_ky += r.xuat_trong_ky;
                acc.ton_cuoi += r.ton_cuoi;
                acc.gia_tri_ton_cuoi += r.gia_tri_ton_cuoi;
                return acc;
            },
            {
                ton_dau: 0,
                nhap_trong_ky: 0,
                xuat_trong_ky: 0,
                ton_cuoi: 0,
                gia_tri_ton_cuoi: 0,
            }
        );

        let items = rows;
        const total = rows.length;
        const page = pageParam ? Math.max(1, Number(pageParam) || 1) : 1;
        const pageSize = pageSizeParam ? Math.min(200, Math.max(10, Number(pageSizeParam) || 50)) : total || 50;

        if (pageParam) {
            const startIdx = (page - 1) * pageSize;
            items = rows.slice(startIdx, startIdx + pageSize);
        }

        return NextResponse.json({
            fiscalYear,
            isYearLocked,
            items,
            total,
            page,
            pageSize,
            summary,
        });
    } catch (error) {
        console.error('Error generating inventory report:', error);
        const msg = error instanceof Error ? error.message : 'Lỗi tải báo cáo Nhập - Xuất - Tồn';
        return NextResponse.json({ error: msg }, { status: 500 });
    }
}
