import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getProcurementUserContext, isDomainAdmin } from '@/lib/annual-procurement/auth-helper';
import { getDomainMetadata } from '@/lib/annual-procurement/domain-config';
import { normalizeItemNameKey } from '@/lib/annual-procurement/normalize';
import type { NameGroupDTO } from '@/lib/annual-procurement/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const campaignId = searchParams.get('campaignId');
        const domainParam = searchParams.get('domain');
        if (!campaignId) {
            return NextResponse.json({ error: 'Thiếu campaignId' }, { status: 400 });
        }

        const campaign = await prisma.annualProcurementCampaign.findUnique({ where: { id: campaignId } });
        if (!campaign) {
            return NextResponse.json({ error: 'Không tìm thấy đợt dự trù' }, { status: 404 });
        }

        const domain = getDomainMetadata(domainParam || campaign.asset_domain).domain;
        if (!isDomainAdmin(ctx, domain)) {
            return NextResponse.json({ error: 'Không có quyền đồng nhất tên dự trù' }, { status: 403 });
        }

        const [items, mappings] = await Promise.all([
            prisma.annualProcurementItem.findMany({
                where: { request: { campaignId } },
                include: {
                    request: {
                        select: {
                            ma_khoa: true,
                            ten_khoa: true,
                            status: true,
                        },
                    },
                },
            }),
            prisma.annualProcurementNameMapping.findMany({
                where: { asset_domain: domain },
                orderBy: { standardName: 'asc' },
            }),
        ]);

        const mappingByNorm = new Map(mappings.map((m) => [m.rawNameNorm, m]));

        const groupMap = new Map<
            string,
            {
                rawName: string;
                rawNameNorm: string;
                standardName: string | null;
                catalogId: string | null;
                units: Set<string>;
                rowCount: number;
                departments: Set<string>;
                totalRequestedQty: number;
                totalApprovedQty: number;
                hasMappedRule: boolean;
            }
        >();

        for (const it of items) {
            const rawName = (it.itemName || '').trim();
            const rawNameNorm = normalizeItemNameKey(rawName);
            const rule = mappingByNorm.get(rawNameNorm);
            const effectiveStandardName = it.standardName || rule?.standardName || null;
            const effectiveCatalogId = it.catalogId || rule?.catalogId || null;
            const key = `${rawNameNorm}__${effectiveStandardName || 'UNMAPPED'}`;

            const cur = groupMap.get(key) || {
                rawName,
                rawNameNorm,
                standardName: effectiveStandardName,
                catalogId: effectiveCatalogId,
                units: new Set<string>(),
                rowCount: 0,
                departments: new Set<string>(),
                totalRequestedQty: 0,
                totalApprovedQty: 0,
                hasMappedRule: !!rule,
            };

            cur.rowCount += 1;
            if (it.unit) cur.units.add(it.unit);
            cur.departments.add(it.request.ten_khoa || it.request.ma_khoa);
            cur.totalRequestedQty += it.requestedQty || 0;
            cur.totalApprovedQty += it.approvedQty ?? it.requestedQty ?? 0;
            groupMap.set(key, cur);
        }

        const groups: NameGroupDTO[] = Array.from(groupMap.entries())
            .map(([key, g]) => ({
                key,
                rawName: g.rawName,
                rawNameNorm: g.rawNameNorm,
                standardName: g.standardName,
                catalogId: g.catalogId,
                unitSuggestions: Array.from(g.units),
                rowCount: g.rowCount,
                departmentCount: g.departments.size,
                departments: Array.from(g.departments),
                totalRequestedQty: g.totalRequestedQty,
                totalApprovedQty: g.totalApprovedQty,
                hasMappedRule: g.hasMappedRule,
            }))
            .sort((a, b) => {
                if (!!a.standardName !== !!b.standardName) return a.standardName ? 1 : -1;
                return b.departmentCount - a.departmentCount || a.rawName.localeCompare(b.rawName);
            });

        return NextResponse.json({ groups, mappings });
    } catch (error) {
        console.error('GET merge-names error:', error);
        return NextResponse.json({ error: 'Lỗi tải danh sách gộp tên' }, { status: 500 });
    }
}

interface MergeNamesBody {
    campaignId: string;
    rawNames: string[];
    standardName: string;
    standardUnit?: string | null;
    catalogId?: string | null;
    applyScope?: 'CAMPAIGN' | 'DOMAIN_ALL';
}

export async function POST(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = (await req.json()) as MergeNamesBody;
        if (!body.campaignId || !Array.isArray(body.rawNames) || body.rawNames.length === 0) {
            return NextResponse.json({ error: 'Vui lòng chọn ít nhất 1 tên hàng cần gộp' }, { status: 400 });
        }

        const standardName = (body.standardName || '').trim();
        if (!standardName) {
            return NextResponse.json({ error: 'Tên chuẩn thống nhất không được để trống' }, { status: 400 });
        }

        const campaign = await prisma.annualProcurementCampaign.findUnique({ where: { id: body.campaignId } });
        if (!campaign) {
            return NextResponse.json({ error: 'Không tìm thấy đợt dự trù' }, { status: 404 });
        }

        const domain = getDomainMetadata(campaign.asset_domain).domain;
        if (!isDomainAdmin(ctx, domain)) {
            return NextResponse.json({ error: 'Không có quyền thực hiện gộp tên' }, { status: 403 });
        }

        const actor = ctx.username || ctx.name;
        const normTargets = Array.from(
            new Set(
                body.rawNames
                    .map((n) => ({ raw: n.trim(), norm: normalizeItemNameKey(n) }))
                    .filter((x) => x.norm.length > 0)
            )
        );

        let updatedItemsCount = 0;

        await prisma.$transaction(async (tx) => {
            // 1. Lưu quy tắc vào bảng riêng AnnualProcurementNameMapping (KHÔNG chạm AssetInventoryCatalog)
            for (const entry of normTargets) {
                await tx.annualProcurementNameMapping.upsert({
                    where: {
                        asset_domain_rawNameNorm: {
                            asset_domain: domain,
                            rawNameNorm: entry.norm,
                        },
                    },
                    update: {
                        rawName: entry.raw,
                        standardName,
                        standardUnit: body.standardUnit?.trim() || null,
                        catalogId: body.catalogId || null,
                        updatedBy: actor,
                    },
                    create: {
                        asset_domain: domain,
                        rawName: entry.raw,
                        rawNameNorm: entry.norm,
                        standardName,
                        standardUnit: body.standardUnit?.trim() || null,
                        catalogId: body.catalogId || null,
                        createdBy: actor,
                        updatedBy: actor,
                    },
                });
            }

            // 2. Cập nhật các dòng item khớp tên gốc trong đợt (hoặc toàn domain)
            const normSet = new Set(normTargets.map((t) => t.norm));
            const itemsToCheck = await tx.annualProcurementItem.findMany({
                where:
                    body.applyScope === 'DOMAIN_ALL'
                        ? { request: { asset_domain: domain } }
                        : { request: { campaignId: body.campaignId } },
                select: { id: true, itemName: true },
            });

            const matchingIds = itemsToCheck
                .filter((it) => normSet.has(normalizeItemNameKey(it.itemName)))
                .map((it) => it.id);

            if (matchingIds.length > 0) {
                const res = await tx.annualProcurementItem.updateMany({
                    where: { id: { in: matchingIds } },
                    data: {
                        standardName,
                        catalogId: body.catalogId || null,
                    },
                });
                updatedItemsCount = res.count;
            }
        });

        return NextResponse.json({
            success: true,
            updatedItemsCount,
            standardName,
        });
    } catch (error) {
        console.error('POST merge-names error:', error);
        return NextResponse.json({ error: 'Lỗi gộp tên dự trù' }, { status: 500 });
    }
}

export async function DELETE(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const campaignId = searchParams.get('campaignId');
        const rawName = searchParams.get('rawName');
        const mappingId = searchParams.get('mappingId');

        if (!campaignId && !mappingId) {
            return NextResponse.json({ error: 'Thiếu tham số hủy gộp' }, { status: 400 });
        }

        let domain = getDomainMetadata(searchParams.get('domain')).domain;
        if (campaignId) {
            const campaign = await prisma.annualProcurementCampaign.findUnique({ where: { id: campaignId } });
            if (campaign) domain = getDomainMetadata(campaign.asset_domain).domain;
        }

        if (!isDomainAdmin(ctx, domain)) {
            return NextResponse.json({ error: 'Không có quyền tách/hủy gộp tên' }, { status: 403 });
        }

        await prisma.$transaction(async (tx) => {
            let targetNorm: string | null = rawName ? normalizeItemNameKey(rawName) : null;
            if (mappingId) {
                const m = await tx.annualProcurementNameMapping.findUnique({ where: { id: mappingId } });
                if (m) {
                    targetNorm = m.rawNameNorm;
                    await tx.annualProcurementNameMapping.delete({ where: { id: mappingId } });
                }
            } else if (targetNorm) {
                await tx.annualProcurementNameMapping.deleteMany({
                    where: { asset_domain: domain, rawNameNorm: targetNorm },
                });
            }

            if (campaignId && targetNorm) {
                const items = await tx.annualProcurementItem.findMany({
                    where: { request: { campaignId } },
                    select: { id: true, itemName: true },
                });
                const ids = items
                    .filter((it) => normalizeItemNameKey(it.itemName) === targetNorm)
                    .map((it) => it.id);
                if (ids.length > 0) {
                    await tx.annualProcurementItem.updateMany({
                        where: { id: { in: ids } },
                        data: { standardName: null, catalogId: null },
                    });
                }
            }
        });

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('DELETE merge-names error:', error);
        return NextResponse.json({ error: 'Lỗi hủy quy tắc gộp tên' }, { status: 500 });
    }
}

