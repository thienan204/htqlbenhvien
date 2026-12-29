'use client';

import React from 'react';
import { Checkbox, Switch, Tag, Tooltip } from 'antd';
import { SwapOutlined } from '@ant-design/icons';

export interface AssignmentWindowClient {
    memberId: string;
    decisionId: string;
    decisionNumber: string;
    title: string;
    issuedDate?: string | null;
    assignmentType: string;
    sessionScope: string;
    targetDeptCode: string;
    targetDeptName: string;
    homeDeptCode: string;
    homeDeptName: string;
    startDate: string;
    endDate: string;
    applicableMonths?: string[] | null;
    dutyStation?: string | null;
    startTime?: string | null;
    endTime?: string | null;
}

function formatMonthsShort(months?: string[] | null): string {
    if (!months || months.length === 0) return '';
    const years = new Set(months.map(m => m.slice(0, 4)));
    if (years.size === 1) {
        return `Tháng ${months.map(m => parseInt(m.slice(5, 7), 10)).join(', ')}`;
    }
    return months.map(m => `T${parseInt(m.slice(5, 7), 10)}/${m.slice(0, 4)}`).join(', ');
}

export interface AssignmentTagRecord {
    isTransferredIn?: boolean;
    homeDeptCode?: string;
    homeDeptName?: string;
    inboundWindows?: AssignmentWindowClient[];
    outboundWindows?: AssignmentWindowClient[];
    showOnTabs?: {
        ATTENDANCE: boolean;
        DUTY: boolean;
        COMPENSATORY: boolean;
        OVERTIME: boolean;
        HAZARD: boolean;
    };
    dayLocks?: Record<number, {
        attBlockedBy?: string;
        attBlockedDept?: string;
        dutyBlockedBy?: string;
        dutyBlockedDept?: string;
        outsideAttInbound?: boolean;
        outsideDutyInbound?: boolean;
    }>;
    attendanceMap?: Record<number, any>;
    dutyMap?: Record<number, any>;
    overtimeMap?: Record<number, any>;
    hazardMap?: Record<number, any>;
}

export const AssignmentStaffTag: React.FC<{ record: AssignmentTagRecord }> = ({ record }) => {
    const inbound = record.inboundWindows || [];
    const outbound = record.outboundWindows || [];

    if (!record.isTransferredIn && outbound.length === 0) return null;

    return (
        <div className="flex flex-wrap gap-1 mt-0.5">
            {record.isTransferredIn && (
                <Tooltip
                    title={
                        <div className="text-xs space-y-1">
                            <div className="font-bold text-sky-300">Cán bộ tăng cường từ {record.homeDeptName || record.homeDeptCode}</div>
                            {inbound.map(w => {
                                const mLabel = w.applicableMonths?.length ? formatMonthsShort(w.applicableMonths) : `${w.startDate} → ${w.endDate}`;
                                return (
                                    <div key={w.memberId}>
                                        • QĐ <b>{w.decisionNumber}</b> ({mLabel})
                                        {w.dutyStation ? ` · PK: ${w.dutyStation}` : ''}
                                        {w.startTime && w.endTime ? ` [${w.startTime}-${w.endTime}]` : ''}
                                    </div>
                                );
                            })}
                        </div>
                    }
                >
                    <Tag color="blue" className="m-0 text-[10px] px-1 py-0 leading-4 font-semibold cursor-help">
                        Từ {record.homeDeptName || record.homeDeptCode}
                    </Tag>
                </Tooltip>
            )}

            {outbound.length > 0 && (
                <Tooltip
                    title={
                        <div className="text-xs space-y-1">
                            <div className="font-bold text-purple-300">Đang có Quyết định tăng cường đi khoa khác:</div>
                            {outbound.map(w => {
                                const mLabel = w.applicableMonths?.length ? formatMonthsShort(w.applicableMonths) : `${w.startDate} → ${w.endDate}`;
                                return (
                                    <div key={w.memberId}>
                                        • Đến <b>{w.targetDeptName}</b> — QĐ <b>{w.decisionNumber}</b> ({mLabel})
                                        {w.dutyStation ? ` · PK: ${w.dutyStation}` : ''}
                                    </div>
                                );
                            })}
                        </div>
                    }
                >
                    <Tag color="purple" className="m-0 text-[10px] px-1 py-0 leading-4 font-semibold cursor-help">
                        Đi {outbound.map(w => w.targetDeptName).join(', ')}
                    </Tag>
                </Tooltip>
            )}
        </div>
    );
};

interface AssignmentTabFilterBarProps {
    totalInbound: number;
    relevantInbound: number;
    hiddenOtherCount: number;
    showOtherAssignments: boolean;
    onToggleOtherAssignments: (checked: boolean) => void;
    tabLabel: string;
}

export const AssignmentTabFilterBar: React.FC<AssignmentTabFilterBarProps> = ({
    totalInbound,
    relevantInbound,
    hiddenOtherCount,
    showOtherAssignments,
    onToggleOtherAssignments,
    tabLabel,
}) => {
    if (totalInbound <= 0 && hiddenOtherCount <= 0) return null;

    return (
        <div className="mb-2 px-2.5 py-1.5 bg-sky-50/80 border border-sky-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-sky-900">
                <SwapOutlined className="text-sky-600" />
                <span>
                    Đang hiển thị <b>{relevantInbound}</b> cán bộ tăng cường theo QĐ phù hợp với <b>{tabLabel}</b>
                    {hiddenOtherCount > 0 && !showOtherAssignments && (
                        <span className="text-slate-500 ml-1">
                            (đã ẩn <b>{hiddenOtherCount}</b> cán bộ tăng cường thuộc loại QĐ khác để bảng gọn gàng)
                        </span>
                    )}
                </span>
            </div>

            {hiddenOtherCount > 0 && (
                <label className="flex items-center gap-1.5 cursor-pointer select-none text-sky-800 font-medium">
                    <Switch
                        size="small"
                        checked={showOtherAssignments}
                        onChange={onToggleOtherAssignments}
                    />
                    <span>Hiện cả tăng cường khác bảng (chỉ xem)</span>
                </label>
            )}
        </div>
    );
};

export type AssignmentTabKey = 'ATTENDANCE' | 'DUTY' | 'COMPENSATORY' | 'OVERTIME' | 'HAZARD';

export function isStaffFullyTransferredOutOnTab(
    staff: AssignmentTagRecord,
    tabKey: AssignmentTabKey,
    daysInMonth: number
): boolean {
    if (staff.isTransferredIn) return false;
    if (!daysInMonth || daysInMonth <= 0) return false;
    if (!staff.outboundWindows || staff.outboundWindows.length === 0) return false;
    if (!staff.dayLocks) return false;

    if (tabKey === 'COMPENSATORY') return false;

    if (tabKey === 'DUTY') {
        const hasFullSecondment = staff.outboundWindows.some(w => w.assignmentType === 'FULL_SECONDMENT');
        if (!hasFullSecondment) return false;
        if (Object.keys(staff.dutyMap || {}).length > 0) return false;
        for (let d = 1; d <= daysInMonth; d++) {
            if (!staff.dayLocks[d]?.dutyBlockedBy) return false;
        }
        return true;
    }

    if (tabKey === 'ATTENDANCE' && Object.keys(staff.attendanceMap || {}).length > 0) return false;
    if (tabKey === 'OVERTIME' && Object.keys(staff.overtimeMap || {}).length > 0) return false;
    if (tabKey === 'HAZARD' && Object.keys(staff.hazardMap || {}).length > 0) return false;

    for (let d = 1; d <= daysInMonth; d++) {
        if (!staff.dayLocks[d]?.attBlockedBy) return false;
    }
    return true;
}

export function computeAssignmentTabFilter<T extends AssignmentTagRecord>(
    list: T[],
    tabKey: AssignmentTabKey,
    showOtherAssignments: boolean,
    options?: {
        showFullMonthOutbound?: boolean;
        daysInMonth?: number;
    }
): {
    visibleStaffList: T[];
    totalInbound: number;
    relevantInbound: number;
    hiddenOtherCount: number;
    fullyTransferredOutCount: number;
} {
    const showFullMonthOutbound = options?.showFullMonthOutbound ?? false;
    const daysInMonth = options?.daysInMonth ?? 0;

    let totalInbound = 0;
    let relevantInbound = 0;
    let fullyTransferredOutCount = 0;

    const visibleStaffList: T[] = [];

    for (const s of list) {
        if (s.isTransferredIn) {
            totalInbound++;
            const relevant = s.showOnTabs?.[tabKey] !== false;
            if (relevant) relevantInbound++;
            if (showOtherAssignments || relevant) {
                visibleStaffList.push(s);
            }
            continue;
        }

        const isFullOut = daysInMonth > 0 && isStaffFullyTransferredOutOnTab(s, tabKey, daysInMonth);
        if (isFullOut) {
            fullyTransferredOutCount++;
            if (!showFullMonthOutbound) continue;
        }
        visibleStaffList.push(s);
    }

    const hiddenOtherCount = Math.max(0, totalInbound - relevantInbound);

    return {
        visibleStaffList,
        totalInbound,
        relevantInbound,
        hiddenOtherCount,
        fullyTransferredOutCount,
    };
}

export const FullMonthOutboundToggleCheckbox: React.FC<{
    count: number;
    checked: boolean;
    onChange: (checked: boolean) => void;
}> = ({ count, checked, onChange }) => {
    if (count <= 0) return null;
    return (
        <Tooltip title="Mặc định ẩn cán bộ đã đi tăng cường/biệt phái cả tháng sang khoa khác (0 công tại khoa gốc). Tích chọn để xem lại khi cần đối soát.">
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-purple-50 border border-purple-200 ml-1">
                <Checkbox
                    checked={checked}
                    onChange={e => onChange(e.target.checked)}
                    className="text-xs font-medium text-purple-800"
                >
                    Hiện CB đi tăng cường cả tháng (<b>{count}</b>)
                </Checkbox>
            </span>
        </Tooltip>
    );
};
