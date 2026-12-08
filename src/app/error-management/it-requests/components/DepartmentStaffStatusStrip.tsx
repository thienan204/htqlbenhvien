'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Avatar, Tooltip, Tag, Spin, Button, Collapse, Popover } from 'antd';
import { 
    TeamOutlined, 
    ReloadOutlined, 
    AimOutlined, 
    CheckCircleFilled,
    ClockCircleFilled,
    StopFilled,
    CalendarOutlined
} from '@ant-design/icons';
import { formatAvatarUrl } from '@/utils/avatar';
import { getBasePath } from '@/utils/config';
import { Ticket } from '../types';
import dayjs, { Dayjs } from 'dayjs';

export interface StaffStatusItem {
    id: string;
    username: string;
    name: string;
    role: string;
    isAvailable: boolean;
    dutyOrder: number;
    autoAssignDisabled?: boolean;
    focusReason?: string | null;
    isLeader: boolean;
    isTeamLeader?: boolean;
    phone?: string | null;
    chuc_vu?: string;
    avatar?: string | null;
}

interface DepartmentStaffStatusStripProps {
    targetDepartment?: string;
    tickets?: Ticket[];
    selectedStaffId?: string | null;
    onSelectStaff?: (staffId: string | null) => void;
    user?: any;
    allowedRoles?: string[];
    dateRange?: [Dayjs | null, Dayjs | null] | null;
    shiftHours?: any;
    warningConfig?: any;
    onToggleMyAvailability?: () => void;
    onReceiveTicket?: (ticketId: string) => void;
    onStaffSynced?: (staffList: StaffStatusItem[]) => void;
    refreshTrigger?: number;
}

export function DepartmentStaffStatusStrip({
    targetDepartment = 'CNTT',
    tickets = [],
    selectedStaffId = null,
    onSelectStaff,
    user,
    allowedRoles = ['ADMIN', 'CNTT'],
    dateRange,
    shiftHours,
    warningConfig,
    onToggleMyAvailability,
    onReceiveTicket,
    onStaffSynced,
    refreshTrigger = 0
}: DepartmentStaffStatusStripProps) {
    const [staffList, setStaffList] = useState<StaffStatusItem[]>([]);
    const [loading, setLoading] = useState(false);
    const isMountedRef = useRef(true);
    const onStaffSyncedRef = useRef(onStaffSynced);
    onStaffSyncedRef.current = onStaffSynced;

    // Kiểm tra quyền hạn theo Role: Chỉ ADMIN, targetDepartment hoặc các role được cấu hình mới thấy
    const isAllowed = useMemo(() => {
        if (!user) return false;
        if (user.role === 'ADMIN') return true;
        if (user.role === targetDepartment) return true;
        if (allowedRoles && allowedRoles.includes(user.role)) return true;
        // Kiểm tra nhân viên thuộc phòng ban tương ứng
        if (targetDepartment === 'CNTT' && user.ma_khoa === 'KP046') return true;
        if (targetDepartment === 'VTYT' && user.ma_khoa === 'KP038') return true;
        if (targetDepartment === 'HCQT' && user.ma_khoa === 'KP040') return true;
        return false;
    }, [user, targetDepartment, allowedRoles]);

    // Trạng thái đóng/mở Accordion (ghi nhớ vào localStorage)
    const [activeKeys, setActiveKeys] = useState<string[]>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('it_staff_status_expanded');
            if (saved !== null) {
                return saved === 'true' ? ['staff_status_panel'] : [];
            }
        }
        return ['staff_status_panel']; // Mặc định mở
    });

    const handleCollapseChange = (keys: string | string[]) => {
        const nextKeys = Array.isArray(keys) ? keys : [keys];
        setActiveKeys(nextKeys);
        if (typeof window !== 'undefined') {
            localStorage.setItem('it_staff_status_expanded', String(nextKeys.includes('staff_status_panel')));
        }
    };

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const fetchStaffStatus = useCallback(async (silent: boolean = false) => {
        if (!isAllowed) return;
        try {
            if (!silent) setLoading(true);
            const userIdParam = user?.id ? `&userId=${encodeURIComponent(user.id)}` : '';
            const res = await fetch(
                `${getBasePath()}/api/error-management/duty-roster?targetDepartment=${targetDepartment}${userIdParam}&_t=${Date.now()}`,
                { cache: 'no-store' }
            );
            if (res.ok && isMountedRef.current) {
                const data: StaffStatusItem[] = await res.json();
                if (isMountedRef.current && Array.isArray(data)) {
                    setStaffList(prev => (JSON.stringify(prev) === JSON.stringify(data) ? prev : data));
                    onStaffSyncedRef.current?.(data);
                }
            }
        } catch (error) {
            if (!silent) console.warn('Lỗi tải trạng thái nhân sự:', error);
        } finally {
            if (!silent && isMountedRef.current) {
                setLoading(false);
            }
        }
    }, [targetDepartment, isAllowed, user?.id]);

    useEffect(() => {
        fetchStaffStatus(refreshTrigger > 0);
    }, [fetchStaffStatus, refreshTrigger]);

    // Tự động đồng bộ trạng thái nhân sự mỗi 5 giây (không load lại trang) và khi quay lại tab
    useEffect(() => {
        if (!isAllowed) return;
        const interval = setInterval(() => {
            if (typeof document === 'undefined' || !document.hidden) {
                fetchStaffStatus(true);
            }
        }, 5000);
        const handleVisibilityChange = () => {
            if (!document.hidden) {
                fetchStaffStatus(true);
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [isAllowed, fetchStaffStatus]);

    // Tính số ticket đang xử lý & danh sách việc Kế hoạch chờ nhận cho từng nhân sự (đồng bộ theo dateRange nếu có lọc)
    const staffTicketStats = useMemo(() => {
        const map = new Map<string, { active: number; done: number; totalPending: number; plannedTickets: Ticket[]; activeFocusTicket: Ticket | null }>();
        const start = dateRange && dateRange[0] ? dateRange[0] : null;
        const end = dateRange && dateRange[1] ? dateRange[1] : null;

        tickets.forEach(t => {
            const assignee = t.assigneeId || t.transferToId;
            if (!assignee) return;

            const current = map.get(assignee) || { active: 0, done: 0, totalPending: 0, plannedTickets: [], activeFocusTicket: null };
            const isResolved = ['RESOLVED', 'CLOSED'].includes(t.status);

            // Ghi nhận việc Tập trung đang chạy thực tế để đồng bộ ngay trạng thái Tập trung trên thẻ nhân sự
            if (t.status === 'IN_PROGRESS' && t.isFocusTask && t.assigneeId === assignee && !current.activeFocusTicket) {
                current.activeFocusTicket = t;
            }

            // Ghi nhận các phiếu Kế hoạch đang chờ nhận việc (PENDING và có lịch hẹn / isFocusTask)
            const dyn = (t.dynamicFields as Record<string, any>) || {};
            if (t.status === 'PENDING' && t.assigneeId === assignee && (dyn.scheduledAt || dyn['Thời gian thực hiện'] || t.isFocusTask)) {
                current.plannedTickets.push(t);
            }

            // Tính tổng tồn đọng chưa hoàn thành từ trước đến nay
            if (!isResolved) {
                current.totalPending += 1;
            }

            // Kiểm tra xem ticket có phát sinh trong khoảng thời gian dateRange được chọn không
            let isInPeriod = true;
            if (t.createdAt && (start || end)) {
                const created = dayjs(t.createdAt);
                if (start && end) {
                    isInPeriod = (created.isAfter(start) || created.isSame(start)) && (created.isBefore(end) || created.isSame(end));
                } else if (start) {
                    isInPeriod = created.isAfter(start) || created.isSame(start);
                } else if (end) {
                    isInPeriod = created.isBefore(end) || created.isSame(end);
                }
            }

            if (isInPeriod) {
                if (isResolved) {
                    current.done += 1;
                } else {
                    current.active += 1;
                }
            }
            map.set(assignee, current);
        });
        return map;
    }, [tickets, dateRange]);

    // Danh sách nhân sự hiển thị thông minh:
    // 1. Kỹ thuật viên (!s.isLeader): Luôn hiển thị
    // 2. Lãnh đạo phòng (s.isLeader): Hiển thị khi BẬT nhận việc, BẬT tập trung hoặc đang có ticket phụ trách
    const displayStaff = useMemo(() => {
        return staffList
            .filter(s => {
                if (!s.isLeader) return true;
                const stat = staffTicketStats.get(s.id);
                const activeCount = stat?.active || 0;
                // Lãnh đạo hiển thị nếu: Bật nhận việc HOẶC Đang ở chế độ Tập trung HOẶC đang có ticket đang xử lý
                return s.isAvailable || s.autoAssignDisabled || Boolean(s.focusReason) || Boolean(stat?.activeFocusTicket) || activeCount > 0;
            })
            .sort((a, b) => {
                // Kỹ thuật viên sắp xếp theo dutyOrder, lãnh đạo trực xếp kế tiếp
                if (a.isLeader !== b.isLeader) {
                    return a.isLeader ? 1 : -1;
                }
                return (a.dutyOrder || 99) - (b.dutyOrder || 99);
            });
    }, [staffList, staffTicketStats]);

    // Thống kê số lượng theo trạng thái (Ưu tiên: 1. Tập trung -> 2. Sẵn sàng -> 3. Tắt nhận việc)
    const stats = useMemo(() => {
        const isStaffFocused = (s: StaffStatusItem) =>
            Boolean(s.autoAssignDisabled || s.focusReason || staffTicketStats.get(s.id)?.activeFocusTicket);

        const total = displayStaff.length;
        const focus = displayStaff.filter(isStaffFocused).length;
        const ready = displayStaff.filter(s => s.isAvailable && !isStaffFocused(s)).length;
        const off = displayStaff.filter(s => !s.isAvailable && !isStaffFocused(s)).length;
        const leadersActive = displayStaff.filter(s => s.isLeader && !s.isTeamLeader).length;
        return { total, ready, focus, off, leadersActive };
    }, [displayStaff, staffTicketStats]);

    const getInitials = (text?: string) => {
        if (!text) return 'U';
        const clean = text.trim();
        if (/^\d+$/.test(clean)) return 'U';
        const words = clean.split(/\s+/).filter(Boolean);
        if (words.length === 0) return 'U';
        const lastName = words[words.length - 1];
        return lastName.charAt(0).toUpperCase();
    };

    // Xác định xem hiện tại có đang trong Khung Giờ Hành Chính hay không
    const isCurrentOfficeHours = useMemo(() => {
        const now = dayjs();
        const dayOfWeek = now.day();
        // Cuối tuần: Thứ 7 (6), Chủ nhật (0) -> Ca trực / ngoài giờ
        if (dayOfWeek === 0 || dayOfWeek === 6) return false;

        const currentMinutes = now.hour() * 60 + now.minute();
        
        // Ca sáng
        const [mStartH, mStartM] = (shiftHours?.morningStartTime || '07:00').split(':').map((n: string) => parseInt(n, 10));
        const [mEndH, mEndM] = (shiftHours?.morningEndTime || '11:30').split(':').map((n: string) => parseInt(n, 10));
        const morningStart = (mStartH || 7) * 60 + (mStartM || 0);
        const morningEnd = (mEndH || 11) * 60 + (mEndM || 30);

        // Ca chiều
        const [aStartH, aStartM] = (shiftHours?.afternoonStartTime || '13:30').split(':').map((n: string) => parseInt(n, 10));
        const [aEndH, aEndM] = (shiftHours?.afternoonEndTime || '17:00').split(':').map((n: string) => parseInt(n, 10));
        const afternoonStart = (aStartH || 13) * 60 + (aStartM || 30);
        const afternoonEnd = (aEndH || 17) * 60 + (aEndM || 0);

        const isMorning = currentMinutes >= morningStart && currentMinutes < morningEnd;
        const isAfternoon = currentMinutes >= afternoonStart && currentMinutes < afternoonEnd;
        return isMorning || isAfternoon;
    }, [shiftHours]);

    // Nếu không có quyền xem hoặc không có nhân viên: Không render
    if (!isAllowed) {
        return null;
    }

    if (displayStaff.length === 0 && !loading) {
        return null;
    }

    const showWarningBanner = stats.ready === 0 && !loading && displayStaff.length > 0;

    return (
        <div className="w-full transition-all flex flex-col gap-2">
            {/* Banner Cảnh báo nổi bật khi không có ai sẵn sàng nhận việc */}
            {showWarningBanner && (
                <div className={`p-3 sm:p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs transition-all ${
                    isCurrentOfficeHours 
                        ? 'bg-red-50/95 border-red-300 text-red-950 ring-1 ring-red-200' 
                        : 'bg-amber-50/95 border-amber-300 text-amber-950 ring-1 ring-amber-200'
                }`}>
                    <div className="flex items-start sm:items-center gap-2.5">
                        <span className="text-xl sm:text-2xl shrink-0 leading-none">
                            {isCurrentOfficeHours ? '🚨' : '🌙'}
                        </span>
                        <div>
                            <div className="text-xs sm:text-sm font-bold flex items-center gap-1.5 flex-wrap">
                                <span>
                                    {isCurrentOfficeHours 
                                        ? `CẢNH BÁO GIỜ HÀNH CHÍNH: PHÒNG ${targetDepartment} KHÔNG CÒN AI NHẬN VIỆC (0 Sẵn sàng)!` 
                                        : `CẢNH BÁO CA TRỰC: Chưa có nhân viên trực ban nào bật nhận việc!`}
                                </span>
                                <Tag color={isCurrentOfficeHours ? 'error' : 'warning'} className="m-0 text-[10px] uppercase font-bold py-0 px-1.5 rounded">
                                    {isCurrentOfficeHours ? 'Hành chính' : 'Ca trực'}
                                </Tag>
                            </div>
                            <div className="text-[11px] sm:text-xs mt-0.5 leading-relaxed opacity-90">
                                {isCurrentOfficeHours ? (
                                    <span>
                                        Khoa/Phòng gửi yêu cầu sẽ thấy cảnh báo & Hotline hành chính: <strong className="font-mono text-red-700 underline">{warningConfig?.officeWarningPhone || '02053600553'}</strong>. Đề nghị kỹ thuật viên bật nhận việc ngay!
                                    </span>
                                ) : (
                                    <span>
                                        Khoa/Phòng gửi yêu cầu sẽ thấy cảnh báo & Hotline trực ban: <strong className="font-mono text-amber-800 underline">{warningConfig?.dutyWarningPhone || '02053600553'}</strong>.
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {onToggleMyAvailability && (
                        <Button
                            size="small"
                            type="primary"
                            danger={isCurrentOfficeHours}
                            onClick={onToggleMyAvailability}
                            className={`shrink-0 text-xs font-semibold rounded-xl shadow-xs self-start sm:self-center ${!isCurrentOfficeHours ? '!bg-amber-600 hover:!bg-amber-500' : ''}`}
                        >
                            ⚡ Bật nhận việc của tôi
                        </Button>
                    )}
                </div>
            )}

            <Collapse
                activeKey={activeKeys}
                onChange={handleCollapseChange}
                className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden [&_.ant-collapse-header]:p-3 sm:[&_.ant-collapse-header]:p-3.5 [&_.ant-collapse-content-box]:p-3 sm:[&_.ant-collapse-content-box]:p-4 [&_.ant-collapse-content-box]:pt-0"
                bordered={false}
                items={[
                    {
                        key: 'staff_status_panel',
                        label: (
                            <div className="flex flex-wrap items-center justify-between gap-2 w-full pr-1 sm:pr-2 select-none">
                                {/* Bên trái: Icon & Tiêu đề */}
                                <div className="flex items-center gap-2">
                                    <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-sm shrink-0">
                                        <TeamOutlined />
                                    </div>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-bold text-slate-800 text-sm sm:text-base">
                                            Trạng thái nhân viên {targetDepartment}
                                        </span>
                                        <span className="text-xs text-slate-400 hidden sm:inline font-normal">
                                            ({displayStaff.length} nhân sự{stats.leadersActive > 0 ? `, gồm ${stats.leadersActive} lãnh đạo tham gia nhận việc` : ''})
                                        </span>
                                    </div>
                                </div>

                                {/* Bên phải: Thống kê nhanh & Nút refresh */}
                                <div 
                                    className="flex items-center gap-2" 
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <Tag color="success" className="m-0 rounded-full text-xs font-semibold px-2 py-0.5 border-none shadow-xs">
                                            <CheckCircleFilled className="mr-1 text-[11px]" />
                                            {stats.ready} Sẵn sàng
                                        </Tag>

                                        {stats.focus > 0 && (
                                            <Tag color="warning" className="m-0 rounded-full text-xs font-semibold px-2 py-0.5 border-none shadow-xs">
                                                <ClockCircleFilled className="mr-1 text-[11px]" />
                                                {stats.focus} Tập trung
                                            </Tag>
                                        )}

                                        {stats.off > 0 && (
                                            <Tag color="default" className="m-0 rounded-full text-xs font-semibold px-2 py-0.5 border-none text-slate-500 shadow-xs">
                                                <StopFilled className="mr-1 text-[11px] text-slate-400" />
                                                {stats.off} Tắt nhận việc
                                            </Tag>
                                        )}
                                    </div>

                                    <Tooltip title="Làm mới trạng thái">
                                        <Button 
                                            type="text" 
                                            size="small" 
                                            icon={<ReloadOutlined className={loading ? 'animate-spin text-blue-600' : 'text-slate-400 hover:text-blue-600'} />} 
                                            onClick={() => fetchStaffStatus(false)}
                                            className="rounded-lg hover:bg-slate-100"
                                        />
                                    </Tooltip>
                                </div>
                            </div>
                        ),
                        children: (
                            <div>
                                {loading && displayStaff.length === 0 ? (
                                    <div className="flex items-center justify-center py-6 text-slate-400 text-xs">
                                        <Spin size="small" className="mr-2" /> Đang cập nhật trạng thái nhân viên...
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 pt-2">
                                        {displayStaff.map(staff => {
                                            const ticketStat = staffTicketStats.get(staff.id) || { active: 0, done: 0, totalPending: 0, plannedTickets: [], activeFocusTicket: null };
                                            const isFocus = Boolean(staff.autoAssignDisabled || staff.focusReason || ticketStat.activeFocusTicket);
                                            const isReady = staff.isAvailable && !isFocus;
                                            const isOff = !staff.isAvailable && !isFocus;
                                            const isSelected = selectedStaffId === staff.id;
                                            const plannedList = ticketStat.plannedTickets || [];
                                            const canReceiveForStaff = Boolean(
                                                onReceiveTicket &&
                                                (user?.id === staff.id || user?.role === 'ADMIN' || user?.isManager)
                                            );

                                            // Xác định trạng thái hiển thị
                                            let statusBadgeColor = 'bg-slate-400';
                                            let statusText = 'Tắt nhận việc';
                                            let statusTagColor = 'default';

                                            if (isReady) {
                                                statusBadgeColor = 'bg-emerald-500 ring-2 ring-emerald-200';
                                                statusText = 'Sẵn sàng';
                                                statusTagColor = 'success';
                                            } else if (isFocus) {
                                                statusBadgeColor = 'bg-amber-500 ring-2 ring-amber-200';
                                                statusText = 'Tập trung';
                                                statusTagColor = 'warning';
                                            }

                                            return (
                                                <div
                                                    key={staff.id}
                                                    onClick={() => {
                                                        if (onSelectStaff) {
                                                            onSelectStaff(isSelected ? null : staff.id);
                                                        }
                                                    }}
                                                    className={`relative flex items-center gap-2.5 p-2 sm:p-2.5 rounded-xl border transition-all duration-200 cursor-pointer select-none ${
                                                        isSelected
                                                            ? 'bg-blue-50/70 border-blue-400 ring-2 ring-blue-300 shadow-sm'
                                                            : 'bg-slate-50/60 hover:bg-white border-slate-200/70 hover:border-blue-200 hover:shadow-xs'
                                                    }`}
                                                >
                                                    {/* Avatar & Status Dot */}
                                                    <div className="relative shrink-0">
                                                        <div className="w-10 h-10 rounded-full p-0.5 bg-white shadow-xs ring-1 ring-slate-200 flex items-center justify-center overflow-hidden">
                                                            {staff.avatar ? (
                                                                <img
                                                                    src={formatAvatarUrl(staff.avatar)}
                                                                    alt={staff.name}
                                                                    className="w-full h-full object-contain p-0.5 bg-white rounded-full"
                                                                    onError={(e) => {
                                                                        (e.target as HTMLElement).style.display = 'none';
                                                                    }}
                                                                />
                                                            ) : (
                                                                <Avatar
                                                                    size={36}
                                                                    className={`text-white font-bold text-sm flex items-center justify-center ${
                                                                        staff.isLeader 
                                                                            ? 'bg-gradient-to-br from-purple-600 to-indigo-700' 
                                                                            : (staff.isTeamLeader || (staff.chuc_vu && staff.chuc_vu.toLowerCase().includes('tổ trưởng')))
                                                                            ? 'bg-gradient-to-br from-blue-600 to-cyan-600'
                                                                            : 'bg-gradient-to-br from-blue-500 to-indigo-600'
                                                                    }`}
                                                                >
                                                                    {getInitials(staff.name)}
                                                                </Avatar>
                                                            )}
                                                        </div>

                                                        {/* Chấm tròn trạng thái */}
                                                        <span
                                                            className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white ${statusBadgeColor} ${
                                                                isReady ? 'animate-pulse' : ''
                                                            }`}
                                                        />
                                                    </div>

                                                    {/* Thông tin nhân viên */}
                                                    <div className="min-w-0 flex-1 space-y-0.5">
                                                        <div className="flex items-center justify-between gap-1">
                                                            <div 
                                                                className="font-bold text-slate-800 text-xs sm:text-sm truncate" 
                                                                title={staff.name}
                                                            >
                                                                {staff.name}
                                                            </div>
                                                            {staff.isLeader ? (
                                                                <Tag color="purple" className="m-0 text-[10px] px-1.5 py-0 border-none font-semibold shrink-0 shadow-2xs">
                                                                    {staff.chuc_vu || 'Lãnh đạo'}
                                                                </Tag>
                                                            ) : (staff.isTeamLeader || (staff.chuc_vu && staff.chuc_vu.toLowerCase().includes('tổ trưởng'))) ? (
                                                                <Tag color="blue" className="m-0 text-[10px] px-1.5 py-0 border-none font-semibold shrink-0 shadow-2xs">
                                                                    {staff.chuc_vu || 'Tổ trưởng'}
                                                                </Tag>
                                                            ) : null}
                                                        </div>

                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            {isFocus ? (
                                                                <Tooltip title={`Chế độ tập trung: ${staff.focusReason || ticketStat.activeFocusTicket?.ten_loi || 'Nhiệm vụ chuyên sâu'}`}>
                                                                    <Tag 
                                                                        color={statusTagColor} 
                                                                        className="m-0 text-[10px] sm:text-[11px] px-1 py-0 border-none font-medium flex items-center gap-0.5 cursor-help"
                                                                    >
                                                                        <AimOutlined className="text-[10px]" /> Tập trung
                                                                    </Tag>
                                                                </Tooltip>
                                                            ) : (
                                                                <Tag 
                                                                    color={statusTagColor} 
                                                                    className="m-0 text-[10px] sm:text-[11px] px-1 py-0 border-none font-medium"
                                                                >
                                                                    {statusText}
                                                                </Tag>
                                                            )}

                                                            {/* Số lượng ticket đang xử lý */}
                                                            {ticketStat.active > 0 ? (
                                                                <Tooltip title={
                                                                    ticketStat.totalPending > ticketStat.active 
                                                                        ? `Đang xử lý ${ticketStat.active} việc trong khung giờ này (Tổng tồn đọng chưa xong: ${ticketStat.totalPending} việc)` 
                                                                        : `Đang xử lý ${ticketStat.active} yêu cầu`
                                                                }>
                                                                    <span 
                                                                        className="text-[10px] sm:text-[11px] font-bold text-blue-700 bg-blue-100/90 px-1.5 py-0.2 rounded-md cursor-help"
                                                                    >
                                                                        {ticketStat.active} việc
                                                                    </span>
                                                                </Tooltip>
                                                            ) : (
                                                                <Tooltip title={ticketStat.totalPending > 0 ? `Không có việc trong khung giờ này (Tổng tồn đọng cũ: ${ticketStat.totalPending} việc)` : 'Không có việc'}>
                                                                    <span className="text-[10px] text-slate-400 font-normal cursor-help">
                                                                        0 việc
                                                                    </span>
                                                                </Tooltip>
                                                            )}
                                                        </div>

                                                        {/* Hàng nút Kế hoạch & Nhận việc ngay trên thẻ Nhân viên khi có lịch hẹn */}
                                                        {plannedList.length > 0 && (
                                                            <div
                                                                className="flex items-center gap-1 pt-1 flex-wrap"
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                {canReceiveForStaff && (
                                                                    <Tooltip title={`Bắt đầu nhận việc: ${plannedList[0].ten_loi}`}>
                                                                        <Button
                                                                            size="small"
                                                                            type="primary"
                                                                            onClick={() => onReceiveTicket?.(plannedList[0].id)}
                                                                            className="!h-5 !px-1.5 !text-[10px] font-semibold bg-green-600 hover:bg-green-500 border-green-600 rounded"
                                                                        >
                                                                            Nhận việc
                                                                        </Button>
                                                                    </Tooltip>
                                                                )}
                                                                <Popover
                                                                    trigger="click"
                                                                    placement="bottom"
                                                                    title={
                                                                        <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                                                                            <CalendarOutlined className="text-indigo-600" />
                                                                            Kế hoạch giao cho {staff.name} ({plannedList.length})
                                                                        </span>
                                                                    }
                                                                    content={
                                                                        <div className="w-[320px] max-w-[85vw] space-y-2 max-h-[260px] overflow-y-auto">
                                                                            {plannedList.map(pt => {
                                                                                const ptDyn = (pt.dynamicFields as Record<string, any>) || {};
                                                                                const timeLabel = ptDyn['Thời gian thực hiện'] || (ptDyn.scheduledAt ? dayjs(ptDyn.scheduledAt).format('HH:mm DD/MM/YYYY') : 'Chờ nhận việc');
                                                                                return (
                                                                                    <div key={pt.id} className="p-2 rounded-lg bg-indigo-50/70 border border-indigo-200 space-y-1 text-xs">
                                                                                        <div className="flex items-center justify-between gap-2">
                                                                                            <Tag color="indigo" className="m-0 text-[10px] font-semibold">
                                                                                                📅 {timeLabel}
                                                                                            </Tag>
                                                                                            {canReceiveForStaff && (
                                                                                                <Button
                                                                                                    size="small"
                                                                                                    type="primary"
                                                                                                    onClick={() => onReceiveTicket?.(pt.id)}
                                                                                                    className="!h-5 !px-2 !text-[10px] bg-green-600 hover:bg-green-500 border-green-600"
                                                                                                >
                                                                                                    Nhận việc
                                                                                                </Button>
                                                                                            )}
                                                                                        </div>
                                                                                        <div className="font-semibold text-slate-800 break-words">
                                                                                            {pt.ten_loi}
                                                                                        </div>
                                                                                        {ptDyn['Người giao việc'] && (
                                                                                            <div className="text-[11px] text-slate-500">
                                                                                                Giao bởi: {ptDyn['Người giao việc']}
                                                                                            </div>
                                                                                        )}
                                                                                    </div>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    }
                                                                >
                                                                    <Button
                                                                        size="small"
                                                                        type="default"
                                                                        icon={<CalendarOutlined className="text-[10px]" />}
                                                                        className="!h-5 !px-1.5 !text-[10px] font-semibold text-indigo-700 bg-indigo-50 border-indigo-300 hover:!bg-indigo-100 rounded"
                                                                    >
                                                                        Kế hoạch ({plannedList.length})
                                                                    </Button>
                                                                </Popover>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )
                    }
                ]}
            />
        </div>
    );
}
