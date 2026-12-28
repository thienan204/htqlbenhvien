import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUser } from '@/actions/auth';
import { emitEvent } from '@/lib/notificationService';
import { sendPushNotification } from '@/lib/firebase-admin';
import {
    getActiveDutyDate,
    getCurrentHospitalShift,
    getVietnamTimeParts,
    isDutyCode,
} from '@/lib/shiftUtils';
import {
    buildDepartmentShiftConfig,
    detectStaffLeadershipRole,
    loadDepartmentShiftContext,
} from '@/lib/dutySync';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const FULL_DAY_LEAVE_CODES = ['P', 'O', 'CO', 'NB', 'K', 'RO', 'TS', 'H', 'KL'];
const HALF_DAY_LEAVE_CODES = ['NB/2', 'P/2'];
const WORKING_FULL_DAY_CODES = ['X', '+'];

export interface BulkAssigneeCandidate {
    id: string;
    name: string;
    username: string;
    roleLabel: string;
    isLeader: boolean;
    isTeamLeader: boolean;
    isSystemAccount: boolean;
    attendanceCode: string | null;
    attendanceLabel: string;
    isWorkingToday: boolean;
    defaultChecked: boolean;
    activeTicketCount: number;
    totalActiveTicketCount: number;
}

export interface PortalXmlErrorInput {
    ma_lk?: string | null;
    ma_bn?: string | null;
    ho_ten?: string | null;
    ma_the?: string | null;
    ma_khoa?: string | null;
    ten_khoa?: string | null;
    ngay_vao?: string | null;
    ngay_ra?: string | null;
    ma_dv?: string | null;
    ten_dv?: string | null;
    chi_tiet_loi?: string | null;
    sourceType?: string | null;
}

export interface BulkAssignItemInput {
    xmlErrorId?: string;
    portalError?: PortalXmlErrorInput;
    assigneeId: string;
    yeu_cau_khoa?: string;
}

function safeParseDate(value: unknown): Date | null {
    if (!value) return null;
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) return null;
        if (trimmed.length === 12 && /^\d{12}$/.test(trimmed)) {
            const y = trimmed.substring(0, 4);
            const m = trimmed.substring(4, 6);
            const d = trimmed.substring(6, 8);
            const h = trimmed.substring(8, 10);
            const min = trimmed.substring(10, 12);
            const parsed = new Date(`${y}-${m}-${d}T${h}:${min}:00`);
            return isNaN(parsed.getTime()) ? null : parsed;
        }
        // Hỗ trợ DD/MM/YYYY hoặc DD/MM/YYYY HH:mm từ file Excel cổng BHYT
        const vnMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?$/);
        if (vnMatch) {
            const day = vnMatch[1].padStart(2, '0');
            const month = vnMatch[2].padStart(2, '0');
            const year = vnMatch[3];
            const hour = (vnMatch[4] || '00').padStart(2, '0');
            const min = (vnMatch[5] || '00').padStart(2, '0');
            const parsed = new Date(`${year}-${month}-${day}T${hour}:${min}:00`);
            return isNaN(parsed.getTime()) ? null : parsed;
        }
    }
    const parsed = new Date(String(value));
    return isNaN(parsed.getTime()) ? null : parsed;
}

async function sendTelegramSummary(chatId: string, botToken: string, message: string) {
    if (!chatId || !botToken) return;
    try {
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: chatId,
                text: message,
                parse_mode: 'HTML',
            }),
        });
    } catch (err) {
        console.error('Lỗi gửi Telegram tổng hợp khi chia việc hàng loạt:', err);
    }
}

export async function GET(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const ticketIdsParam = req.nextUrl.searchParams.get('ticketIds');
        if (ticketIdsParam) {
            if (!['ADMIN', 'CNTT'].includes(user.role)) {
                return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            }
            const ticketIds = ticketIdsParam
                .split(',')
                .map((id) => id.trim())
                .filter(Boolean)
                .slice(0, 200);

            if (ticketIds.length === 0) {
                return NextResponse.json({ detailsByTicketId: {} });
            }

            const xmlRecords = await prisma.xmlErrorRecord.findMany({
                where: { itRequestId: { in: ticketIds } },
                select: {
                    id: true,
                    itRequestId: true,
                    ma_lk: true,
                    ma_bn: true,
                    ho_ten: true,
                    ma_the: true,
                    ma_khoa: true,
                    ten_khoa: true,
                    ngay_vao: true,
                    ngay_ra: true,
                    ngay_yl: true,
                    ngay_th_yl: true,
                    ngay_kq: true,
                    ma_dv: true,
                    ten_dv: true,
                    ten_bac_si: true,
                    ten_nguoi_th: true,
                    ma_may: true,
                    chi_tiet_loi: true,
                    khoang_thoi_gian_trung: true,
                    sourceType: true,
                },
            });

            const detailsByTicketId: Record<string, (typeof xmlRecords)[number]> = {};
            for (const rec of xmlRecords) {
                if (rec.itRequestId) {
                    detailsByTicketId[rec.itRequestId] = rec;
                }
            }
            return NextResponse.json({ detailsByTicketId });
        }

        const targetDepartment = req.nextUrl.searchParams.get('targetDepartment') || 'CNTT';
        if (user.role !== 'ADMIN' && !user.isITLeader) {
            return NextResponse.json({ error: 'Chỉ Admin hoặc Lãnh đạo phòng CNTT mới có quyền sử dụng chức năng này' }, { status: 403 });
        }

        const { itConfig, hospitalConfig } = await loadDepartmentShiftContext(targetDepartment);
        const shiftConfig = buildDepartmentShiftConfig(itConfig, hospitalConfig);
        const shiftInfo = getCurrentHospitalShift(shiftConfig);
        const shiftStart = shiftInfo.startTime;
        const shiftStartTimeStr = getVietnamTimeParts(shiftStart).currentTimeStr;
        const todayStr = getVietnamTimeParts().dateStr;
        const activeDutyDate = getActiveDutyDate(new Date(), shiftConfig.morningStart || '07:00');

        const staffUsers = await prisma.user.findMany({
            where: {
                role: targetDepartment,
                isActive: true,
            },
            orderBy: [{ dutyOrder: 'asc' }, { name: 'asc' }],
            select: {
                id: true,
                name: true,
                username: true,
                staffId: true,
                staff: {
                    select: {
                        ho_ten: true,
                        chuc_vu_ref: {
                            select: {
                                level: true,
                                code: true,
                                name: true,
                            },
                        },
                    },
                },
            },
        });

        const staffIds = staffUsers.map((u) => u.staffId).filter((id): id is string => Boolean(id));
        const userIds = staffUsers.map((u) => u.id);

        const nonVendorFilter = {
            AND: [
                { OR: [{ vendorId: null }, { vendorId: '' }] },
                { OR: [{ vendorName: null }, { vendorName: '' }] },
            ],
        };

        const [attendanceRecords, dutyRecords, shiftActiveTicketCounts, totalActiveTicketCounts] = await Promise.all([
            staffIds.length > 0
                ? prisma.staffAttendanceRecord.findMany({
                      where: { staffId: { in: staffIds }, workDate: todayStr },
                      select: { staffId: true, code: true },
                  })
                : Promise.resolve([]),
            staffIds.length > 0
                ? prisma.staffDutyRecord.findMany({
                      where: { staffId: { in: staffIds }, dutyDate: activeDutyDate },
                      select: { staffId: true, dutyCode: true },
                  })
                : Promise.resolve([]),
            userIds.length > 0
                ? prisma.iTRequest.groupBy({
                      by: ['assigneeId'],
                      where: {
                          targetDepartment,
                          assigneeId: { in: userIds },
                          createdAt: { gte: shiftStart },
                          status: { in: ['PENDING', 'IN_PROGRESS', 'PAUSED'] },
                          ...nonVendorFilter,
                      },
                      _count: { _all: true },
                  })
                : Promise.resolve([]),
            userIds.length > 0
                ? prisma.iTRequest.groupBy({
                      by: ['assigneeId'],
                      where: {
                          targetDepartment,
                          assigneeId: { in: userIds },
                          status: { in: ['PENDING', 'IN_PROGRESS', 'PAUSED'] },
                          ...nonVendorFilter,
                      },
                      _count: { _all: true },
                  })
                : Promise.resolve([]),
        ]);

        const attMap = new Map(attendanceRecords.map((r) => [r.staffId, r]));
        const dutyMap = new Map(dutyRecords.map((r) => [r.staffId, r]));
        const countMap = new Map(
            shiftActiveTicketCounts.map((c) => [c.assigneeId || '', c._count._all])
        );
        const totalCountMap = new Map(
            totalActiveTicketCounts.map((c) => [c.assigneeId || '', c._count._all])
        );

        const isWeekendOrHoliday = shiftInfo.shiftType === 'ON_CALL_WEEKEND';

        const candidates: BulkAssigneeCandidate[] = staffUsers.map((u) => {
            const displayName = u.staff?.ho_ten || u.name || u.username;
            const { isLeader, isTeamLeader } = detectStaffLeadershipRole(u.staff?.chuc_vu_ref);
            const isSystemAccount = !u.staffId;
            const att = u.staffId ? attMap.get(u.staffId) : undefined;
            const duty = u.staffId ? dutyMap.get(u.staffId) : undefined;
            const cleanCode = (att?.code || '').trim().toUpperCase();

            const isFullDayLeave = FULL_DAY_LEAVE_CODES.includes(cleanCode);
            const isHalfDayLeave = HALF_DAY_LEAVE_CODES.includes(cleanCode);
            const isWorkingFullDay = WORKING_FULL_DAY_CODES.includes(cleanCode);
            const hasDuty = !isFullDayLeave && Boolean(duty || isDutyCode(cleanCode));

            let isWorkingToday = false;
            let attendanceLabel = '';
            let defaultChecked = false;

            if (isSystemAccount) {
                isWorkingToday = false;
                attendanceLabel = 'Tài khoản hệ thống';
                defaultChecked = false;
            } else if (isFullDayLeave) {
                isWorkingToday = false;
                attendanceLabel = `Nghỉ (${cleanCode})`;
                defaultChecked = false;
            } else if (hasDuty) {
                isWorkingToday = true;
                attendanceLabel = duty?.dutyCode ? `Đi trực (${duty.dutyCode})` : `Đi trực (${cleanCode || 'T'})`;
                defaultChecked = !isLeader;
            } else if (isWorkingFullDay) {
                isWorkingToday = true;
                attendanceLabel = `Đi làm (${cleanCode})`;
                defaultChecked = !isLeader;
            } else if (isHalfDayLeave) {
                isWorkingToday = true;
                attendanceLabel = `Làm nửa ngày (${cleanCode})`;
                defaultChecked = !isLeader;
            } else if (!cleanCode) {
                if (!isWeekendOrHoliday) {
                    isWorkingToday = true;
                    attendanceLabel = 'Chưa chấm công (Mặc định đi làm)';
                    defaultChecked = !isLeader;
                } else {
                    isWorkingToday = false;
                    attendanceLabel = 'Ngày nghỉ / Không có lịch trực';
                    defaultChecked = false;
                }
            } else {
                isWorkingToday = true;
                attendanceLabel = `Đi làm (${cleanCode})`;
                defaultChecked = !isLeader;
            }

            const roleLabel = isLeader
                ? u.staff?.chuc_vu_ref?.name || 'Lãnh đạo'
                : isTeamLeader
                  ? 'Tổ trưởng'
                  : 'Kỹ thuật viên';

            return {
                id: u.id,
                name: displayName,
                username: u.username,
                roleLabel,
                isLeader,
                isTeamLeader,
                isSystemAccount,
                attendanceCode: cleanCode || duty?.dutyCode || null,
                attendanceLabel,
                isWorkingToday,
                defaultChecked,
                activeTicketCount: countMap.get(u.id) || 0,
                totalActiveTicketCount: totalCountMap.get(u.id) || 0,
            };
        });

        candidates.sort((a, b) => {
            if (a.defaultChecked !== b.defaultChecked) return a.defaultChecked ? -1 : 1;
            if (a.isSystemAccount !== b.isSystemAccount) return a.isSystemAccount ? 1 : -1;
            if (a.isLeader !== b.isLeader) return a.isLeader ? 1 : -1;
            return a.activeTicketCount - b.activeTicketCount;
        });

        return NextResponse.json({
            todayStr,
            shiftName: shiftInfo.shiftName,
            shiftStartTimeStr,
            isOfficeHours: shiftInfo.isOfficeHours,
            isWeekendOrHoliday,
            candidates,
        });
    } catch (error: any) {
        console.error('Lỗi lấy danh sách nhân viên chia việc hàng loạt:', error);
        return NextResponse.json(
            { error: error?.message || 'Internal Server Error' },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const body = await req.json();
        const targetDepartment: string = body.targetDepartment || 'CNTT';
        const assignments: BulkAssignItemInput[] = Array.isArray(body.assignments)
            ? body.assignments
            : [];

        if (user.role !== 'ADMIN' && !user.isITLeader) {
            return NextResponse.json(
                { error: 'Chỉ Admin hoặc Lãnh đạo phòng CNTT mới có quyền chia việc hàng loạt' },
                { status: 403 }
            );
        }

        if (assignments.length === 0) {
            return NextResponse.json(
                { error: 'Danh sách công việc phân công đang trống' },
                { status: 400 }
            );
        }

        if (assignments.length > 500) {
            return NextResponse.json(
                { error: 'Mỗi lần chia tối đa 500 hồ sơ để đảm bảo ổn định' },
                { status: 400 }
            );
        }

        const assigneeIds = Array.from(
            new Set(assignments.map((a) => a.assigneeId).filter(Boolean))
        );
        if (assigneeIds.length === 0) {
            return NextResponse.json(
                { error: 'Vui lòng chọn ít nhất 1 nhân viên để chia việc' },
                { status: 400 }
            );
        }

        const validAssignees = await prisma.user.findMany({
            where: {
                id: { in: assigneeIds },
                isActive: true,
            },
            select: {
                id: true,
                name: true,
                username: true,
                telegram_id: true,
            },
        });
        const assigneeMap = new Map(validAssignees.map((u) => [u.id, u]));

        const existingXmlIds = Array.from(
            new Set(assignments.map((a) => a.xmlErrorId).filter((id): id is string => Boolean(id)))
        );
        const existingXmlRecords =
            existingXmlIds.length > 0
                ? await prisma.xmlErrorRecord.findMany({
                      where: { id: { in: existingXmlIds } },
                  })
                : [];
        const existingXmlMap = new Map(existingXmlRecords.map((r) => [r.id, r]));

        const senderName = (user as { name?: string }).name || user.username;

        const txResult = await prisma.$transaction(
            async (tx) => {
                let createdCount = 0;
                let skippedCount = 0;
                let importedXmlCount = 0;
                const firstCreatedTicketIds: string[] = [];
                const assigneeCounts = new Map<string, number>();

                for (const item of assignments) {
                    const assignee = assigneeMap.get(item.assigneeId);
                    if (!assignee) {
                        skippedCount += 1;
                        continue;
                    }

                    let xmlRec = item.xmlErrorId ? existingXmlMap.get(item.xmlErrorId) : undefined;

                    if (!xmlRec && item.portalError) {
                        const pe = item.portalError;
                        const cleanMaLk = pe.ma_lk ? String(pe.ma_lk).trim() : null;
                        const cleanChiTiet = pe.chi_tiet_loi ? String(pe.chi_tiet_loi).trim() : null;

                        if (!cleanChiTiet && !cleanMaLk && !pe.ho_ten) {
                            skippedCount += 1;
                            continue;
                        }

                        // Nếu đã có XmlErrorRecord trùng ma_lk + chi_tiet_loi thì tái sử dụng nếu chưa gửi
                        if (cleanMaLk) {
                            const matched = await tx.xmlErrorRecord.findFirst({
                                where: {
                                    ma_lk: cleanMaLk,
                                    chi_tiet_loi: cleanChiTiet,
                                },
                            });
                            if (matched) {
                                xmlRec = matched;
                            }
                        }

                        if (!xmlRec) {
                            xmlRec = await tx.xmlErrorRecord.create({
                                data: {
                                    ma_lk: cleanMaLk,
                                    ma_bn: pe.ma_bn ? String(pe.ma_bn).trim() : null,
                                    ho_ten: pe.ho_ten ? String(pe.ho_ten).trim() : null,
                                    ma_the: pe.ma_the ? String(pe.ma_the).trim() : null,
                                    ma_khoa: pe.ma_khoa ? String(pe.ma_khoa).trim() : null,
                                    ten_khoa: pe.ten_khoa ? String(pe.ten_khoa).trim() : null,
                                    ngay_vao: safeParseDate(pe.ngay_vao),
                                    ngay_ra: safeParseDate(pe.ngay_ra),
                                    ma_dv: pe.ma_dv ? String(pe.ma_dv).trim() : null,
                                    ten_dv: pe.ten_dv ? String(pe.ten_dv).trim() : null,
                                    chi_tiet_loi: cleanChiTiet || 'Lỗi hồ sơ XML từ Cổng BHYT',
                                    sourceType: pe.sourceType || 'XML',
                                    status: 'PENDING',
                                },
                            });
                            importedXmlCount += 1;
                        }
                    }

                    if (!xmlRec) {
                        skippedCount += 1;
                        continue;
                    }

                    if (xmlRec.itRequestId) {
                        skippedCount += 1;
                        continue;
                    }

                    const isChuyenDe = xmlRec.sourceType === 'CHUYEN_DE';
                    const titlePatientOrDetail = xmlRec.ho_ten
                        ? `Bệnh nhân: ${xmlRec.ho_ten}`
                        : (xmlRec.chi_tiet_loi || 'Lỗi hồ sơ XML').slice(0, 120);

                    let chuyenDeRuleName = '';
                    if (isChuyenDe && xmlRec.chi_tiet_loi) {
                        const matchRule = xmlRec.chi_tiet_loi.match(/\[CHUYEN_DE\]\s*(.*?)\s*-/);
                        chuyenDeRuleName = matchRule ? matchRule[1].trim() : '';
                    }

                    const dynamicFields: Record<string, string> = {
                        'Loại lỗi': isChuyenDe ? 'Lỗi Chuyên đề trùng thời gian' : 'Lỗi XML',
                        'Chi tiết vi phạm': xmlRec.chi_tiet_loi || 'Không có mô tả',
                        'Người báo': senderName,
                        'Nguồn tạo': 'CNTT_BULK_XML',
                    };

                    if (xmlRec.ma_lk) dynamicFields['Mã LK'] = xmlRec.ma_lk;
                    if (xmlRec.ma_bn) dynamicFields['Mã BN'] = xmlRec.ma_bn;
                    if (xmlRec.ma_the) dynamicFields['Mã thẻ'] = xmlRec.ma_the;
                    if (xmlRec.ten_khoa) dynamicFields['Tên khoa'] = xmlRec.ten_khoa;
                    if (xmlRec.ma_dv) dynamicFields['Mã DV'] = xmlRec.ma_dv;
                    if (xmlRec.ten_dv) dynamicFields['Dịch vụ'] = xmlRec.ten_dv;
                    if (xmlRec.ngay_vao) dynamicFields['Ngày vào'] = xmlRec.ngay_vao.toISOString();
                    if (xmlRec.ngay_ra) dynamicFields['Ngày ra'] = xmlRec.ngay_ra.toISOString();
                    if (xmlRec.ngay_yl) dynamicFields['NGAY_YL'] = xmlRec.ngay_yl.toISOString();
                    if (xmlRec.ngay_th_yl) dynamicFields['NGAY_TH_YL'] = xmlRec.ngay_th_yl.toISOString();
                    if (xmlRec.ngay_kq) dynamicFields['NGAY_KQ'] = xmlRec.ngay_kq.toISOString();
                    if (xmlRec.ten_bac_si) dynamicFields['Bác sĩ'] = xmlRec.ten_bac_si;
                    if (xmlRec.ten_nguoi_th) dynamicFields['Người TH'] = xmlRec.ten_nguoi_th;
                    if (xmlRec.ma_may) dynamicFields['Mã máy'] = xmlRec.ma_may;
                    if (xmlRec.khoang_thoi_gian_trung) dynamicFields['Khoảng trùng'] = xmlRec.khoang_thoi_gian_trung;
                    if (chuyenDeRuleName) dynamicFields['Tên chuyên đề'] = chuyenDeRuleName;
                    if (item.yeu_cau_khoa) dynamicFields['Ghi chú'] = item.yeu_cau_khoa;

                    const ticket = await tx.iTRequest.create({
                        data: {
                            ma_ba: xmlRec.ma_lk || xmlRec.ma_bn || '',
                            ten_loi: `[Hỗ trợ Lỗi Hồ sơ] ${titlePatientOrDetail}`,
                            ma_khoa: xmlRec.ma_khoa || targetDepartment,
                            category: 'SOFTWARE',
                            status: 'PENDING',
                            assigneeId: assignee.id,
                            targetDepartment,
                            isFocusTask: false,
                            dynamicFields,
                        },
                    });

                    const existingNote = xmlRec.departmentNote ? `${xmlRec.departmentNote}\n` : '';
                    await tx.xmlErrorRecord.update({
                        where: { id: xmlRec.id },
                        data: {
                            itRequestId: ticket.id,
                            itRequestPingCount: 1,
                            departmentNote: `${existingNote}[Đã gửi Yêu cầu IT]`,
                        },
                    });

                    createdCount += 1;
                    firstCreatedTicketIds.push(ticket.id);
                    assigneeCounts.set(assignee.id, (assigneeCounts.get(assignee.id) || 0) + 1);
                }

                return { createdCount, skippedCount, importedXmlCount, firstCreatedTicketIds, assigneeCounts };
            },
            { maxWait: 10000, timeout: 30000 }
        );

        const summaryByAssignee = Array.from(txResult.assigneeCounts.entries()).map(([id, count]) => {
            const u = assigneeMap.get(id);
            return {
                assigneeId: id,
                assigneeName: u?.name || u?.username || 'Nhân viên',
                count,
            };
        });

        // Gửi 1 thông báo tổng hợp thay vì spam từng phiếu lẻ
        if (txResult.createdCount > 0) {
            try {
                const { itConfig } = await loadDepartmentShiftContext(targetDepartment);
                const botToken = itConfig.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '';
                const groupChatId = itConfig.telegramChatId || process.env.TELEGRAM_CHAT_ID || '';

                const summaryText = summaryByAssignee
                    .map((s) => `• ${s.assigneeName}: ${s.count} hồ sơ`)
                    .join('\n');

                if (groupChatId && botToken) {
                    const origin = process.env.APP_URL || req.nextUrl.origin;
                    const listUrl = `${origin}/htqlbenhvien/error-management/it-requests`;
                    const msg =
                        `📦 <b>CHIA VIỆC LỖI HỒ SƠ XML HÀNG LOẠT (${txResult.createdCount} hồ sơ)</b>\n\n` +
                        `👤 <b>Người chia:</b> ${senderName}\n` +
                        `📊 <b>Phân công:</b>\n${summaryText}\n\n` +
                        `🔗 <a href="${listUrl}">Mở danh sách yêu cầu CNTT</a>`;
                    await sendTelegramSummary(groupChatId, botToken, msg);
                }

                // Gửi Push + DM cho từng nhân viên được chia việc
                for (const s of summaryByAssignee) {
                    const u = assigneeMap.get(s.assigneeId);
                    if (botToken && u?.telegram_id && /^-?\d+$/.test(u.telegram_id)) {
                        await sendTelegramSummary(
                            u.telegram_id,
                            botToken,
                            `🔔 <b>BẠN ĐƯỢC PHÂN CÔNG ${s.count} HỒ SƠ LỖI XML MỚI</b>\nTrạng thái: Chờ xử lý (hãy vào Quản lý yêu cầu CNTT để tiếp nhận).`
                        );
                    }
                    const tokens = await prisma.userDeviceToken.findMany({
                        where: { userId: s.assigneeId },
                        select: { token: true },
                    });
                    if (tokens.length > 0) {
                        await sendPushNotification(
                            tokens.map((t) => t.token),
                            '📦 Bạn vừa được chia việc xử lý lỗi XML',
                            `${senderName} đã phân công cho bạn ${s.count} hồ sơ lỗi XML (Chờ xử lý).`,
                            { itRequestId: txResult.firstCreatedTicketIds[0] || '' }
                        );
                    }
                }

                await emitEvent(
                    'IT_REQUEST_NEW',
                    {
                        title: `Đã chia ${txResult.createdCount} hồ sơ lỗi XML cho CNTT`,
                        body: summaryByAssignee.map((s) => `${s.assigneeName}: ${s.count}`).join(', '),
                        url: '/error-management/it-requests',
                        context: { count: txResult.createdCount },
                    },
                    targetDepartment
                );
            } catch (notifyErr) {
                console.error('Lỗi gửi thông báo tổng hợp chia việc XML:', notifyErr);
            }
        }

        return NextResponse.json({
            success: true,
            createdCount: txResult.createdCount,
            skippedCount: txResult.skippedCount,
            importedXmlCount: txResult.importedXmlCount,
            summaryByAssignee,
        });
    } catch (error: any) {
        console.error('Lỗi khi chia việc XML hàng loạt:', error);
        return NextResponse.json(
            { error: error?.message || 'Lỗi máy chủ khi chia việc hàng loạt' },
            { status: 500 }
        );
    }
}

