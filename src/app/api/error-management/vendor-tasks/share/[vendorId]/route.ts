import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/error-management/vendor-tasks/share/[vendorId]
 * API công khai trả về thông tin Đối tác ngoài và danh sách phiếu công việc bệnh viện đã gửi cho đối tác đó.
 */
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ vendorId: string }> }
) {
    try {
        const { vendorId } = await params;
        if (!vendorId) {
            return NextResponse.json({ error: 'Thiếu mã đơn vị đối tác' }, { status: 400 });
        }

        const targetDepartment = request.nextUrl.searchParams.get('targetDepartment');

        // Tra cứu đối tác theo ID (CUID bảo mật) trong Danh mục Đối tác ngoài
        const vendor = await prisma.systemCategory.findFirst({
            where: {
                id: vendorId,
                type: 'DOI_TAC_NGOAI'
            },
            select: {
                id: true,
                code: true,
                name: true,
                description: true,
                bhyt_code: true,
                isActive: true
            }
        });

        if (!vendor) {
            return NextResponse.json({ error: 'Không tìm thấy thông tin đơn vị đối tác' }, { status: 404 });
        }

        // Lấy danh sách công việc gắn với đối tác này (khớp theo vendorId hoặc vendorName)
        const whereCondition: any = {
            OR: [
                { vendorId: vendor.id },
                { vendorName: vendor.name }
            ]
        };

        if (targetDepartment && targetDepartment !== 'ALL') {
            whereCondition.targetDepartment = targetDepartment;
        }

        const rawTickets = await prisma.iTRequest.findMany({
            where: whereCondition,
            orderBy: { createdAt: 'desc' }
        });

        // Gom mã khoa và ID kỹ thuật viên phụ trách để map 1 lần
        const deptCodes = Array.from(new Set(rawTickets.map(t => t.ma_khoa).filter(Boolean)));
        const assigneeIds = Array.from(new Set(rawTickets.map(t => t.assigneeId).filter(Boolean))) as string[];

        const [departments, assignees] = await Promise.all([
            deptCodes.length > 0
                ? prisma.department.findMany({
                    where: { ma_khoa: { in: deptCodes } },
                    select: { ma_khoa: true, ten_khoa: true }
                })
                : Promise.resolve([]),
            assigneeIds.length > 0
                ? prisma.user.findMany({
                    where: { id: { in: assigneeIds } },
                    select: {
                        id: true,
                        name: true,
                        username: true,
                        staff: { select: { so_dien_thoai: true } }
                    }
                })
                : Promise.resolve([])
        ]);

        const deptMap = new Map(departments.map(d => [d.ma_khoa, d.ten_khoa]));
        const assigneeMap = new Map(
            assignees.map(u => [
                u.id,
                {
                    name: u.name || u.username,
                    phone: u.staff?.so_dien_thoai || null
                }
            ])
        );

        const tickets = rawTickets.map(ticket => {
            const dynamic = (ticket.dynamicFields as Record<string, any>) || {};
            const assignee = ticket.assigneeId ? assigneeMap.get(ticket.assigneeId) : null;
            const dynamicFiles = Array.isArray(dynamic['Tệp đính kèm'])
                ? dynamic['Tệp đính kèm']
                : (Array.isArray(dynamic['Hình ảnh đính kèm']) ? dynamic['Hình ảnh đính kèm'] : []);

            return {
                id: ticket.id,
                ten_loi: ticket.ten_loi,
                ma_ba: ticket.ma_ba,
                category: ticket.category,
                status: ticket.status,
                targetDepartment: ticket.targetDepartment,
                ma_khoa: ticket.ma_khoa,
                ten_khoa: deptMap.get(ticket.ma_khoa) || ticket.ma_khoa,
                nguoi_bao: dynamic['Người báo'] || dynamic['nguoi_bao'] || null,
                sdt: dynamic['SĐT'] || dynamic['sdt'] || null,
                assigneeName: assignee?.name || 'Chưa phân công',
                assigneePhone: assignee?.phone || null,
                vendorId: ticket.vendorId,
                vendorName: ticket.vendorName || vendor.name,
                vendorTicketCode: ticket.vendorTicketCode,
                vendorSentAt: ticket.vendorSentAt,
                vendorExpectedReturnAt: ticket.vendorExpectedReturnAt,
                vendorResponse: dynamic.vendorResponse || dynamic['Phản hồi của đối tác'] || null,
                vendorStatus: dynamic.vendorStatus || 'IN_PROCESSING',
                vendorStatusUpdatedAt: dynamic.vendorStatusUpdatedAt || null,
                vendorStatusUpdatedBy: dynamic.vendorStatusUpdatedBy || null,
                it_note: ticket.it_note,
                dynamicFiles,
                it_images: Array.isArray(ticket.it_images) ? ticket.it_images : [],
                createdAt: ticket.createdAt,
                updatedAt: ticket.updatedAt,
                resolvedAt: ticket.resolvedAt
            };
        });

        return NextResponse.json(
            {
                vendor,
                targetDepartment: targetDepartment || 'ALL',
                tickets
            },
            {
                headers: {
                    'Cache-Control': 'no-store, no-cache, must-revalidate',
                    'Pragma': 'no-cache'
                }
            }
        );
    } catch (error: any) {
        console.error('Lỗi lấy danh sách công việc chia sẻ cho đối tác:', error);
        return NextResponse.json({ error: 'Lỗi máy chủ khi tải danh sách công việc' }, { status: 500 });
    }
}

