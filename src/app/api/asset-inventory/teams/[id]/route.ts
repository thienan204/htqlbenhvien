import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getInventoryUserContext } from '@/lib/asset-inventory/auth-helper';
import { TeamMemberDTO } from '@/lib/asset-inventory/types';

export async function PUT(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await params;
        const body = await req.json();
        const { team_name, decision_number, decision_date, assigned_departments, description, isActive, members } = body;

        const updated = await prisma.$transaction(async (tx) => {
            if (Array.isArray(members)) {
                await tx.assetInventoryTeamMember.deleteMany({ where: { team_id: id } });
            }

            return tx.assetInventoryTeam.update({
                where: { id },
                data: {
                    team_name: team_name !== undefined ? String(team_name).trim() : undefined,
                    decision_number:
                        decision_number !== undefined
                            ? decision_number
                                ? String(decision_number).trim()
                                : null
                            : undefined,
                    decision_date:
                        decision_date !== undefined
                            ? decision_date
                                ? new Date(decision_date)
                                : null
                            : undefined,
                    assigned_departments: Array.isArray(assigned_departments) ? assigned_departments : undefined,
                    description: description !== undefined ? description : undefined,
                    isActive: isActive !== undefined ? Boolean(isActive) : undefined,
                    ...(Array.isArray(members)
                        ? {
                              members: {
                                  create: (members as TeamMemberDTO[]).map((m, idx) => ({
                                      staff_id: m.staff_id || null,
                                      title_prefix: m.title_prefix || 'Ông',
                                      full_name: m.full_name || '',
                                      position: m.position || null,
                                      department_name: m.department_name || null,
                                      role_in_team: m.role_in_team || 'Ủy viên',
                                      member_order: idx,
                                  })),
                              },
                          }
                        : {}),
                },
                include: {
                    members: { orderBy: { member_order: 'asc' } },
                },
            });
        });

        return NextResponse.json(updated);
    } catch (error: unknown) {
        console.error('Error updating team:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2025') {
            return NextResponse.json({ error: 'Không tìm thấy đoàn kiểm kê' }, { status: 404 });
        }
        return NextResponse.json({ error: 'Lỗi khi cập nhật đoàn kiểm kê' }, { status: 500 });
    }
}

export async function DELETE(
    _req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getInventoryUserContext();
        if (!ctx.user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await params;
        await prisma.assetInventoryTeam.delete({ where: { id } });
        return NextResponse.json({ message: 'Đã xóa đoàn kiểm kê' });
    } catch (error: unknown) {
        console.error('Error deleting team:', error);
        const prismaErr = error as { code?: string };
        if (prismaErr?.code === 'P2025') {
            return NextResponse.json({ error: 'Không tìm thấy đoàn kiểm kê' }, { status: 404 });
        }
        return NextResponse.json({ error: 'Lỗi khi xóa đoàn kiểm kê' }, { status: 500 });
    }
}

