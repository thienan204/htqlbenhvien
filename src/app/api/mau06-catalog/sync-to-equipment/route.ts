import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import { parseMaMaySuggestion, SerialExtractRule } from '@/lib/mau06-equipment-sync';
import { normalizeVietnameseText } from '@/lib/asset-inventory/excel';

export const dynamic = 'force-dynamic';

function sanitizeCodePart(input: string): string {
    return (
        normalizeVietnameseText(input)
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '')
            .slice(0, 12) || 'VTYT'
    );
}

// GET: Xem trước các mục từ Mau06Catalog sẽ đồng bộ vào Danh mục Vật tư chuẩn (không liên quan đến Kho)
export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const idsParam = searchParams.get('ids');
        const onlyActive = searchParams.get('only_active') !== 'false';
        const serialRule = (searchParams.get('serial_rule') || 'LAST_SEGMENT') as SerialExtractRule;

        const selectedIds = idsParam ? idsParam.split(',').map((s) => s.trim()).filter(Boolean) : [];

        const [mau06Rows, existingCatalogs, inactiveMau06Ids] = await Promise.all([
            prisma.mau06Catalog.findMany({
                where: {
                    ...(selectedIds.length > 0 ? { id: { in: selectedIds } } : {}),
                    ...(onlyActive ? { isActive: true } : {}),
                },
                orderBy: [{ STT: 'asc' }, { createdAt: 'asc' }],
            }),
            prisma.assetInventoryCatalog.findMany({
                where: { asset_domain: 'VTYT' },
                select: {
                    id: true,
                    code: true,
                    standard_name: true,
                    ten_bv: true,
                    ma_may_bhyt: true,
                    serial: true,
                    nguon_so_huu: true,
                    mau06_id: true,
                    isActive: true,
                },
            }),
            onlyActive
                ? prisma.mau06Catalog.findMany({
                      where: { isActive: false },
                      select: { id: true },
                  })
                : Promise.resolve([]),
        ]);

        const catByMau06Id = new Map<string, (typeof existingCatalogs)[number]>();
        const catByMaMay = new Map<string, (typeof existingCatalogs)[number]>();
        const catBySerial = new Map<string, (typeof existingCatalogs)[number]>();

        existingCatalogs.forEach((cat) => {
            if (cat.mau06_id) catByMau06Id.set(cat.mau06_id, cat);
            if (cat.ma_may_bhyt) catByMaMay.set(cat.ma_may_bhyt, cat);
            if (cat.serial) catBySerial.set(cat.serial.trim().toLowerCase(), cat);
        });

        const previewRows = mau06Rows.map((m) => {
            const suggested = parseMaMaySuggestion(m.MA_MAY, serialRule);

            const matchedCat =
                catByMau06Id.get(m.id) ||
                (m.MA_MAY ? catByMaMay.get(m.MA_MAY) : undefined) ||
                (suggested.serial ? catBySerial.get(suggested.serial.toLowerCase()) : undefined);

            const maMayChanged = Boolean(
                matchedCat && m.MA_MAY && matchedCat.ma_may_bhyt && matchedCat.ma_may_bhyt !== m.MA_MAY
            );

            return {
                mau06_id: m.id,
                MA_MAY: m.MA_MAY || '',
                TEN_TB: m.TEN_TB || '',
                TEN_BV: m.TEN_BV || matchedCat?.ten_bv || '',
                KY_HIEU: m.KY_HIEU || '',
                CONGTY_SX: m.CONGTY_SX || '',
                NUOC_SX: m.NUOC_SX || '',
                NAM_SX: m.NAM_SX,
                SO_LUU_HANH: m.SO_LUU_HANH || '',
                isActive: m.isActive,
                suggested_serial: matchedCat?.serial || suggested.serial,
                suggested_nguon_so_huu: matchedCat?.nguon_so_huu || suggested.nguon_so_huu,
                matched_catalog_id: matchedCat?.id || null,
                matched_old_ma_may: matchedCat?.ma_may_bhyt || null,
                ma_may_changed: maMayChanged,
                action_type: matchedCat ? 'UPDATE' : 'CREATE',
            };
        });

        const inactiveSet = new Set(inactiveMau06Ids.map((m) => m.id));
        const inactiveConflictCount = onlyActive
            ? existingCatalogs.filter((c) => c.isActive && c.mau06_id && inactiveSet.has(c.mau06_id)).length
            : 0;

        return NextResponse.json({
            total: previewRows.length,
            createCount: previewRows.filter((r) => r.action_type === 'CREATE').length,
            updateCount: previewRows.filter((r) => r.action_type === 'UPDATE').length,
            inactiveConflictCount,
            rows: previewRows,
        });
    } catch (error) {
        console.error('Error previewing Mau06 catalog sync:', error);
        return NextResponse.json({ error: 'Lỗi xem trước đồng bộ Mẫu 06' }, { status: 500 });
    }
}

interface RowOverride {
    serial?: string;
    nguon_so_huu?: string;
    ten_bv?: string;
}

// POST: Đồng bộ từ Mau06Catalog sang Danh mục Vật tư chuẩn (AssetInventoryCatalog + SystemCategory), KHÔNG đụng vào Kho/Equipment
export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json().catch(() => ({}));
        const {
            ids,
            only_active = true,
            serial_rule = 'LAST_SEGMENT',
            update_existing = true,
            sync_system_category = true,
            overrides = {},
        } = body as {
            ids?: string[];
            only_active?: boolean;
            serial_rule?: SerialExtractRule;
            update_existing?: boolean;
            sync_system_category?: boolean;
            overrides?: Record<string, RowOverride>;
        };

        const mau06Rows = await prisma.mau06Catalog.findMany({
            where: {
                ...(Array.isArray(ids) && ids.length > 0 ? { id: { in: ids } } : {}),
                ...(only_active ? { isActive: true } : {}),
            },
            orderBy: [{ STT: 'asc' }, { createdAt: 'asc' }],
        });

        if (mau06Rows.length === 0) {
            return NextResponse.json({ error: 'Không có thiết bị nào trong Mẫu 06 để đồng bộ' }, { status: 400 });
        }

        const result = await prisma.$transaction(async (tx) => {
            const [existingCatalogs, existingSysCats] = await Promise.all([
                tx.assetInventoryCatalog.findMany({ where: { asset_domain: 'VTYT' } }),
                tx.systemCategory.findMany({
                    where: {
                        type: {
                            in: ['DANH_MUC_THIET_BI', 'NHOM_THIET_BI', 'HANG_SAN_XUAT', 'NUOC_SAN_XUAT', 'LOAI_MAY'],
                        },
                    },
                }),
            ]);

            const loaiMayNameByCode = new Map<string, string>();
            existingSysCats.forEach((c) => {
                if (c.type === 'LOAI_MAY') loaiMayNameByCode.set(c.code, c.name);
            });

            if (sync_system_category) {
                await tx.systemCategory.upsert({
                    where: { type_code: { type: 'DANH_MUC_THIET_BI', code: 'DM_VTYT' } },
                    update: {},
                    create: {
                        type: 'DANH_MUC_THIET_BI',
                        code: 'DM_VTYT',
                        name: 'Vật tư - Thiết bị Y tế',
                        isActive: true,
                    },
                });
            }

            const mfgCache = new Set<string>();
            const countryCache = new Set<string>();
            existingSysCats.forEach((c) => {
                if (c.type === 'HANG_SAN_XUAT') mfgCache.add(normalizeVietnameseText(c.name));
                if (c.type === 'NUOC_SAN_XUAT') countryCache.add(normalizeVietnameseText(c.name));
            });

            const ensureSysCat = async (type: 'HANG_SAN_XUAT' | 'NUOC_SAN_XUAT', rawName: string | null | undefined, cache: Set<string>) => {
                const clean = (rawName || '').trim();
                if (!clean || !sync_system_category) return;
                const norm = normalizeVietnameseText(clean);
                if (cache.has(norm)) return;
                const code = `${type === 'HANG_SAN_XUAT' ? 'HSX' : 'NSX'}_${sanitizeCodePart(clean)}_${Date.now().toString(36).slice(-3).toUpperCase()}`;
                await tx.systemCategory.create({
                    data: { type, code, name: clean, isActive: true },
                });
                cache.add(norm);
            };

            const catByMau06Id = new Map<string, (typeof existingCatalogs)[number]>();
            const catByMaMay = new Map<string, (typeof existingCatalogs)[number]>();
            const catBySerial = new Map<string, (typeof existingCatalogs)[number]>();
            const usedCodes = new Set(existingCatalogs.map((c) => c.code));

            existingCatalogs.forEach((cat) => {
                if (cat.mau06_id) catByMau06Id.set(cat.mau06_id, cat);
                if (cat.ma_may_bhyt) catByMaMay.set(cat.ma_may_bhyt, cat);
                if (cat.serial) catBySerial.set(cat.serial.trim().toLowerCase(), cat);
            });

            let seq = existingCatalogs.length + 1;
            const nextCatalogCode = () => {
                while (true) {
                    const candidate = `VTYT_M06_${String(seq++).padStart(4, '0')}`;
                    if (!usedCodes.has(candidate)) {
                        usedCodes.add(candidate);
                        return candidate;
                    }
                }
            };

            let createdCount = 0;
            let updatedCount = 0;

            for (const m of mau06Rows) {
                const ov = overrides[m.id] || {};
                const parsed = parseMaMaySuggestion(m.MA_MAY, serial_rule);
                const finalSerial = ov.serial !== undefined ? ov.serial.trim() : parsed.serial;
                const finalNguon = ov.nguon_so_huu !== undefined ? ov.nguon_so_huu.trim() : parsed.nguon_so_huu;
                const finalTenBv = ov.ten_bv !== undefined ? ov.ten_bv.trim() : m.TEN_BV || null;
                const tenTb = (m.TEN_TB || m.MA_MAY || 'Thiết bị Y tế').trim();

                await ensureSysCat('HANG_SAN_XUAT', m.CONGTY_SX, mfgCache);
                await ensureSysCat('NUOC_SAN_XUAT', m.NUOC_SX, countryCache);

                const matchedCat =
                    catByMau06Id.get(m.id) ||
                    (m.MA_MAY ? catByMaMay.get(m.MA_MAY) : undefined) ||
                    (finalSerial ? catBySerial.get(finalSerial.toLowerCase()) : undefined);

                const targetCatCode = matchedCat?.code || nextCatalogCode();
                let sysGroupId: string | null = matchedCat?.system_category_id || null;

                if (sync_system_category) {
                    const sysGroup = await tx.systemCategory.upsert({
                        where: { type_code: { type: 'NHOM_THIET_BI', code: targetCatCode } },
                        update: { name: tenTb },
                        create: {
                            type: 'NHOM_THIET_BI',
                            code: targetCatCode,
                            name: tenTb,
                            description: finalTenBv ? `Tên HIS: ${finalTenBv}` : null,
                            isActive: m.isActive,
                        },
                    });
                    sysGroupId = sysGroup.id;
                }

                const aliases = Array.from(
                    new Set([
                        ...(matchedCat?.aliases || []),
                        tenTb,
                        ...(finalTenBv ? [finalTenBv] : []),
                    ])
                );

                const loaiTbName = m.loai_may_code
                    ? loaiMayNameByCode.get(m.loai_may_code) || m.loai_may_code
                    : null;

                if (matchedCat) {
                    if (update_existing) {
                        await tx.assetInventoryCatalog.update({
                            where: { id: matchedCat.id },
                            data: {
                                standard_name: tenTb,
                                ten_bv: finalTenBv ?? matchedCat.ten_bv,
                                ma_may_bhyt: m.MA_MAY || matchedCat.ma_may_bhyt,
                                serial: finalSerial || matchedCat.serial,
                                nguon_so_huu: finalNguon || matchedCat.nguon_so_huu,
                                ky_hieu: m.KY_HIEU || matchedCat.ky_hieu,
                                hang_sx: m.CONGTY_SX || matchedCat.hang_sx,
                                nuoc_sx: m.NUOC_SX || matchedCat.nuoc_sx,
                                nam_sx: m.NAM_SX ?? matchedCat.nam_sx,
                                so_luu_hanh: m.SO_LUU_HANH || matchedCat.so_luu_hanh,
                                loai_thiet_bi: matchedCat.loai_thiet_bi || loaiTbName,
                                mau06_id: m.id,
                                aliases,
                                system_category_id: sysGroupId,
                                isActive: m.isActive,
                            },
                        });
                        updatedCount++;
                    }
                } else {
                    await tx.assetInventoryCatalog.create({
                        data: {
                            code: targetCatCode,
                            standard_name: tenTb,
                            ten_bv: finalTenBv,
                            ma_may_bhyt: m.MA_MAY || null,
                            serial: finalSerial || null,
                            nguon_so_huu: finalNguon || null,
                            ky_hieu: m.KY_HIEU || null,
                            hang_sx: m.CONGTY_SX || null,
                            nuoc_sx: m.NUOC_SX || null,
                            nam_sx: m.NAM_SX ?? null,
                            so_luu_hanh: m.SO_LUU_HANH || null,
                            loai_thiet_bi: loaiTbName,
                            mau06_id: m.id,
                            asset_domain: 'VTYT',
                            group_name: 'TRANG THIẾT BỊ Y TẾ (MẪU 06)',
                            unit: 'Cái',
                            aliases,
                            system_category_id: sysGroupId,
                            isActive: m.isActive,
                        },
                    });
                    createdCount++;
                }
            }

            return { createdCount, updatedCount };
        });

        return NextResponse.json({
            message: `Đã đồng bộ vào Danh mục Vật tư chuẩn (không qua Kho): thêm mới ${result.createdCount}, cập nhật ${result.updatedCount} mục.`,
            ...result,
        });
    } catch (error: unknown) {
        console.error('Error syncing Mau06 to VTYT catalog:', error);
        const message = error instanceof Error ? error.message : 'Lỗi khi đồng bộ từ Mẫu 06 sang Danh mục Vật tư';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
