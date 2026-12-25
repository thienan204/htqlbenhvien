import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
    canAccessDepartmentRequest,
    getProcurementUserContext,
    isDomainAdmin,
} from '@/lib/annual-procurement/auth-helper';
import { getDomainMetadata } from '@/lib/annual-procurement/domain-config';
import { findBestCatalogSuggestion, normalizeItemNameKey } from '@/lib/annual-procurement/normalize';
import type {
    DepartmentProgressDTO,
    ProcurementDomain,
    ProcurementItemDTO,
    ProcurementRequestStatus,
    ProcurementSourceType,
} from '@/lib/annual-procurement/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const campaignId = searchParams.get('campaignId');
        const maKhoaParam = searchParams.get('ma_khoa');
        const mode = searchParams.get('mode'); // 'progress' | 'detail'

        if (!campaignId) {
            return NextResponse.json({ error: 'Thiếu campaignId' }, { status: 400 });
        }

        const campaign = await prisma.annualProcurementCampaign.findUnique({ where: { id: campaignId } });
        if (!campaign) {
            return NextResponse.json({ error: 'Không tìm thấy đợt dự trù' }, { status: 404 });
        }

        const domain = getDomainMetadata(campaign.asset_domain).domain;

        // Lấy chi tiết 1 phiếu theo khoa
        if (maKhoaParam) {
            if (!canAccessDepartmentRequest(ctx, domain, maKhoaParam)) {
                return NextResponse.json({ error: 'Không có quyền xem phiếu của khoa này' }, { status: 403 });
            }

            const request = await prisma.annualProcurementRequest.findUnique({
                where: { campaignId_ma_khoa: { campaignId, ma_khoa: maKhoaParam } },
                include: { items: { orderBy: { rowOrder: 'asc' } } },
            });

            return NextResponse.json({ request });
        }

        // Lấy tiến độ toàn viện (chỉ Admin / Phòng phụ trách domain)
        if (mode === 'progress') {
            if (!isDomainAdmin(ctx, domain)) {
                return NextResponse.json({ error: 'Không có quyền xem tiến độ toàn viện' }, { status: 403 });
            }

            const [departments, requests] = await Promise.all([
                prisma.department.findMany({
                    orderBy: { ten_khoa: 'asc' },
                    select: { ma_khoa: true, ten_khoa: true, type: true },
                }),
                prisma.annualProcurementRequest.findMany({
                    where: { campaignId },
                    include: { items: { orderBy: { rowOrder: 'asc' } } },
                    orderBy: { updatedAt: 'desc' },
                }),
            ]);

            const reqByKhoa = new Map(requests.map((r) => [r.ma_khoa, r]));

            const progress: DepartmentProgressDTO[] = departments.map((dept) => {
                const reqItem = reqByKhoa.get(dept.ma_khoa);
                if (!reqItem) {
                    return {
                        ma_khoa: dept.ma_khoa,
                        ten_khoa: dept.ten_khoa,
                        type: dept.type,
                        requestId: null,
                        status: 'NOT_STARTED',
                        sourceType: null,
                        itemCount: 0,
                        totalRequestedQty: 0,
                        totalApprovedQty: 0,
                        preparerName: '',
                        deptHeadName: '',
                        signedScanUrl: null,
                        submittedAt: null,
                        receivedAt: null,
                        returnReason: null,
                        updatedAt: null,
                    };
                }

                const totalRequestedQty = reqItem.items.reduce((acc, it) => acc + (it.requestedQty || 0), 0);
                const totalApprovedQty = reqItem.items.reduce(
                    (acc, it) => acc + (it.approvedQty ?? it.requestedQty ?? 0),
                    0
                );

                return {
                    ma_khoa: dept.ma_khoa,
                    ten_khoa: dept.ten_khoa,
                    type: dept.type,
                    requestId: reqItem.id,
                    status: reqItem.status as ProcurementRequestStatus,
                    sourceType: reqItem.sourceType as ProcurementSourceType,
                    itemCount: reqItem.items.length,
                    totalRequestedQty,
                    totalApprovedQty,
                    preparerName: reqItem.preparerName,
                    deptHeadName: reqItem.deptHeadName,
                    signedScanUrl: reqItem.signedScanUrl,
                    submittedAt: reqItem.submittedAt ? reqItem.submittedAt.toISOString() : null,
                    receivedAt: reqItem.receivedAt ? reqItem.receivedAt.toISOString() : null,
                    returnReason: reqItem.returnReason,
                    updatedAt: reqItem.updatedAt.toISOString(),
                };
            });

            return NextResponse.json({ progress, requests });
        }

        // Mặc định: trả về phiếu của khoa đang đăng nhập (hoặc tất cả nếu admin)
        if (isDomainAdmin(ctx, domain)) {
            const requests = await prisma.annualProcurementRequest.findMany({
                where: { campaignId },
                include: { items: { orderBy: { rowOrder: 'asc' } } },
                orderBy: { ten_khoa: 'asc' },
            });
            return NextResponse.json({ requests });
        }

        if (!ctx.ma_khoa) {
            return NextResponse.json({ requests: [] });
        }

        const own = await prisma.annualProcurementRequest.findUnique({
            where: { campaignId_ma_khoa: { campaignId, ma_khoa: ctx.ma_khoa } },
            include: { items: { orderBy: { rowOrder: 'asc' } } },
        });
        return NextResponse.json({ requests: own ? [own] : [] });
    } catch (error) {
        console.error('GET procurement requests error:', error);
        return NextResponse.json({ error: 'Lỗi tải phiếu dự trù' }, { status: 500 });
    }
}

interface SaveRequestBody {
    campaignId: string;
    ma_khoa: string;
    ten_khoa?: string;
    hospitalName?: string;
    reportTitle?: string;
    locationName?: string;
    reportDate?: string;
    preparerStaffId?: string | null;
    preparerName?: string;
    deptHeadStaffId?: string | null;
    deptHeadName?: string;
    signedScanUrl?: string | null;
    signedScanName?: string | null;
    sourceType?: ProcurementSourceType;
    note?: string | null;
    action?: 'SAVE_DRAFT' | 'SUBMIT' | 'ADMIN_RECEIVE';
    items: ProcurementItemDTO[];
}

export async function POST(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = (await req.json()) as SaveRequestBody;
        if (!body.campaignId || !body.ma_khoa) {
            return NextResponse.json({ error: 'Thiếu campaignId hoặc mã khoa' }, { status: 400 });
        }

        const campaign = await prisma.annualProcurementCampaign.findUnique({
            where: { id: body.campaignId },
        });
        if (!campaign) {
            return NextResponse.json({ error: 'Không tìm thấy đợt dự trù' }, { status: 404 });
        }

        const domain = getDomainMetadata(campaign.asset_domain).domain as ProcurementDomain;
        const domainMeta = getDomainMetadata(domain);
        const admin = isDomainAdmin(ctx, domain);

        if (!canAccessDepartmentRequest(ctx, domain, body.ma_khoa)) {
            return NextResponse.json({ error: 'Không có quyền thao tác phiếu của khoa này' }, { status: 403 });
        }

        if (campaign.status === 'CLOSED' && !admin) {
            return NextResponse.json({ error: 'Đợt dự trù này đã đóng, không thể lưu hoặc gửi phiếu' }, { status: 403 });
        }

        const existing = await prisma.annualProcurementRequest.findUnique({
            where: { campaignId_ma_khoa: { campaignId: body.campaignId, ma_khoa: body.ma_khoa } },
        });

        // Khoa không được sửa khi phiếu đã gửi hoặc đã được Phòng phụ trách tiếp nhận/duyệt
        if (
            existing &&
            !admin &&
            (existing.status === 'SUBMITTED' || existing.status === 'RECEIVED' || existing.status === 'APPROVED')
        ) {
            return NextResponse.json(
                { error: 'Phiếu đã gửi hoặc đã được Phòng phụ trách tiếp nhận (đã khóa), không thể chỉnh sửa' },
                { status: 403 }
            );
        }

        const cleanItems = (body.items || []).filter((it) => (it.itemName || '').trim().length > 0);
        if (body.action === 'SUBMIT' || body.action === 'ADMIN_RECEIVE') {
            if (cleanItems.length === 0) {
                return NextResponse.json({ error: 'Phiếu dự trù phải có ít nhất 1 mặt hàng' }, { status: 400 });
            }
        }

        const dept = await prisma.department.findUnique({
            where: { ma_khoa: body.ma_khoa },
            select: { ten_khoa: true },
        });
        const resolvedTenKhoa = (body.ten_khoa || dept?.ten_khoa || body.ma_khoa).trim();

        // Tải bảng ánh xạ tên & danh mục để tự động chuẩn hóa ngay lúc lưu
        const [mappings, catalogs] = await Promise.all([
            prisma.annualProcurementNameMapping.findMany({ where: { asset_domain: domain } }),
            prisma.assetInventoryCatalog.findMany({
                where: { asset_domain: domain, isActive: true },
                select: {
                    id: true,
                    code: true,
                    standard_name: true,
                    unit: true,
                    asset_domain: true,
                    group_name: true,
                    aliases: true,
                },
            }),
        ]);
        const mappingMap = new Map(mappings.map((m) => [m.rawNameNorm, m]));
        const catalogSuggestions = catalogs.map((c) => ({
            ...c,
            asset_domain: domain,
        }));

        const preparedItems = cleanItems.map((it, idx) => {
            const rawName = it.itemName.trim();
            const normKey = normalizeItemNameKey(rawName);
            const mapped = mappingMap.get(normKey);
            let catalogId = it.catalogId || mapped?.catalogId || null;
            let standardName = it.standardName?.trim() || mapped?.standardName || null;

            if (!standardName) {
                const matchedCat = findBestCatalogSuggestion(rawName, catalogSuggestions);
                if (matchedCat && normalizeItemNameKey(matchedCat.standard_name) === normKey) {
                    catalogId = matchedCat.id;
                    standardName = matchedCat.standard_name;
                }
            }

            return {
                rowOrder: idx,
                catalogId,
                itemName: rawName,
                standardName,
                unit: (it.unit || mapped?.standardUnit || 'Cái').trim(),
                requestedQty: Math.max(1, Math.round(Number(it.requestedQty) || 1)),
                approvedQty: it.approvedQty !== undefined && it.approvedQty !== null ? Math.max(0, Math.round(Number(it.approvedQty))) : null,
                purpose: it.purpose?.trim() || null,
                reason: it.reason?.trim() || null,
                note: it.note?.trim() || null,
                reviewNote: it.reviewNote?.trim() || null,
            };
        });

        let nextStatus: ProcurementRequestStatus = (existing?.status as ProcurementRequestStatus) || 'DRAFT';
        const now = new Date();
        let submittedAt = existing?.submittedAt || null;
        let submittedBy = existing?.submittedBy || null;
        let receivedAt = existing?.receivedAt || null;
        let receivedBy = existing?.receivedBy || null;
        let returnReason = existing?.returnReason || null;

        if (body.action === 'SUBMIT') {
            nextStatus = 'SUBMITTED';
            submittedAt = now;
            submittedBy = ctx.username || ctx.name;
            returnReason = null;
        } else if (body.action === 'ADMIN_RECEIVE' && admin) {
            nextStatus = 'RECEIVED';
            if (!submittedAt) {
                submittedAt = now;
                submittedBy = ctx.username || ctx.name;
            }
            receivedAt = now;
            receivedBy = ctx.username || ctx.name;
            returnReason = null;
        } else if (!existing || existing.status === 'RETURNED') {
            nextStatus = 'DRAFT';
        }

        const actor = ctx.username || ctx.name;
        const reportTitle =
            (body.reportTitle || '').trim() ||
            campaign.reportTitle ||
            domainMeta.buildDefaultReportTitle(campaign.year);

        const saved = await prisma.$transaction(async (tx) => {
            if (existing) {
                await tx.annualProcurementItem.deleteMany({ where: { requestId: existing.id } });
                return tx.annualProcurementRequest.update({
                    where: { id: existing.id },
                    data: {
                        ten_khoa: resolvedTenKhoa,
                        hospitalName: (body.hospitalName || campaign.hospitalName || domainMeta.defaultHospitalName).trim(),
                        reportTitle,
                        locationName: (body.locationName || domainMeta.defaultLocationName).trim(),
                        reportDate: body.reportDate ? new Date(body.reportDate) : existing.reportDate,
                        preparerStaffId: body.preparerStaffId !== undefined ? body.preparerStaffId : existing.preparerStaffId,
                        preparerName: body.preparerName !== undefined ? body.preparerName.trim() : existing.preparerName,
                        deptHeadStaffId: body.deptHeadStaffId !== undefined ? body.deptHeadStaffId : existing.deptHeadStaffId,
                        deptHeadName: body.deptHeadName !== undefined ? body.deptHeadName.trim() : existing.deptHeadName,
                        signedScanUrl: body.signedScanUrl !== undefined ? body.signedScanUrl : existing.signedScanUrl,
                        signedScanName: body.signedScanName !== undefined ? body.signedScanName : existing.signedScanName,
                        sourceType: body.sourceType || existing.sourceType,
                        note: body.note !== undefined ? body.note : existing.note,
                        status: nextStatus,
                        submittedAt,
                        submittedBy,
                        receivedAt,
                        receivedBy,
                        returnReason,
                        updatedBy: actor,
                        items: { create: preparedItems },
                    },
                    include: { items: { orderBy: { rowOrder: 'asc' } } },
                });
            }

            return tx.annualProcurementRequest.create({
                data: {
                    campaignId: body.campaignId,
                    asset_domain: domain,
                    ma_khoa: body.ma_khoa,
                    ten_khoa: resolvedTenKhoa,
                    hospitalName: (body.hospitalName || campaign.hospitalName || domainMeta.defaultHospitalName).trim(),
                    reportTitle,
                    locationName: (body.locationName || domainMeta.defaultLocationName).trim(),
                    reportDate: body.reportDate ? new Date(body.reportDate) : now,
                    preparerStaffId: body.preparerStaffId || null,
                    preparerName: (body.preparerName || '').trim(),
                    deptHeadStaffId: body.deptHeadStaffId || null,
                    deptHeadName: (body.deptHeadName || '').trim(),
                    signedScanUrl: body.signedScanUrl || null,
                    signedScanName: body.signedScanName || null,
                    sourceType: body.sourceType || 'WEB_FORM',
                    note: body.note || null,
                    status: nextStatus,
                    submittedAt,
                    submittedBy,
                    receivedAt,
                    receivedBy,
                    createdBy: actor,
                    updatedBy: actor,
                    items: { create: preparedItems },
                },
                include: { items: { orderBy: { rowOrder: 'asc' } } },
            });
        });

        return NextResponse.json(saved);
    } catch (error) {
        console.error('POST procurement request error:', error);
        return NextResponse.json({ error: 'Lỗi lưu phiếu dự trù' }, { status: 500 });
    }
}

