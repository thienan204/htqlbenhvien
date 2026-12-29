import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUserFromRequest } from '@/actions/auth';
import {
    AssignmentStatus,
    AssignmentType,
    canUserManageAssignmentsForDept,
    getAttendanceUserPermissions,
    isDateStrValid,
    parseApplicableMonths,
    scanDecisionConflicts,
    SessionScope,
    validateAssignmentMembers,
} from '../assignmentHelper';

export async function GET(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const perms = getAttendanceUserPermissions(user);
        const { searchParams } = new URL(request.url);
        const mode = searchParams.get('mode');

        // 1. Lấy danh sách cán bộ toàn viện phục vụ chọn nhân sự lập Quyết định
        if (mode === 'staff-options') {
            if (!perms.isLeader) {
                return NextResponse.json({ error: 'Chỉ lãnh đạo khoa/phòng mới có quyền tra cứu danh sách lập Quyết định' }, { status: 403 });
            }

            const staffList = await prisma.staff.findMany({
                include: {
                    department: { select: { ma_khoa: true, ten_khoa: true } },
                    chuc_vu_ref: { select: { name: true } },
                    chuc_danh_ref: { select: { name: true } },
                    trinh_do_ref: { select: { name: true } },
                    trang_thai_ref: { select: { code: true, name: true } },
                },
                orderBy: [{ ma_khoa: 'asc' }, { ho_ten: 'asc' }],
            });

            const activeOptions = staffList
                .filter(st => {
                    const code = (st.trang_thai_ref?.code || '').toUpperCase();
                    const name = (st.trang_thai_ref?.name || '').toLowerCase();
                    return !(
                        ['DA_NGHI_VIEC', 'NGHI_HUU', 'THUYEN_CHUYEN'].includes(code) ||
                        name.includes('nghỉ việc') ||
                        name.includes('nghỉ hưu') ||
                        name.includes('thuyên chuyển')
                    );
                })
                .map(st => ({
                    id: st.id,
                    ma_nv: st.ma_nv,
                    ho_ten: st.ho_ten,
                    ma_khoa: st.ma_khoa,
                    ten_khoa: st.department?.ten_khoa || st.ma_khoa,
                    chuc_vu: st.chuc_vu_ref?.name || '',
                    chuc_danh: st.chuc_danh_ref?.name || '',
                    trinh_do: st.trinh_do_ref?.name || '',
                }));

            const departments = await prisma.department.findMany({
                select: { ma_khoa: true, ten_khoa: true },
                orderBy: { ten_khoa: 'asc' },
            });

            return NextResponse.json({ staffOptions: activeOptions, departments });
        }

        // 2. Lấy danh sách Quyết định tăng cường / biệt phái
        const requestedDept = searchParams.get('ma_khoa') || perms.userMaKhoa || '';
        const direction = (searchParams.get('direction') || 'ALL').toUpperCase(); // ALL | INBOUND | OUTBOUND
        const statusFilter = (searchParams.get('status') || 'ALL').toUpperCase(); // ALL | ACTIVE | DRAFT | CANCELLED
        const monthYear = searchParams.get('monthYear'); // Optional YYYY-MM

        const scopedDept =
            !perms.isSuperAdmin && !perms.isTCCB && !perms.isDirector
                ? perms.userMaKhoa || requestedDept
                : requestedDept;

        const db = prisma as any;
        const whereClause: any = {};

        if (statusFilter !== 'ALL') {
            whereClause.status = statusFilter;
        }

        if (scopedDept && scopedDept !== 'ALL') {
            if (direction === 'INBOUND') {
                whereClause.targetDeptCode = scopedDept;
            } else if (direction === 'OUTBOUND') {
                whereClause.members = {
                    some: { homeDeptCode: scopedDept },
                };
            } else {
                whereClause.OR = [
                    { targetDeptCode: scopedDept },
                    { members: { some: { homeDeptCode: scopedDept } } },
                ];
            }
        }

        const rawDecisions = await db.staffAssignmentDecision.findMany({
            where: whereClause,
            include: {
                targetDept: { select: { ma_khoa: true, ten_khoa: true } },
                members: {
                    include: {
                        homeDept: { select: { ma_khoa: true, ten_khoa: true } },
                        staff: {
                            select: {
                                id: true,
                                ma_nv: true,
                                ho_ten: true,
                                ma_khoa: true,
                                chuc_vu_ref: { select: { name: true } },
                                chuc_danh_ref: { select: { name: true } },
                                trinh_do_ref: { select: { name: true } },
                            },
                        },
                    },
                    orderBy: [{ homeDeptCode: 'asc' }, { staff: { ho_ten: 'asc' } }],
                },
            },
            orderBy: [{ createdAt: 'desc' }],
        });

        // Lọc theo tháng nếu truyền monthYear (giữ các bản nháp chưa có ngày nếu statusFilter là ALL/DRAFT)
        let decisions = rawDecisions;
        if (monthYear && /^\d{4}-\d{2}$/.test(monthYear)) {
            const [yStr, mStr] = monthYear.split('-');
            const daysInMonth = new Date(Number(yStr), Number(mStr), 0).getDate();
            const mStart = `${yStr}-${mStr}-01`;
            const mEnd = `${yStr}-${mStr}-${String(daysInMonth).padStart(2, '0')}`;

            decisions = rawDecisions.filter((dec: any) => {
                if (dec.status === 'DRAFT' || !dec.startDate || !dec.endDate) return true;
                if (dec.startDate <= mEnd && dec.endDate >= mStart) return true;
                return dec.members?.some((m: any) => {
                    const ms = m.startDate || dec.startDate;
                    const me = m.endDate || dec.endDate;
                    return ms && me && ms <= mEnd && me >= mStart;
                });
            });
        }

        // Nếu không phải lãnh đạo: chỉ thấy QĐ có chính mình
        if (!perms.isLeader && user.staffId) {
            decisions = decisions
                .filter((d: any) => d.members?.some((m: any) => m.staffId === user.staffId))
                .map((d: any) => ({
                    ...d,
                    members: d.members.filter((m: any) => m.staffId === user.staffId),
                }));
        }

        // Quét nhanh số xung đột cho các QĐ ACTIVE liên quan khoa tiếp nhận đang xem
        const conflictSummaryById: Record<string, any> = {};
        if (perms.isLeader) {
            for (const dec of decisions) {
                if (dec.status === 'ACTIVE' && (perms.isSuperAdmin || perms.isTCCB || dec.targetDeptCode === perms.userMaKhoa)) {
                    conflictSummaryById[dec.id] = await scanDecisionConflicts(dec.id);
                }
            }
        }

        return NextResponse.json({
            decisions,
            conflictSummaryById,
        });
    } catch (error: any) {
        console.error('Lỗi lấy danh sách Quyết định tăng cường:', error);
        return NextResponse.json({ error: error.message || 'Lỗi máy chủ khi tải danh sách Quyết định' }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const perms = getAttendanceUserPermissions(user);
        const body = await request.json();

        const {
            decisionNumber,
            title,
            issuedDate = null,
            assignmentType = 'DAY_ATTENDANCE',
            sessionScope,
            targetDeptCode,
            startDate = null,
            endDate = null,
            startTime = null,
            endTime = null,
            daysOfWeek = null,
            attachmentUrl = null,
            attachmentName = null,
            status: requestedStatus,
            note = null,
            members = [],
        } = body;

        if (!decisionNumber || !String(decisionNumber).trim()) {
            return NextResponse.json({ error: 'Vui lòng nhập Số Quyết định!' }, { status: 400 });
        }
        if (!title || !String(title).trim()) {
            return NextResponse.json({ error: 'Vui lòng nhập Tên / Trích yếu Quyết định!' }, { status: 400 });
        }
        if (!targetDeptCode) {
            return NextResponse.json({ error: 'Vui lòng chọn Khoa/Phòng tiếp nhận!' }, { status: 400 });
        }

        if (!canUserManageAssignmentsForDept(perms, targetDeptCode)) {
            return NextResponse.json({
                error: 'Bạn chỉ có quyền lập Quyết định tăng cường cho khoa mình phụ trách (hoặc tài khoản TCCB/Admin)!',
            }, { status: 403 });
        }

        const normalizedType = (['DAY_ATTENDANCE', 'DUTY_ONLY', 'FULL_SECONDMENT'].includes(assignmentType)
            ? assignmentType
            : 'DAY_ATTENDANCE') as AssignmentType;

        const defaultScope: SessionScope =
            sessionScope && ['FULL_DAY', 'MORNING', 'AFTERNOON', 'DUTY'].includes(sessionScope)
                ? sessionScope
                : normalizedType === 'DUTY_ONLY'
                ? 'DUTY'
                : 'FULL_DAY';

        const cleanStart = startDate ? String(startDate).trim() : null;
        const cleanEnd = endDate ? String(endDate).trim() : null;

        // Nếu chưa nhập đủ Từ ngày - Đến ngày -> Tự động lưu trạng thái DRAFT (chưa hiện sang bảng khoa nhận)
        const hasDecisionDates = isDateStrValid(cleanStart) && isDateStrValid(cleanEnd);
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
        }> = Array.isArray(members) ? members : [];

        const allMembersHaveDates =
            membersInput.length > 0 &&
            membersInput.every(m => isDateStrValid(m.startDate || cleanStart) && isDateStrValid(m.endDate || cleanEnd));

        let finalStatus: AssignmentStatus = (requestedStatus === 'DRAFT' || requestedStatus === 'CANCELLED')
            ? requestedStatus
            : 'ACTIVE';

        if (finalStatus === 'ACTIVE' && !hasDecisionDates && !allMembersHaveDates) {
            finalStatus = 'DRAFT';
        }

        const validation = await validateAssignmentMembers({
            membersInput,
            assignmentType: normalizedType,
            status: finalStatus,
            defaultStartDate: cleanStart,
            defaultEndDate: cleanEnd,
            targetDeptCode,
        });

        if (!validation.valid) {
            return NextResponse.json({ error: validation.error }, { status: 400 });
        }

        const db = prisma as any;
        const created = await db.$transaction(async (tx: any) => {
            const dec = await tx.staffAssignmentDecision.create({
                data: {
                    decisionNumber: String(decisionNumber).trim(),
                    title: String(title).trim(),
                    issuedDate: issuedDate ? String(issuedDate).trim() : null,
                    assignmentType: normalizedType,
                    sessionScope: defaultScope,
                    targetDeptCode,
                    startDate: cleanStart,
                    endDate: cleanEnd,
                    startTime: startTime ? String(startTime).trim() : null,
                    endTime: endTime ? String(endTime).trim() : null,
                    daysOfWeek: Array.isArray(daysOfWeek) ? JSON.stringify(daysOfWeek) : daysOfWeek || null,
                    attachmentUrl: attachmentUrl || null,
                    attachmentName: attachmentName || null,
                    status: finalStatus,
                    note: note ? String(note).trim() : null,
                    createdBy: user.id,
                    createdByName: user.name || user.username,
                    createdByDept: perms.userMaKhoa,
                    updatedBy: user.id,
                },
            });

            if (membersInput.length > 0) {
                const seen = new Set<string>();
                for (const m of membersInput) {
                    if (!m.staffId || seen.has(m.staffId)) continue;
                    seen.add(m.staffId);
                    const cleanedMonths = parseApplicableMonths(m.applicableMonths);
                    await tx.staffAssignmentMember.create({
                        data: {
                            decisionId: dec.id,
                            staffId: m.staffId,
                            homeDeptCode: validation.staffDeptMap[m.staffId],
                            startDate: m.startDate ? String(m.startDate).trim() : null,
                            endDate: m.endDate ? String(m.endDate).trim() : null,
                            applicableMonths: cleanedMonths ? JSON.stringify(cleanedMonths) : null,
                            dutyStation: m.dutyStation ? String(m.dutyStation).trim() : null,
                            startTime: m.startTime ? String(m.startTime).trim() : null,
                            endTime: m.endTime ? String(m.endTime).trim() : null,
                            sessionScope: m.sessionScope || null,
                            note: m.note ? String(m.note).trim() : null,
                        },
                    });
                }
            }

            return tx.staffAssignmentDecision.findUnique({
                where: { id: dec.id },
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

        const conflictSummary = finalStatus === 'ACTIVE' ? await scanDecisionConflicts(created.id) : null;

        return NextResponse.json({
            success: true,
            decision: created,
            conflictSummary,
            message:
                finalStatus === 'DRAFT'
                    ? 'Đã lưu Quyết định ở trạng thái Nháp (chưa nhập đủ thời gian nên nhân sự chưa hiển thị sang khoa tiếp nhận).'
                    : 'Đã ban hành Quyết định tăng cường thành công!',
        });
    } catch (error: any) {
        console.error('Lỗi tạo Quyết định tăng cường:', error);
        return NextResponse.json({ error: error.message || 'Lỗi máy chủ khi tạo Quyết định' }, { status: 500 });
    }
}

