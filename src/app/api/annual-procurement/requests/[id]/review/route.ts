import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getProcurementUserContext, isDomainAdmin } from '@/lib/annual-procurement/auth-helper';
import { getDomainMetadata } from '@/lib/annual-procurement/domain-config';

export const dynamic = 'force-dynamic';

interface ReviewBody {
    action: 'RECEIVE' | 'RETURN' | 'SAVE_REVIEW' | 'APPROVE';
    returnReason?: string;
    items?: Array<{
        id: string;
        approvedQty: number | null;
        reviewNote?: string | null;
    }>;
}

export async function POST(
    req: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await context.params;
        const existing = await prisma.annualProcurementRequest.findUnique({
            where: { id },
            include: { items: { orderBy: { rowOrder: 'asc' } } },
        });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy phiếu dự trù' }, { status: 404 });
        }

        const domain = getDomainMetadata(existing.asset_domain).domain;
        if (!isDomainAdmin(ctx, domain)) {
            return NextResponse.json({ error: 'Không có quyền tiếp nhận / thẩm định phiếu này' }, { status: 403 });
        }

        const body = (await req.json()) as ReviewBody;
        const actor = ctx.username || ctx.name;
        const now = new Date();

        if (body.action === 'RETURN') {
            const reason = (body.returnReason || '').trim();
            if (!reason) {
                return NextResponse.json({ error: 'Vui lòng nhập lý do trả lại để Khoa biết cần sửa gì' }, { status: 400 });
            }

            const updated = await prisma.annualProcurementRequest.update({
                where: { id },
                data: {
                    status: 'RETURNED',
                    returnReason: reason,
                    updatedBy: actor,
                },
                include: { items: { orderBy: { rowOrder: 'asc' } } },
            });
            return NextResponse.json(updated);
        }

        if (body.action === 'RECEIVE') {
            const updated = await prisma.annualProcurementRequest.update({
                where: { id },
                data: {
                    status: 'RECEIVED',
                    receivedAt: now,
                    receivedBy: actor,
                    returnReason: null,
                    updatedBy: actor,
                },
                include: { items: { orderBy: { rowOrder: 'asc' } } },
            });
            return NextResponse.json(updated);
        }

        // SAVE_REVIEW hoặc APPROVE
        const reviewMap = new Map((body.items || []).map((i) => [i.id, i]));

        const updated = await prisma.$transaction(async (tx) => {
            for (const item of existing.items) {
                const patch = reviewMap.get(item.id);
                let nextApprovedQty = item.approvedQty;
                let nextReviewNote = item.reviewNote;

                if (patch) {
                    nextApprovedQty =
                        patch.approvedQty !== null && patch.approvedQty !== undefined
                            ? Math.max(0, Math.round(Number(patch.approvedQty)))
                            : null;
                    nextReviewNote = patch.reviewNote?.trim() || null;
                }

                if (body.action === 'APPROVE' && (nextApprovedQty === null || nextApprovedQty === undefined)) {
                    nextApprovedQty = item.requestedQty;
                }

                await tx.annualProcurementItem.update({
                    where: { id: item.id },
                    data: {
                        approvedQty: nextApprovedQty,
                        reviewNote: nextReviewNote,
                    },
                });
            }

            return tx.annualProcurementRequest.update({
                where: { id },
                data: {
                    status: body.action === 'APPROVE' ? 'APPROVED' : existing.status === 'SUBMITTED' ? 'RECEIVED' : existing.status,
                    receivedAt: existing.receivedAt || now,
                    receivedBy: existing.receivedBy || actor,
                    returnReason: null,
                    updatedBy: actor,
                },
                include: { items: { orderBy: { rowOrder: 'asc' } } },
            });
        });

        return NextResponse.json(updated);
    } catch (error) {
        console.error('POST review procurement request error:', error);
        return NextResponse.json({ error: 'Lỗi thẩm định phiếu dự trù' }, { status: 500 });
    }
}

