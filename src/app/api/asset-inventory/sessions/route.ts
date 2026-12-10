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
        const includeDepartments = searchParams.get('include_departments') === 'true';

        const where: any = {};
        if (yearParam && yearParam !== 'ALL') {
            where.inventory_year = Number(yearParam);
        }

        if (ctx.user && !ctx.isAdmin && ctx.ma_khoa) {
            where.ma_khoa = ctx.ma_khoa;
        } else if (maKhoaParam && maKhoaParam !== 'ALL') {
            where.ma_khoa = maKhoaParam;
        }

        const sessions = await prisma.assetInventorySession.findMany({
            where,
            include: {
                department: { select: { ma_khoa: true, ten_khoa: true, ten_khoa_bv: true } },
                team: { select: { id: true, team_name: true } },
                items: {
                    select: {
                        id: true,
                        asset_domain: true,
                        kt_so_luong: true,
                        kt_nguyen_gia: true,
                        kt_gia_tri_con_lai: true,
                        kk_so_luong: true,
                        kk_nguyen_gia: true,
                        kk_gia_tri_con_lai: true,
                        cl_so_luong: true,
                        cl_nguyen_gia: true,
                        equipment_id: true,
                        synced_equipment_ids: true,
                    },
                },
            },
            orderBy: [{ inventory_year: 'desc' }, { updatedAt: 'desc' }],
        });

        const formattedSessions = sessions.map((s) => {
            const summary = {
                item_count: s.items.length,
                kt_so_luong: 0,
                kt_nguyen_gia: 0,
                kk_so_luong: 0,
                kk_nguyen_gia: 0,
                cl_so_luong: 0,
                cl_nguyen_gia: 0,
                synced_count: 0,
                domain_counts: { HANH_CHINH: 0, CNTT: 0, VTYT: 0, KHAC: 0 } as Record<string, number>,
            };

            s.items.forEach((it) => {
                summary.kt_so_luong += it.kt_so_luong || 0;
                summary.kt_nguyen_gia += it.kt_nguyen_gia || 0;
                summary.kk_so_luong += it.kk_so_luong || 0;
                summary.kk_nguyen_gia += it.kk_nguyen_gia || 0;
                summary.cl_so_luong += it.cl_so_luong || 0;
                summary.cl_nguyen_gia += it.cl_nguyen_gia || 0;
                if (it.equipment_id || (it.synced_equipment_ids && it.synced_equipment_ids.length > 0)) {
                    summary.synced_count += 1;
                }
                summary.domain_counts[it.asset_domain] =
                    (summary.domain_counts[it.asset_domain] || 0) + (it.kk_so_luong || 0);
            });

            return {
                id: s.id,
                ma_khoa: s.ma_khoa,
                department: s.department,
                inventory_year: s.inventory_year,
                batch_code: s.batch_code,
                batch_name: s.batch_name,
                team_id: s.team_id,
                team_name: s.team_name || s.team?.team_name || null,
                members: s.members,
                source_type: s.source_type,
                unit_name: s.unit_name,
                department_label: s.department_label,
                inventory_time: s.inventory_time,
                inventory_date: s.inventory_date,
                file_name: s.file_name,
                status: s.status,
                is_locked: s.is_locked,
                locked_at: s.locked_at,
                locked_by: s.locked_by,
                synced_to_equipment_at: s.synced_to_equipment_at,
                created_by: s.created_by,
                updatedAt: s.updatedAt,
                summary,
            };
        });

        let departmentProgress = undefined;
        if (includeDepartments && yearParam && yearParam !== 'ALL') {
            const targetYear = Number(yearParam);
            const [allDepartments, teams] = await Promise.all([
                prisma.department.findMany({ orderBy: { ten_khoa: 'asc' } }),
                prisma.assetInventoryTeam.findMany({ where: { inventory_year: targetYear } }),
            ]);

            const sessionByDept = new Map<string, (typeof formattedSessions)[number]>();
            formattedSessions.forEach((s) => {
                if (s.inventory_year === targetYear && !sessionByDept.has(s.ma_khoa)) {
                    sessionByDept.set(s.ma_khoa, s);
                }
            });

            departmentProgress = allDepartments.map((dept) => {
                const sess = sessionByDept.get(dept.ma_khoa) || null;
                const assignedTeam = teams.find((t) => t.assigned_departments.includes(dept.ma_khoa)) || null;
                return {
                    ma_khoa: dept.ma_khoa,
                    ten_khoa: dept.ten_khoa,
                    ten_khoa_bv: dept.ten_khoa_bv,
                    assigned_team_name: sess?.team_name || assignedTeam?.team_name || null,
                    session: sess,
                };
            });
        }

        return NextResponse.json({
            sessions: formattedSessions,
            departmentProgress,
        });
    } catch (error) {
        console.error('Error fetching inventory sessions:', error);
        return NextResponse.json({ error: 'Lỗi tải danh sách kiểm kê' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json();
        const {
            ma_khoa,
            inventory_year,
            batch_code = 'MAIN',
            batch_name,
            team_id,
            team_name,
            members = [],
            source_type = 'EXCEL_UPLOAD',
            unit_name = 'Bệnh viện đa khoa tỉnh Lạng Sơn',
            department_label,
            inventory_time,
            inventory_date,
            file_name,
            status = 'SUBMITTED',
            overwrite = false,
            items = [],
        } = body;

        if (!ma_khoa || !inventory_year) {
            return NextResponse.json({ error: 'Vui lòng chọn Khoa/Phòng và Năm kiểm kê' }, { status: 400 });
        }

        if (!canAccessDepartment(ctx, ma_khoa)) {
            return NextResponse.json(
                { error: 'Bạn chỉ được phép lưu dữ liệu kiểm kê cho Khoa/Phòng của mình' },
                { status: 403 }
            );
        }

        const yearNum = Number(inventory_year);
        const existing = await prisma.assetInventorySession.findUnique({
            where: {
                ma_khoa_inventory_year_batch_code: {
                    ma_khoa,
                    inventory_year: yearNum,
                    batch_code,
                },
            },
        });

        if (existing) {
            if (existing.is_locked) {
                return NextResponse.json(
                    { error: `Biên bản kiểm kê năm ${yearNum} của khoa này đã KHÓA SỔ, không thể ghi đè.` },
                    { status: 403 }
                );
            }
            if (!overwrite) {
                return NextResponse.json(
                    {
                        error: `Khoa này đã có biên bản kiểm kê năm ${yearNum}. Vui lòng xác nhận ghi đè nếu muốn cập nhật lại.`,
                        needOverwriteConfirm: true,
                        existingSessionId: existing.id,
                    },
                    { status: 409 }
                );
            }
        }

        const userDisplayName = ctx.user.name || ctx.user.username;

        const savedSession = await prisma.$transaction(async (tx) => {
            let sessionRecord;
            if (existing) {
                await tx.assetInventoryItem.deleteMany({ where: { session_id: existing.id } });
                sessionRecord = await tx.assetInventorySession.update({
                    where: { id: existing.id },
                    data: {
                        batch_name: batch_name || `Kiểm kê tài sản năm ${yearNum}`,
                        team_id: team_id || null,
                        team_name: team_name || null,
                        members: Array.isArray(members) ? members : [],
                        source_type,
                        unit_name,
                        department_label: department_label || null,
                        inventory_time: inventory_time || null,
                        inventory_date: inventory_date ? new Date(inventory_date) : null,
                        file_name: file_name || null,
                        status,
                        updated_by: userDisplayName,
                    },
                });
            } else {
                sessionRecord = await tx.assetInventorySession.create({
                    data: {
                        ma_khoa,
                        inventory_year: yearNum,
                        batch_code,
                        batch_name: batch_name || `Kiểm kê tài sản năm ${yearNum}`,
                        team_id: team_id || null,
                        team_name: team_name || null,
                        members: Array.isArray(members) ? members : [],
                        source_type,
                        unit_name,
                        department_label: department_label || null,
                        inventory_time: inventory_time || null,
                        inventory_date: inventory_date ? new Date(inventory_date) : null,
                        file_name: file_name || null,
                        status,
                        created_by: userDisplayName,
                        updated_by: userDisplayName,
                    },
                });
            }

            if (Array.isArray(items) && items.length > 0) {
                await tx.assetInventoryItem.createMany({
                    data: items.map((it: any, idx: number) => {
                        const ktSl = Number(it.kt_so_luong) || 0;
                        const ktNg = Number(it.kt_nguyen_gia) || 0;
                        const ktGt = Number(it.kt_gia_tri_con_lai) || 0;
                        const kkSl = Number(it.kk_so_luong) || 0;
                        const kkNg = Number(it.kk_nguyen_gia) || 0;
                        const kkGt = Number(it.kk_gia_tri_con_lai) || 0;

                        return {
                            session_id: sessionRecord.id,
                            ma_khoa,
                            catalog_id: it.catalog_id || null,
                            equipment_id: it.equipment_id || null,
                            asset_domain: it.asset_domain || 'HANH_CHINH',
                            group_name: it.group_name || 'CHƯA PHÂN NHÓM',
                            stt: it.stt ? String(it.stt) : String(idx + 1),
                            ten_tscd: String(it.ten_tscd || '').trim() || 'Chưa đặt tên',
                            model: it.model || null,
                            serial_number: it.serial_number || null,
                            hang_nam_sx: it.hang_nam_sx || null,
                            noi_su_dung: it.noi_su_dung || null,
                            kt_so_luong: ktSl,
                            kt_nguyen_gia: ktNg,
                            kt_gia_tri_con_lai: ktGt,
                            kk_so_luong: kkSl,
                            kk_nguyen_gia: kkNg,
                            kk_gia_tri_con_lai: kkGt,
                            cl_so_luong: kkSl - ktSl,
                            cl_nguyen_gia: kkNg - ktNg,
                            cl_gia_tri_con_lai: kkGt - ktGt,
                            ghi_chu: it.ghi_chu || null,
                            co_qd_giao_quan_ly: it.co_qd_giao_quan_ly || null,
                            split_qr_on_sync: Boolean(it.split_qr_on_sync),
                            synced_equipment_ids: Array.isArray(it.synced_equipment_ids) ? it.synced_equipment_ids : [],
                            row_order: idx,
                        };
                    }),
                });
            }

            return tx.assetInventorySession.findUnique({
                where: { id: sessionRecord.id },
                include: {
                    department: true,
                    items: { orderBy: { row_order: 'asc' }, include: { catalog: true } },
                },
            });
        });

        return NextResponse.json(savedSession, { status: 201 });
    } catch (error: any) {
        console.error('Error saving inventory session:', error);
        return NextResponse.json({ error: error?.message || 'Lỗi lưu biên bản kiểm kê' }, { status: 500 });
    }
}

