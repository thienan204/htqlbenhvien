'use client';

import React, { useState } from 'react';
import { Table, Tag, Popover, Tooltip, Button, Select } from 'antd';
import { EditOutlined, CalendarOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useAttendance, StaffMatrixData } from './AttendanceContext';
import { AttendancePlanModal } from './_components/AttendancePlanModal';
import { AssignmentStaffTag, AssignmentTabFilterBar, computeAssignmentTabFilter, FullMonthOutboundToggleCheckbox } from './_components/AssignmentStaffTag';
import { useScrollToTargetDay } from './_components/useScrollToTargetDay';

interface AttendanceOptionButtonProps {
    code: string;
    label: string;
    desc?: string;
    colorType?: 'emerald' | 'teal' | 'blue' | 'amber' | 'purple' | 'red' | 'cyan' | 'slate';
    disabled?: boolean;
    active?: boolean;
    onClick: () => void;
}

function AttendanceOptionButton({
    code,
    label,
    desc,
    colorType = 'emerald',
    disabled = false,
    active = false,
    onClick
}: AttendanceOptionButtonProps) {
    const badgeColors: Record<string, string> = {
        emerald: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        teal: 'bg-teal-100 text-teal-800 border-teal-300',
        blue: 'bg-blue-100 text-blue-800 border-blue-300',
        amber: 'bg-amber-100 text-amber-800 border-amber-300',
        purple: 'bg-purple-100 text-purple-800 border-purple-300',
        red: 'bg-red-100 text-red-800 border-red-300',
        cyan: 'bg-cyan-100 text-cyan-800 border-cyan-300',
        slate: 'bg-slate-100 text-slate-700 border-slate-300'
    };

    return (
        <button
            type="button"
            disabled={disabled}
            onClick={onClick}
            className={`w-full text-left px-2 py-1 rounded transition-all flex items-start gap-1.5 text-xs select-none ${
                disabled
                    ? 'opacity-40 cursor-not-allowed bg-slate-50 text-slate-400'
                    : active
                    ? 'bg-blue-50/90 border border-blue-400 text-blue-900 shadow-xs'
                    : 'hover:bg-slate-100 hover:border-slate-300 border border-transparent cursor-pointer text-slate-700'
            }`}
        >
            <span
                className={`font-mono font-bold px-1.5 py-0.2 rounded text-[11px] shrink-0 border ${
                    badgeColors[colorType] || badgeColors.slate
                }`}
            >
                {code}
            </span>
            <div className="flex-1 min-w-0 leading-tight">
                <div className="font-medium truncate">{label}</div>
                {desc && <div className="text-[10px] text-slate-400 truncate">{desc}</div>}
            </div>
        </button>
    );
}

interface AttendanceCellPopoverContentProps {
    record: StaffMatrixData;
    d: any;
    att: any;
    canCompensate: boolean;
    uncompList: any[];
    remDays: number;
    isPostResignation: boolean;
    selectedDate: dayjs.Dayjs;
    onSelect: (code: string, dutyId?: string, session?: string) => void;
}

function AttendanceCellPopoverContent({
    record,
    d,
    att,
    canCompensate,
    uncompList,
    remDays,
    isPostResignation,
    selectedDate,
    onSelect
}: AttendanceCellPopoverContentProps) {
    const currentCode = (att?.code || '').trim().toUpperCase();
    const currentSession = (att?.session || '').trim().toUpperCase();
    const currentDutyRecordId = att?.dutyRecordId || att?.dutyRecord?.id;

    // Chuẩn bị danh sách ca trực khả dụng để chọn bù
    const fullDutyList = [...uncompList];
    const hasCurrentDuty = uncompList.some(u => u.id === currentDutyRecordId);
    if (!hasCurrentDuty && att?.dutyRecord) {
        const p = (att.dutyRecord.dutyDate || '').split('-');
        const sDate = p.length === 3 ? `${p[2]}/${p[1]}` : att.dutyRecord.dutyDate;
        fullDutyList.unshift({
            id: att.dutyRecord.id || currentDutyRecordId,
            dutyDate: att.dutyRecord.dutyDate,
            dutyCode: att.dutyRecord.dutyCode,
            dutyType: att.dutyRecord.dutyType || 'TRUC_CHINH',
            allowanceDays: att.dutyRecord.allowanceDays || 1.0,
            compensatedDays: 0,
            remainingDays: 0,
            shortDate: sDate,
            label: `${sDate} (${att.dutyRecord.dutyCode} - Đang liên kết)`
        });
    }

    const [selectedDutyId, setSelectedDutyId] = useState<string>(
        currentDutyRecordId || fullDutyList[0]?.id || ''
    );

    const selectedDuty = fullDutyList.find(u => u.id === selectedDutyId) || fullDutyList[0];
    const isCurrentlyCompensating = (currentCode === 'NB' || currentCode === 'NB/2');

    return (
        <div className="w-[660px] p-1 text-slate-800">
            {/* Cảnh báo nếu ngày này sau ngày chuyển công tác */}
            {isPostResignation && (
                <div className="mb-2 p-1.5 bg-amber-50 border border-amber-300 rounded text-amber-900 text-xs flex items-center gap-1.5">
                    <span>⚠️</span>
                    <span>Cán bộ này đã <strong>{record.resignedStatus || 'chuyển công tác'}</strong> từ ngày <strong>{record.resignedDay}/{selectedDate.format('MM/YYYY')}</strong>.</span>
                </div>
            )}

            {/* Thông báo nếu ô này đang được chấm nghỉ bù */}
            {isCurrentlyCompensating && (
                <div className="mb-2 p-1.5 bg-amber-50 border border-amber-300 rounded text-xs flex items-center justify-between text-amber-900">
                    <div className="flex items-center gap-1.5">
                        <span className="text-amber-600">🔔</span>
                        <span>
                            Đang chấm: <strong>{currentCode === 'NB' ? 'Nghỉ bù cả ngày' : `Nghỉ bù ${currentSession === 'MORNING' ? 'buổi Sáng' : 'buổi Chiều'}`}</strong>
                            {att?.dutyRecord?.dutyDate && (
                                <span> (Bù ca trực <strong>{att.dutyRecord.dutyDate.split('-').reverse().join('/')}</strong> - Ca {att.dutyRecord.dutyCode})</span>
                            )}
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={() => onSelect('', undefined)}
                        className="text-rose-600 hover:text-rose-800 font-bold hover:underline cursor-pointer text-[11px] ml-2"
                        title="Hủy chấm nghỉ bù ngày này"
                    >
                        ✕ Hủy bù
                    </button>
                </div>
            )}

            {/* Header Popup */}
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <span className="text-blue-600 font-bold">{record.ho_ten}</span>
                    <span className="text-slate-300">|</span>
                    <span>Ngày {d.day}/{selectedDate.format('MM/YYYY')} ({d.dayOfWeek})</span>
                </div>
                {att?.code && (
                    <span className="text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded font-medium">
                        Đang chấm: <strong className="text-blue-600 font-mono">{att.code}{att.session === 'MORNING' ? ' (S)' : att.session === 'AFTERNOON' ? ' (C)' : ''}</strong>
                    </span>
                )}
            </div>

            {/* Khối 3 Cột chức năng */}
            <div className="grid grid-cols-3 gap-2.5">
                {/* Cột 1: Đi Làm */}
                <div className="space-y-1">
                    <div className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2 py-1 rounded border border-emerald-200 flex items-center gap-1 mb-1.5">
                        🟢 1. Đi Làm
                    </div>
                    <AttendanceOptionButton
                        code="+"
                        label="Đi làm đủ ngày (8h)"
                        desc="8h hành chính (Mặc định)"
                        colorType="emerald"
                        active={currentCode === '+' && currentSession === 'FULL_DAY'}
                        onClick={() => onSelect('+', undefined, 'FULL_DAY')}
                    />
                    <AttendanceOptionButton
                        code="+/2"
                        label="Làm buổi Sáng (4h)"
                        desc="07:00 - 11:30 (Sáng)"
                        colorType="emerald"
                        active={currentCode === '+/2' && currentSession === 'MORNING'}
                        onClick={() => onSelect('+/2', undefined, 'MORNING')}
                    />
                    <AttendanceOptionButton
                        code="+/2"
                        label="Làm buổi Chiều (4h)"
                        desc="13:30 - 17:00 (Chiều)"
                        colorType="emerald"
                        active={currentCode === '+/2' && currentSession === 'AFTERNOON'}
                        onClick={() => onSelect('+/2', undefined, 'AFTERNOON')}
                    />
                    <div className="my-1 border-t border-slate-100" />
                    <AttendanceOptionButton
                        code="x"
                        label="Đi làm đủ ngày (8h)"
                        desc="8h hành chính"
                        colorType="teal"
                        active={currentCode === 'X' && currentSession === 'FULL_DAY'}
                        onClick={() => onSelect('x', undefined, 'FULL_DAY')}
                    />
                    <AttendanceOptionButton
                        code="x/2"
                        label="Đi làm nửa ngày"
                        desc="4h làm việc"
                        colorType="teal"
                        active={currentCode === 'X/2'}
                        onClick={() => onSelect('x/2', undefined, 'HALF_DAY')}
                    />
                </div>

                {/* Cột 2: Phép & Nghỉ Bù */}
                <div className="space-y-1">
                    <div className="text-xs font-bold text-blue-800 bg-blue-50 px-2 py-1 rounded border border-blue-200 flex items-center gap-1 mb-1.5">
                        🔵 2. Phép & Nghỉ Bù
                    </div>
                    <AttendanceOptionButton
                        code="P"
                        label="Nghỉ phép cả ngày"
                        desc="Hưởng nguyên lương"
                        colorType="blue"
                        active={currentCode === 'P' && currentSession === 'FULL_DAY'}
                        onClick={() => onSelect('P', undefined, 'FULL_DAY')}
                    />
                    <AttendanceOptionButton
                        code="P/2"
                        label="Phép buổi Sáng"
                        desc="07:00 - 11:30 (Nghỉ sáng)"
                        colorType="blue"
                        active={currentCode === 'P/2' && currentSession === 'MORNING'}
                        onClick={() => onSelect('P/2', undefined, 'MORNING')}
                    />
                    <AttendanceOptionButton
                        code="P/2"
                        label="Phép buổi Chiều"
                        desc="13:30 - 17:00 (Nghỉ chiều)"
                        colorType="blue"
                        active={currentCode === 'P/2' && currentSession === 'AFTERNOON'}
                        onClick={() => onSelect('P/2', undefined, 'AFTERNOON')}
                    />

                    {/* KHU VỰC CHỌN NGHỈ BÙ TRỰC CHUYÊN SÂU */}
                    <div className="my-1 border-t border-slate-200" />
                    <div className="bg-amber-50/70 p-1.5 rounded border border-amber-200 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold text-amber-900">
                            <span>📅 Chọn ca trực nghỉ bù:</span>
                            <span className="text-[10px] font-medium text-amber-700">
                                Quỹ: <b className="text-rose-600 font-bold">{remDays}d</b>
                            </span>
                        </div>

                        {fullDutyList.length > 0 ? (
                            <Select
                                size="small"
                                className="w-full text-xs"
                                value={selectedDutyId || undefined}
                                onChange={(val) => setSelectedDutyId(val)}
                                placeholder="-- Chọn ngày trực cần bù --"
                                options={fullDutyList.map(u => {
                                    const typeText = u.dutyCode === 'C' ? 'T7/CN' : (u.dutyCode === 'L' || u.dutyCode === 'TE') ? 'Lễ/Tết' : 'Thường';
                                    const deptPart = u.dutyDeptName ? ` - ${u.dutyDeptName}` : '';
                                    return {
                                        value: u.id,
                                        label: `📅 ${u.shortDate} (Ca ${u.dutyCode}: ${typeText}${deptPart}) - Còn: ${u.remainingDays}d`
                                    };
                                })}
                            />
                        ) : (
                            <div className="text-[11px] text-slate-500 italic py-1 text-center bg-white rounded border border-slate-200">
                                Không có ca trực nào còn quỹ bù
                            </div>
                        )}

                        <div className="space-y-1 pt-0.5">
                            <AttendanceOptionButton
                                code="Nb"
                                label="Nghỉ bù cả ngày (1 ngày)"
                                desc={selectedDuty ? `Trừ 1 ngày ca ${selectedDuty.shortDate} (còn ${selectedDuty.remainingDays}d)` : 'Chọn ca trực để bù'}
                                disabled={!selectedDutyId}
                                colorType="amber"
                                active={currentCode === 'NB' && currentSession === 'FULL_DAY' && currentDutyRecordId === selectedDutyId}
                                onClick={() => onSelect('Nb', selectedDutyId, 'FULL_DAY')}
                            />
                            <AttendanceOptionButton
                                code="Nb/2"
                                label="Bù buổi Sáng (0.5 ngày)"
                                desc={selectedDuty ? `07:00 - 11:30 (Trừ 0.5d ca ${selectedDuty.shortDate})` : 'Chọn ca trực để bù'}
                                disabled={!selectedDutyId}
                                colorType="amber"
                                active={currentCode === 'NB/2' && currentSession === 'MORNING' && currentDutyRecordId === selectedDutyId}
                                onClick={() => onSelect('Nb/2', selectedDutyId, 'MORNING')}
                            />
                            <AttendanceOptionButton
                                code="Nb/2"
                                label="Bù buổi Chiều (0.5 ngày)"
                                desc={selectedDuty ? `13:30 - 17:00 (Trừ 0.5d ca ${selectedDuty.shortDate})` : 'Chọn ca trực để bù'}
                                disabled={!selectedDutyId}
                                colorType="amber"
                                active={currentCode === 'NB/2' && currentSession === 'AFTERNOON' && currentDutyRecordId === selectedDutyId}
                                onClick={() => onSelect('Nb/2', selectedDutyId, 'AFTERNOON')}
                            />
                        </div>
                    </div>
                </div>

                {/* Cột 3: Chế Độ Khác */}
                <div className="space-y-1">
                    <div className="text-xs font-bold text-purple-800 bg-purple-50 px-2 py-1 rounded border border-purple-200 flex items-center gap-1 mb-1.5">
                        🟣 3. Chế Độ Khác
                    </div>
                    <AttendanceOptionButton
                        code="L"
                        label="Nghỉ Lễ hưởng lương"
                        desc="Theo quy định nhà nước"
                        colorType="purple"
                        active={currentCode === 'L'}
                        onClick={() => onSelect('L', undefined, 'FULL_DAY')}
                    />
                    <AttendanceOptionButton
                        code="Ô"
                        label="Nghỉ ốm đau"
                        desc="Hưởng chế độ BHXH"
                        colorType="red"
                        active={currentCode === 'Ô' || currentCode === 'O'}
                        onClick={() => onSelect('Ô', undefined, 'FULL_DAY')}
                    />
                    <AttendanceOptionButton
                        code="TS"
                        label="Nghỉ thai sản"
                        desc="Hưởng chế độ BHXH"
                        colorType="red"
                        active={currentCode === 'TS'}
                        onClick={() => onSelect('TS', undefined, 'FULL_DAY')}
                    />
                    <AttendanceOptionButton
                        code="H"
                        label="Đi học, hội nghị"
                        desc="Cử đi học, công tác"
                        colorType="cyan"
                        active={currentCode === 'H'}
                        onClick={() => onSelect('H', undefined, 'FULL_DAY')}
                    />
                    <AttendanceOptionButton
                        code="KL"
                        label="Nghỉ không lương"
                        desc="Trừ lương thời gian"
                        colorType="slate"
                        active={currentCode === 'KL'}
                        onClick={() => onSelect('KL', undefined, 'FULL_DAY')}
                    />
                </div>
            </div>

            {/* Footer Popup */}
            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between">
                <div className="text-[11px] text-slate-400">
                    💡 Nhấp chọn mã công để áp dụng ngay
                </div>
                <button
                    type="button"
                    onClick={() => onSelect('', undefined)}
                    className="text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2 py-1 rounded border border-rose-200 font-medium transition-colors flex items-center gap-1 cursor-pointer"
                >
                    🗑️ Xóa công ngày này
                </button>
            </div>
        </div>
    );
}

export default function AttendanceSheetPage() {
    const {
        selectedDate,
        setSelectedDate,
        filteredStaffData,
        loading,
        matrixData,
        canEditCurrentDept,
        handleUpdateAttendanceCell,
        setEditingNoteStaff,
        setTempNoteText,
        searchText
    } = useAttendance();

    const [planModalOpen, setPlanModalOpen] = useState(false);
    const [activePopoverKey, setActivePopoverKey] = useState<string | null>(null);
    const [showOtherAssignments, setShowOtherAssignments] = useState(false);
    const [showFullMonthOutbound, setShowFullMonthOutbound] = useState(false);

    const daysInfo = matrixData?.daysInfo || [];
    const {
        visibleStaffList,
        totalInbound,
        relevantInbound,
        hiddenOtherCount,
        fullyTransferredOutCount
    } = computeAssignmentTabFilter(filteredStaffData, 'ATTENDANCE', showOtherAssignments, {
        showFullMonthOutbound,
        daysInMonth: matrixData?.daysInMonth || daysInfo.length,
    });

    const { containerRef: tableContainerRef } = useScrollToTargetDay({
        targetDateStr: selectedDate.format('YYYY-MM-DD'),
        ready: !loading && daysInfo.length > 0,
        monthKey: `${matrixData?.ma_khoa || ''}_${matrixData?.monthYear || ''}`,
    });

    const renderAttendanceTag = (att: any) => {
        if (!att || !att.code) {
            return <span className="text-slate-300 text-xs hover:text-blue-500 font-mono transition-colors">-</span>;
        }
        const c = att.code.trim().toUpperCase();
        let color = 'default';
        let bgStyle = '';

        if (['X', '+', 'X/2', '+/2'].includes(c)) color = 'success';
        else if (c === 'NB' || c === 'NB/2' || c === 'NB/X' || c === 'X/NB') color = 'warning';
        else if (c === 'P' || c === 'P/2') color = 'processing';
        else if (c === 'L' || c === 'TE') color = 'purple';
        else if (['Ô', 'Ố', 'O', 'TS', 'KL'].includes(c)) color = 'error';
        else if (c === 'H' || c === 'CT') color = 'cyan';

        let sessionSuffix = '';
        let sessionDesc = '';
        if (att.session === 'MORNING') {
            sessionSuffix = ' (S)';
            sessionDesc = 'Buổi Sáng (07:00 - 11:30)';
        } else if (att.session === 'AFTERNOON') {
            sessionSuffix = ' (C)';
            sessionDesc = 'Buổi Chiều (13:30 - 17:00)';
        }

        const isCompensatory = (c === 'NB' || c === 'NB/2' || c === 'NB/X' || c === 'X/NB');

        if (isCompensatory) {
            const dutyDateStr = att.dutyRecord?.dutyDate;
            const parts = (dutyDateStr || '').split('-');
            const shortDuty = parts && parts.length === 3 ? `${parts[2]}/${parts[1]}` : null;
            const formattedDutyDate = parts && parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dutyDateStr;

            return (
                <Tooltip
                    title={
                        <div className="text-xs py-0.5">
                            <div className="font-semibold text-amber-300">
                                Nghỉ bù chế độ trực {sessionSuffix ? `(${sessionDesc})` : '(Cả ngày)'}
                            </div>
                            {dutyDateStr ? (
                                <div>📅 Bù cho ca trực: <strong className="text-white">{formattedDutyDate}</strong> (Ca {att.dutyRecord?.dutyCode || 'Trực'})</div>
                            ) : (
                                <div className="text-amber-200">⚠️ Chưa liên kết ca trực cụ thể</div>
                            )}
                        </div>
                    }
                >
                    <Tag color={color} className={`m-0 font-bold text-xs px-1.5 py-0.5 shadow-xs ${bgStyle}`}>
                        {att.code}{sessionSuffix}
                    </Tag>
                </Tooltip>
            );
        }

        const tagNode = (
            <Tag color={color} className={`m-0 font-bold text-xs px-1.5 py-0.5 shadow-xs ${bgStyle}`}>
                {att.code}{sessionSuffix}
            </Tag>
        );

        if (sessionDesc) {
            return (
                <Tooltip title={<div className="text-xs font-medium">{att.code}: {sessionDesc}</div>}>
                    {tagNode}
                </Tooltip>
            );
        }

        return tagNode;
    };

    const columns: any[] = [
        {
            title: 'STT',
            dataIndex: 'stt',
            key: 'stt',
            width: 45,
            fixed: 'left',
            align: 'center',
            className: 'col-stt font-medium text-slate-700'
        },
        {
            title: 'Họ và Tên',
            dataIndex: 'ho_ten',
            key: 'ho_ten',
            width: 170,
            fixed: 'left',
            className: 'col-ho-ten',
            render: (name: string, record: StaffMatrixData) => {
                const hasPosition = Boolean(record.chuc_vu && record.chuc_vu.trim() !== '' && record.chuc_vu.trim().toLowerCase() !== 'cán bộ');
                const isResignedInMonth = Boolean(record.isResignedInMonth && record.resignedDay);
                return (
                    <div className="py-0.5">
                        <span className="font-semibold text-slate-800 leading-tight block">{name}</span>
                        {hasPosition && (
                            <div className="text-[11px] text-blue-700 font-semibold mt-0.5 leading-none">{record.chuc_vu}</div>
                        )}
                        <AssignmentStaffTag record={record} />
                        {isResignedInMonth && (
                            <Tag color="orange" className="text-[10px] mt-1 px-1 py-0 border-amber-300 bg-amber-50 text-amber-900 block w-fit font-medium">
                                {record.resignedStatus || 'Chuyển CT'} từ {record.resignedDay}/{selectedDate.format('MM')}
                            </Tag>
                        )}
                    </div>
                );
            }
        },
        ...daysInfo.map(d => {
            const isSelected = d.dateStr === selectedDate.format('YYYY-MM-DD');
            const isToday = d.dateStr === dayjs().format('YYYY-MM-DD');

            return {
                title: (
                    <div
                        data-attendance-day={d.dateStr}
                        onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDate(dayjs(d.dateStr));
                        }}
                        className={`text-center py-1 px-0.5 cursor-pointer select-none transition-all duration-200 rounded ${
                            isSelected
                                ? 'bg-blue-600 text-white font-bold shadow-md ring-2 ring-blue-400'
                                : d.isHoliday
                                ? 'bg-purple-200 text-purple-950 font-black hover:bg-purple-300 border-b-2 border-purple-500'
                                : d.isWeekend
                                ? 'bg-amber-200 text-amber-950 font-black hover:bg-amber-300 border-b-2 border-amber-400'
                                : 'text-slate-700 hover:bg-blue-50'
                        }`}
                        title={d.isHoliday && d.holidayName ? `Ngày Lễ: ${d.holidayName}` : `Ngày ${d.day}`}
                    >
                        <div className={`text-[10px] leading-3 ${isSelected ? 'text-blue-100 font-semibold' : d.isHoliday ? 'text-purple-800 font-black' : d.isWeekend ? 'text-red-700 font-black' : ''}`}>
                            {d.isHoliday ? 'Lễ' : d.dayOfWeek === 0 ? 'CN' : `T${d.dayOfWeek + 1}`}
                        </div>
                        <div className="text-xs font-bold leading-4 flex items-center justify-center gap-0.5">
                            {d.day}
                            {isToday && (
                                <span className={`inline-block w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-amber-300' : 'bg-red-500'}`} />
                            )}
                        </div>
                        {isSelected && (
                            <div className="text-[9px] leading-tight text-amber-200 font-normal whitespace-nowrap scale-90">
                                {isToday ? 'Hôm nay' : 'Đang chọn'}
                            </div>
                        )}
                    </div>
                ),
                dataIndex: ['attendanceMap', d.day],
                key: `day_${d.day}`,
                width: isSelected ? 48 : 42,
                align: 'center',
                className: isSelected
                    ? 'bg-blue-50/90 border-x-2 border-blue-400 font-semibold shadow-inner'
                    : d.isHoliday
                    ? 'bg-purple-100/70 font-medium'
                    : d.isWeekend
                    ? 'bg-amber-100/80 font-medium'
                    : '',
                render: (att: any, record: StaffMatrixData) => {
                    const dutyOnThisDay = record.dutyMap?.[d.day];
                    const isPostResignation = Boolean(record.resignedDay && d.day >= record.resignedDay);
                    const dayLock = record.dayLocks?.[d.day];

                    if (dayLock?.attBlockedBy) {
                        return (
                            <Tooltip
                                title={`Đang thực hiện ${dayLock.attBlockedType === 'FULL_SECONDMENT' ? 'biệt phái' : 'giờ hành chính'} tại ${dayLock.attBlockedBy}${
                                    dayLock.attBlockedDecisionNumber ? ` (${dayLock.attBlockedDecisionNumber})` : ''
                                } — Không tính công tại khoa gốc`}
                            >
                                <div className="py-1 flex items-center justify-center bg-purple-50/70 rounded cursor-not-allowed select-none">
                                    <Tag color="purple" className="m-0 text-[10px] px-1 py-0 font-bold leading-4">
                                        {dayLock.attBlockedDept || 'BP'}
                                    </Tag>
                                </div>
                            </Tooltip>
                        );
                    }

                    if (record.isTransferredIn && dayLock?.outsideAttInbound) {
                        return (
                            <Tooltip title="Ngày này ngoài thời gian hiệu lực QĐ hoặc QĐ chỉ áp dụng trực tăng cường">
                                <div className="py-1 flex items-center justify-center bg-slate-100/70 rounded cursor-not-allowed select-none opacity-60">
                                    <span className="text-slate-400 text-[10px] font-mono">—</span>
                                </div>
                            </Tooltip>
                        );
                    }

                    const cellNode = (
                        <div className={`relative flex items-center justify-center py-1 ${isPostResignation && !att?.code ? 'opacity-40 bg-slate-100/60 rounded' : ''}`}>
                            {isPostResignation && !att?.code ? (
                                <Tooltip title={`${record.ho_ten} đã ${record.resignedStatus || 'chuyển công tác'} từ ngày ${record.resignedDay}/${selectedDate.format('MM/YYYY')}`}>
                                    <span className="text-slate-400 text-xs font-mono select-none">✕</span>
                                </Tooltip>
                            ) : (
                                renderAttendanceTag(att)
                            )}
                            {dutyOnThisDay && (
                                <Tooltip title={`Có lịch trực: ${dutyOnThisDay.dutyCode} (${dutyOnThisDay.dutyType || 'Trực'})`}>
                                    <span className="absolute -top-1.5 -right-1 w-2 h-2 rounded-full bg-blue-600 border border-white shadow-xs" />
                                </Tooltip>
                            )}
                        </div>
                    );

                    const remDays = record.dutySummary?.remainingCompensatoryDays ?? 0;
                    const canCompensate = remDays > 0;
                    const uncompList = record.dutySummary?.uncompensatedDuties || [];
                    const dutyDatesText = record.dutySummary?.dutyDatesText || '';

                    if (!canEditCurrentDept) {
                        return cellNode;
                    }

                    const cellKey = `${record.staffId}_${d.day}`;
                    const isOpen = activePopoverKey === cellKey;

                    const handleSelect = (code: string, dutyId?: string, session?: string) => {
                        setActivePopoverKey(null);
                        setSelectedDate(dayjs(d.dateStr));
                        handleUpdateAttendanceCell(record.staffId, d.day, code, dutyId, session);
                    };

                    const popoverContent = (
                        <AttendanceCellPopoverContent
                            record={record}
                            d={d}
                            att={att}
                            canCompensate={canCompensate}
                            uncompList={uncompList}
                            remDays={remDays}
                            isPostResignation={isPostResignation}
                            selectedDate={selectedDate}
                            onSelect={handleSelect}
                        />
                    );
                    return (
                        <Popover
                            open={isOpen}
                            onOpenChange={(visible) => {
                                if (!visible) setActivePopoverKey(null);
                                else setActivePopoverKey(cellKey);
                            }}
                            trigger="click"
                            placement="bottom"
                            content={popoverContent}
                            destroyOnHidden
                        >
                            <div className="cursor-pointer hover:bg-blue-100/60 rounded transition-colors">
                                {cellNode}
                            </div>
                        </Popover>
                    );
                }
            };
        }),
        {
            title: 'Lương TG',
            dataIndex: ['attendanceSummary', 'luongThoiGian'],
            key: 'luongThoiGian',
            width: 70,
            align: 'center',
            fixed: 'right',
            className: 'col-luong-tg text-center font-bold text-emerald-800'
        },
        {
            title: 'Không lương',
            dataIndex: ['attendanceSummary', 'nghiKhongLuong'],
            key: 'nghiKhongLuong',
            width: 70,
            align: 'center',
            fixed: 'right',
            className: 'col-khong-luong text-center text-slate-600 font-medium'
        },
        {
            title: 'Hưởng BHXH',
            dataIndex: ['attendanceSummary', 'huongBHXH'],
            key: 'huongBHXH',
            width: 70,
            align: 'center',
            fixed: 'right',
            className: 'col-huong-bhxh text-center text-rose-700 font-semibold'
        },
        {
            title: (
                <div className="text-center font-bold text-slate-800">
                    <span>Ghi Chú</span>
                    <span className="block text-[10px] text-slate-400 font-normal">(Cột AK Excel)</span>
                </div>
            ),
            dataIndex: 'monthlyNote',
            key: 'monthlyNote',
            width: 140,
            fixed: 'right',
            className: 'col-ghi-chu hover:opacity-90 cursor-pointer transition-colors',
            render: (note: string, record: StaffMatrixData) => {
                const hasNote = Boolean(note && note.trim() !== '');
                return (
                    <div
                        onClick={() => {
                            if (canEditCurrentDept) {
                                setEditingNoteStaff(record);
                                setTempNoteText(record.manualMonthlyNote ?? (record.autoAssignmentNote ? '' : (note || '')));
                            }
                        }}
                        className="py-1 px-1.5 flex items-center justify-between gap-1 group min-h-[30px]"
                        title={canEditCurrentDept ? "Nhấp chuột để sửa ghi chú tháng" : "Ghi chú"}
                    >
                        <span className={`text-xs leading-tight line-clamp-2 ${hasNote ? 'font-medium text-slate-800' : 'text-slate-300 italic'}`}>
                            {hasNote ? note : '-'}
                        </span>
                        {canEditCurrentDept && (
                            <EditOutlined className="text-slate-400 group-hover:text-blue-600 text-xs shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                        )}
                    </div>
                );
            }
        }
    ];

    return (
        <div>
            <div className="flex justify-between items-center mb-2 gap-2 flex-wrap">
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                    <span>
                        Tổng quân số: <b className="text-slate-800">{visibleStaffList.length} cán bộ</b>
                        {searchText.trim() && (
                            <span className="text-blue-600 font-semibold ml-1">
                                (Lọc từ {matrixData?.staffData?.length || 0} cán bộ)
                            </span>
                        )}{' '}
                        | Tổng công hưởng lương: <b className="text-emerald-700">{matrixData?.totalDeptAttendance?.luongThoiGian || 0} công</b>
                    </span>
                    <FullMonthOutboundToggleCheckbox
                        count={fullyTransferredOutCount}
                        checked={showFullMonthOutbound}
                        onChange={setShowFullMonthOutbound}
                    />
                </div>
                {canEditCurrentDept && (
                    <Button
                        type="primary"
                        size="small"
                        icon={<CalendarOutlined />}
                        onClick={() => setPlanModalOpen(true)}
                        className="bg-indigo-600 hover:bg-indigo-500 font-medium text-xs shadow-xs"
                    >
                        📋 Lập Kế Hoạch Chấm Công
                    </Button>
                )}
            </div>
            <AssignmentTabFilterBar
                totalInbound={totalInbound}
                relevantInbound={relevantInbound}
                hiddenOtherCount={hiddenOtherCount}
                showOtherAssignments={showOtherAssignments}
                onToggleOtherAssignments={setShowOtherAssignments}
                tabLabel="Bảng Chấm Công"
            />
            <div ref={tableContainerRef}>
                <Table
                    columns={columns}
                    dataSource={visibleStaffList}
                    rowKey="staffId"
                    loading={loading}
                    pagination={false}
                    bordered
                    size="small"
                    className="attendance-matrix-table"
                    scroll={{ x: 1840 }}
                />
            </div>

            {/* Modal Lập Kế Hoạch Chấm Công Hàng Loạt */}
            <AttendancePlanModal
                open={planModalOpen}
                onClose={() => setPlanModalOpen(false)}
            />
        </div>
    );
}
