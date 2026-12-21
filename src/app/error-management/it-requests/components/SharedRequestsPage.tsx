'use client';

import React, { useState, useMemo, useEffect, useRef, Suspense } from 'react';
import { Card, Segmented, message, Modal, DatePicker, Button, Tooltip, Select, Dropdown, Checkbox, Drawer, Tabs } from 'antd';
import { CalendarOutlined, AppstoreOutlined, TableOutlined, LayoutOutlined, DesktopOutlined, DownOutlined, MessageOutlined, FileTextOutlined, BankOutlined, AimOutlined, CloseOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';

import { TicketHeader } from './TicketHeader';
import { TicketTable } from './TicketTable';
import { TicketActionModal } from './TicketActionModal';
import { EditTicketModal } from './EditTicketModal';
import { TicketChatModal } from './TicketChatModal';
import { NotificationSettingsModal } from './NotificationSettingsModal';
import { DepartmentStaffStatusStrip } from './DepartmentStaffStatusStrip';
import { WeeklyBriefingReportPanel } from './WeeklyBriefingReportPanel';
import { XmlBatchDetailModal } from './XmlBatchDetailModal';
import XmlErrorManager from '@/components/error-management/XmlErrorManager';
import { useITMasterData, ShiftHoursConfig } from '../hooks/useITMasterData';
import { useTickets } from '../hooks/useTickets';
import { Ticket } from '../types';
import {
    TicketSourceGroup,
    XmlInAppTabTarget,
    getTicketSourceGroup,
    isUnfinishedTicket,
    isXmlTicket,
    openXmlErrorDestination,
} from '../utils/xmlTicketUtils';
import { getVendorStatusMeta } from '@/lib/vendorStatus';
import { getBasePath } from '@/utils/config';

interface SharedRequestsPageProps {
    targetDepartment: string;
    createPath: string;
}

// Trích xuất Giờ & Phút từ chuỗi HH:mm
const parseHourMinute = (timeStr?: string, defaultHour = 7, defaultMinute = 0): { hour: number; minute: number } => {
    if (!timeStr) return { hour: defaultHour, minute: defaultMinute };
    const parts = timeStr.trim().split(':');
    if (parts.length < 2) return { hour: defaultHour, minute: defaultMinute };
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    return {
        hour: Number.isFinite(h) ? h : defaultHour,
        minute: Number.isFinite(m) ? m : defaultMinute
    };
};

// Helper tạo khoảng thời gian Hành chính (Lấy động từ cấu hình ca sáng & ca chiều, mặc định 07:00 - 17:00)
const getOfficeHoursRange = (shiftHours?: ShiftHoursConfig): [Dayjs, Dayjs] => {
    const startHM = parseHourMinute(shiftHours?.morningStartTime, 7, 0);
    const endHM = parseHourMinute(shiftHours?.afternoonEndTime, 17, 0);
    const start = dayjs().hour(startHM.hour).minute(startHM.minute).second(0).millisecond(0);
    const end = dayjs().hour(endHM.hour).minute(endHM.minute).second(0).millisecond(0);
    return [start, end];
};

// Helper tạo khoảng thời gian Ca trực 24h Bệnh viện (Lấy động theo giờ bắt đầu ca sáng đến sáng hôm sau)
const getHospitalDutyRange = (shiftHours?: ShiftHoursConfig): [Dayjs, Dayjs] => {
    const now = dayjs();
    const startHM = parseHourMinute(shiftHours?.morningStartTime, 7, 0);
    const startHour = startHM.hour;
    const startMinute = startHM.minute;
    const isBeforeDutyStartToday = now.hour() < startHour || (now.hour() === startHour && now.minute() < startMinute);

    let start: Dayjs;
    let end: Dayjs;
    if (isBeforeDutyStartToday) {
        start = now.subtract(1, 'day').hour(startHour).minute(startMinute).second(0).millisecond(0);
        end = now.hour(startHour).minute(startMinute).second(0).millisecond(0);
    } else {
        start = now.hour(startHour).minute(startMinute).second(0).millisecond(0);
        end = now.add(1, 'day').hour(startHour).minute(startMinute).second(0).millisecond(0);
    }
    return [start, end];
};

export function SharedRequestsPage({ targetDepartment, createPath }: SharedRequestsPageProps) {
    const router = useRouter();
    const { user, hasPermission } = useAuth();
    const isAdmin = user?.role === 'ADMIN' || user?.role === targetDepartment;
    const isManager = Boolean(
        user?.isManager ||
        user?.role === 'ADMIN' ||
        (user as any)?.isLeader ||
        (user as any)?.isDeptLeader ||
        (user as any)?.isITLeader
    );

    const [isActionModalVisible, setIsActionModalVisible] = useState(false);
    const [isEditModalVisible, setIsEditModalVisible] = useState(false);
    const [isChatVisible, setIsChatVisible] = useState(false);
    const [isSettingsVisible, setIsSettingsVisible] = useState(false);
    const [isWeeklyBriefingVisible, setIsWeeklyBriefingVisible] = useState(false);
    const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
    const [filterMode, setFilterMode] = useState<'ALL' | 'MINE' | 'UNASSIGNED'>('ALL');
    const [statusFilter, setStatusFilter] = useState<string>('ALL');
    const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(() => getOfficeHoursRange());
    const hasUserCustomizedDateRef = useRef(false);
    const isConfigInitializedRef = useRef(false);
    const [togglingAvailability, setTogglingAvailability] = useState(false);
    const [viewMode, setViewMode] = useState<'AUTO' | 'CARD' | 'TABLE'>('AUTO');
    const [onlyUnread, setOnlyUnread] = useState(false);
    const [onlyUnfinished, setOnlyUnfinished] = useState(false);
    const [sourceFilter, setSourceFilter] = useState<'ALL' | TicketSourceGroup>('ALL');
    const [vendorStatusFilter, setVendorStatusFilter] = useState<'ALL' | 'IN_PROCESSING' | 'VENDOR_DONE'>('ALL');
    const [xmlBatchTarget, setXmlBatchTarget] = useState<{
        groupKey?: string;
        singleTicketId?: string;
        title: string;
    } | null>(null);
    const [xmlTabs, setXmlTabs] = useState<XmlInAppTabTarget[]>([]);
    const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<string>('REQUESTS');
    const [selectedStaffFilter, setSelectedStaffFilter] = useState<string | null>(null);
    const [staffStripRefreshKey, setStaffStripRefreshKey] = useState(0);

    const [togglingFocusMode, setTogglingFocusMode] = useState(false);

    const {
        itUsers,
        departments,
        assignmentMode,
        isAvailable,
        setIsAvailable,
        autoAssignDisabled,
        setAutoAssignDisabled,
        focusReason,
        setFocusReason,
        shiftHours,
        warningConfig,
        fetchITUsers
    } = useITMasterData(user, targetDepartment);

    // Tự động đồng bộ khung giờ từ cấu hình hệ thống khi vừa tải xong cấu hình lần đầu
    useEffect(() => {
        if (!hasUserCustomizedDateRef.current && shiftHours) {
            setDateRange(getOfficeHoursRange(shiftHours));
            isConfigInitializedRef.current = true;
        }
    }, [shiftHours]);

    // Xác định preset thời gian đang chọn (so sánh chính xác theo shiftHours từ cấu hình)
    const isOfficeHoursSelected = useMemo(() => {
        if (!dateRange || !dateRange[0] || !dateRange[1]) return false;
        const office = getOfficeHoursRange(shiftHours);
        return dateRange[0].isSame(office[0], 'minute') && dateRange[1].isSame(office[1], 'minute');
    }, [dateRange, shiftHours]);

    const isDutyShiftSelected = useMemo(() => {
        if (!dateRange || !dateRange[0] || !dateRange[1]) return false;
        const duty = getHospitalDutyRange(shiftHours);
        return dateRange[0].isSame(duty[0], 'minute') && dateRange[1].isSame(duty[1], 'minute');
    }, [dateRange, shiftHours]);

    const handleSelectTicket = (ticket: Ticket) => {
        setFilterMode('MINE');
        setStatusFilter('ALL');
        setSelectedTicket(ticket);
        setIsActionModalVisible(true);
    };

    const handleNavigateToMyTickets = () => {
        setFilterMode('MINE');
        setStatusFilter('PENDING');
        setIsActionModalVisible(false);
    };

    const {
        tickets,
        loading,
        fetchTickets,
        handleUpdateTicket,
        handleDeleteTicket,
        handleReceiveTicketById,
        handlePauseTicket,
        handleResumeTicket
    } = useTickets(user, isAdmin, targetDepartment, {
        onSelectTicket: handleSelectTicket,
        onNavigateToMyTickets: handleNavigateToMyTickets,
        onOpenChat: (ticket: Ticket) => {
            setSelectedTicket(ticket);
            setIsChatVisible(true);
        }
    });

    // Lắng nghe URL params tab/status từ thông báo Windows (chuyển sang danh sách việc của tôi chờ xử lý, không mở modal)
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const params = new URLSearchParams(window.location.search);
        const tab = params.get('tab');
        const status = params.get('status');
        if (tab === 'MINE') setFilterMode('MINE');
        if (status) setStatusFilter(status);
        if (tab || status) {
            setIsActionModalVisible(false);
            const url = new URL(window.location.href);
            url.searchParams.delete('tab');
            url.searchParams.delete('status');
            window.history.replaceState({}, '', url.toString());
        }
    }, []);

    // Tự động mở modal xử lý nếu URL có param ticketId hoặc highlight cụ thể
    useEffect(() => {
        if (typeof window === 'undefined' || tickets.length === 0) return;
        const params = new URLSearchParams(window.location.search);
        const ticketId = params.get('ticketId') || params.get('highlight');
        if (ticketId) {
            const found = tickets.find(t => t.id === ticketId);
            if (found) {
                handleSelectTicket(found);
                const url = new URL(window.location.href);
                url.searchParams.delete('ticketId');
                url.searchParams.delete('highlight');
                window.history.replaceState({}, '', url.toString());
            }
        }
    }, [tickets]);

    const baseTickets = useMemo(() => {
        let result = tickets;
        if (isAdmin) {
            if (onlyUnfinished && !isManager) {
                result = result.filter(t => t.assigneeId === user?.id || t.transferToId === user?.id);
            } else {
                if (filterMode === 'MINE') result = result.filter(t => t.assigneeId === user?.id || t.transferToId === user?.id);
                if (filterMode === 'UNASSIGNED') result = result.filter(t => !t.assigneeId);
            }
        } else if (user?.ma_khoa) {
            result = result.filter(t => t.ma_khoa === user.ma_khoa);
        }

        if (onlyUnfinished) {
            // Khi bật "Chưa hoàn thành": Bỏ qua bộ lọc ngày hiện tại để hiển thị toàn bộ việc chưa xong từ trước đến nay
            result = result.filter(t => !['RESOLVED', 'CLOSED'].includes(t.status));
        } else if (dateRange && (dateRange[0] || dateRange[1])) {
            // Lọc theo khoảng ngày giờ (mặc định hôm nay theo giờ hành chính, hoặc khoảng được chọn)
            const start = dateRange[0] ? dateRange[0].startOf('minute') : null;
            const end = dateRange[1] ? dateRange[1].endOf('minute') : null;
            result = result.filter(t => {
                if (!t.createdAt) return false;
                const created = dayjs(t.createdAt);
                if (start && end) {
                    return (created.isAfter(start) || created.isSame(start)) && (created.isBefore(end) || created.isSame(end));
                }
                if (start) return created.isAfter(start) || created.isSame(start);
                if (end) return created.isBefore(end) || created.isSame(end);
                return true;
            });
        }

        if (selectedStaffFilter && (!onlyUnfinished || isManager)) {
            result = result.filter(t => t.assigneeId === selectedStaffFilter || t.transferToId === selectedStaffFilter);
        }

        return result;
    }, [tickets, filterMode, isAdmin, isManager, user, dateRange, selectedStaffFilter, onlyUnfinished]);

    const statusCounts = useMemo(() => {
        return {
            ALL: baseTickets.length,
            UNASSIGNED: baseTickets.filter(t => !t.assigneeId).length,
            PENDING: baseTickets.filter(t => t.status === 'PENDING').length,
            IN_PROGRESS: baseTickets.filter(t => t.status === 'IN_PROGRESS').length,
            PAUSED: baseTickets.filter(t => t.status === 'PAUSED').length,
            WAITING_VENDOR: baseTickets.filter(t => t.status === 'WAITING_VENDOR').length,
            TRANSFERRING: baseTickets.filter(t => t.status === 'TRANSFERRING').length,
            RESOLVED: baseTickets.filter(t => t.status === 'RESOLVED').length,
        };
    }, [baseTickets]);

    const filterModeCounts = useMemo(() => {
        let allTickets = tickets;
        if (!isAdmin && user?.ma_khoa) {
            allTickets = allTickets.filter(t => t.ma_khoa === user.ma_khoa);
        }

        if (onlyUnfinished) {
            allTickets = allTickets.filter(t => !['RESOLVED', 'CLOSED'].includes(t.status));
        } else if (dateRange && (dateRange[0] || dateRange[1])) {
            // Lọc theo khoảng ngày giờ
            const start = dateRange[0] ? dateRange[0].startOf('minute') : null;
            const end = dateRange[1] ? dateRange[1].endOf('minute') : null;
            allTickets = allTickets.filter(t => {
                if (!t.createdAt) return false;
                const created = dayjs(t.createdAt);
                if (start && end) {
                    return (created.isAfter(start) || created.isSame(start)) && (created.isBefore(end) || created.isSame(end));
                }
                if (start) return created.isAfter(start) || created.isSame(start);
                if (end) return created.isBefore(end) || created.isSame(end);
                return true;
            });
        }

        const mineCount = allTickets.filter(t => t.assigneeId === user?.id || t.transferToId === user?.id).length;
        const unassignedCount = allTickets.filter(t => !t.assigneeId).length;
        return {
            ALL: allTickets.length,
            MINE: mineCount,
            UNASSIGNED: unassignedCount
        };
    }, [tickets, isAdmin, user, dateRange, onlyUnfinished]);

    const unfinishedTooltipText = useMemo(() => {
        let list = tickets.filter(t => !['RESOLVED', 'CLOSED'].includes(t.status));
        if (isAdmin) {
            if (!isManager) {
                list = list.filter(t => t.assigneeId === user?.id || t.transferToId === user?.id);
                return `Chưa hoàn thành: Hiển thị tất cả việc chưa xong của bạn (${list.length} việc, bỏ qua lọc ngày)`;
            }
            if (selectedStaffFilter) {
                const staffTickets = list.filter(t => t.assigneeId === selectedStaffFilter || t.transferToId === selectedStaffFilter);
                const staffObj = itUsers.find((u: any) => u.id === selectedStaffFilter);
                return `Chưa hoàn thành: Đang xem của ${staffObj?.name || 'nhân viên'} (${staffTickets.length} việc). Bấm lại thẻ NV bên trên để xem hết`;
            }
            return `Chưa hoàn thành: Hiển thị tất cả việc chưa xong của cả phòng (${list.length} việc, bỏ qua lọc ngày). Chọn thẻ nhân viên bên trên để xem từng người`;
        }
        if (user?.ma_khoa) {
            list = list.filter(t => t.ma_khoa === user.ma_khoa);
        }
        return `Chưa hoàn thành: Hiển thị tất cả yêu cầu chưa xong của khoa (${list.length} việc, bỏ qua lọc ngày)`;
    }, [tickets, isAdmin, isManager, user, selectedStaffFilter, itUsers]);

    const unreadTicketsCount = useMemo(() => {
        return baseTickets.filter(t => (t.unreadMessageCount || 0) > 0).length;
    }, [baseTickets]);

    const sourceCounts = useMemo(() => {
        const counts = {
            ALL: baseTickets.length,
            KHOA: 0,
            KE_HOACH: 0,
            XML: 0,
        };
        for (const t of baseTickets) {
            const grp = getTicketSourceGroup(t);
            if (grp === 'KHOA') {
                counts.KHOA += 1;
            } else if (grp === 'KE_HOACH' && isUnfinishedTicket(t)) {
                counts.KE_HOACH += 1;
            } else if (grp === 'XML' && isUnfinishedTicket(t)) {
                counts.XML += 1;
            }
        }
        return counts;
    }, [baseTickets]);

    useEffect(() => {
        if (sourceFilter === 'XML' && sourceCounts.XML === 0) {
            setSourceFilter('ALL');
        } else if (sourceFilter === 'KE_HOACH' && sourceCounts.KE_HOACH === 0) {
            setSourceFilter('ALL');
        }
    }, [sourceFilter, sourceCounts.XML, sourceCounts.KE_HOACH]);

    const activeXmlBatchTickets = useMemo(() => {
        if (!xmlBatchTarget) return [];
        if (xmlBatchTarget.singleTicketId) {
            return tickets.filter((t) => t.id === xmlBatchTarget.singleTicketId);
        }
        if (xmlBatchTarget.groupKey) {
            return baseTickets.filter(
                (t) =>
                    isXmlTicket(t) &&
                    isUnfinishedTicket(t) &&
                    (t.assigneeId || 'UNASSIGNED') === xmlBatchTarget.groupKey
            );
        }
        return [];
    }, [tickets, baseTickets, xmlBatchTarget]);

    useEffect(() => {
        if (xmlBatchTarget?.groupKey && activeXmlBatchTickets.length === 0) {
            setXmlBatchTarget(null);
        }
    }, [xmlBatchTarget, activeXmlBatchTickets.length]);

    const vendorStatusCounts = useMemo(() => {
        let vendorTickets = baseTickets.filter(t => t.status === 'WAITING_VENDOR');
        if (onlyUnread) {
            vendorTickets = vendorTickets.filter(t => (t.unreadMessageCount || 0) > 0);
        }
        let inProcessing = 0;
        let vendorDone = 0;
        for (const t of vendorTickets) {
            if (getVendorStatusMeta(t).isDone) {
                vendorDone += 1;
            } else {
                inProcessing += 1;
            }
        }
        return {
            ALL: vendorTickets.length,
            IN_PROCESSING: inProcessing,
            VENDOR_DONE: vendorDone,
        };
    }, [baseTickets, onlyUnread]);

    const filteredTickets = useMemo(() => {
        let result = baseTickets;
        if (statusFilter === 'UNASSIGNED') {
            result = result.filter(t => !t.assigneeId);
        } else if (statusFilter !== 'ALL') {
            result = result.filter(t => t.status === statusFilter);
        }
        if (statusFilter === 'WAITING_VENDOR' && vendorStatusFilter !== 'ALL') {
            result = result.filter(t => {
                const isDone = getVendorStatusMeta(t).isDone;
                return vendorStatusFilter === 'VENDOR_DONE' ? isDone : !isDone;
            });
        }
        if (onlyUnread) {
            result = result.filter(t => (t.unreadMessageCount || 0) > 0);
        }
        if (sourceFilter === 'XML') {
            result = result.filter(t => isXmlTicket(t) && isUnfinishedTicket(t));
        } else if (sourceFilter === 'KE_HOACH') {
            result = result.filter(t => getTicketSourceGroup(t) === 'KE_HOACH' && isUnfinishedTicket(t));
        } else if (sourceFilter === 'KHOA') {
            result = result.filter(t => getTicketSourceGroup(t) === 'KHOA');
        }

        // Sắp xếp: Các yêu cầu chưa hoàn thành lên đầu tiên, Hoàn thành (RESOLVED) ở cuối cùng
        const sorted = [...result].sort((a, b) => {
            const isResolvedA = a.status === 'RESOLVED';
            const isResolvedB = b.status === 'RESOLVED';
            if (isResolvedA !== isResolvedB) {
                return isResolvedA ? 1 : -1;
            }
            // Trong cùng nhóm: Sắp xếp theo thời gian tạo mới nhất lên trước
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });

        // Ở chế độ mặc định (ALL), gộp các việc Xử lý hồ sơ XML chưa hoàn thành thành 1 dòng theo từng nhân viên
        if (sourceFilter !== 'ALL') {
            return sorted;
        }

        const unfinishedXmlByAssignee = new Map<string, Ticket[]>();
        for (const t of sorted) {
            if (isXmlTicket(t) && isUnfinishedTicket(t)) {
                const key = t.assigneeId || 'UNASSIGNED';
                const arr = unfinishedXmlByAssignee.get(key) || [];
                arr.push(t);
                unfinishedXmlByAssignee.set(key, arr);
            }
        }

        if (unfinishedXmlByAssignee.size === 0) {
            return sorted;
        }

        const insertedGroupKeys = new Set<string>();
        const groupedOutput: Ticket[] = [];

        for (const t of sorted) {
            if (isXmlTicket(t) && isUnfinishedTicket(t)) {
                const key = t.assigneeId || 'UNASSIGNED';
                if (insertedGroupKeys.has(key)) continue;
                insertedGroupKeys.add(key);

                const groupItems = unfinishedXmlByAssignee.get(key) || [t];
                const first = groupItems[0];
                const summaryStatus = groupItems.some(i => i.status === 'IN_PROGRESS')
                    ? 'IN_PROGRESS'
                    : groupItems.some(i => i.status === 'PAUSED')
                      ? 'PAUSED'
                      : groupItems.some(i => i.status === 'WAITING_VENDOR')
                        ? 'WAITING_VENDOR'
                        : 'PENDING';

                groupedOutput.push({
                    ...first,
                    id: `xml-group-${key}`,
                    ten_loi: `Xử lý hồ sơ XML (${groupItems.length} hồ sơ chưa hoàn thành)`,
                    ma_ba: '',
                    status: summaryStatus,
                    dynamicFields: {},
                    isXmlGroupRow: true,
                    xmlGroupTickets: groupItems,
                });
            } else {
                groupedOutput.push(t);
            }
        }

        return groupedOutput;
    }, [baseTickets, statusFilter, vendorStatusFilter, onlyUnread, sourceFilter]);

    const handleToggleAvailability = async (checked: boolean) => {
        if (!user) return;
        setTogglingAvailability(true);
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/duty-roster`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    targetDepartment,
                    users: [{ id: user.id, isAvailable: checked }]
                })
            });
            const data = await res.json();
            if (res.ok) {
                setIsAvailable(checked);
                message.success(`Đã ${checked ? 'Bật' : 'Tắt'} trạng thái nhận việc tự động!`);
                fetchITUsers();
                setStaffStripRefreshKey(prev => prev + 1);

                // Cảnh báo nếu tất cả nhân viên phòng CNTT đều OFF
                if (data?.allStaffOff) {
                    const isOffice = data?.isOfficeHours;
                    Modal.warning({
                        title: <span className="text-red-600 font-bold text-base">⚠️ CẢNH BÁO {isOffice ? 'GIỜ HÀNH CHÍNH' : 'CA TRỰC'}: PHÒNG {targetDepartment} KHÔNG CÒN AI NHẬN VIỆC!</span>,
                        content: (
                            <div className="space-y-2 text-slate-700 py-1 text-sm">
                                <p>Bạn vừa chuyển trạng thái sang <strong>Tắt nhận việc</strong>.</p>
                                <p className="text-red-700 font-medium bg-red-50 p-2.5 rounded-lg border border-red-200">
                                    🚨 Hiện tại phòng <strong>{targetDepartment}</strong> KHÔNG CÒN nhân viên nào đang bật nhận việc {isOffice ? 'trong giờ hành chính' : 'trong ca trực'}! Các yêu cầu gửi lên từ Khoa/Phòng sẽ hiển thị thông điệp cảnh báo & Hotline {isOffice ? 'hành chính' : 'trực ban'}.
                                </p>
                                <p className="text-xs text-slate-500">
                                    Hệ thống đã tự động gửi tin nhắn cảnh báo khẩn cấp lên nhóm Telegram của phòng {targetDepartment}.
                                </p>
                            </div>
                        ),
                        okText: 'Tôi đã hiểu',
                        okButtonProps: { danger: true },
                        width: 520
                    });
                }
            } else {
                message.error(data?.error || 'Lỗi khi cập nhật trạng thái');
            }
        } catch (error) {
            message.error('Lỗi kết nối');
        } finally {
            setTogglingAvailability(false);
        }
    };

    const handleToggleFocusMode = async (
        disabled: boolean,
        reason?: string,
        targetUserIds?: string | string[],
        options?: {
            scheduledAt?: string | null;
            focusType?: 'AT_OFFICE' | 'ON_SITE';
            focusDepartmentCode?: string | null;
        }
    ) => {
        if (!user) return;
        const targetIds: string[] = Array.isArray(targetUserIds)
            ? targetUserIds.filter(Boolean)
            : [targetUserIds || user.id];

        if (targetIds.length === 0) return;

        const isSingleSelf = targetIds.length === 1 && targetIds[0] === user.id;
        const staffNames = targetIds.map(id => {
            const found = itUsers.find((u: any) => u.id === id);
            return found?.name || found?.username || 'nhân viên';
        });
        const staffNamesStr = staffNames.join(', ');
        const scheduledAt = options?.scheduledAt || null;
        const isScheduledPlan = Boolean(disabled && scheduledAt);
        const focusType = options?.focusType === 'ON_SITE' ? 'ON_SITE' : 'AT_OFFICE';
        const focusDepartmentCode = focusType === 'ON_SITE' ? (options?.focusDepartmentCode || null) : null;
        const focusDeptObj = focusDepartmentCode
            ? departments.find((d: any) => d.ma_khoa === focusDepartmentCode)
            : null;

        setTogglingFocusMode(true);
        try {
            const taskReason = reason?.trim() || 'Nhiệm vụ tập trung';

            // 1. Nếu KHÔNG phải giao kế hoạch hẹn giờ tương lai: Cập nhật trạng thái miễn chia việc tự động ngay trong duty-roster
            let rosterData: any = null;
            if (!isScheduledPlan) {
                const rosterPayloadUsers = targetIds.map(id => {
                    const isSelfId = id === user.id;
                    return {
                        id,
                        isAvailable: isSelfId ? (disabled ? true : isAvailable) : undefined,
                        autoAssignDisabled: disabled,
                        focusReason: disabled ? taskReason : null
                    };
                });

                const res = await fetch(`${getBasePath()}/api/error-management/duty-roster`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        targetDepartment,
                        users: rosterPayloadUsers
                    })
                });
                rosterData = await res.json();

                if (!res.ok) {
                    message.error(rosterData?.error || 'Lỗi khi cập nhật trạng thái');
                    return;
                }

                if (targetIds.includes(user.id)) {
                    if (disabled && !isAvailable) {
                        setIsAvailable(true);
                    }
                    setAutoAssignDisabled(disabled);
                    setFocusReason(disabled ? taskReason : '');
                }
            }

            // 2. NẾU BẬT TẬP TRUNG hoặc GIAO KẾ HOẠCH HẸN GIỜ: Tự động tạo phiếu cho từng nhân viên được chọn
            if (disabled) {
                try {
                    const scheduledLabel = scheduledAt ? dayjs(scheduledAt).format('HH:mm DD/MM/YYYY') : null;
                    const createPromises = targetIds.map(targetId => {
                        const isSelfId = targetId === user.id;
                        return fetch(`${getBasePath()}/api/error-management/it-requests`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                ten_loi: taskReason,
                                category: 'SOFTWARE',
                                targetDepartment: targetDepartment || 'CNTT',
                                assigneeId: targetId,
                                selfAssign: isSelfId && !isScheduledPlan,
                                isFocusTask: true,
                                focusReason: taskReason,
                                status: isScheduledPlan ? 'PENDING' : 'IN_PROGRESS',
                                ma_khoa: focusDepartmentCode || user.ma_khoa || targetDepartment || 'CNTT',
                                nguoi_bao_id: (user as any).staff?.id || user.id,
                                sdt: (user as any).staff?.so_dien_thoai || (user as any).phone || '',
                                dynamicFields: {
                                    'Loại yêu cầu': isScheduledPlan
                                        ? 'Kế hoạch tập trung (Lãnh đạo giao)'
                                        : (isSelfId ? 'Nhiệm vụ tập trung (Cá nhân tự tạo)' : 'Nhiệm vụ tập trung (Lãnh đạo giao việc)'),
                                    focusType,
                                    'Hình thức tập trung': focusType === 'ON_SITE' ? 'Đi khoa phòng' : 'Tập trung tại phòng',
                                    ...(focusDeptObj ? { 'Khoa phòng đi': focusDeptObj.ten_khoa } : {}),
                                    'Người giao việc': isSelfId ? undefined : (user.name || user.username),
                                    'Người báo': user.name || user.username,
                                    'Lý do tập trung': taskReason,
                                    ...(scheduledAt ? { scheduledAt, 'Thời gian thực hiện': scheduledLabel } : {}),
                                    'Tự động tạo': true
                                }
                            })
                        });
                    });

                    const responses = await Promise.all(createPromises);
                    const successCount = responses.filter(r => r.ok).length;

                    if (successCount > 0) {
                        if (isScheduledPlan) {
                            message.success(`Đã giao kế hoạch tập trung (${scheduledLabel}) cho ${staffNamesStr}!`);
                        } else if (isSingleSelf) {
                            message.success(`Đã bật Chế độ tập trung và tự động tạo Yêu cầu: "${taskReason}"!`);
                        } else {
                            message.success(`Đã giao việc tập trung cho ${staffNamesStr} và tạo ${successCount} Yêu cầu!`);
                        }
                        fetchTickets();
                    } else {
                        message.success(isSingleSelf ? 'Đã bật Chế độ tập trung!' : `Đã chuyển ${staffNamesStr} sang Chế độ tập trung!`);
                    }
                } catch (createErr) {
                    console.error('Lỗi tự động tạo yêu cầu tập trung:', createErr);
                    message.success(isSingleSelf ? 'Đã bật Chế độ tập trung!' : `Đã chuyển ${staffNamesStr} sang Chế độ tập trung!`);
                }

                // Cảnh báo nếu cả phòng không còn ai nhận việc tự động
                if (rosterData?.allStaffOff) {
                    Modal.warning({
                        title: <span className="text-amber-600 font-bold text-base">⚠️ CẢNH BÁO: PHÒNG {targetDepartment} KHÔNG CÒN AI NHẬN VIỆC TỰ ĐỘNG!</span>,
                        content: (
                            <div className="space-y-2 text-slate-700 py-1 text-sm">
                                <p>Nhân viên <strong>{staffNamesStr}</strong> vừa được chuyển sang <strong>Chế độ tập trung</strong> (miễn chia việc tự động).</p>
                                <p className="text-amber-800 font-medium bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                                    🚨 Hiện tại phòng <strong>{targetDepartment}</strong> KHÔNG CÒN nhân viên nào khác sẵn sàng nhận việc tự động!
                                </p>
                                <p className="text-xs text-slate-500">
                                    Hệ thống đã tự động gửi cảnh báo khẩn cấp lên nhóm Telegram để nhắc nhở nhân viên ca trực.
                                </p>
                            </div>
                        ),
                        okText: 'Tôi đã hiểu',
                        width: 520
                    });
                }
            } else {
                if (isSingleSelf) {
                    message.success('Đã tắt chế độ tập trung, bạn sẽ tiếp tục nhận việc tự động từ khoa phòng!');
                } else {
                    message.success(`Đã tắt chế độ tập trung cho ${staffNamesStr}. Nhân viên sẽ tiếp tục nhận việc tự động!`);
                }
                fetchTickets();
            }

            await fetchITUsers();
            setStaffStripRefreshKey(prev => prev + 1);
        } catch (error) {
            message.error('Lỗi kết nối');
        } finally {
            setTogglingFocusMode(false);
        }
    };

    const handleOpenXmlPage = (targetTickets: Ticket[]) => {
        openXmlErrorDestination(targetTickets, (tab) => {
            setXmlTabs((prev) => (prev.some((t) => t.key === tab.key) ? prev : [...prev, tab]));
            setActiveWorkspaceTab(tab.key);
        });
    };

    const handleCloseXmlTab = (tabKey: string) => {
        setXmlTabs((prev) => {
            const next = prev.filter((t) => t.key !== tabKey);
            if (activeWorkspaceTab === tabKey) {
                setActiveWorkspaceTab(next.length > 0 ? next[next.length - 1].key : 'REQUESTS');
            }
            return next;
        });
    };

    const mainRequestsContent = (
        <div className="space-y-3 sm:space-y-6">
            <TicketHeader
                user={user}
                isAdmin={isAdmin}
                isAvailable={isAvailable}
                togglingAvailability={togglingAvailability}
                onToggleAvailability={handleToggleAvailability}
                autoAssignDisabled={autoAssignDisabled}
                focusReason={focusReason}
                togglingFocusMode={togglingFocusMode}
                onToggleFocusMode={handleToggleFocusMode}
                onCreateRequest={() => router.push(createPath)}
                onOpenSettings={() => setIsSettingsVisible(true)}
                onOpenWeeklyBriefing={() => setIsWeeklyBriefingVisible(true)}
                targetDepartment={targetDepartment}
                staffList={itUsers}
                departments={departments}
            />

            {/* Trạng thái nhân viên hiện tại của phòng CNTT (trừ lãnh đạo phòng) */}
            <DepartmentStaffStatusStrip
                targetDepartment={targetDepartment}
                tickets={tickets}
                selectedStaffId={selectedStaffFilter}
                onSelectStaff={(staffId) => setSelectedStaffFilter(staffId)}
                user={user}
                allowedRoles={['ADMIN', targetDepartment]}
                dateRange={onlyUnfinished ? null : dateRange}
                shiftHours={shiftHours}
                warningConfig={warningConfig}
                onToggleMyAvailability={!isAvailable ? () => handleToggleAvailability(true) : undefined}
                onReceiveTicket={async (ticketId: string) => {
                    await handleReceiveTicketById(ticketId);
                    await fetchITUsers();
                    setStaffStripRefreshKey(prev => prev + 1);
                }}
                onStaffSynced={(syncedStaff) => {
                    if (!user) return;
                    const me = syncedStaff.find((u) => u.id === user.id);
                    if (me) {
                        setIsAvailable(me.isAvailable);
                        setAutoAssignDisabled(Boolean(me.autoAssignDisabled));
                        setFocusReason(me.focusReason || '');
                    }
                }}
                refreshTrigger={staffStripRefreshKey}
            />

            {/* Khối bộ lọc thống nhất: Row 1 (bộ lọc chính) + Row 2 (lọc đối tác / nguồn) chung 1 khung nền đồng bộ */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-2.5 sm:p-3 space-y-2.5 w-full">
                <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-2.5 w-full">
                    {/* 1. Tabs phân loại Segmented */}
                    {isAdmin && (
                        <div className="w-full sm:w-auto flex items-center bg-slate-50/90 p-1 rounded-xl border border-slate-200/70 overflow-hidden">
                        <Segmented
                            block
                            className="w-full sm:w-auto [&_.ant-segmented-item-label]:!flex [&_.ant-segmented-item-label]:!items-center [&_.ant-segmented-item-label]:!justify-center [&_.ant-segmented-item-label]:!min-h-[28px] [&_.ant-segmented-item-label]:!py-0"
                            options={[
                                {
                                    label: (
                                        <span className="inline-flex items-center justify-center gap-1.5 px-1 whitespace-nowrap leading-none">
                                            <span className="font-medium text-xs leading-none">Tất cả</span>
                                            <span className="text-[11px] sm:text-xs px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold leading-none">
                                                {filterModeCounts.ALL}
                                            </span>
                                        </span>
                                    ),
                                    value: 'ALL'
                                },
                                {
                                    label: (
                                        <span className="inline-flex items-center justify-center gap-1.5 px-1 whitespace-nowrap leading-none">
                                            <span className="hidden sm:inline font-medium text-xs leading-none">Việc của tôi</span>
                                            <span className="sm:hidden font-medium text-xs leading-none">Của tôi</span>
                                            <span className={`text-[11px] sm:text-xs px-1.5 py-0.5 rounded-full font-semibold leading-none ${filterModeCounts.MINE > 0 ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {filterModeCounts.MINE}
                                            </span>
                                        </span>
                                    ),
                                    value: 'MINE'
                                }
                            ]}
                            value={filterMode}
                            onChange={(val: any) => {
                                setFilterMode(val);
                                setStatusFilter('ALL');
                                if (val === 'ALL' && !isManager && onlyUnfinished) {
                                    setOnlyUnfinished(false);
                                }
                            }}
                        />
                    </div>
                )}

                {/* 2. Hộp chọn Trạng thái & Nút lọc Tin chưa đọc */}
                <div className="flex items-center gap-2 w-full sm:w-auto">
                    {/* Hộp chọn Trạng thái xử lý (Select) */}
                    <div className="flex-1 min-w-0 sm:flex-initial flex items-center bg-slate-50/90 p-1 sm:p-1.5 rounded-xl border border-slate-200/70">
                        <Select
                            value={statusFilter}
                            onChange={(val) => {
                                setStatusFilter(val);
                                if (val !== 'WAITING_VENDOR') {
                                    setVendorStatusFilter('ALL');
                                }
                            }}
                            className="w-full sm:w-[225px]"
                            variant="borderless"
                            popupMatchSelectWidth={240}
                            options={[
                                {
                                    label: (
                                        <div className="flex items-center justify-between gap-2 w-full">
                                            <span className="font-medium text-slate-700">📋 Tất cả trạng thái</span>
                                            <span className="text-xs px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-600 font-semibold">
                                                {statusCounts.ALL}
                                            </span>
                                        </div>
                                    ),
                                    value: 'ALL'
                                },
                                ...(assignmentMode !== 'C' ? [{
                                    label: (
                                        <div className="flex items-center justify-between gap-2 w-full">
                                            <span className="font-medium text-amber-700">📥 Chờ nhận việc (Trống)</span>
                                            <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${statusCounts.UNASSIGNED > 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {statusCounts.UNASSIGNED}
                                            </span>
                                        </div>
                                    ),
                                    value: 'UNASSIGNED'
                                }] : []),
                                {
                                    label: (
                                        <div className="flex items-center justify-between gap-2 w-full">
                                            <span className="font-medium text-amber-700">⏳ Chờ xử lý</span>
                                            <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${statusCounts.PENDING > 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {statusCounts.PENDING}
                                            </span>
                                        </div>
                                    ),
                                    value: 'PENDING'
                                },
                                {
                                    label: (
                                        <div className="flex items-center justify-between gap-2 w-full">
                                            <span className="font-medium text-blue-700">🔄 Đang xử lý</span>
                                            <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${statusCounts.IN_PROGRESS > 0 ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {statusCounts.IN_PROGRESS}
                                            </span>
                                        </div>
                                    ),
                                    value: 'IN_PROGRESS'
                                },
                                {
                                    label: (
                                        <div className="flex items-center justify-between gap-2 w-full">
                                            <span className="font-medium text-purple-700">⏸️ Tạm dừng</span>
                                            <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${statusCounts.PAUSED > 0 ? 'bg-purple-100 text-purple-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {statusCounts.PAUSED}
                                            </span>
                                        </div>
                                    ),
                                    value: 'PAUSED'
                                },
                                {
                                    label: (
                                        <div className="flex items-center justify-between gap-2 w-full">
                                            <span className="font-medium text-orange-700">🏢 Chờ đối tác</span>
                                            <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${statusCounts.WAITING_VENDOR > 0 ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {statusCounts.WAITING_VENDOR}
                                            </span>
                                        </div>
                                    ),
                                    value: 'WAITING_VENDOR'
                                },
                                {
                                    label: (
                                        <div className="flex items-center justify-between gap-2 w-full">
                                            <span className="font-medium text-purple-700">🔀 Chờ chuyển giao</span>
                                            <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${statusCounts.TRANSFERRING > 0 ? 'bg-purple-100 text-purple-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {statusCounts.TRANSFERRING}
                                            </span>
                                        </div>
                                    ),
                                    value: 'TRANSFERRING'
                                },
                                {
                                    label: (
                                        <div className="flex items-center justify-between gap-2 w-full">
                                            <span className="font-medium text-emerald-700">✅ Hoàn thành</span>
                                            <span className={`text-xs px-1.5 py-0.2 rounded-full font-semibold ${statusCounts.RESOLVED > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {statusCounts.RESOLVED}
                                            </span>
                                        </div>
                                    ),
                                    value: 'RESOLVED'
                                }
                            ]}
                        />
                    </div>

                    {/* Nút lọc Tin chưa đọc */}
                    <Button
                        type={onlyUnread ? 'primary' : 'default'}
                        onClick={() => setOnlyUnread(!onlyUnread)}
                        className={`rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-all shrink-0 px-2.5 sm:px-3 h-[38px] ${onlyUnread
                            ? 'bg-amber-600 hover:bg-amber-500 border-amber-600 text-white'
                            : 'bg-slate-50/90 hover:bg-slate-100 border-slate-200/70 text-slate-700'
                            }`}
                        title="Bấm để chỉ lọc các yêu cầu có tin nhắn thảo luận chưa đọc"
                    >
                        <MessageOutlined className={onlyUnread ? 'text-white' : 'text-amber-500'} />
                        <span className="whitespace-nowrap">Tin chưa đọc</span>
                        <span className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold ${unreadTicketsCount > 0
                            ? onlyUnread ? 'bg-white text-amber-700' : 'bg-amber-100 text-amber-700'
                            : 'bg-slate-100 text-slate-500'
                            }`}>
                            {unreadTicketsCount}
                        </span>
                    </Button>

                    {/* Ô check gọn: Chưa hoàn thành (giải thích trong Tooltip để giữ gọn 1 dòng không bể layout) */}
                    <Tooltip title={unfinishedTooltipText} placement="top">
                        <label
                            className={`h-[38px] w-[38px] rounded-xl border flex items-center justify-center transition-all shrink-0 cursor-pointer select-none ${
                                onlyUnfinished
                                    ? 'bg-blue-50 border-blue-400 ring-2 ring-blue-200'
                                    : 'bg-slate-50/90 hover:bg-slate-100 border-slate-200/70'
                            }`}
                        >
                            <Checkbox
                                checked={onlyUnfinished}
                                onChange={(e) => {
                                    const checked = e.target.checked;
                                    setOnlyUnfinished(checked);
                                    if (checked) {
                                        if (statusFilter === 'RESOLVED') setStatusFilter('ALL');
                                        if (isAdmin && !isManager) {
                                            setFilterMode('MINE');
                                            setSelectedStaffFilter(null);
                                        }
                                    }
                                }}
                            />
                        </label>
                    </Tooltip>
                </div>

                {/* 3. Bộ lọc khoảng ngày + Nút bấm chọn chế độ hiển thị: Tối ưu 2 tầng trên Mobile, 1 hàng trên Desktop */}
                <div className="w-full sm:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 sm:gap-2">
                    {/* Hộp chứa RangePicker + Các nút preset */}
                    <div className={`flex flex-col sm:flex-row items-stretch sm:items-center gap-1 sm:gap-1.5 bg-slate-50/90 p-1 sm:p-1.5 rounded-xl border border-slate-200/70 w-full sm:w-auto transition-opacity ${onlyUnfinished ? 'opacity-65' : ''}`}>
                        {/* Hàng 1 (Mobile) / Khối RangePicker: Co giãn full width trên mobile, 330px trên desktop */}
                        <div className="flex items-center gap-1 w-full sm:w-auto">
                            <Tooltip title="Chọn khoảng ngày giờ để lọc yêu cầu (Bấm 'x' hoặc nút 'Tất cả' để xem toàn bộ lịch sử)">
                                <DatePicker.RangePicker
                                    value={dateRange}
                                    onChange={(dates) => {
                                        hasUserCustomizedDateRef.current = true;
                                        setDateRange(dates as [Dayjs | null, Dayjs | null] | null);
                                        if (onlyUnfinished) setOnlyUnfinished(false);
                                    }}
                                    showTime={{ format: 'HH:mm' }}
                                    format="DD/MM/YYYY HH:mm"
                                    allowClear
                                    placeholder={['Từ thời gian', 'Đến thời gian']}
                                    className="rounded-lg text-xs font-medium flex-1 min-w-0 sm:w-[330px]"
                                />
                            </Tooltip>
                            {/* Nút Chế độ hiển thị: Trên Mobile đặt cạnh RangePicker ở Hàng 1 */}
                            <div className="sm:hidden shrink-0">
                                <Dropdown
                                    menu={{
                                        items: [
                                            {
                                                key: 'AUTO',
                                                icon: <DesktopOutlined />,
                                                label: (
                                                    <div className="flex items-center justify-between gap-4 py-0.5">
                                                        <span>Tự động theo thiết bị</span>
                                                        {viewMode === 'AUTO' && <span className="text-blue-600 text-xs font-bold">✓</span>}
                                                    </div>
                                                )
                                            },
                                            {
                                                key: 'CARD',
                                                icon: <AppstoreOutlined />,
                                                label: (
                                                    <div className="flex items-center justify-between gap-4 py-0.5">
                                                        <span>Dạng Thẻ (Card View)</span>
                                                        {viewMode === 'CARD' && <span className="text-blue-600 text-xs font-bold">✓</span>}
                                                    </div>
                                                )
                                            },
                                            {
                                                key: 'TABLE',
                                                icon: <TableOutlined />,
                                                label: (
                                                    <div className="flex items-center justify-between gap-4 py-0.5">
                                                        <span>Dạng Bảng (Table View)</span>
                                                        {viewMode === 'TABLE' && <span className="text-blue-600 text-xs font-bold">✓</span>}
                                                    </div>
                                                )
                                            }
                                        ],
                                        selectedKeys: [viewMode],
                                        onClick: ({ key }) => setViewMode(key as any),
                                    }}
                                    trigger={['click']}
                                    placement="bottomRight"
                                >
                                    <Tooltip title={`Chế độ hiển thị: ${viewMode === 'CARD' ? 'Dạng Thẻ' : viewMode === 'TABLE' ? 'Dạng Bảng' : 'Tự động theo thiết bị'}`}>
                                        <Button
                                            size="middle"
                                            className="bg-slate-50/90 hover:bg-slate-100 border-slate-200/70 rounded-xl px-2 text-xs text-slate-600 hover:text-blue-600 flex items-center justify-center gap-1 shrink-0 h-[32px]"
                                        >
                                            {viewMode === 'CARD' ? <AppstoreOutlined className="text-blue-600 text-sm" /> : viewMode === 'TABLE' ? <TableOutlined className="text-blue-600 text-sm" /> : <DesktopOutlined className="text-slate-600 text-sm" />}
                                            <DownOutlined className="text-[9px] text-slate-400" />
                                        </Button>
                                    </Tooltip>
                                </Dropdown>
                            </div>
                        </div>

                        {/* Hàng 2 (Mobile) / Liền kề (Desktop): Các nút chọn nhanh */}
                        <div className="flex items-center gap-1 sm:gap-1.5 w-full sm:w-auto">
                            <Tooltip title="Lọc theo giờ hành chính ngày hôm nay (07:00 - 17:00)">
                                <Button
                                    size="small"
                                    type={!onlyUnfinished && isOfficeHoursSelected ? 'primary' : 'default'}
                                    onClick={() => {
                                        hasUserCustomizedDateRef.current = false;
                                        setDateRange(getOfficeHoursRange(shiftHours));
                                        if (onlyUnfinished) setOnlyUnfinished(false);
                                    }}
                                    className={`text-xs rounded-lg px-1.5 sm:px-2 flex-1 sm:flex-initial text-center ${!onlyUnfinished && isOfficeHoursSelected ? 'bg-blue-600 font-semibold text-white' : 'text-slate-600 hover:text-blue-600'}`}
                                >
                                    Ngày hiện tại
                                </Button>
                            </Tooltip>
                            <Tooltip title="Lọc theo ca trực 24h bệnh viện (0h-7h: từ 7h hôm qua đến 7h hôm nay; từ 7h trở đi: từ 7h hôm nay đến 7h sáng mai)">
                                <Button
                                    size="small"
                                    type={!onlyUnfinished && isDutyShiftSelected ? 'primary' : 'default'}
                                    onClick={() => {
                                        hasUserCustomizedDateRef.current = true;
                                        setDateRange(getHospitalDutyRange(shiftHours));
                                        if (onlyUnfinished) setOnlyUnfinished(false);
                                    }}
                                    className={`text-xs rounded-lg px-1.5 sm:px-2 flex-1 sm:flex-initial text-center ${!onlyUnfinished && isDutyShiftSelected ? 'bg-indigo-600 font-semibold text-white' : 'text-slate-600 hover:text-indigo-600'}`}
                                >
                                    Ca trực 24h
                                </Button>
                            </Tooltip>
                            <Tooltip title="Xem toàn bộ danh sách yêu cầu (không lọc thời gian)">
                                <Button
                                    size="small"
                                    type={!onlyUnfinished && (!dateRange || (!dateRange[0] && !dateRange[1])) ? 'primary' : 'default'}
                                    onClick={() => {
                                        hasUserCustomizedDateRef.current = true;
                                        setDateRange(null);
                                        if (onlyUnfinished) setOnlyUnfinished(false);
                                    }}
                                    className={`text-xs rounded-lg px-1.5 sm:px-2 flex-1 sm:flex-initial text-center ${!onlyUnfinished && (!dateRange || (!dateRange[0] && !dateRange[1])) ? 'bg-blue-600 font-semibold text-white' : 'text-slate-600 hover:text-blue-600'}`}
                                >
                                    Tất cả
                                </Button>
                            </Tooltip>
                        </div>
                    </div>

                    {/* Nút Chế độ hiển thị: Trên Desktop đặt ở cuối hàng ngang */}
                    <div className="hidden sm:block shrink-0">
                        <Dropdown
                            menu={{
                                items: [
                                    {
                                        key: 'AUTO',
                                        icon: <DesktopOutlined />,
                                        label: (
                                            <div className="flex items-center justify-between gap-4 py-0.5">
                                                <span>Tự động theo thiết bị</span>
                                                {viewMode === 'AUTO' && <span className="text-blue-600 text-xs font-bold">✓</span>}
                                            </div>
                                        )
                                    },
                                    {
                                        key: 'CARD',
                                        icon: <AppstoreOutlined />,
                                        label: (
                                            <div className="flex items-center justify-between gap-4 py-0.5">
                                                <span>Dạng Thẻ (Card View)</span>
                                                {viewMode === 'CARD' && <span className="text-blue-600 text-xs font-bold">✓</span>}
                                            </div>
                                        )
                                    },
                                    {
                                        key: 'TABLE',
                                        icon: <TableOutlined />,
                                        label: (
                                            <div className="flex items-center justify-between gap-4 py-0.5">
                                                <span>Dạng Bảng (Table View)</span>
                                                {viewMode === 'TABLE' && <span className="text-blue-600 text-xs font-bold">✓</span>}
                                            </div>
                                        )
                                    }
                                ],
                                selectedKeys: [viewMode],
                                onClick: ({ key }) => setViewMode(key as any),
                            }}
                            trigger={['click']}
                            placement="bottomRight"
                        >
                            <Tooltip title={`Chế độ hiển thị: ${viewMode === 'CARD' ? 'Dạng Thẻ' : viewMode === 'TABLE' ? 'Dạng Bảng' : 'Tự động theo thiết bị'}`}>
                                <Button
                                    size="middle"
                                    className="bg-slate-50/90 hover:bg-slate-100 border-slate-200/70 rounded-xl px-2 text-xs text-slate-600 hover:text-blue-600 flex items-center justify-center gap-1 shrink-0 h-[32px]"
                                >
                                    {viewMode === 'CARD' ? <AppstoreOutlined className="text-blue-600 text-sm" /> : viewMode === 'TABLE' ? <TableOutlined className="text-blue-600 text-sm" /> : <DesktopOutlined className="text-slate-600 text-sm" />}
                                    <DownOutlined className="text-[9px] text-slate-400" />
                                </Button>
                            </Tooltip>
                        </Dropdown>
                    </div>
                </div>
            </div>

            {/* Row dưới cùng khối lọc: Trạng thái đối tác & Nguồn yêu cầu (đồng bộ nền trắng + pill xám/xanh như hàng trên) */}
            {(statusFilter === 'WAITING_VENDOR' || sourceFilter !== 'ALL' || sourceCounts.KE_HOACH > 0 || sourceCounts.XML > 0) && (
                <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    {/* Thanh lọc nguồn yêu cầu */}
                    {(sourceFilter !== 'ALL' || sourceCounts.KE_HOACH > 0 || sourceCounts.XML > 0) && (
                        <div className="flex flex-wrap items-center gap-1.5 bg-slate-50/90 p-1 rounded-xl border border-slate-200/70">
                            <Button
                                size="small"
                                type={sourceFilter === 'ALL' ? 'primary' : 'text'}
                                onClick={() => setSourceFilter('ALL')}
                                className={`rounded-lg text-xs font-medium h-[28px] px-2.5 flex items-center gap-1.5 ${
                                    sourceFilter === 'ALL'
                                        ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-2xs'
                                        : 'bg-white/80 hover:bg-white text-slate-600 border border-slate-200/60'
                                }`}
                            >
                                <AppstoreOutlined className={sourceFilter === 'ALL' ? 'text-white' : 'text-slate-500'} />
                                <span>Tất cả</span>
                                <span
                                    className={`text-[11px] px-1.5 py-0.2 rounded-full font-semibold ${
                                        sourceFilter === 'ALL'
                                            ? 'bg-white/25 text-white'
                                            : 'bg-slate-100 text-slate-600'
                                    }`}
                                >
                                    {sourceCounts.ALL}
                                </span>
                            </Button>

                            {(sourceCounts.KHOA > 0 || sourceFilter === 'KHOA') && (
                                <Button
                                    size="small"
                                    type={sourceFilter === 'KHOA' ? 'primary' : 'text'}
                                    onClick={() => setSourceFilter(sourceFilter === 'KHOA' ? 'ALL' : 'KHOA')}
                                    className={`rounded-lg text-xs font-medium h-[28px] px-2.5 flex items-center gap-1.5 ${
                                        sourceFilter === 'KHOA'
                                            ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-2xs'
                                            : 'bg-white/80 hover:bg-white text-slate-700 border border-slate-200/60'
                                    }`}
                                >
                                    <BankOutlined className={sourceFilter === 'KHOA' ? 'text-white' : 'text-blue-600'} />
                                    <span>Khoa phòng gửi</span>
                                    <span
                                        className={`text-[11px] px-1.5 py-0.2 rounded-full font-semibold ${
                                            sourceFilter === 'KHOA'
                                                ? 'bg-white text-blue-700'
                                                : 'bg-blue-50 text-blue-700'
                                        }`}
                                    >
                                        {sourceCounts.KHOA}
                                    </span>
                                </Button>
                            )}

                            {(sourceCounts.KE_HOACH > 0 || sourceFilter === 'KE_HOACH') && (
                                <Button
                                    size="small"
                                    type={sourceFilter === 'KE_HOACH' ? 'primary' : 'text'}
                                    onClick={() => setSourceFilter(sourceFilter === 'KE_HOACH' ? 'ALL' : 'KE_HOACH')}
                                    className={`rounded-lg text-xs font-medium h-[28px] px-2.5 flex items-center gap-1.5 ${
                                        sourceFilter === 'KE_HOACH'
                                            ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-2xs'
                                            : 'bg-white/80 hover:bg-white text-slate-700 border border-slate-200/60'
                                    }`}
                                >
                                    <AimOutlined className={sourceFilter === 'KE_HOACH' ? 'text-white' : 'text-purple-600'} />
                                    <span>Kế hoạch / Tập trung</span>
                                    <span
                                        className={`text-[11px] px-1.5 py-0.2 rounded-full font-semibold ${
                                            sourceFilter === 'KE_HOACH'
                                                ? 'bg-white text-blue-700'
                                                : 'bg-purple-50 text-purple-700'
                                        }`}
                                    >
                                        {sourceCounts.KE_HOACH}
                                    </span>
                                </Button>
                            )}

                            {(sourceCounts.XML > 0 || sourceFilter === 'XML') && (
                                <Button
                                    size="small"
                                    type={sourceFilter === 'XML' ? 'primary' : 'text'}
                                    onClick={() => setSourceFilter(sourceFilter === 'XML' ? 'ALL' : 'XML')}
                                    className={`rounded-lg text-xs font-medium h-[28px] px-2.5 flex items-center gap-1.5 ${
                                        sourceFilter === 'XML'
                                            ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-2xs'
                                            : 'bg-white/80 hover:bg-white text-slate-700 border border-slate-200/60'
                                    }`}
                                >
                                    <FileTextOutlined className={sourceFilter === 'XML' ? 'text-white' : 'text-blue-600'} />
                                    <span>Xử lý hồ sơ XML</span>
                                    <span
                                        className={`text-[11px] px-1.5 py-0.2 rounded-full font-semibold ${
                                            sourceFilter === 'XML'
                                                ? 'bg-white text-blue-700'
                                                : 'bg-blue-50 text-blue-700'
                                        }`}
                                    >
                                        {sourceCounts.XML}
                                    </span>
                                </Button>
                            )}
                        </div>
                    )}

                    {/* Thanh lọc trạng thái bên đối tác: chỉ hiện khi chọn lọc Chờ đối tác */}
                    {statusFilter === 'WAITING_VENDOR' && (
                        <div className="flex flex-wrap items-center gap-1.5 bg-slate-50/90 p-1 rounded-xl border border-slate-200/70">
                            <span className="text-[11px] font-semibold text-slate-500 px-2 select-none">
                                Đối tác:
                            </span>
                            <Button
                                size="small"
                                type={vendorStatusFilter === 'ALL' ? 'primary' : 'text'}
                                onClick={() => setVendorStatusFilter('ALL')}
                                className={`rounded-lg text-xs font-medium h-[28px] px-2.5 flex items-center gap-1.5 ${
                                    vendorStatusFilter === 'ALL'
                                        ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-2xs'
                                        : 'bg-white/80 hover:bg-white text-slate-600 border border-slate-200/60'
                                }`}
                            >
                                <span>🏢 Tất cả</span>
                                <span className={`text-[11px] px-1.5 rounded-full font-semibold ${vendorStatusFilter === 'ALL' ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-600'}`}>
                                    {vendorStatusCounts.ALL}
                                </span>
                            </Button>
                            <Button
                                size="small"
                                type={vendorStatusFilter === 'IN_PROCESSING' ? 'primary' : 'text'}
                                onClick={() => setVendorStatusFilter(vendorStatusFilter === 'IN_PROCESSING' ? 'ALL' : 'IN_PROCESSING')}
                                className={`rounded-lg text-xs font-medium h-[28px] px-2.5 flex items-center gap-1.5 ${
                                    vendorStatusFilter === 'IN_PROCESSING'
                                        ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-2xs'
                                        : 'bg-white/80 hover:bg-white text-amber-700 border border-slate-200/60'
                                }`}
                            >
                                <span>⏳ Chờ đối tác xử lý</span>
                                <span className={`text-[11px] px-1.5 rounded-full font-semibold ${vendorStatusFilter === 'IN_PROCESSING' ? 'bg-white text-blue-700' : 'bg-amber-50 text-amber-700'}`}>
                                    {vendorStatusCounts.IN_PROCESSING}
                                </span>
                            </Button>
                            <Button
                                size="small"
                                type={vendorStatusFilter === 'VENDOR_DONE' ? 'primary' : 'text'}
                                onClick={() => setVendorStatusFilter(vendorStatusFilter === 'VENDOR_DONE' ? 'ALL' : 'VENDOR_DONE')}
                                className={`rounded-lg text-xs font-medium h-[28px] px-2.5 flex items-center gap-1.5 ${
                                    vendorStatusFilter === 'VENDOR_DONE'
                                        ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-2xs'
                                        : 'bg-white/80 hover:bg-white text-emerald-700 border border-slate-200/60'
                                }`}
                            >
                                <span>✅ Đối tác báo đã xong</span>
                                <span className={`text-[11px] px-1.5 rounded-full font-semibold ${vendorStatusFilter === 'VENDOR_DONE' ? 'bg-white text-blue-700' : 'bg-emerald-50 text-emerald-700'}`}>
                                    {vendorStatusCounts.VENDOR_DONE}
                                </span>
                            </Button>
                        </div>
                    )}
                </div>
            )}
            </div>

            <Card className="shadow-sm rounded-2xl overflow-hidden border-slate-100" styles={{ body: { padding: 0 } }}>
                <TicketTable
                    tickets={filteredTickets}
                    loading={loading}
                    departments={departments}
                    user={user}
                    hasPermission={hasPermission}
                    assignmentMode={assignmentMode}
                    onFetchTickets={() => {
                        fetchTickets();
                        fetchITUsers();
                        setStaffStripRefreshKey(prev => prev + 1);
                    }}
                    onReceiveTicket={async (ticketId: string) => {
                        await handleReceiveTicketById(ticketId);
                        setStaffStripRefreshKey(prev => prev + 1);
                    }}
                    onPauseTicket={async (ticket: Ticket, reason?: string) => {
                        await handlePauseTicket(ticket, reason);
                        setStaffStripRefreshKey(prev => prev + 1);
                    }}
                    onResumeTicket={async (ticket: Ticket) => {
                        await handleResumeTicket(ticket);
                        setStaffStripRefreshKey(prev => prev + 1);
                    }}
                    onDeleteTicket={handleDeleteTicket}
                    onProcessClick={(ticket) => {
                        setSelectedTicket(ticket);
                        setIsActionModalVisible(true);
                    }}
                    onChatClick={(ticket) => {
                        setSelectedTicket(ticket);
                        setIsChatVisible(true);
                    }}
                    onEditClick={(ticket) => {
                        setSelectedTicket(ticket);
                        setIsEditModalVisible(true);
                    }}
                    onOpenXmlGroup={(targetTicket) => {
                        if (targetTicket.isXmlGroupRow) {
                            setXmlBatchTarget({
                                groupKey: targetTicket.assigneeId || 'UNASSIGNED',
                                title: targetTicket.assigneeName || 'Chưa phân công',
                            });
                        } else {
                            setXmlBatchTarget({
                                singleTicketId: targetTicket.id,
                                title: targetTicket.assigneeName || 'Chi tiết lỗi XML',
                            });
                        }
                    }}
                    onOpenXmlPage={handleOpenXmlPage}
                    targetDepartment={targetDepartment}
                    viewMode={viewMode}
                />
            </Card>
        </div>
    );

    return (
        <div className="w-full max-w-full sm:max-w-[98%] mx-auto px-3 sm:px-[30px] py-3 sm:py-6 space-y-3 sm:space-y-4 overflow-x-hidden">
            {xmlTabs.length > 0 ? (
                <Tabs
                    type="card"
                    activeKey={activeWorkspaceTab}
                    onChange={setActiveWorkspaceTab}
                    className="custom-tabs"
                    items={[
                        {
                            key: 'REQUESTS',
                            label: (
                                <span className="font-semibold text-xs sm:text-sm">
                                    📋 Quản lý yêu cầu ({targetDepartment})
                                </span>
                            ),
                            children: mainRequestsContent,
                        },
                        ...xmlTabs.map((tab) => ({
                            key: tab.key,
                            label: (
                                <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium">
                                    <span>📄 {tab.title}</span>
                                    <CloseOutlined
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleCloseXmlTab(tab.key);
                                        }}
                                        className="text-[11px] text-slate-400 hover:text-red-500 ml-1"
                                        title="Đóng tab"
                                    />
                                </span>
                            ),
                            children: (
                                <Suspense fallback={<div className="p-6 text-center text-slate-500">Đang tải...</div>}>
                                    <XmlErrorManager
                                        embeddedMode
                                        initialSourceType={tab.sourceType}
                                        filterXmlErrorIds={tab.xmlErrorIds}
                                        filterTicketIds={tab.ticketIds}
                                        filterMaLk={tab.maLk}
                                    />
                                </Suspense>
                            ),
                        })),
                    ]}
                />
            ) : (
                mainRequestsContent
            )}

            {xmlBatchTarget && (
                <XmlBatchDetailModal
                    open={Boolean(xmlBatchTarget)}
                    onCancel={() => setXmlBatchTarget(null)}
                    assigneeName={xmlBatchTarget.title}
                    tickets={activeXmlBatchTickets}
                    user={user}
                    onRefresh={() => {
                        fetchTickets();
                        fetchITUsers();
                        setStaffStripRefreshKey(prev => prev + 1);
                    }}
                    onProcessClick={(ticket) => {
                        setSelectedTicket(ticket);
                        setIsActionModalVisible(true);
                    }}
                    onOpenXmlPage={handleOpenXmlPage}
                />
            )}

            {isActionModalVisible && (
                <TicketActionModal
                    visible={isActionModalVisible}
                    ticket={selectedTicket}
                    itUsers={itUsers}
                    user={user}
                    onCancel={() => setIsActionModalVisible(false)}
                    onOk={(values) => handleUpdateTicket(values, selectedTicket, () => {
                        setIsActionModalVisible(false);
                        fetchITUsers();
                        setStaffStripRefreshKey(prev => prev + 1);
                    })}
                    targetDepartment={targetDepartment}
                />
            )}

            {isEditModalVisible && (
                <EditTicketModal
                    visible={isEditModalVisible}
                    ticket={selectedTicket}
                    onCancel={() => setIsEditModalVisible(false)}
                    onSuccess={() => {
                        setIsEditModalVisible(false);
                        fetchTickets();
                    }}
                    targetDepartment={targetDepartment}
                />
            )}

            <TicketChatModal
                visible={isChatVisible}
                ticket={selectedTicket}
                user={user}
                onClose={() => setIsChatVisible(false)}
                onMessageSent={() => fetchTickets(true)}
            />

            <NotificationSettingsModal
                visible={isSettingsVisible}
                onCancel={() => setIsSettingsVisible(false)}
                targetDepartment={targetDepartment}
                user={user}
            />

            <Drawer
                title={
                    <div className="flex items-center gap-2 text-indigo-900 font-bold text-sm sm:text-base">
                        <span>📊 Báo cáo Giao ban Tuần ({targetDepartment})</span>
                    </div>
                }
                open={isWeeklyBriefingVisible}
                onClose={() => setIsWeeklyBriefingVisible(false)}
                destroyOnHidden={false}
                styles={{
                    wrapper: { width: 'min(1260px, 96vw)' },
                    body: { backgroundColor: '#f8fafc', padding: '16px' },
                }}
            >
                <WeeklyBriefingReportPanel
                    tickets={tickets}
                    itUsers={itUsers}
                    departments={departments}
                    shiftMorningStart={shiftHours?.morningStartTime || '07:00'}
                    targetDepartment={targetDepartment}
                    loading={loading}
                    onRefresh={() => fetchTickets()}
                    onSelectTicket={(ticket) => {
                        setSelectedTicket(ticket as Ticket);
                        setIsActionModalVisible(true);
                    }}
                    defaultStaffId={selectedStaffFilter || user?.id || null}
                />
            </Drawer>
        </div>
    );
}
