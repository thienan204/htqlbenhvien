import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        const { searchParams } = new URL(req.url);
        const yearParam = searchParams.get('year');
        const maKhoaParam = searchParams.get('ma_khoa');
        const domain = searchParams.get('domain');
        const stagingStatus = searchParams.get('staging_status');
        const search = (searchParams.get('search') || '').trim();
        const allowCrossDept = searchParams.get('cross_dept') === 'true';

        const where: Prisma.AssetEquipmentStagingWhereInput = {};
        if (yearParam && yearParam !== 'ALL') {
            where.inventory_year = Number(yearParam);
        }
        if (domain && domain !== 'ALL') {
            where.asset_domain = domain;
        }
        if (stagingStatus === 'MISSING_CATALOG') {
            where.catalog_id = null;
            where.staging_status = { not: 'COMMITTED' };
        } else if (stagingStatus && stagingStatus !== 'ALL') {
            where.staging_status = stagingStatus;
        }

        // Cho phép nhân viên chuyên môn (CNTT/VTYT/HCQT) xem theo mảng nếu có cross_dept hoặc admin
        if (ctx.user && !ctx.isAdmin && !allowCrossDept && ctx.ma_khoa) {
            where.ma_khoa = ctx.ma_khoa;
        } else if (maKhoaParam && maKhoaParam !== 'ALL') {
            where.ma_khoa = maKhoaParam;
        }

        if (search) {
            where.OR = [
                { ten_vttb: { contains: search, mode: 'insensitive' } },
                { ten_goc: { contains: search, mode: 'insensitive' } },
                { kyhieu: { contains: search, mode: 'insensitive' } },
                { serial: { contains: search, mode: 'insensitive' } },
                { hang_nam_sx: { contains: search, mode: 'insensitive' } },
                { noi_su_dung: { contains: search, mode: 'insensitive' } },
            ];
        }

        const rows = await prisma.assetEquipmentStaging.findMany({
            where,
            include: {
                department: { select: { ma_khoa: true, ten_khoa: true } },
                catalog: { select: { id: true, code: true, standard_name: true, asset_domain: true } },
            },
            orderBy: [
                { ma_khoa: 'asc' },
                { asset_domain: 'asc' },
                { row_order: 'asc' },
                { createdAt: 'asc' },
            ],
        });

        const summary = {
            totalRows: rows.length,
            totalQty: 0,
            pendingCount: 0,
            cleanedCount: 0,
            committedCount: 0,
            missingCatalogCount: 0,
            byDomain: { HANH_CHINH: 0, CNTT: 0, VTYT: 0, KHAC: 0 } as Record<string, number>,
        };

        rows.forEach((r) => {
            summary.totalQty += r.quantity || 0;
            if (r.staging_status === 'PENDING') summary.pendingCount++;
            else if (r.staging_status === 'CLEANED') summary.cleanedCount++;
            else if (r.staging_status === 'COMMITTED') summary.committedCount++;
            if (r.staging_status !== 'COMMITTED' && !r.catalog_id) {
                summary.missingCatalogCount++;
            }
            summary.byDomain[r.asset_domain] = (summary.byDomain[r.asset_domain] || 0) + (r.quantity || 0);
        });

        const manufacturers = await prisma.systemCategory.findMany({
            where: { type: 'HANG_SAN_XUAT', isActive: true },
            select: { id: true, code: true, name: true },
            orderBy: { name: 'asc' },
        });

        return NextResponse.json({ rows, summary, manufacturers });
    } catch (error) {
        console.error('Error fetching staging rows:', error);
        return NextResponse.json({ error: 'Lỗi tải Bảng Tạm Chuẩn hóa' }, { status: 500 });
    }
}

