import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getProcurementUserContext } from '@/lib/annual-procurement/auth-helper';
import { getDomainMetadata } from '@/lib/annual-procurement/domain-config';
import type { ProcurementDomain } from '@/lib/annual-procurement/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const domainParam = (searchParams.get('domain') || 'CNTT').toUpperCase() as ProcurementDomain;
        const domainMeta = getDomainMetadata(domainParam);
        const domain = domainMeta.domain;

        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Vui lòng đăng nhập để sử dụng chức năng này' }, { status: 401 });
        }

        const [departments, staffList, unitCategories, catalogs, campaigns, mappings] = await Promise.all([
            prisma.department.findMany({
                orderBy: { ten_khoa: 'asc' },
                select: {
                    ma_khoa: true,
                    ten_khoa: true,
                    ten_khoa_bv: true,
                    type: true,
                },
            }),
            prisma.staff.findMany({
                where: { ngay_nghi_viec: null },
                orderBy: { ho_ten: 'asc' },
                select: {
                    id: true,
                    ho_ten: true,
                    ma_khoa: true,
                    chuc_vu_ref: { select: { name: true } },
                    department: { select: { ten_khoa: true } },
                },
            }),
            prisma.systemCategory.findMany({
                where: { type: 'DON_VI_TINH', isActive: true },
                orderBy: { name: 'asc' },
                select: { id: true, code: true, name: true },
            }),
            // CHỈ ĐỌC gợi ý danh mục thiết bị từ AssetInventoryCatalog, không ghi ngược lại
            prisma.assetInventoryCatalog.findMany({
                where: { isActive: true, asset_domain: domain },
                orderBy: { standard_name: 'asc' },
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
            prisma.annualProcurementCampaign.findMany({
                where: { asset_domain: domain },
                orderBy: [{ year: 'desc' }, { createdAt: 'desc' }],
                include: {
                    _count: { select: { requests: true } },
                },
            }),
            prisma.annualProcurementNameMapping.findMany({
                where: { asset_domain: domain },
                orderBy: { standardName: 'asc' },
            }),
        ]);

        return NextResponse.json({
            domain,
            domainMeta: {
                domain: domainMeta.domain,
                label: domainMeta.label,
                shortLabel: domainMeta.shortLabel,
                color: domainMeta.color,
                leadDeptCode: domainMeta.leadDeptCode,
                leadDeptName: domainMeta.leadDeptName,
                defaultHospitalName: domainMeta.defaultHospitalName,
                defaultLocationName: domainMeta.defaultLocationName,
                purposeSuggestions: domainMeta.purposeSuggestions,
                reasonSuggestions: domainMeta.reasonSuggestions,
                unitSuggestions: Array.from(
                    new Set([...domainMeta.unitSuggestions, ...unitCategories.map((u) => u.name)])
                ),
            },
            userContext: {
                authenticated: ctx.authenticated,
                userId: ctx.userId,
                username: ctx.username,
                name: ctx.name,
                role: ctx.role,
                ma_khoa: ctx.ma_khoa,
                ten_khoa: ctx.ten_khoa,
                isGlobalAdmin: ctx.isGlobalAdmin,
                adminDomains: ctx.adminDomains,
            },
            departments,
            staff: staffList.map((s) => ({
                id: s.id,
                ho_ten: s.ho_ten,
                ma_khoa: s.ma_khoa,
                chuc_vu: s.chuc_vu_ref?.name || '',
                ten_khoa: s.department?.ten_khoa || '',
            })),
            catalogs,
            campaigns,
            mappings,
        });
    } catch (error) {
        console.error('Error loading annual procurement context:', error);
        return NextResponse.json({ error: 'Lỗi tải dữ liệu khởi tạo dự trù' }, { status: 500 });
    }
}

