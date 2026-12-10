import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        const { searchParams } = new URL(req.url);
        const year = Number(searchParams.get('year')) || 2026;
        const maKhoaParam = searchParams.get('ma_khoa');

        let targetDeptFilter: string | undefined;
        if (ctx.user && !ctx.isAdmin && ctx.ma_khoa) {
            targetDeptFilter = ctx.ma_khoa;
        } else if (maKhoaParam && maKhoaParam !== 'ALL') {
            targetDeptFilter = maKhoaParam;
        }

        const [sessions, stagings, equipments, sysCats] = await Promise.all([
            prisma.assetInventorySession.findMany({
                where: {
                    inventory_year: year,
                    ...(targetDeptFilter ? { ma_khoa: targetDeptFilter } : {}),
                },
                include: {
                    department: { select: { ma_khoa: true, ten_khoa: true } },
                    items: {
                        select: {
                            asset_domain: true,
                            kk_so_luong: true,
                            kk_nguyen_gia: true,
                        },
                    },
                },
            }),
            prisma.assetEquipmentStaging.findMany({
                where: {
                    inventory_year: year,
                    ...(targetDeptFilter ? { ma_khoa: targetDeptFilter } : {}),
                },
                select: {
                    ma_khoa: true,
                    asset_domain: true,
                    quantity: true,
                    nguyen_gia: true,
                    staging_status: true,
                },
            }),
            prisma.equipment.findMany({
                where: {
                    status: { not: 'THANH_LY' },
                    ...(targetDeptFilter ? { warehouse: { department_id: targetDeptFilter } } : {}),
                },
                select: {
                    quantity: true,
                    dongia_vat: true,
                    dongia: true,
                    category_id: true,
                    warehouse: { select: { department_id: true, department: { select: { ten_khoa: true } } } },
                },
            }),
            prisma.systemCategory.findMany({
                where: { type: 'DANH_MUC_THIET_BI' },
                select: { id: true, code: true },
            }),
        ]);

        const catCodeById = new Map(sysCats.map((c) => [c.id, c.code]));
        const deptSet = new Set<string>();
        const deptNameMap = new Map<string, string>();

        sessions.forEach((s) => {
            deptSet.add(s.ma_khoa);
            deptNameMap.set(s.ma_khoa, s.department?.ten_khoa || s.ma_khoa);
        });
        equipments.forEach((e) => {
            if (e.warehouse?.department_id) {
                deptSet.add(e.warehouse.department_id);
                deptNameMap.set(e.warehouse.department_id, e.warehouse.department?.ten_khoa || e.warehouse.department_id);
            }
        });

        const rows = Array.from(deptSet).map((mk) => {
            const mainSess = sessions.find((s) => s.ma_khoa === mk && s.batch_code === 'MAIN');
            const afterCleanSess = sessions.find((s) => s.ma_khoa === mk && s.batch_code === 'AFTER_CLEAN');

            const calcSess = (s?: typeof mainSess) => {
                const res = { total: 0, hc: 0, cntt: 0, vtyt: 0, value: 0 };
                if (!s) return res;
                s.items.forEach((it) => {
                    const q = it.kk_so_luong || 0;
                    res.total += q;
                    res.value += it.kk_nguyen_gia || 0;
                    if (it.asset_domain === 'CNTT') res.cntt += q;
                    else if (it.asset_domain === 'VTYT') res.vtyt += q;
                    else res.hc += q;
                });
                return res;
            };

            const orig = calcSess(mainSess);
            const cleanedSess = calcSess(afterCleanSess);

            const deptStagings = stagings.filter((st) => st.ma_khoa === mk);
            const stagingTotal = deptStagings.reduce((sum, r) => sum + (r.quantity || 0), 0);
            const stagingCleaned = deptStagings
                .filter((r) => r.staging_status === 'CLEANED' || r.staging_status === 'COMMITTED')
                .reduce((sum, r) => sum + (r.quantity || 0), 0);

            const deptEqs = equipments.filter((e) => e.warehouse?.department_id === mk);
            const eqSummary = { total: 0, hc: 0, cntt: 0, vtyt: 0, value: 0 };
            deptEqs.forEach((e) => {
                const q = e.quantity || 1;
                const price = (e.dongia_vat || e.dongia || 0) * q;
                eqSummary.total += q;
                eqSummary.value += price;
                const code = e.category_id ? catCodeById.get(e.category_id) : '';
                if (code === 'DM_CNTT') eqSummary.cntt += q;
                else if (code === 'DM_VTYT') eqSummary.vtyt += q;
                else eqSummary.hc += q;
            });

            const diffQty = eqSummary.total - orig.total;

            return {
                ma_khoa: mk,
                ten_khoa: deptNameMap.get(mk) || mk,
                has_main_session: !!mainSess,
                has_after_clean_session: !!afterCleanSess,
                orig,
                staging: {
                    rows: deptStagings.length,
                    total_qty: stagingTotal,
                    cleaned_or_committed_qty: stagingCleaned,
                },
                warehouse_eq: eqSummary,
                after_clean_session: cleanedSess,
                diff_qty: diffQty,
                is_matched: Boolean(mainSess) && diffQty === 0 && eqSummary.total > 0,
            };
        });

        rows.sort((a, b) => a.ten_khoa.localeCompare(b.ten_khoa));
        return NextResponse.json(rows);
    } catch (error) {
        console.error('Error comparing inventory vs warehouse:', error);
        return NextResponse.json({ error: 'Lỗi khi đối chiếu kiểm kê và kho khoa' }, { status: 500 });
    }
}

