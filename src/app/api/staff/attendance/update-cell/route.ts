import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getCurrentUserFromRequest } from '@/actions/auth';
import { getVietnamTimeParts, getCurrentHospitalShift, getActiveDutyDate, isHalfDayWorkingNow, HospitalShiftConfig, computeStaffAvailabilityStatus } from '@/lib/shiftUtils';
import { getHospitalHolidayConfig, checkIsDayOff, cleanSpuriousDayOffAttendance } from '../attendanceHelper';
import {
    checkCellAssignmentAndLockPermission,
    resolveEffectiveAttendanceDeptForCheckIn,
} from '../assignmentHelper';

async function syncStaffAvailability(staffId: string) {
    try {
        const staffRecord = await prisma.staff.findUnique({
            where: { id: staffId },
            include: {
                chuc_vu_ref: true,
                user: true
            }
        });

        if (!staffRecord || !staffRecord.user) return;
        const isSupportDept = ['KP046', 'KP038', 'KP040'].includes(staffRecord.ma_khoa || '') || ['CNTT', 'VTYT', 'HCQT'].includes(staffRecord.user.role);
        if (!isSupportDept) return;

        const [itConfigRule, hospitalConfigRule] = await Promise.all([
            prisma.specializedRule.findUnique({ where: { slug: 'it-request-fields-config' } }),
            prisma.specializedRule.findUnique({ where: { slug: 'hospital-attendance-config' } })
        ]);
        const itConfig: any = itConfigRule?.logicConfig || {};
        const hospitalConfig: any = hospitalConfigRule?.logicConfig || {};
        const workHours = hospitalConfig.workHours || {};

        const syncAttendanceEnabled = itConfig.syncAttendanceEnabled !== false;
        const applyForLeaders = itConfig.applyForLeaders === true;
        const autoDisableOnLeave = itConfig.autoDisableOnLeave !== false;

        if (!syncAttendanceEnabled) return;

        const morningStart = itConfig.morningStartTime || workHours.morningStart || '07:00';
        const morningEnd = itConfig.morningEndTime || workHours.morningEnd || '11:30';
        const afternoonStart = itConfig.afternoonStartTime || workHours.afternoonStart || '13:30';
        const afternoonEnd = itConfig.afternoonEndTime || itConfig.officeEndTime || workHours.afternoonEnd || '17:00';

        const holidays = Array.isArray(hospitalConfig.holidays)
            ? hospitalConfig.holidays.map((h: any) => h.date).filter(Boolean)
            : (Array.isArray(itConfig.holidays) ? itConfig.holidays : []);
        const makeupWorkdays = Array.isArray(hospitalConfig.makeupWorkdays)
            ? hospitalConfig.makeupWorkdays.map((m: any) => m.date).filter(Boolean)
            : (Array.isArray(itConfig.makeupWorkdays) ? itConfig.makeupWorkdays : []);

        const shiftConfig: HospitalShiftConfig = {
            morningStart,
            morningEnd,
            afternoonStart,
            afternoonEnd,
            holidays,
            makeupWorkdays
        };

        const shiftInfo = getCurrentHospitalShift(shiftConfig);
        const vnTime = getVietnamTimeParts();
        const activeDutyDate = getActiveDutyDate(new Date(), morningStart);

        const [todayAtt, activeDuty] = await Promise.all([
            prisma.staffAttendanceRecord.findFirst({
                where: { staffId: staffRecord.id, workDate: vnTime.dateStr }
            }),
            prisma.staffDutyRecord.findFirst({
                where: { staffId: staffRecord.id, dutyDate: activeDutyDate }
            })
        ]);

        const explicitLevel = (staffRecord.chuc_vu_ref as any)?.level;
        const cvCode = (staffRecord.chuc_vu_ref?.code || '').toUpperCase();
        const cvName = (staffRecord.chuc_vu_ref?.name || '').toLowerCase();
        const isTeamLeader = Boolean(
            explicitLevel === 'LEVEL_2_1_TEAM_LEADER' || 
            explicitLevel === 'LEVEL_2.1' || 
            cvCode === 'TO_TRUONG' || 
            cvCode.includes('TO_TRUONG') || 
            cvName.includes('tổ trưởng')
        );
        const isLeader = !isTeamLeader && Boolean(
            explicitLevel === 'LEVEL_1_BGD' ||
            explicitLevel === 'LEVEL_2_LEADER' ||
            cvCode.includes('TRUONG_PHONG') ||
            cvCode.includes('PHO_TRUONG_PHONG') ||
            cvCode.includes('TRUONG_KHOA') ||
            cvCode.includes('PHO_TRUONG_KHOA') ||
            cvName.includes('trưởng phòng') ||
            cvName.includes('phó trưởng phòng') ||
            cvName.includes('trưởng khoa') ||
            cvName.includes('phó trưởng khoa')
        );

        const nextIsAvailable = computeStaffAvailabilityStatus({
            isLeader,
            isTeamLeader,
            todayAtt,
            activeDuty,
            shiftInfo,
            applyForLeaders,
            autoDisableOnLeave,
            currentIsAvailable: staffRecord.user.isAvailable
        });

        if (staffRecord.user.isAvailable !== nextIsAvailable) {
            await prisma.user.update({
                where: { id: staffRecord.user.id },
                data: { isAvailable: nextIsAvailable }
            });
        }
    } catch (errSync) {
        console.error('Lỗi tự động đồng bộ trạng thái nhận việc CNTT:', errSync);
    }
}

export async function POST(request: Request) {
    try {
        const user = await getCurrentUserFromRequest(request);
        if (!user) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const isSuperAdmin = user.role === 'ADMIN';
        const isTCCB = user.role === 'TCCB' || (user.ma_khoa && ['TCCB', 'TC_CB', 'P02'].includes(user.ma_khoa.toUpperCase()));
        const isDirector = user.userLevel === 'LEVEL_1_BGD' || user.isDirector;
        const isDeptLeader = Boolean(
            user.userLevel === 'LEVEL_2_LEADER' || 
            user.isDeptLeader || 
            user.isManager
        );
        const isLeader = isSuperAdmin || isTCCB || isDirector || isDeptLeader;

        if (!isLeader) {
            return NextResponse.json({ 
                error: 'Chỉ lãnh đạo khoa/phòng mới có quyền chấm công, chấm trực!' 
            }, { status: 403 });
        }

        const body = await request.json();
        const {
            type, // 'ATTENDANCE' | 'DUTY'
            staffId,
            ma_khoa,
            date, // 'YYYY-MM-DD'
            // For ATTENDANCE:
            code, // 'x' | 'Nb' | 'P' | 'L' | 'H' | 'Ô' | 'TS' | 'KL' | '' (delete)
            session = 'FULL_DAY', // 'FULL_DAY' | 'MORNING' | 'AFTERNOON'
            secondaryCode = null, // e.g. 'x' nếu buổi còn lại đi làm (thành 'Nb/x' hoặc 'x/Nb')
            value = 1.0,
            dutyRecordId = null,
            note = null,
            // For DUTY:
            dutyCode, // 'T' | 'C' | 'L' | 'Te' | '' (delete)
            dutyType = 'TRUC_CHINH'
        } = body;

        if (!staffId || !date || !type) {
            return NextResponse.json({ error: 'Thiếu thông tin bắt buộc (staffId, date, type)' }, { status: 400 });
        }

        const vnTime = getVietnamTimeParts();
        const todayStr = vnTime.dateStr;
        const actingDeptCode = ma_khoa || user.ma_khoa || 'KP046';

        // 1. XỬ LÝ CHẤM TRỰC (DUTY)
        if (type === 'DUTY') {
            const dutyPerm = await checkCellAssignmentAndLockPermission({
                user,
                actingDeptCode,
                staffId,
                dateStr: date,
                scope: 'DUTY',
            });
            if (!dutyPerm.allowed) {
                return NextResponse.json({ error: dutyPerm.error }, { status: dutyPerm.status });
            }

            const { holidays, makeupWorkdays } = await getHospitalHolidayConfig();
            const { isDayOff } = checkIsDayOff(date, holidays, makeupWorkdays);

            if (!dutyCode || dutyCode === '') {
                // Xóa ca trực
                const existingDuty = await prisma.staffDutyRecord.findUnique({
                    where: {
                        staffId_dutyDate: { staffId, dutyDate: date }
                    },
                    include: { compensations: true }
                });

                if (existingDuty) {
                    if (existingDuty.compensations && existingDuty.compensations.length > 0) {
                        return NextResponse.json({
                            error: `Không thể xóa ca trực ngày ${date} vì đã có ngày chấm nghỉ bù liên kết đến ca trực này! Vui lòng hủy các ngày nghỉ bù trước.`
                        }, { status: 400 });
                    }

                    await prisma.staffDutyRecord.delete({
                        where: { id: existingDuty.id }
                    });
                }

                // Nếu ca trực rơi vào ngày nghỉ (Thứ 7, CN hoặc Lễ/Tết): Dọn dẹp bản ghi công '+' tự sinh (nếu có)
                if (isDayOff) {
                    await cleanSpuriousDayOffAttendance(staffId, date);
                }

                await syncStaffAvailability(staffId);
                return NextResponse.json({ success: true, message: `Đã xóa ca trực ngày ${date}` });
            }

            // Theo luật & QĐ 73/2011/QĐ-TTg:
            // - Trực Lễ (L), Trực Tết (Te): nghỉ bù 2 ngày
            // - Trực Thường (T), T7/CN (C), Trực kèm (TK): nghỉ bù 1 ngày
            // - Trực thường trú (TT - on-call tại nhà): 0 ngày nghỉ bù (chỉ hưởng phụ cấp thường trú)
            const cleanDutyCode = dutyCode.trim().toUpperCase();
            let resolvedDutyType = dutyType || 'TRUC_CHINH';
            if (cleanDutyCode === 'TK') resolvedDutyType = 'TRUC_KEM';
            else if (cleanDutyCode === 'TT') resolvedDutyType = 'TRUC_THUONG_TRU';
            else if (['T', 'C', 'L', 'TE'].includes(cleanDutyCode)) resolvedDutyType = 'TRUC_CHINH';

            const allowanceDays = (cleanDutyCode === 'L' || cleanDutyCode === 'TE') ? 2.0 : (cleanDutyCode === 'TT' ? 0.0 : 1.0);

            const updatedDuty = await (prisma as any).staffDutyRecord.upsert({
                where: {
                    staffId_dutyDate: { staffId, dutyDate: date }
                },
                update: {
                    ma_khoa: dutyPerm.ownerDeptCode,
                    dutyCode: cleanDutyCode,
                    dutyType: resolvedDutyType,
                    allowanceDays,
                    assignmentDecisionId: dutyPerm.assignmentDecisionId,
                    note: note || null,
                    updatedBy: user.id
                },
                create: {
                    staffId,
                    ma_khoa: dutyPerm.ownerDeptCode,
                    dutyDate: date,
                    dutyCode: cleanDutyCode,
                    dutyType: resolvedDutyType,
                    allowanceDays,
                    compensatedDays: 0.0,
                    isFullyCompensated: false,
                    assignmentDecisionId: dutyPerm.assignmentDecisionId,
                    note: note || null,
                    updatedBy: user.id
                }
            });

            // TỰ ĐỘNG ĐỒNG BỘ CÔNG:
            // NGUYÊN TẮC: Ngày nghỉ (Thứ 7, CN không làm bù hoặc Ngày Lễ/Tết) KHÔNG tính công hành chính.
            // Nếu trực tăng cường (DUTY_ONLY) ở khoa khác, KHÔNG tự tạo công hành chính về khoa trực!
            if (isDayOff) {
                await cleanSpuriousDayOffAttendance(staffId, date);
            } else {
                try {
                    const attRouting = await resolveEffectiveAttendanceDeptForCheckIn({
                        staffId,
                        homeDeptCode: dutyPerm.staffHomeDeptCode,
                        dateStr: date,
                    });
                    if (attRouting.ma_khoa === dutyPerm.ownerDeptCode) {
                        const existingAtt = await prisma.staffAttendanceRecord.findFirst({
                            where: { staffId, workDate: date }
                        });

                        if (!existingAtt) {
                            const defaultWorkCode = '+';
                            await (prisma as any).staffAttendanceRecord.create({
                                data: {
                                    staffId,
                                    ma_khoa: attRouting.ma_khoa,
                                    assignmentDecisionId: attRouting.assignmentDecisionId,
                                    workDate: date,
                                    code: defaultWorkCode,
                                    session: 'FULL_DAY',
                                    value: 1.0,
                                    updatedBy: user.id
                                }
                            });
                        }
                    }
                } catch (errAtt) {
                    console.error('Lỗi tự động tạo công đi làm khi chấm trực:', errAtt);
                }
            }

            // Đồng bộ sang phân hệ Lâm sàng (StaffAttendance: Bật quyền thực hiện DVKT)
            try {
                await prisma.staffAttendance.upsert({
                    where: {
                        staffId_workDate: { staffId, workDate: date }
                    },
                    update: {
                        is_thuc_hien_dvkt: true
                    },
                    create: {
                        staffId,
                        workDate: date,
                        is_thuc_hien_dvkt: true
                    }
                });
            } catch (errClinical) {
                console.error('Lỗi đồng bộ sang StaffAttendance (Lâm sàng):', errClinical);
            }

            await syncStaffAvailability(staffId);

            return NextResponse.json({ success: true, dutyRecord: updatedDuty });
        }

        // 2. XỬ LÝ CHẤM CÔNG (ATTENDANCE)
        if (type === 'ATTENDANCE') {
            const attPerm = await checkCellAssignmentAndLockPermission({
                user,
                actingDeptCode,
                staffId,
                dateStr: date,
                scope: 'ATTENDANCE',
            });
            if (!attPerm.allowed) {
                return NextResponse.json({ error: attPerm.error }, { status: attPerm.status });
            }

            const cleanCode = (code || '').trim().toUpperCase();

            // Lấy tất cả bản ghi chấm công hiện tại của ngày này (để xử lý trọn vẹn cả ngày lẫn nửa ngày)
            const existingRecords = await prisma.staffAttendanceRecord.findMany({
                where: {
                    staffId,
                    workDate: date
                }
            });
            const existingAttendance = existingRecords[0] || null;

            // Nếu người dùng chọn xóa công (cleanCode rỗng)
            if (!cleanCode) {
                const dutyIdsToRecalc = new Set<string>();
                for (const rec of existingRecords) {
                    if (rec.dutyRecordId) {
                        dutyIdsToRecalc.add(rec.dutyRecordId);
                    }
                }

                // Xóa toàn bộ bản ghi công của ngày này
                await prisma.staffAttendanceRecord.deleteMany({
                    where: { staffId, workDate: date }
                });

                // Cập nhật lại chính xác compensatedDays cho các ca trực liên quan từ DB thực tế
                for (const dutyId of Array.from(dutyIdsToRecalc)) {
                    const targetDuty = await prisma.staffDutyRecord.findUnique({ where: { id: dutyId } });
                    if (targetDuty) {
                        const remainingComps = await prisma.staffAttendanceRecord.findMany({ where: { dutyRecordId: dutyId } });
                        const totalComp = remainingComps.reduce((acc, c) => acc + (c.value || (c.code === 'Nb/2' || c.session === 'MORNING' || c.session === 'AFTERNOON' ? 0.5 : 1.0)), 0);
                        await prisma.staffDutyRecord.update({
                            where: { id: dutyId },
                            data: {
                                compensatedDays: totalComp,
                                isFullyCompensated: totalComp >= targetDuty.allowanceDays
                            }
                        });
                    }
                }

                return NextResponse.json({ success: true, message: `Đã xóa chấm công ngày ${date}` });
            }

            // Nếu chọn chấm Nghỉ Bù (Nb hoặc Nb/2) -> Bắt buộc phải có ca trực liên kết!
            let finalDutyRecordId = dutyRecordId;
            const isNb = cleanCode === 'NB' || cleanCode === 'NB/2';
            const isNbHalf = cleanCode === 'NB/2';
            const isPhalf = cleanCode === 'P/2';

            if (isNb) {
                if (!finalDutyRecordId) {
                    // Tự động tìm ca trực gần nhất chưa bù đủ trước ngày này
                    const candidateDuty = await prisma.staffDutyRecord.findFirst({
                        where: {
                            staffId,
                            dutyDate: { lte: date },
                            isFullyCompensated: false
                        },
                        orderBy: { dutyDate: 'desc' }
                    });

                    if (!candidateDuty) {
                        return NextResponse.json({
                            error: 'Cán bộ này không có ca trực nào để chấm nghỉ bù!'
                        }, { status: 400 });
                    }
                    finalDutyRecordId = candidateDuty.id;
                }
            }

            // Chuẩn hóa mã lưu
            let formattedCode = cleanCode;
            let finalSession = session;
            let finalValue = typeof value === 'number' ? value : 1.0;
            let finalSecondaryCode = secondaryCode ? secondaryCode.trim() : null;

            const isSpecifiedSession = session === 'MORNING' || session === 'AFTERNOON';

            if (cleanCode === 'X') {
                formattedCode = 'x';
                finalValue = 1.0;
                finalSession = 'FULL_DAY';
            } else if (cleanCode === '+') {
                formattedCode = '+';
                finalValue = 1.0;
                finalSession = 'FULL_DAY';
            } else if (cleanCode === 'X/2') {
                formattedCode = 'x/2';
                finalSession = isSpecifiedSession ? session : 'HALF_DAY';
                finalValue = 0.5;
                if (!finalSecondaryCode) finalSecondaryCode = 'x';
            } else if (cleanCode === '+/2') {
                formattedCode = '+/2';
                finalSession = isSpecifiedSession ? session : 'HALF_DAY';
                finalValue = 0.5;
                if (!finalSecondaryCode) finalSecondaryCode = '+';
            } else if (cleanCode === 'NB') {
                formattedCode = 'Nb';
                finalValue = 1.0;
                finalSession = 'FULL_DAY';
            } else if (cleanCode === 'NB/2') {
                formattedCode = 'Nb/2';
                finalSession = isSpecifiedSession ? session : 'HALF_DAY';
                finalValue = 0.5;
                if (!finalSecondaryCode) finalSecondaryCode = '+';
            } else if (cleanCode === 'P/2') {
                formattedCode = 'P/2';
                finalSession = isSpecifiedSession ? session : 'HALF_DAY';
                finalValue = 0.5;
                if (!finalSecondaryCode) finalSecondaryCode = '+';
            }

            // Cập nhật hoặc tạo mới bản ghi chấm công
            let updatedAttendance;
            const oldDutyRecordId = existingAttendance?.dutyRecordId;

            if (existingAttendance) {
                updatedAttendance = await (prisma as any).staffAttendanceRecord.update({
                    where: { id: existingAttendance.id },
                    data: {
                        ma_khoa: attPerm.ownerDeptCode,
                        code: formattedCode,
                        session: finalSession,
                        secondaryCode: finalSecondaryCode,
                        value: finalValue,
                        dutyRecordId: isNb ? finalDutyRecordId : null,
                        assignmentDecisionId: attPerm.assignmentDecisionId,
                        note: note || null,
                        updatedBy: user.id
                    }
                });

                // Dọn sạch các bản ghi phụ thừa nếu trước đây bị lưu trùng nhiều ca
                if (existingRecords.length > 1) {
                    await prisma.staffAttendanceRecord.deleteMany({
                        where: {
                            staffId,
                            workDate: date,
                            id: { not: existingAttendance.id }
                        }
                    });
                }
            } else {
                updatedAttendance = await (prisma as any).staffAttendanceRecord.create({
                    data: {
                        staffId,
                        ma_khoa: attPerm.ownerDeptCode,
                        workDate: date,
                        code: formattedCode,
                        session: finalSession,
                        secondaryCode: finalSecondaryCode,
                        value: finalValue,
                        dutyRecordId: isNb ? finalDutyRecordId : null,
                        assignmentDecisionId: attPerm.assignmentDecisionId,
                        note: note || null,
                        updatedBy: user.id
                    }
                });
            }

            // Đồng bộ lại chính xác compensatedDays cho ca trực cũ (nếu có thay đổi)
            if (oldDutyRecordId && oldDutyRecordId !== (isNb ? finalDutyRecordId : null)) {
                const oldDuty = await prisma.staffDutyRecord.findUnique({ where: { id: oldDutyRecordId } });
                if (oldDuty) {
                    const remainingOldComps = await prisma.staffAttendanceRecord.findMany({ where: { dutyRecordId: oldDutyRecordId } });
                    const oldTotalComp = remainingOldComps.reduce((acc, c) => acc + (c.value || (c.code === 'Nb/2' || c.session === 'MORNING' || c.session === 'AFTERNOON' ? 0.5 : 1.0)), 0);
                    await prisma.staffDutyRecord.update({
                        where: { id: oldDutyRecordId },
                        data: {
                            compensatedDays: oldTotalComp,
                            isFullyCompensated: oldTotalComp >= oldDuty.allowanceDays
                        }
                    });
                }
            }

            // Đồng bộ lại chính xác compensatedDays cho ca trực mới (nếu là nghỉ bù)
            if (isNb && finalDutyRecordId) {
                const targetDuty = await prisma.staffDutyRecord.findUnique({
                    where: { id: finalDutyRecordId }
                });

                if (targetDuty) {
                    const allComps = await prisma.staffAttendanceRecord.findMany({
                        where: { dutyRecordId: finalDutyRecordId }
                    });
                    const totalComp = allComps.reduce((acc, c) => acc + (c.value || (c.code === 'Nb/2' || c.session === 'MORNING' || c.session === 'AFTERNOON' ? 0.5 : 1.0)), 0);
                    await prisma.staffDutyRecord.update({
                        where: { id: finalDutyRecordId },
                        data: {
                            compensatedDays: totalComp,
                            isFullyCompensated: totalComp >= targetDuty.allowanceDays
                        }
                    });
                }
            }

            // 3. ĐỒNG BỘ TRẠNG THÁI NHẬN VIỆC CNTT (isAvailable)
            await syncStaffAvailability(staffId);

            // 4. ĐỒNG BỘ SANG PHÂN HỆ LÂM SÀNG (StaffAttendance: TRẠNG THÁI & QUYỀN THỰC HIỆN DVKT)
            try {
                let targetStatusCode: string | undefined = undefined;
                let dvktValue: boolean = true;

                if (['X', '+', 'X/2', '+/2'].includes(cleanCode)) {
                    targetStatusCode = 'DI_LAM';
                    dvktValue = true;
                } else if (cleanCode === 'NB/2') {
                    targetStatusCode = 'NGHI_BU_NUA_NGAY';
                    dvktValue = true; // Vẫn làm nửa ngày -> bật DVKT
                } else if (cleanCode === 'P/2') {
                    targetStatusCode = 'NGHI_PHEP_NUA_NGAY';
                    dvktValue = true; // Vẫn làm nửa ngày -> bật DVKT
                } else if (cleanCode === 'NB') {
                    targetStatusCode = 'NGHI_BU';
                    dvktValue = false;
                } else if (cleanCode === 'P') {
                    targetStatusCode = 'NGHI_PHEP';
                    dvktValue = false;
                } else if (cleanCode === 'H') {
                    targetStatusCode = 'DI_HOC';
                    dvktValue = false;
                } else if (cleanCode === 'L') {
                    targetStatusCode = 'NGHI_LE';
                    dvktValue = false;
                } else if (['Ô', 'O'].includes(cleanCode)) {
                    targetStatusCode = 'NGHI_OM';
                    dvktValue = false;
                } else if (cleanCode === 'TS') {
                    targetStatusCode = 'NGHI_THAI_SAN';
                    dvktValue = false;
                } else if (cleanCode === 'KL') {
                    targetStatusCode = 'NGHI_KHONG_LUONG';
                    dvktValue = false;
                }

                let targetStatusId: string | undefined = undefined;
                if (targetStatusCode) {
                    const statusCat = await prisma.systemCategory.findFirst({
                        where: { type: 'ATTENDANCE_STATUS', code: targetStatusCode }
                    });
                    if (statusCat) targetStatusId = statusCat.id;
                }

                await prisma.staffAttendance.upsert({
                    where: {
                        staffId_workDate: { staffId, workDate: date }
                    },
                    update: {
                        statusId: targetStatusId !== undefined ? targetStatusId : undefined,
                        is_thuc_hien_dvkt: dvktValue
                    },
                    create: {
                        staffId,
                        workDate: date,
                        statusId: targetStatusId || null,
                        is_thuc_hien_dvkt: dvktValue
                    }
                });
            } catch (errClinical) {
                console.error('Lỗi đồng bộ chấm công sang StaffAttendance (Lâm sàng):', errClinical);
            }

            return NextResponse.json({ success: true, attendanceRecord: updatedAttendance });
        }

        return NextResponse.json({ error: 'Loại thao tác không hợp lệ' }, { status: 400 });
    } catch (error: any) {
        console.error('Error updating attendance cell:', error);
        return NextResponse.json({ error: error.message || 'Lỗi khi cập nhật' }, { status: 500 });
    }
}
