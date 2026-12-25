import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getProcurementUserContext, isDomainAdmin } from '@/lib/annual-procurement/auth-helper';
import { getDomainMetadata } from '@/lib/annual-procurement/domain-config';
import type { CampaignStatus, CampaignType, ProcurementDomain } from '@/lib/annual-procurement/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const domain = getDomainMetadata(searchParams.get('domain')).domain;

        const campaigns = await prisma.annualProcurementCampaign.findMany({
            where: { asset_domain: domain },
            orderBy: [{ year: 'desc' }, { createdAt: 'desc' }],
            include: { _count: { select: { requests: true } } },
        });

        return NextResponse.json(campaigns);
    } catch (error) {
        console.error('GET campaigns error:', error);
        return NextResponse.json({ error: 'Lỗi tải danh sách đợt dự trù' }, { status: 500 });
    }
}

interface CreateCampaignBody {
    asset_domain?: ProcurementDomain;
    year: number;
    code?: string;
    title: string;
    campaignType?: CampaignType;
    hospitalName?: string;
    reportTitle?: string | null;
    deadline?: string | null;
    description?: string | null;
}

export async function POST(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = (await req.json()) as CreateCampaignBody;
        const domainMeta = getDomainMetadata(body.asset_domain);
        const domain = domainMeta.domain;

        if (!isDomainAdmin(ctx, domain)) {
            return NextResponse.json(
                { error: `Chỉ ${domainMeta.leadDeptName} hoặc Quản trị viên mới có quyền mở đợt dự trù` },
                { status: 403 }
            );
        }

        const year = Number(body.year) || new Date().getFullYear() + 1;
        const title = (body.title || '').trim();
        if (!title) {
            return NextResponse.json({ error: 'Tên đợt dự trù không được để trống' }, { status: 400 });
        }

        const campaignType: CampaignType = body.campaignType === 'SUPPLEMENT' ? 'SUPPLEMENT' : 'MAIN';
        const autoCode =
            (body.code || '').trim().toUpperCase() ||
            `${campaignType}_${year}_${Date.now().toString().slice(-4)}`;

        const created = await prisma.annualProcurementCampaign.create({
            data: {
                asset_domain: domain,
                year,
                code: autoCode,
                title,
                campaignType,
                hospitalName: (body.hospitalName || domainMeta.defaultHospitalName).trim(),
                reportTitle: (body.reportTitle || '').trim() || domainMeta.buildDefaultReportTitle(year),
                deadline: body.deadline ? new Date(body.deadline) : null,
                description: body.description?.trim() || null,
                status: 'OPEN',
                createdBy: ctx.username || ctx.name,
            },
            include: { _count: { select: { requests: true } } },
        });

        return NextResponse.json(created, { status: 201 });
    } catch (error) {
        console.error('POST campaigns error:', error);
        return NextResponse.json({ error: 'Lỗi tạo đợt dự trù (kiểm tra trùng mã đợt trong năm)' }, { status: 500 });
    }
}

interface UpdateCampaignBody {
    id: string;
    title?: string;
    reportTitle?: string | null;
    deadline?: string | null;
    description?: string | null;
    status?: CampaignStatus;
}

export async function PATCH(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = (await req.json()) as UpdateCampaignBody;
        if (!body.id) {
            return NextResponse.json({ error: 'Thiếu ID đợt dự trù' }, { status: 400 });
        }

        const existing = await prisma.annualProcurementCampaign.findUnique({ where: { id: body.id } });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy đợt dự trù' }, { status: 404 });
        }

        const domain = getDomainMetadata(existing.asset_domain).domain;
        if (!isDomainAdmin(ctx, domain)) {
            return NextResponse.json({ error: 'Không có quyền cập nhật đợt dự trù này' }, { status: 403 });
        }

        const updated = await prisma.annualProcurementCampaign.update({
            where: { id: body.id },
            data: {
                title: body.title !== undefined ? body.title.trim() : existing.title,
                reportTitle: body.reportTitle !== undefined ? body.reportTitle?.trim() || null : existing.reportTitle,
                deadline: body.deadline !== undefined ? (body.deadline ? new Date(body.deadline) : null) : existing.deadline,
                description: body.description !== undefined ? body.description?.trim() || null : existing.description,
                status: body.status === 'CLOSED' || body.status === 'OPEN' ? body.status : existing.status,
                updatedBy: ctx.username || ctx.name,
            },
            include: { _count: { select: { requests: true } } },
        });

        return NextResponse.json(updated);
    } catch (error) {
        console.error('PATCH campaigns error:', error);
        return NextResponse.json({ error: 'Lỗi cập nhật đợt dự trù' }, { status: 500 });
    }
}

