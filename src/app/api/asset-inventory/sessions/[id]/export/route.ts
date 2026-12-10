import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { exportInventoryExcelBuffer } from '@/lib/asset-inventory/excel';
import { AssetDomain, TeamMemberDTO } from '@/lib/asset-inventory/types';

export const dynamic = 'force-dynamic';

export async function GET(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const { searchParams } = new URL(req.url);
        const useStandardName = searchParams.get('use_standard_name') === 'true';
        const assetDomainParam = searchParams.get('asset_domain');

        const session = await prisma.assetInventorySession.findUnique({
            where: { id },
            include: {
                department: true,
                team: { include: { members: { orderBy: { member_order: 'asc' } } } },
                items: {
                    orderBy: [{ row_order: 'asc' }, { createdAt: 'asc' }],
                    include: { catalog: { select: { standard_name: true } } },
                },
            },
        });

        if (!session) {
            return NextResponse.json({ error: 'Không tìm thấy biên bản để xuất Excel' }, { status: 404 });
        }

        const membersFromSession = Array.isArray(session.members)
            ? (session.members as unknown as TeamMemberDTO[])
            : [];
        const fallbackMembers = session.team?.members || [];
        const finalMembers: TeamMemberDTO[] =
            membersFromSession.length > 0
                ? membersFromSession
                : fallbackMembers.map((m) => ({
                      title_prefix: m.title_prefix,
                      full_name: m.full_name,
                      position: m.position,
                      department_name: m.department_name,
                      role_in_team: m.role_in_team,
                  }));

        const buffer = await exportInventoryExcelBuffer({
            unit_name: session.unit_name,
            department_name: session.department?.ten_khoa || session.department_label || session.ma_khoa,
            inventory_time: session.inventory_time,
            inventory_year: session.inventory_year,
            inventory_date: session.inventory_date || session.updatedAt,
            team_name: session.team_name || session.team?.team_name || 'Đoàn kiểm kê',
            members: finalMembers,
            items: session.items
                .filter(
                    (it) =>
                        !assetDomainParam ||
                        assetDomainParam === 'ALL' ||
                        it.asset_domain === assetDomainParam
                )
                .map((it) => ({
                    ...it,
                    asset_domain: it.asset_domain as AssetDomain,
                })),
            use_standard_name: useStandardName,
        });

        const safeDept = (session.department?.ten_khoa || session.ma_khoa).replace(/[^\w\sÀ-ỹ-]/gi, '').trim();
        const fileName = `Bien_ban_kiem_ke_${session.inventory_year}_${safeDept}.xlsx`;

        return new NextResponse(new Uint8Array(buffer), {
            status: 200,
            headers: {
                'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
            },
        });
    } catch (error) {
        console.error('Error exporting inventory excel:', error);
        return NextResponse.json({ error: 'Lỗi xuất file Excel biên bản kiểm kê' }, { status: 500 });
    }
}

