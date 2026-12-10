import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import { TeamMemberDTO } from '@/lib/asset-inventory/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const yearParam = searchParams.get('year');

        const where: Prisma.AssetInventoryTeamWhereInput = {};
        if (yearParam) {
            where.inventory_year = Number(yearParam);
        }

        const teams = await prisma.assetInventoryTeam.findMany({
            where,
            include: {
                members: {
                    orderBy: { member_order: 'asc' },
                },
                _count: {
                    select: { sessions: true },
                },
            },
            orderBy: [{ inventory_year: 'desc' }, { team_code: 'asc' }],
        });

        return NextResponse.json(teams);
    } catch (error) {
        console.error('Error fetching teams:', error);
        return NextResponse.json({ error: 'Lỗi khi tải danh sách đoàn kiểm kê' }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = await req.json();
        const {
            inventory_year,
            team_code,
            team_name,
            decision_number,
            decision_date,
            assigned_departments = [],
            description,
            members = [],
        } = body;

        if (!inventory_year || !team_name) {
            return NextResponse.json({ error: 'Thiếu năm kiểm kê hoặc tên đoàn' }, { status: 400 });
        }

        const finalCode =
            (team_code || team_name)
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/đ/g, 'd')
                .replace(/Đ/g, 'D')
                .toUpperCase()
                .replace(/[^A-Z0-9]+/g, '_')
                .replace(/^_|_$/g, '') || `DOAN_${Date.now()}`;

        const created = await prisma.assetInventoryTeam.create({
            data: {
                inventory_year: Number(inventory_year),
                team_code: finalCode,
                team_name: String(team_name).trim(),
                decision_number: decision_number ? String(decision_number).trim() : null,
                decision_date: decision_date ? new Date(decision_date) : null,
                assigned_departments: Array.isArray(assigned_departments) ? assigned_departments : [],
                description: description || null,
                members: {
                    create: (Array.isArray(members) ? (members as TeamMemberDTO[]) : []).map((m, idx) => ({
                        staff_id: m.staff_id || null,
                        title_prefix: m.title_prefix || 'Ông',
                        full_name: m.full_name || '',
                        position: m.position || null,
                        department_name: m.department_name || null,
                        role_in_team: m.role_in_team || 'Ủy viên',
                        member_order: idx,
                    })),
                },
            },
            include: {
                members: { orderBy: { member_order: 'asc' } },
            },
        });

        return NextResponse.json(created, { status: 201 });
    } catch (error: unknown) {
        console.error('Error creating team:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2002') {
            return NextResponse.json({ error: 'Mã đoàn trong năm này đã tồn tại' }, { status: 400 });
        }
        return NextResponse.json({ error: 'Lỗi khi tạo đoàn kiểm kê' }, { status: 500 });
    }
}

