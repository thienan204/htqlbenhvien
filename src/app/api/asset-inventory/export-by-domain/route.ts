import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import { exportInventoryByDomainExcelBuffer } from '@/lib/asset-inventory/excel';
import { AssetDomain, TeamMemberDTO } from '@/lib/asset-inventory/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Vui lòng đăng nhập để xuất Excel' }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const year = Number(searchParams.get('year')) || 2026;
        const assetDomain = (searchParams.get('asset_domain') || 'CNTT') as AssetDomain | 'ALL';
        const requestedMaKhoa = searchParams.get('ma_khoa') || 'ALL';
        const batchCode = searchParams.get('batch_code') || 'MAIN';
        const useStandardName = searchParams.get('use_standard_name') === 'true';
        const splitByDept = searchParams.get('split_by_dept') === 'true';

        const whereSession: Prisma.AssetInventorySessionWhereInput = {
            inventory_year: year,
        };
        if (batchCode && batchCode !== 'ALL') {
            whereSession.batch_code = batchCode;
        }
        if (!ctx.isAdmin) {
            whereSession.ma_khoa = ctx.ma_khoa || '__NO_DEPARTMENT__';
        } else if (requestedMaKhoa && requestedMaKhoa !== 'ALL') {
            whereSession.ma_khoa = requestedMaKhoa;
        }

        const sessions = await prisma.assetInventorySession.findMany({
            where: whereSession,
            include: {
                department: { select: { ma_khoa: true, ten_khoa: true } },
                team: { include: { members: { orderBy: { member_order: 'asc' } } } },
                items: {
                    where: assetDomain !== 'ALL' ? { asset_domain: assetDomain } : undefined,
                    orderBy: [{ row_order: 'asc' }, { createdAt: 'asc' }],
                    include: { catalog: { select: { standard_name: true } } },
                },
            },
            orderBy: [{ department: { ten_khoa: 'asc' } }, { ma_khoa: 'asc' }],
        });

        const nonEmptySessions = sessions.filter((s) => s.items.length > 0);
        if (nonEmptySessions.length === 0) {
            return NextResponse.json(
                {
                    error: `Không có dữ liệu kiểm kê năm ${year} thuộc mảng "${assetDomain}" trong phạm vi đã chọn.`,
                },
                { status: 404 }
            );
        }

        const preparedSessions = nonEmptySessions.map((session) => {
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

            return {
                ma_khoa: session.ma_khoa,
                unit_name: session.unit_name,
                department_name:
                    session.department?.ten_khoa || session.department_label || session.ma_khoa,
                inventory_time: session.inventory_time,
                inventory_year: session.inventory_year,
                inventory_date: session.inventory_date || session.updatedAt,
                team_name: session.team_name || session.team?.team_name || 'Đoàn kiểm kê',
                members: finalMembers,
                items: session.items.map((it) => ({
                    ...it,
                    asset_domain: it.asset_domain as AssetDomain,
                })),
                use_standard_name: useStandardName,
            };
        });

        const buffer = await exportInventoryByDomainExcelBuffer({
            inventory_year: year,
            asset_domain: assetDomain,
            batch_code: batchCode,
            use_standard_name: useStandardName,
            split_by_dept: splitByDept,
            sessions: preparedSessions,
        });

        const domainTag = assetDomain === 'ALL' ? 'TatCaMang' : assetDomain;
        const scopeTag =
            !ctx.isAdmin || (requestedMaKhoa && requestedMaKhoa !== 'ALL')
                ? requestedMaKhoa !== 'ALL'
                    ? requestedMaKhoa
                    : ctx.ma_khoa || 'Khoa'
                : 'ToanVien_42Khoa';
        const fileName = `KiemKe_${year}_${domainTag}_${scopeTag}.xlsx`;

        return new NextResponse(new Uint8Array(buffer), {
            status: 200,
            headers: {
                'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
            },
        });
    } catch (error) {
        console.error('Error exporting inventory by domain:', error);
        return NextResponse.json(
            { error: 'Lỗi khi xuất Excel tổng hợp kiểm kê theo mảng thiết bị' },
            { status: 500 }
        );
    }
}

