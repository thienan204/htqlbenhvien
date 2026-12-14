'use client';

import React, { useMemo, useState, useEffect } from 'react';
import { Card, Row, Col, Statistic, Table, Tabs, Tag, Button, Space, Tooltip, Empty, message } from 'antd';
import {
    LeftOutlined,
    RightOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    ShopOutlined,
    AimOutlined,
    CopyOutlined,
    DownloadOutlined,
    ReloadOutlined,
    CalendarOutlined,
    UserOutlined,
    TeamOutlined,
    ArrowLeftOutlined,
    HistoryOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { renderTextWithLinks } from '@/components/common/LinkifiedText';
import { VendorExternalStatusTag } from './VendorExternalStatusTag';
import { VendorSendHistoryBadge } from './VendorSendHistoryBadge';
import {
    BriefingTicketItem,
    DepartmentItem,
    StaffBriefingSeedUser,
    StaffWeeklyReportSummary,
    buildStaffBriefingText,
    computeWeeklyBriefingSummaries,
    exportWeeklyBriefingExcel,
    getHospitalWeekRange,
    getTicketResolvedTime,
    isTicketVendorOverdue,
} from '../utils/weeklyReportUtils';

interface WeeklyBriefingReportPanelProps {
    tickets: BriefingTicketItem[];
    itUsers?: StaffBriefingSeedUser[];
    departments?: DepartmentItem[];
    shiftMorningStart?: string;
    targetDepartment?: string;
    loading?: boolean;
    onRefresh?: () => void;
    onSelectTicket?: (ticket: BriefingTicketItem) => void;
    defaultStaffId?: string | null;
}

const INTERNAL_STATUS_MAP: Record<string, { label: string; color: string }> = {
    PENDING: { label: 'Chờ xử lý', color: 'default' },
    IN_PROGRESS: { label: 'Đang xử lý', color: 'processing' },
    PAUSED: { label: 'Tạm dừng', color: 'purple' },
    TRANSFERRING: { label: 'Chờ chuyển giao', color: 'cyan' },
    WAITING_VENDOR: { label: 'Chờ đối tác', color: 'orange' },
    RESOLVED: { label: 'Hoàn thành', color: 'success' },
};

export const WeeklyBriefingReportPanel: React.FC<WeeklyBriefingReportPanelProps> = ({
    tickets,
    itUsers = [],
    departments = [],
    shiftMorningStart = '07:00',
    targetDepartment = 'CNTT',
    loading = false,
    onRefresh,
    onSelectTicket,
    defaultStaffId = null,
}) => {
    const [weekOffset, setWeekOffset] = useState<number>(-1); // Mặc định: Tuần trước
    const [selectedStaffId, setSelectedStaffId] = useState<string | null>(defaultStaffId);
    const [activeViewTab, setActiveViewTab] = useState<'summary' | 'detail'>('summary');
    const [activeDetailTab, setActiveDetailTab] = useState<string>('completed');

    const weekRange = useMemo(
        () => getHospitalWeekRange(weekOffset, shiftMorningStart),
        [weekOffset, shiftMorningStart]
    );
    const startLabel = weekRange.start.format('DD/MM');
    const prevWeekStartMs = useMemo(() => weekRange.start.subtract(7, 'day').valueOf(), [weekRange]);
    const isViewingLastWeek = weekOffset === -1;
    const unfinishedTitleShort = isViewingLastWeek ? 'Tồn tuần vừa xong' : 'Chưa xong (Tuần)';
    const backlogTitleShort = `Tồn còn lại (< ${startLabel})`;

    const deptMap = useMemo(
        () => new Map(departments.map((d) => [d.ma_khoa, d.ten_khoa])),
        [departments]
    );

    const staffSummaries = useMemo(
        () => computeWeeklyBriefingSummaries(tickets, itUsers, weekRange),
        [tickets, itUsers, weekRange]
    );

    useEffect(() => {
        if (staffSummaries.length === 0) {
            setSelectedStaffId(null);
            return;
        }
        const exists = selectedStaffId && staffSummaries.some((s) => s.staffId === selectedStaffId);
        if (!exists) {
            const preferred = defaultStaffId && staffSummaries.find((s) => s.staffId === defaultStaffId);
            setSelectedStaffId(preferred ? preferred.staffId : staffSummaries[0].staffId);
        }
    }, [staffSummaries, selectedStaffId, defaultStaffId]);

    const selectedSummary: StaffWeeklyReportSummary | null = useMemo(() => {
        if (!selectedStaffId) return staffSummaries[0] || null;
        return staffSummaries.find((s) => s.staffId === selectedStaffId) || staffSummaries[0] || null;
    }, [staffSummaries, selectedStaffId]);

    const totals = useMemo(() => {
        const completedSet = new Set<string>();
        const unfinishedSet = new Set<string>();
        const vendorSet = new Set<string>();
        const vendorDoneSet = new Set<string>();
        const focusSet = new Set<string>();
        const backlogSet = new Set<string>();

        staffSummaries.forEach((s) => {
            s.completedInWeek.forEach((t) => completedSet.add(t.id));
            s.unfinishedTasks.forEach((t) => unfinishedSet.add(t.id));
            s.vendorTasks.forEach((t) => {
                vendorSet.add(t.id);
                if (
                    t.status === 'WAITING_VENDOR' &&
                    (t.vendorStatus === 'VENDOR_DONE' || t.dynamicFields?.vendorStatus === 'VENDOR_DONE')
                ) {
                    vendorDoneSet.add(t.id);
                }
            });
            s.focusTasks.forEach((t) => focusSet.add(t.id));
            s.backlogBeforeWeek.forEach((t) => backlogSet.add(t.id));
        });

        return {
            completed: completedSet.size,
            unfinished: unfinishedSet.size,
            vendor: vendorSet.size,
            vendorDoneReported: vendorDoneSet.size,
            focus: focusSet.size,
            backlog: backlogSet.size,
        };
    }, [staffSummaries]);

    const handleCopyStaffReport = () => {
        if (!selectedSummary) return;
        const text = buildStaffBriefingText(selectedSummary, weekRange, deptMap);
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
            navigator.clipboard
                .writeText(text)
                .then(() => message.success(`Đã sao chép báo cáo tuần của ${selectedSummary.staffName}!`))
                .catch(() => message.error('Không thể sao chép báo cáo'));
        }
    };

    const handleExportExcel = () => {
        if (staffSummaries.length === 0) {
            message.warning('Không có dữ liệu trong tuần đã chọn để xuất Excel');
            return;
        }
        exportWeeklyBriefingExcel(staffSummaries, weekRange, deptMap, targetDepartment);
        message.success('Đã xuất file Excel báo cáo giao ban tuần!');
    };

    const summaryColumns = [
        {
            title: 'Nhân viên',
            dataIndex: 'staffName',
            key: 'staffName',
            render: (_: unknown, record: StaffWeeklyReportSummary) => (
                <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`font-semibold text-xs sm:text-sm ${record.staffId === selectedSummary?.staffId ? 'text-blue-700' : 'text-slate-800'}`}>
                        {record.staffName}
                    </span>
                    {record.isLeader && <Tag color="purple" className="m-0 text-[10px] px-1.5 py-0">Lãnh đạo</Tag>}
                    {record.isTeamLeader && <Tag color="blue" className="m-0 text-[10px] px-1.5 py-0">Tổ trưởng</Tag>}
                </div>
            ),
        },
        {
            title: 'Hoàn thành (Tuần)',
            key: 'completed',
            align: 'center' as const,
            width: 130,
            render: (_: unknown, record: StaffWeeklyReportSummary) => (
                <Tag color={record.completedInWeek.length > 0 ? 'success' : 'default'} className="m-0 font-bold text-xs px-2">
                    ✅ {record.completedInWeek.length}
                </Tag>
            ),
        },
        {
            title: unfinishedTitleShort,
            key: 'unfinished',
            align: 'center' as const,
            width: 140,
            render: (_: unknown, record: StaffWeeklyReportSummary) => (
                <Tag color={record.unfinishedTasks.length > 0 ? 'error' : 'default'} className="m-0 font-bold text-xs px-2">
                    ⏳ {record.unfinishedTasks.length}
                </Tag>
            ),
        },
        {
            title: 'Gửi ngoài (Tuần)',
            key: 'vendor',
            align: 'center' as const,
            width: 155,
            render: (_: unknown, record: StaffWeeklyReportSummary) => (
                <div className="flex items-center justify-center gap-1 flex-wrap">
                    <Tag color={record.vendorTasks.length > 0 ? 'orange' : 'default'} className="m-0 font-bold text-xs px-2">
                        🏢 {record.vendorTasks.length}
                    </Tag>
                    {record.vendorDoneReportedCount > 0 && (
                        <Tooltip title="Đối tác báo đã xử lý xong, chờ BV nghiệm thu">
                            <Tag color="success" className="m-0 text-[10px] px-1">
                                ✅ {record.vendorDoneReportedCount}
                            </Tag>
                        </Tooltip>
                    )}
                    {record.vendorOverdueCount > 0 && (
                        <Tooltip title="Việc gửi ngoài quá hạn hẹn trả">
                            <Tag color="error" className="m-0 text-[10px] px-1">
                                ⚠️ {record.vendorOverdueCount}
                            </Tag>
                        </Tooltip>
                    )}
                </div>
            ),
        },
        {
            title: 'Tập trung (Tuần)',
            key: 'focus',
            align: 'center' as const,
            width: 125,
            render: (_: unknown, record: StaffWeeklyReportSummary) => (
                <Tag color={record.focusTasks.length > 0 ? 'gold' : 'default'} className="m-0 font-semibold text-xs px-2">
                    🎯 {record.focusTasks.length}
                </Tag>
            ),
        },
        {
            title: (
                <Tooltip title={`Toàn bộ việc còn lại từ trước 07:00 ${startLabel} đến nay vẫn chưa xong`}>
                    <span className="cursor-help text-amber-800">📌 {backlogTitleShort}</span>
                </Tooltip>
            ),
            key: 'backlog',
            align: 'center' as const,
            width: 155,
            render: (_: unknown, record: StaffWeeklyReportSummary) => (
                <Tag color={record.backlogBeforeWeek.length > 0 ? 'volcano' : 'default'} className="m-0 font-bold text-xs px-2">
                    📌 {record.backlogBeforeWeek.length}
                </Tag>
            ),
        },
        {
            title: 'TG TB',
            dataIndex: 'avgProcessDisplay',
            key: 'avgProcessDisplay',
            align: 'right' as const,
            width: 85,
            render: (val: string) => <span className="text-xs text-slate-600 font-medium">{val}</span>,
        },
    ];

    const buildDetailColumns = (mode: 'completed' | 'unfinished' | 'vendor' | 'focus' | 'backlog') => [
        {
            title: 'Sự cố / Công việc',
            key: 'issue',
            width: 300,
            render: (_: unknown, record: BriefingTicketItem) => {
                const createdMs = dayjs(record.createdAt).valueOf();
                const isClearedFromOldWeek = mode === 'completed' && createdMs < weekRange.start.valueOf();
                const isBacklogFromLastWeek =
                    mode === 'backlog' &&
                    weekOffset === 0 &&
                    createdMs >= prevWeekStartMs &&
                    createdMs < weekRange.start.valueOf();
                return (
                    <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <Tag color={record.category === 'HARDWARE' ? 'cyan' : 'blue'} className="m-0 text-[10px]">
                                {record.category === 'HARDWARE' ? 'Phần cứng' : 'Phần mềm'}
                            </Tag>
                            {record.isFocusTask && (
                                <Tag color="gold" className="m-0 text-[10px] font-semibold">🎯 Tập trung</Tag>
                            )}
                            {isClearedFromOldWeek && (
                                <Tag color="purple" className="m-0 text-[10px] font-semibold">📌 Xử lý tồn cũ</Tag>
                            )}
                            {isBacklogFromLastWeek && (
                                <Tag color="orange" className="m-0 text-[10px] font-semibold">📌 Tồn tuần vừa xong</Tag>
                            )}
                            {record.ma_ba && (
                                <Tag color="geekblue" className="m-0 text-[10px] font-mono">{record.ma_ba}</Tag>
                            )}
                        </div>
                        <div className="text-xs sm:text-sm font-medium text-slate-800 break-words [overflow-wrap:anywhere]">
                            {renderTextWithLinks(record.ten_loi)}
                        </div>
                        {record.it_note && (
                            <div className="text-[11px] text-slate-500 bg-slate-50 px-2 py-1 rounded border border-slate-100 break-words [overflow-wrap:anywhere]">
                                <strong>CNTT:</strong> {renderTextWithLinks(record.it_note)}
                            </div>
                        )}
                    </div>
                );
            },
        },
        {
            title: 'Khoa/Phòng',
            key: 'dept',
            width: 155,
            render: (_: unknown, record: BriefingTicketItem) => (
                <span className="text-xs font-medium text-slate-700">
                    {record.ten_khoa || deptMap.get(record.ma_khoa) || record.ma_khoa}
                </span>
            ),
        },
        ...(mode === 'vendor' || mode === 'backlog'
            ? [
                  {
                      title: 'Đối tác & Phản hồi',
                      key: 'vendor',
                      width: 210,
                      render: (_: unknown, record: BriefingTicketItem) => {
                          if (!record.vendorName && record.status !== 'WAITING_VENDOR') {
                              return <span className="text-xs text-slate-400 italic">Xử lý nội bộ</span>;
                          }
                          const vResp =
                              record.vendorResponse ||
                              record.dynamicFields?.vendorResponse ||
                              record.dynamicFields?.['Phản hồi của đối tác'];
                          return (
                              <div className="space-y-1 text-xs">
                                  <div className="font-semibold text-amber-900">
                                      🏢 {record.vendorName || 'Đối tác ngoài'}
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                      <VendorExternalStatusTag ticket={record} compact />
                                      <VendorSendHistoryBadge ticket={record} />
                                  </div>
                                  {record.vendorExpectedReturnAt && (
                                      <div className={`text-[11px] ${isTicketVendorOverdue(record) ? 'text-red-600 font-bold' : 'text-slate-500'}`}>
                                          Hạn: {dayjs(record.vendorExpectedReturnAt).format('DD/MM/YYYY')}
                                      </div>
                                  )}
                                  {vResp && (
                                      <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 break-words [overflow-wrap:anywhere]">
                                          💬 {renderTextWithLinks(String(vResp))}
                                      </div>
                                  )}
                              </div>
                          );
                      },
                  },
              ]
            : []),
        {
            title: 'Trạng thái & Thời gian',
            key: 'time',
            width: 175,
            render: (_: unknown, record: BriefingTicketItem) => {
                const st = INTERNAL_STATUS_MAP[record.status] || { label: record.status, color: 'default' };
                const resolvedAt = getTicketResolvedTime(record);
                const ageDays = Math.max(0, dayjs().diff(dayjs(record.createdAt), 'day'));
                return (
                    <div className="space-y-1 text-xs">
                        <div className="flex items-center gap-1 flex-wrap">
                            <Tag color={st.color} className="m-0 font-semibold">{st.label}</Tag>
                            {mode === 'backlog' && ageDays > 0 && (
                                <Tag color="volcano" className="m-0 text-[10px] font-bold">Tồn {ageDays} ngày</Tag>
                            )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                            Tạo: {dayjs(record.createdAt).format('DD/MM/YY HH:mm')}
                        </div>
                        {resolvedAt && (
                            <div className="text-[11px] text-emerald-700 font-medium">
                                Xong: {dayjs(resolvedAt).format('DD/MM/YY HH:mm')}
                            </div>
                        )}
                    </div>
                );
            },
        },
        ...(onSelectTicket
            ? [
                  {
                      title: 'Xem',
                      key: 'view',
                      width: 65,
                      align: 'center' as const,
                      render: (_: unknown, record: BriefingTicketItem) => (
                          <Button size="small" type="link" onClick={() => onSelectTicket(record)} className="text-xs px-1">
                              Mở
                          </Button>
                      ),
                  },
              ]
            : []),
    ];

    return (
        <div className="space-y-4">
            {/* Thanh chọn tuần giao ban & thao tác */}
            <Card className="rounded-2xl border-slate-200 shadow-2xs" styles={{ body: { padding: '14px 16px' } }}>
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-800 px-3 py-1.5 rounded-xl border border-blue-200 text-xs font-bold">
                            <CalendarOutlined />
                            <span>{weekRange.shortTitle}</span>
                        </div>
                        <span className="text-xs sm:text-sm font-medium text-slate-700 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200">
                            {weekRange.label}
                        </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <Space.Compact size="small">
                            <Button icon={<LeftOutlined />} onClick={() => setWeekOffset((w) => w - 1)}>
                                Lùi tuần
                            </Button>
                            <Button
                                type={weekOffset === -1 ? 'primary' : 'default'}
                                onClick={() => setWeekOffset(-1)}
                            >
                                Tuần trước
                            </Button>
                            <Button
                                type={weekOffset === 0 ? 'primary' : 'default'}
                                onClick={() => setWeekOffset(0)}
                            >
                                Tuần này
                            </Button>
                            <Button
                                disabled={weekOffset >= 0}
                                onClick={() => setWeekOffset((w) => w + 1)}
                            >
                                Tới tuần <RightOutlined />
                            </Button>
                        </Space.Compact>

                        {onRefresh && (
                            <Button size="small" icon={<ReloadOutlined spin={loading} />} onClick={onRefresh}>
                                Làm mới
                            </Button>
                        )}

                        <Button
                            size="small"
                            type="primary"
                            icon={<DownloadOutlined />}
                            onClick={handleExportExcel}
                            className="!bg-emerald-600 hover:!bg-emerald-700 !border-emerald-600"
                        >
                            Xuất Excel
                        </Button>
                    </div>
                </div>
            </Card>

            {/* 5 thẻ KPI: 4 chỉ số TRONG TUẦN + 1 chỉ số TỒN TỪ TUẦN TRƯỚC */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <Card className="rounded-xl border-emerald-200 bg-emerald-50/50 shadow-2xs" styles={{ body: { padding: '14px' } }}>
                    <Statistic
                        title={<span className="text-xs font-semibold text-emerald-800">Hoàn thành (Tuần)</span>}
                        value={totals.completed}
                        prefix={<CheckCircleOutlined className="text-emerald-600" />}
                        styles={{ content: { color: '#059669', fontWeight: 'bold', fontSize: 22 } }}
                    />
                </Card>
                <Card className="rounded-xl border-rose-200 bg-rose-50/50 shadow-2xs" styles={{ body: { padding: '14px' } }}>
                    <Statistic
                        title={<span className="text-xs font-semibold text-rose-800">{unfinishedTitleShort}</span>}
                        value={totals.unfinished}
                        prefix={<ClockCircleOutlined className="text-rose-600" />}
                        styles={{ content: { color: '#e11d48', fontWeight: 'bold', fontSize: 22 } }}
                    />
                </Card>
                <Card className="rounded-xl border-amber-200 bg-amber-50/50 shadow-2xs" styles={{ body: { padding: '14px' } }}>
                    <Statistic
                        title={<span className="text-xs font-semibold text-amber-800">Gửi ngoài (Trong tuần)</span>}
                        value={totals.vendor}
                        prefix={<ShopOutlined className="text-amber-600" />}
                        styles={{ content: { color: '#d97706', fontWeight: 'bold', fontSize: 22 } }}
                        suffix={
                            totals.vendorDoneReported > 0 ? (
                                <span className="text-[11px] font-semibold text-emerald-700 ml-1">
                                    ({totals.vendorDoneReported} xong)
                                </span>
                            ) : undefined
                        }
                    />
                </Card>
                <Card className="rounded-xl border-indigo-200 bg-indigo-50/50 shadow-2xs" styles={{ body: { padding: '14px' } }}>
                    <Statistic
                        title={<span className="text-xs font-semibold text-indigo-800">Tập trung (Trong tuần)</span>}
                        value={totals.focus}
                        prefix={<AimOutlined className="text-indigo-600" />}
                        styles={{ content: { color: '#4f46e5', fontWeight: 'bold', fontSize: 22 } }}
                    />
                </Card>
                <Card className="col-span-2 sm:col-span-1 rounded-xl border-orange-300 bg-orange-50/70 shadow-2xs" styles={{ body: { padding: '14px' } }}>
                    <Statistic
                        title={<span className="text-xs font-semibold text-orange-900">📌 {backlogTitleShort}</span>}
                        value={totals.backlog}
                        prefix={<HistoryOutlined className="text-orange-600" />}
                        styles={{ content: { color: '#c2410c', fontWeight: 'bold', fontSize: 22 } }}
                    />
                </Card>
            </div>

            {/* 2 Tab chính trên cùng (Chuẩn Tabs type="card"): Bảng tổng hợp nhân viên | Chi tiết từng nhân viên */}
            <Tabs
                type="card"
                activeKey={activeViewTab}
                onChange={(key) => setActiveViewTab(key as 'summary' | 'detail')}
                tabBarExtraContent={
                    activeViewTab === 'summary' ? (
                        <span className="text-xs text-slate-500 hidden sm:inline">
                            💡 Bấm trực tiếp vào nhân viên trong bảng để mở chi tiết báo cáo
                        </span>
                    ) : selectedSummary ? (
                        <Button
                            size="small"
                            type="default"
                            icon={<CopyOutlined />}
                            onClick={handleCopyStaffReport}
                            className="text-xs font-medium text-blue-700 border-blue-300 bg-blue-50 hover:!bg-blue-100"
                        >
                            Copy báo cáo đọc họp / Zalo
                        </Button>
                    ) : null
                }
                items={[
                    {
                        key: 'summary',
                        label: (
                            <span className="flex items-center gap-1.5 font-semibold px-1">
                                <TeamOutlined />
                                <span>Tổng hợp theo Nhân viên ({staffSummaries.length})</span>
                            </span>
                        ),
                        children: (
                            <Card
                                className="rounded-2xl border-slate-200 shadow-2xs overflow-hidden"
                                styles={{ body: { padding: 0 } }}
                            >
                                <Table
                                    dataSource={staffSummaries}
                                    columns={summaryColumns}
                                    rowKey="staffId"
                                    pagination={false}
                                    size="small"
                                    scroll={{ x: 760 }}
                                    onRow={(record) => ({
                                        onClick: () => {
                                            setSelectedStaffId(record.staffId);
                                            setActiveViewTab('detail');
                                        },
                                        className: `cursor-pointer transition-colors ${
                                            record.staffId === selectedSummary?.staffId ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                                        }`,
                                    })}
                                />
                            </Card>
                        ),
                    },
                    {
                        key: 'detail',
                        label: (
                            <span className="flex items-center gap-1.5 font-semibold px-1">
                                <UserOutlined />
                                <span>Chi tiết: {selectedSummary ? selectedSummary.staffName : 'Nhân viên'}</span>
                            </span>
                        ),
                        children: selectedSummary ? (
                            <Card
                                className="rounded-2xl border-blue-200 shadow-xs"
                                styles={{ body: { padding: '14px 16px' } }}
                            >
                                {/* Thanh chuyển nhanh giữa các nhân viên ngay trên đỉnh */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <Button
                                            size="small"
                                            icon={<ArrowLeftOutlined />}
                                            onClick={() => setActiveViewTab('summary')}
                                            className="text-xs font-medium"
                                        >
                                            Bảng tổng hợp
                                        </Button>
                                        <span className="text-slate-300 mx-0.5">|</span>
                                        {staffSummaries.map((s) => {
                                            const isCurrent = s.staffId === selectedSummary.staffId;
                                            return (
                                                <Button
                                                    key={s.staffId}
                                                    size="small"
                                                    type={isCurrent ? 'primary' : 'default'}
                                                    onClick={() => setSelectedStaffId(s.staffId)}
                                                    className={`text-xs rounded-lg ${isCurrent ? 'font-semibold' : 'text-slate-600'}`}
                                                >
                                                    {s.staffName}
                                                </Button>
                                            );
                                        })}
                                    </div>
                                    <Tag color="blue" className="m-0 text-xs">{weekRange.shortTitle}</Tag>
                                </div>

                                <Tabs
                                    type="card"
                                    activeKey={activeDetailTab}
                                    onChange={setActiveDetailTab}
                                    items={[
                                        {
                                            key: 'completed',
                                            label: `✅ Hoàn thành (${selectedSummary.completedInWeek.length})`,
                                            children: selectedSummary.completedInWeek.length > 0 ? (
                                                <Table
                                                    dataSource={selectedSummary.completedInWeek}
                                                    columns={buildDetailColumns('completed')}
                                                    rowKey="id"
                                                    size="small"
                                                    pagination={{ pageSize: 8, hideOnSinglePage: true }}
                                                    scroll={{ x: 650 }}
                                                />
                                            ) : (
                                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc hoàn thành trong khung tuần này" />
                                            ),
                                        },
                                        {
                                            key: 'unfinished',
                                            label: `⏳ ${unfinishedTitleShort} (${selectedSummary.unfinishedTasks.length})`,
                                            children: selectedSummary.unfinishedTasks.length > 0 ? (
                                                <Table
                                                    dataSource={selectedSummary.unfinishedTasks}
                                                    columns={buildDetailColumns('unfinished')}
                                                    rowKey="id"
                                                    size="small"
                                                    pagination={{ pageSize: 8, hideOnSinglePage: true }}
                                                    scroll={{ x: 650 }}
                                                />
                                            ) : (
                                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có công việc mới phát sinh trong tuần đang dở dang" />
                                            ),
                                        },
                                        {
                                            key: 'vendor',
                                            label: `🏢 Gửi ngoài tuần (${selectedSummary.vendorTasks.length})`,
                                            children: selectedSummary.vendorTasks.length > 0 ? (
                                                <Table
                                                    dataSource={selectedSummary.vendorTasks}
                                                    columns={buildDetailColumns('vendor')}
                                                    rowKey="id"
                                                    size="small"
                                                    pagination={{ pageSize: 8, hideOnSinglePage: true }}
                                                    scroll={{ x: 820 }}
                                                />
                                            ) : (
                                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc gửi đối tác ngoài phát sinh trong tuần" />
                                            ),
                                        },
                                        {
                                            key: 'focus',
                                            label: `🎯 Tập trung tuần (${selectedSummary.focusTasks.length})`,
                                            children: selectedSummary.focusTasks.length > 0 ? (
                                                <Table
                                                    dataSource={selectedSummary.focusTasks}
                                                    columns={buildDetailColumns('focus')}
                                                    rowKey="id"
                                                    size="small"
                                                    pagination={{ pageSize: 8, hideOnSinglePage: true }}
                                                    scroll={{ x: 650 }}
                                                />
                                            ) : (
                                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có nhiệm vụ tập trung phát sinh trong tuần" />
                                            ),
                                        },
                                        {
                                            key: 'backlog',
                                            label: `📌 ${backlogTitleShort} (${selectedSummary.backlogBeforeWeek.length})`,
                                            children: selectedSummary.backlogBeforeWeek.length > 0 ? (
                                                <Table
                                                    dataSource={selectedSummary.backlogBeforeWeek}
                                                    columns={buildDetailColumns('backlog')}
                                                    rowKey="id"
                                                    size="small"
                                                    pagination={{ pageSize: 8, hideOnSinglePage: true }}
                                                    scroll={{ x: 820 }}
                                                />
                                            ) : (
                                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Không còn công việc tồn đọng trước ${startLabel}!`} />
                                            ),
                                        },
                                    ]}
                                />
                            </Card>
                        ) : (
                            <Empty description="Chưa có dữ liệu nhân viên" />
                        ),
                    },
                ]}
            />
        </div>
    );
};
