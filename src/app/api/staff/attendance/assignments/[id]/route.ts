import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUserFromRequest } from '@/actions/auth';
import {
    AssignmentStatus,
    AssignmentType,
    canUserManageAssignmentsForDept,
    doesAssignmentAffectScope,
    getAttendanceUserPermissions,
    isDateStrValid,
    parseApplicableMonths,
    scanDecisionConflicts,
    SessionScope,
    validateAssignmentMembers,
} from '../../assignmentHelper';

export async function PATCH(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await params;
        const perms = getAttendanceUserPermissions(user);
        const db = prisma as any;

        const existing = await db.staffAssignmentDecision.findUnique({
            where: { id },
            include: {
                members: true,
            },
        });

        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy Quyết định!' }, { status: 404 });
        }

        const body = await request.json();
        const action = body.action as string | undefined;

        // 1. Khoa gốc xác nhận đã nắm thông tin điều động (ACK)
        if (action === 'ACK') {
            if (!perms.isLeader) {
                return NextResponse.json({ error: 'Chỉ lãnh đạo khoa/phòng mới có quyền xác nhận!' }, { status: 403 });
            }
            const ackDept = body.homeDeptCode || perms.userMaKhoa;
            if (!perms.isSuperAdmin && !perms.isTCCB && ackDept !== perms.userMaKhoa) {
                return NextResponse.json({ error: 'Bạn chỉ có thể xác nhận cho nhân sự thuộc khoa mình!' }, { status: 403 });
            }

            const result = await db.staffAssignmentMember.updateMany({
                where: {
                    decisionId: id,
                    ...(ackDept && ackDept !== 'ALL' ? { homeDeptCode: ackDept } : {}),
                    homeDeptAckAt: null,
                },
                data: {
                    homeDeptAckAt: new Date(),
                    homeDeptAckBy: user.name || user.username,
                },
            });

            return NextResponse.json({
                success: true,
                updatedCount: result.count,
                message: 'Đã xác nhận nắm thông tin Quyết định điều động!',
            });
        }

        // Quyền sửa / chuyển giao xung đột thuộc ADMIN / TCCB / Lãnh đạo khoa tiếp nhận
        if (!canUserManageAssignmentsForDept(perms, existing.targetDeptCode)) {
            return NextResponse.json({
                error: 'Chỉ TCCB/Admin hoặc Lãnh đạo khoa tiếp nhận mới được chỉnh sửa Quyết định này!',
            }, { status: 403 });
        }

        // 2. Xử lý xung đột dữ liệu đã chấm trước đó tại khoa gốc (Chuyển giao hoặc Xóa dấu cũ chưa khóa sổ)
        if (action === 'RESOLVE_CONFLICTS') {
            if (existing.status !== 'ACTIVE') {
                return NextResponse.json({ error: 'Chỉ xử lý chuyển giao đối với Quyết định đang hiệu lực!' }, { status: 400 });
            }
            const mode = body.mode === 'CLEAR_HOME' ? 'CLEAR_HOME' : 'TRANSFER';
            const type = (existing.assignmentType || 'DAY_ATTENDANCE') as AssignmentType;
            const handleAtt = doesAssignmentAffectScope(type, 'ATTENDANCE');
            const handleDuty = doesAssignmentAffectScope(type, 'DUTY');

            const lockCache = new Map<string, boolean>();
            const isLocked = async (dept: string, monthYear: string, sheetType: string): Promise<boolean> => {
                const key = `${dept}_${monthYear}_${sheetType}`;
                if (lockCache.has(key)) return lockCache.get(key)!;
                const found = await prisma.staffMonthlyLock.findFirst({
                    where: { ma_khoa: dept, monthYear, sheetType, isLocked: true },
                });
                const val = Boolean(found);
                lockCache.set(key, val);
                return val;
            };

            let processedAtt = 0;
            let processedDuty = 0;
            let skippedLocked = 0;

            for (const m of existing.members) {
                const sDate = (m.startDate || existing.startDate || '').trim();
                const eDate = (m.endDate || existing.endDate || '').trim();
                if (!isDateStrValid(sDate) || !isDateStrValid(eDate) || sDate > eDate) continue;
                const mMonths = parseApplicableMonths(m.applicableMonths);

                if (handleAtt) {
                    const attRows = await prisma.staffAttendanceRecord.findMany({
                        where: {
                            staffId: m.staffId,
                            ma_khoa: { not: existing.targetDeptCode },
                            workDate: { gte: sDate, lte: eDate },
                        },
                    });
                    for (const r of attRows) {
                        const mYear = r.workDate.slice(0, 7);
                        if (mMonths && !mMonths.includes(mYear)) continue;
                        if ((await isLocked(r.ma_khoa, mYear, 'CHAM_CONG')) || (await isLocked(existing.targetDeptCode, mYear, 'CHAM_CONG'))) {
                            skippedLocked++;
                            continue;
                        }
                        if (mode === 'TRANSFER') {
                            await (prisma as any).staffAttendanceRecord.update({
                                where: { id: r.id },
                                data: {
                                    ma_khoa: existing.targetDeptCode,
                                    assignmentDecisionId: existing.id,
                                    updatedBy: user.id,
                                },
                            });
                        } else {
                            await prisma.staffAttendanceRecord.delete({ where: { id: r.id } });
                        }
                        processedAtt++;
                    }
                }

                if (handleDuty) {
                    const dutyRows = await prisma.staffDutyRecord.findMany({
                        where: {
                            staffId: m.staffId,
                            ma_khoa: { not: existing.targetDeptCode },
                            dutyDate: { gte: sDate, lte: eDate },
                        },
                        include: { compensations: { select: { id: true } } },
                    });
                    for (const d of dutyRows) {
                        const mYear = d.dutyDate.slice(0, 7);
                        if (mMonths && !mMonths.includes(mYear)) continue;
                        const hasComp = Boolean(d.compensations && d.compensations.length > 0);
                        if (hasComp || (await isLocked(d.ma_khoa, mYear, 'CHAM_TRUC')) || (await isLocked(existing.targetDeptCode, mYear, 'CHAM_TRUC'))) {
                            skippedLocked++;
                            continue;
                        }
                        if (mode === 'TRANSFER') {
                            await (prisma as any).staffDutyRecord.update({
                                where: { id: d.id },
                                data: {
                                    ma_khoa: existing.targetDeptCode,
                                    assignmentDecisionId: existing.id,
                                    updatedBy: user.id,
                                },
                            });
                        } else {
                            await prisma.staffDutyRecord.delete({ where: { id: d.id } });
                        }
                        processedDuty++;
                    }
                }
            }

            const remainingConflicts = await scanDecisionConflicts(id);
            return NextResponse.json({
                success: true,
                processedAtt,
                processedDuty,
                skippedLocked,
                conflictSummary: remainingConflicts,
                message:
                    mode === 'TRANSFER'
                        ? `Đã chuyển giao ${processedAtt} công & ${processedDuty} ca trực sang khoa tiếp nhận${skippedLocked > 0 ? ` (bỏ qua ${skippedLocked} bản ghi đã khóa sổ/có nghỉ bù)` : ''}.`
                        : `Đã dọn ${processedAtt} công & ${processedDuty} ca trực lỡ chấm ở khoa cũ${skippedLocked > 0 ? ` (bỏ qua ${skippedLocked} bản ghi đã khóa sổ/có nghỉ bù)` : ''}.`,
            });
        }

        // 3. Cập nhật thông tin Quyết định & Danh sách nhân sự
        const decisionNumber = body.decisionNumber !== undefined ? String(body.decisionNumber).trim() : existing.decisionNumber;
        const title = body.title !== undefined ? String(body.title).trim() : existing.title;
        const issuedDate = body.issuedDate !== undefined ? (body.issuedDate ? String(body.issuedDate).trim() : null) : existing.issuedDate;
        const assignmentType = (body.assignmentType || existing.assignmentType) as AssignmentType;
        const sessionScope = (body.sessionScope || existing.sessionScope) as SessionScope;
        const targetDeptCode = body.targetDeptCode || existing.targetDeptCode;

        if (!canUserManageAssignmentsForDept(perms, targetDeptCode)) {
            return NextResponse.json({ error: 'Bạn không có quyền chuyển Quyết định sang khoa khác!' }, { status: 403 });
        }

        const startDate = body.startDate !== undefined ? (body.startDate ? String(body.startDate).trim() : null) : existing.startDate;
        const endDate = body.endDate !== undefined ? (body.endDate ? String(body.endDate).trim() : null) : existing.endDate;
        const startTime = body.startTime !== undefined ? (body.startTime ? String(body.startTime).trim() : null) : existing.startTime;
        const endTime = body.endTime !== undefined ? (body.endTime ? String(body.endTime).trim() : null) : existing.endTime;
        const daysOfWeek = body.daysOfWeek !== undefined
            ? (Array.isArray(body.daysOfWeek) ? JSON.stringify(body.daysOfWeek) : body.daysOfWeek || null)
            : existing.daysOfWeek;
        const attachmentUrl = body.attachmentUrl !== undefined ? body.attachmentUrl || null : existing.attachmentUrl;
        const attachmentName = body.attachmentName !== undefined ? body.attachmentName || null : existing.attachmentName;
        const note = body.note !== undefined ? (body.note ? String(body.note).trim() : null) : existing.note;

        const membersInput: Array<{
            staffId: string;
            startDate?: string | null;
            endDate?: string | null;
            applicableMonths?: string[] | null;
            dutyStation?: string | null;
            startTime?: string | null;
            endTime?: string | null;
            sessionScope?: string | null;
            note?: string | null;
        }> = Array.isArray(body.members)
            ? body.members
            : existing.members.map((m: any) => ({
                  staffId: m.staffId,
                  startDate: m.startDate,
                  endDate: m.endDate,
                  applicableMonths: parseApplicableMonths(m.applicableMonths),
                  dutyStation: m.dutyStation,
                  startTime: m.startTime,
                  endTime: m.endTime,
                  sessionScope: m.sessionScope,
                  note: m.note,
              }));

        const hasDecisionDates = isDateStrValid(startDate) && isDateStrValid(endDate);
        const allMembersHaveDates =
            membersInput.length > 0 &&
            membersInput.every(m => isDateStrValid(m.startDate || startDate) && isDateStrValid(m.endDate || endDate));

        let nextStatus: AssignmentStatus = (body.status || existing.status) as AssignmentStatus;
        if (nextStatus === 'ACTIVE' && !hasDecisionDates && !allMembersHaveDates) {
            nextStatus = 'DRAFT';
        }

        const validation = await validateAssignmentMembers({
            membersInput,
            assignmentType,
            status: nextStatus,
            defaultStartDate: startDate,
            defaultEndDate: endDate,
            targetDeptCode,
            excludeDecisionId: id,
        });

        if (!validation.valid) {
            return NextResponse.json({ error: validation.error }, { status: 400 });
        }

        const existingAckMap = new Map<string, { at: any; by: any }>(
            existing.members.map((m: any) => [m.staffId, { at: m.homeDeptAckAt, by: m.homeDeptAckBy }])
        );

        const updated = await db.$transaction(async (tx: any) => {
            await tx.staffAssignmentDecision.update({
                where: { id },
                data: {
                    decisionNumber,
                    title,
                    issuedDate,
                    assignmentType,
                    sessionScope,
                    targetDeptCode,
                    startDate,
                    endDate,
                    startTime,
                    endTime,
                    daysOfWeek,
                    attachmentUrl,
                    attachmentName,
                    status: nextStatus,
                    note,
                    updatedBy: user.id,
                },
            });

            if (Array.isArray(body.members)) {
                await tx.staffAssignmentMember.deleteMany({ where: { decisionId: id } });
                const seen = new Set<string>();
                for (const m of membersInput) {
                    if (!m.staffId || seen.has(m.staffId)) continue;
                    seen.add(m.staffId);
                    const oldAck = existingAckMap.get(m.staffId);
                    const cleanedMonths = parseApplicableMonths(m.applicableMonths);
                    await tx.staffAssignmentMember.create({
                        data: {
                            decisionId: id,
                            staffId: m.staffId,
                            homeDeptCode: validation.staffDeptMap[m.staffId],
                            startDate: m.startDate ? String(m.startDate).trim() : null,
                            endDate: m.endDate ? String(m.endDate).trim() : null,
                            applicableMonths: cleanedMonths ? JSON.stringify(cleanedMonths) : null,
                            dutyStation: m.dutyStation ? String(m.dutyStation).trim() : null,
                            startTime: m.startTime ? String(m.startTime).trim() : null,
                            endTime: m.endTime ? String(m.endTime).trim() : null,
                            sessionScope: m.sessionScope || null,
                            homeDeptAckAt: oldAck?.at || null,
                            homeDeptAckBy: oldAck?.by || null,
                            note: m.note ? String(m.note).trim() : null,
                        },
                    });
                }
            }

            return tx.staffAssignmentDecision.findUnique({
                where: { id },
                include: {
                    targetDept: { select: { ma_khoa: true, ten_khoa: true } },
                    members: {
                        include: {
                            homeDept: { select: { ma_khoa: true, ten_khoa: true } },
                            staff: { select: { id: true, ma_nv: true, ho_ten: true, ma_khoa: true } },
                        },
                    },
                },
            });
        });

        const conflictSummary = nextStatus === 'ACTIVE' ? await scanDecisionConflicts(id) : null;

        return NextResponse.json({
            success: true,
            decision: updated,
            conflictSummary,
            message: 'Đã cập nhật Quyết định thành công!',
        });
    } catch (error: any) {
        console.error('Lỗi cập nhật Quyết định:', error);
        return NextResponse.json({ error: error.message || 'Lỗi máy chủ khi cập nhật Quyết định' }, { status: 500 });
    }
}

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const { id } = await params;
        const perms = getAttendanceUserPermissions(user);
        const db = prisma as any;

        const existing = await db.staffAssignmentDecision.findUnique({
            where: { id },
        });
        if (!existing) {
            return NextResponse.json({ error: 'Không tìm thấy Quyết định!' }, { status: 404 });
        }

        if (!canUserManageAssignmentsForDept(perms, existing.targetDeptCode)) {
            return NextResponse.json({
                error: 'Chỉ TCCB/Admin hoặc Lãnh đạo khoa tiếp nhận mới được xóa/hủy Quyết định này!',
            }, { status: 403 });
        }

        // Kiểm tra xem đã phát sinh dữ liệu chấm công / trực / độc hại / thêm giờ gắn với QĐ chưa
        const [attCount, dutyCount, otCount, hazCount] = await Promise.all([
            prisma.staffAttendanceRecord.count({ where: { assignmentDecisionId: id } as any }),
            prisma.staffDutyRecord.count({ where: { assignmentDecisionId: id } as any }),
            prisma.staffOvertimeRecord.count({ where: { assignmentDecisionId: id } as any }),
            prisma.staffHazardRecord.count({ where: { assignmentDecisionId: id } as any }),
        ]);

        const totalLinked = attCount + dutyCount + otCount + hazCount;
        const { searchParams } = new URL(request.url);
        const mode = searchParams.get('mode') || 'AUTO'; // AUTO | CANCEL | HARD

        if (totalLinked > 0 && mode !== 'HARD') {
            await db.staffAssignmentDecision.update({
                where: { id },
                data: { status: 'CANCELLED', updatedBy: user.id },
            });
            return NextResponse.json({
                success: true,
                action: 'CANCELLED',
                message: `Quyết định đã phát sinh ${totalLinked} bản ghi chấm công/trực nên đã chuyển sang trạng thái ĐÃ HỦY để bảo toàn dữ liệu lịch sử.`,
            });
        }

        await db.staffAssignmentDecision.delete({ where: { id } });
        return NextResponse.json({
            success: true,
            action: 'DELETED',
            message: 'Đã xóa Quyết định thành công!',
        });
    } catch (error: any) {
        console.error('Lỗi xóa Quyết định:', error);
        return NextResponse.json({ error: error.message || 'Lỗi máy chủ khi xóa Quyết định' }, { status: 500 });
    }
}

