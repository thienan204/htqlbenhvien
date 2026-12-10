import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { canAccessDepartment, getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import { inferAssetDomain } from '@/lib/asset-inventory/excel';

export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json();
        const {
            inventory_year,
            scope = 'DEPARTMENT', // 'DEPARTMENT' | 'ALL'
            ma_khoa,
            source_mode = 'EQUIPMENT', // 'EQUIPMENT' | 'PREVIOUS_YEAR'
            batch_code = 'MAIN',
            prefill_kk = true,
            overwrite = false,
            batch_name,
        } = body;

        const yearNum = Number(inventory_year);
        if (!yearNum || yearNum < 2000) {
            return NextResponse.json({ error: 'Năm kiểm kê không hợp lệ' }, { status: 400 });
        }

        if (scope === 'ALL' && !ctx.isAdmin) {
            return NextResponse.json(
                { error: 'Chỉ Quản trị viên / Ban kiểm kê mới được tạo kiểm kê toàn viện' },
                { status: 403 }
            );
        }

        if (scope === 'DEPARTMENT') {
            if (!ma_khoa) {
                return NextResponse.json({ error: 'Vui lòng chọn Khoa/Phòng' }, { status: 400 });
            }
            if (!canAccessDepartment(ctx, ma_khoa)) {
                return NextResponse.json({ error: 'Không có quyền tạo kiểm kê cho khoa khác' }, { status: 403 });
            }
        }

        const teams = await prisma.assetInventoryTeam.findMany({
            where: { inventory_year: yearNum, isActive: true },
            include: { members: { orderBy: { member_order: 'asc' } } },
        });

        const sysCats = await prisma.systemCategory.findMany({
            where: { type: { in: ['DANH_MUC_THIET_BI', 'NHOM_THIET_BI', 'HANG_SAN_XUAT'] } },
            select: { id: true, code: true, name: true },
        });
        const sysCatMap = new Map(sysCats.map((c) => [c.id, c]));

        const catalogs = await prisma.assetInventoryCatalog.findMany({
            where: { isActive: true },
        });
        const catalogBySysGroup = new Map<string, (typeof catalogs)[number]>();
        catalogs.forEach((c) => {
            if (c.system_category_id) catalogBySysGroup.set(c.system_category_id, c);
        });

        const userDisplay = ctx.user.name || ctx.user.username;
        const createdSessions: any[] = [];
        const skippedDepts: Array<{ ma_khoa: string; reason: string }> = [];

        if (source_mode === 'PREVIOUS_YEAR') {
            const prevYear = yearNum - 1;
            const prevSessions = await prisma.assetInventorySession.findMany({
                where: {
                    inventory_year: prevYear,
                    ...(scope === 'DEPARTMENT' ? { ma_khoa } : {}),
                },
                include: {
                    department: true,
                    items: { orderBy: { row_order: 'asc' } },
                },
            });

            if (prevSessions.length === 0) {
                return NextResponse.json(
                    { error: `Không tìm thấy dữ liệu kiểm kê năm ${prevYear} để kế thừa` },
                    { status: 404 }
                );
            }

            for (const prev of prevSessions) {
                const existing = await prisma.assetInventorySession.findUnique({
                    where: {
                        ma_khoa_inventory_year_batch_code: {
                            ma_khoa: prev.ma_khoa,
                            inventory_year: yearNum,
                            batch_code,
                        },
                    },
                });
                if (existing?.is_locked) {
                    skippedDepts.push({ ma_khoa: prev.ma_khoa, reason: 'Đã khóa sổ' });
                    continue;
                }
                if (existing && !overwrite) {
                    skippedDepts.push({ ma_khoa: prev.ma_khoa, reason: 'Đã có biên bản năm này' });
                    continue;
                }

                const assignedTeam = teams.find((t) => t.assigned_departments.includes(prev.ma_khoa));
                const membersJson = assignedTeam
                    ? assignedTeam.members.map((m) => ({
                          staff_id: m.staff_id,
                          title_prefix: m.title_prefix,
                          full_name: m.full_name,
                          position: m.position,
                          department_name: m.department_name,
                          role_in_team: m.role_in_team,
                      }))
                    : prev.members || [];

                const sess = await prisma.$transaction(async (tx) => {
                    if (existing) {
                        await tx.assetInventoryItem.deleteMany({ where: { session_id: existing.id } });
                        await tx.assetInventorySession.delete({ where: { id: existing.id } });
                    }

                    return tx.assetInventorySession.create({
                        data: {
                            ma_khoa: prev.ma_khoa,
                            inventory_year: yearNum,
                            batch_code,
                            batch_name:
                                batch_name ||
                                (batch_code === 'AFTER_CLEAN'
                                    ? `Kiểm kê đối chiếu sau làm sạch năm ${yearNum}`
                                    : `Kiểm kê tài sản năm ${yearNum}`),
                            team_id: assignedTeam?.id || null,
                            team_name: assignedTeam?.team_name || prev.team_name || null,
                            members: membersJson as any,
                            source_type: 'PREVIOUS_YEAR',
                            department_label: prev.department?.ten_khoa || prev.department_label,
                            status: 'DRAFT',
                            created_by: userDisplay,
                            updated_by: userDisplay,
                            items: {
                                create: prev.items
                                    .filter((it) => (it.kk_so_luong || 0) > 0)
                                    .map((it, idx) => {
                                        const ktSl = it.kk_so_luong || 0;
                                        const ktNg = it.kk_nguyen_gia || 0;
                                        const ktGt = it.kk_gia_tri_con_lai || 0;
                                        const kkSl = prefill_kk ? ktSl : 0;
                                        const kkNg = prefill_kk ? ktNg : 0;
                                        const kkGt = prefill_kk ? ktGt : 0;
                                        return {
                                            ma_khoa: prev.ma_khoa,
                                            catalog_id: it.catalog_id,
                                            equipment_id: it.equipment_id,
                                            synced_equipment_ids: it.synced_equipment_ids || [],
                                            asset_domain: it.asset_domain,
                                            group_name: it.group_name,
                                            stt: String(idx + 1),
                                            ten_tscd: it.ten_tscd,
                                            model: it.model,
                                            serial_number: it.serial_number,
                                            hang_nam_sx: it.hang_nam_sx,
                                            noi_su_dung: it.noi_su_dung,
                                            kt_so_luong: ktSl,
                                            kt_nguyen_gia: ktNg,
                                            kt_gia_tri_con_lai: ktGt,
                                            kk_so_luong: kkSl,
                                            kk_nguyen_gia: kkNg,
                                            kk_gia_tri_con_lai: kkGt,
                                            cl_so_luong: kkSl - ktSl,
                                            cl_nguyen_gia: kkNg - ktNg,
                                            cl_gia_tri_con_lai: kkGt - ktGt,
                                            ghi_chu: it.ghi_chu,
                                            co_qd_giao_quan_ly: it.co_qd_giao_quan_ly,
                                            row_order: idx,
                                        };
                                    }),
                            },
                        },
                    });
                });
                createdSessions.push(sess);
            }
        } else {
            // Tạo từ Danh sách Thiết bị (Equipment) theo Khoa
            const equipments = await prisma.equipment.findMany({
                where: {
                    status: { not: 'THANH_LY' },
                    ...(scope === 'DEPARTMENT' ? { warehouse: { department_id: ma_khoa } } : {}),
                },
                include: {
                    warehouse: { include: { department: true } },
                },
                orderBy: { createdAt: 'asc' },
            });

            if (equipments.length === 0) {
                return NextResponse.json(
                    { error: 'Không có thiết bị nào trong Quản lý Thiết bị để tạo đợt kiểm kê' },
                    { status: 404 }
                );
            }

            const eqByDept = new Map<string, typeof equipments>();
            equipments.forEach((eq) => {
                const deptId = eq.warehouse?.department_id;
                if (!deptId) return;
                if (!eqByDept.has(deptId)) eqByDept.set(deptId, []);
                eqByDept.get(deptId)!.push(eq);
            });

            for (const [deptId, deptEqs] of eqByDept.entries()) {
                const existing = await prisma.assetInventorySession.findUnique({
                    where: {
                        ma_khoa_inventory_year_batch_code: {
                            ma_khoa: deptId,
                            inventory_year: yearNum,
                            batch_code,
                        },
                    },
                });
                if (existing?.is_locked) {
                    skippedDepts.push({ ma_khoa: deptId, reason: 'Đã khóa sổ' });
                    continue;
                }
                if (existing && !overwrite) {
                    skippedDepts.push({ ma_khoa: deptId, reason: 'Đã có biên bản năm này' });
                    continue;
                }

                const assignedTeam = teams.find((t) => t.assigned_departments.includes(deptId));
                const membersJson = assignedTeam
                    ? assignedTeam.members.map((m) => ({
                          staff_id: m.staff_id,
                          title_prefix: m.title_prefix,
                          full_name: m.full_name,
                          position: m.position,
                          department_name: m.department_name,
                          role_in_team: m.role_in_team,
                      }))
                    : [];

                const deptName = deptEqs[0]?.warehouse?.department?.ten_khoa || deptId;

                const sess = await prisma.$transaction(async (tx) => {
                    if (existing) {
                        await tx.assetInventoryItem.deleteMany({ where: { session_id: existing.id } });
                        await tx.assetInventorySession.delete({ where: { id: existing.id } });
                    }

                    return tx.assetInventorySession.create({
                        data: {
                            ma_khoa: deptId,
                            inventory_year: yearNum,
                            batch_code,
                            batch_name:
                                batch_name ||
                                (batch_code === 'AFTER_CLEAN'
                                    ? `Kiểm kê đối chiếu sau làm sạch năm ${yearNum}`
                                    : `Kiểm kê tài sản năm ${yearNum}`),
                            team_id: assignedTeam?.id || null,
                            team_name: assignedTeam?.team_name || null,
                            members: membersJson as any,
                            source_type: 'FROM_EQUIPMENT',
                            department_label: deptName,
                            status: 'DRAFT',
                            created_by: userDisplay,
                            updated_by: userDisplay,
                            items: {
                                create: deptEqs.map((eq, idx) => {
                                    const cf = (eq.custom_fields && typeof eq.custom_fields === 'object' ? eq.custom_fields : {}) as Record<string, any>;
                                    const catSys = eq.category_id ? sysCatMap.get(eq.category_id) : undefined;
                                    const matchedCatalog = eq.group_id ? catalogBySysGroup.get(eq.group_id) : undefined;

                                    let domain = matchedCatalog?.asset_domain || 'HANH_CHINH';
                                    if (!matchedCatalog && catSys) {
                                        if (catSys.code === 'DM_CNTT') domain = 'CNTT';
                                        else if (catSys.code === 'DM_VTYT') domain = 'VTYT';
                                        else if (catSys.code === 'DM_HANH_CHINH') domain = 'HANH_CHINH';
                                        else domain = inferAssetDomain(catSys.name, eq.ten_vttb, eq.kyhieu, '');
                                    } else if (!matchedCatalog) {
                                        domain = inferAssetDomain(cf.group_name || '', eq.ten_vttb, eq.kyhieu, cf.hang_nam_sx || '');
                                    }

                                    const groupLabel =
                                        cf.group_name ||
                                        (domain === 'CNTT'
                                            ? 'THIẾT BỊ CNTT'
                                            : domain === 'VTYT'
                                              ? 'TRANG THIẾT BỊ Y TẾ'
                                              : 'THIẾT BỊ HÀNH CHÍNH / CCDC');

                                    const mfgName = eq.manufacturer_id ? sysCatMap.get(eq.manufacturer_id)?.name : '';
                                    const brandYear =
                                        cf.hang_nam_sx ||
                                        [mfgName, eq.production_year_id].filter(Boolean).join(' - ') ||
                                        null;

                                    const ktSl = eq.quantity || 1;
                                    const unitPrice = eq.dongia_vat || eq.dongia || 0;
                                    const ktNg = unitPrice * ktSl;
                                    const ktGt = Number(cf.kk_gia_tri_con_lai) || 0;
                                    const kkSl = prefill_kk ? ktSl : 0;
                                    const kkNg = prefill_kk ? ktNg : 0;
                                    const kkGt = prefill_kk ? ktGt : 0;

                                    return {
                                        ma_khoa: deptId,
                                        catalog_id: matchedCatalog?.id || null,
                                        equipment_id: eq.id,
                                        synced_equipment_ids: [eq.id],
                                        asset_domain: domain,
                                        group_name: groupLabel,
                                        stt: String(idx + 1),
                                        ten_tscd: eq.ten_vttb,
                                        model: eq.kyhieu || null,
                                        serial_number: eq.serial || null,
                                        hang_nam_sx: brandYear,
                                        noi_su_dung: cf.noi_su_dung || eq.warehouse?.room || eq.warehouse?.name || null,
                                        kt_so_luong: ktSl,
                                        kt_nguyen_gia: ktNg,
                                        kt_gia_tri_con_lai: ktGt,
                                        kk_so_luong: kkSl,
                                        kk_nguyen_gia: kkNg,
                                        kk_gia_tri_con_lai: kkGt,
                                        cl_so_luong: kkSl - ktSl,
                                        cl_nguyen_gia: kkNg - ktNg,
                                        cl_gia_tri_con_lai: kkGt - ktGt,
                                        ghi_chu: eq.status === 'BAO_HONG' ? 'Đang báo hỏng' : cf.ghi_chu || null,
                                        co_qd_giao_quan_ly: cf.co_qd_giao_quan_ly || null,
                                        row_order: idx,
                                    };
                                }),
                            },
                        },
                    });
                });

                createdSessions.push(sess);
            }
        }

        return NextResponse.json({
            message: `Đã khởi tạo ${createdSessions.length} biên bản kiểm kê năm ${yearNum}${skippedDepts.length > 0 ? ` (bỏ qua ${skippedDepts.length} khoa đã có/đã khóa)` : ''}.`,
            createdCount: createdSessions.length,
            sessions: createdSessions,
            skippedDepts,
        });
    } catch (error: any) {
        console.error('Error generating inventory from equipment:', error);
        return NextResponse.json(
            { error: error?.message || 'Lỗi tạo kỳ kiểm kê theo năm' },
            { status: 500 }
        );
    }
}

