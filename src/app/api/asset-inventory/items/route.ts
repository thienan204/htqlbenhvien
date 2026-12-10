import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { canAccessDepartment, getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        const { searchParams } = new URL(req.url);
        const yearParam = searchParams.get('year');
        const maKhoaParam = searchParams.get('ma_khoa');
        const domain = searchParams.get('domain');
        const catalogId = searchParams.get('catalog_id');
        const sessionId = searchParams.get('session_id');
        const search = (searchParams.get('search') || '').trim();

        const where: any = {};
        if (sessionId) where.session_id = sessionId;
        if (domain && domain !== 'ALL') where.asset_domain = domain;
        if (catalogId && catalogId !== 'ALL') {
            where.catalog_id = catalogId === 'UNMAPPED' ? null : catalogId;
        }

        if (ctx.user && !ctx.isAdmin && ctx.ma_khoa) {
            where.ma_khoa = ctx.ma_khoa;
        } else if (maKhoaParam && maKhoaParam !== 'ALL') {
            where.ma_khoa = maKhoaParam;
        }

        if (yearParam && yearParam !== 'ALL') {
            where.session = { inventory_year: Number(yearParam) };
        }

        if (search) {
            where.OR = [
                { ten_tscd: { contains: search, mode: 'insensitive' } },
                { model: { contains: search, mode: 'insensitive' } },
                { serial_number: { contains: search, mode: 'insensitive' } },
                { noi_su_dung: { contains: search, mode: 'insensitive' } },
                { group_name: { contains: search, mode: 'insensitive' } },
                { catalog: { standard_name: { contains: search, mode: 'insensitive' } } },
            ];
        }

        const items = await prisma.assetInventoryItem.findMany({
            where,
            include: {
                catalog: { select: { id: true, code: true, standard_name: true, asset_domain: true } },
                session: {
                    select: {
                        id: true,
                        inventory_year: true,
                        is_locked: true,
                        status: true,
                        department: { select: { ma_khoa: true, ten_khoa: true } },
                    },
                },
            },
            orderBy: [{ session_id: 'asc' }, { row_order: 'asc' }, { createdAt: 'asc' }],
        });

        return NextResponse.json(items);
    } catch (error) {
        console.error('Error fetching inventory items:', error);
        return NextResponse.json({ error: 'Lỗi tải danh sách tài sản kiểm kê' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json();
        const { session_id } = body;

        if (!session_id) {
            return NextResponse.json({ error: 'Thiếu session_id' }, { status: 400 });
        }

        const session = await prisma.assetInventorySession.findUnique({ where: { id: session_id } });
        if (!session) {
            return NextResponse.json({ error: 'Không tìm thấy biên bản kiểm kê' }, { status: 404 });
        }
        if (!canAccessDepartment(ctx, session.ma_khoa)) {
            return NextResponse.json({ error: 'Không có quyền thêm vào khoa khác' }, { status: 403 });
        }
        if (session.is_locked) {
            return NextResponse.json({ error: 'Biên bản đã KHÓA SỔ, không thể thêm dòng' }, { status: 403 });
        }

        const maxRow = await prisma.assetInventoryItem.aggregate({
            where: { session_id },
            _max: { row_order: true },
        });
        const nextOrder = (maxRow._max.row_order ?? -1) + 1;

        const ktSl = Number(body.kt_so_luong) || 0;
        const ktNg = Number(body.kt_nguyen_gia) || 0;
        const ktGt = Number(body.kt_gia_tri_con_lai) || 0;
        const kkSl = Number(body.kk_so_luong) || 0;
        const kkNg = Number(body.kk_nguyen_gia) || 0;
        const kkGt = Number(body.kk_gia_tri_con_lai) || 0;

        const created = await prisma.assetInventoryItem.create({
            data: {
                session_id,
                ma_khoa: session.ma_khoa,
                catalog_id: body.catalog_id || null,
                asset_domain: body.asset_domain || 'HANH_CHINH',
                group_name: body.group_name || 'CHƯA PHÂN NHÓM',
                stt: body.stt ? String(body.stt) : String(nextOrder + 1),
                ten_tscd: String(body.ten_tscd || '').trim() || 'Tài sản mới',
                model: body.model || null,
                serial_number: body.serial_number || null,
                hang_nam_sx: body.hang_nam_sx || null,
                noi_su_dung: body.noi_su_dung || null,
                kt_so_luong: ktSl,
                kt_nguyen_gia: ktNg,
                kt_gia_tri_con_lai: ktGt,
                kk_so_luong: kkSl,
                kk_nguyen_gia: kkNg,
                kk_gia_tri_con_lai: kkGt,
                cl_so_luong: kkSl - ktSl,
                cl_nguyen_gia: kkNg - ktNg,
                cl_gia_tri_con_lai: kkGt - ktGt,
                ghi_chu: body.ghi_chu || null,
                co_qd_giao_quan_ly: body.co_qd_giao_quan_ly || null,
                split_qr_on_sync: Boolean(body.split_qr_on_sync),
                row_order: nextOrder,
            },
            include: {
                catalog: { select: { id: true, code: true, standard_name: true, asset_domain: true } },
            },
        });

        return NextResponse.json(created, { status: 201 });
    } catch (error) {
        console.error('Error creating inventory item:', error);
        return NextResponse.json({ error: 'Lỗi thêm tài sản kiểm kê' }, { status: 500 });
    }
}

