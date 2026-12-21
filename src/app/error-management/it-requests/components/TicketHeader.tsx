import React, { useState, useEffect } from 'react';
import { Button, Switch, Popover, Input, Segmented, Select, Tag, Alert, message, DatePicker, Modal, Tooltip } from 'antd';
import { PlusOutlined, CarryOutOutlined, SettingOutlined, AimOutlined, ShopOutlined, UserOutlined, TeamOutlined, CalendarOutlined, ClockCircleOutlined, BarChartOutlined } from '@ant-design/icons';
import Link from 'next/link';
import dayjs, { Dayjs } from 'dayjs';
import type { FocusLocationType } from '../utils/focusTaskUtils';

interface TicketHeaderProps {
    user: any;
    isAdmin: boolean;
    isAvailable: boolean;
    togglingAvailability: boolean;
    onToggleAvailability: (checked: boolean) => void;
    onCreateRequest: () => void;
    onOpenSettings: () => void;
    onOpenWeeklyBriefing?: () => void;
    targetDepartment?: string;
    autoAssignDisabled?: boolean;
    focusReason?: string;
    togglingFocusMode?: boolean;
    onToggleFocusMode?: (
        disabled: boolean,
        reason?: string,
        targetUserIds?: string | string[],
        options?: {
            scheduledAt?: string | null;
            focusType?: FocusLocationType;
            focusDepartmentCode?: string | null;
        }
    ) => void;
    staffList?: any[];
    departments?: any[];
}

export const TicketHeader: React.FC<TicketHeaderProps> = ({
    user,
    isAdmin,
    isAvailable,
    togglingAvailability,
    onToggleAvailability,
    onCreateRequest,
    onOpenSettings,
    onOpenWeeklyBriefing,
    targetDepartment = 'CNTT',
    autoAssignDisabled = false,
    focusReason = '',
    togglingFocusMode = false,
    onToggleFocusMode,
    staffList = [],
    departments = []
}) => {
    const isPureAdminAccount = user?.role === 'ADMIN';
    const [focusPopoverOpen, setFocusPopoverOpen] = useState(false);
    const [reasonInput, setReasonInput] = useState(focusReason);
    const [focusTarget, setFocusTarget] = useState<'SELF' | 'STAFF'>(() =>
        user?.role === 'ADMIN' && !autoAssignDisabled ? 'STAFF' : 'SELF'
    );
    const [selfFocusType, setSelfFocusType] = useState<FocusLocationType>('AT_OFFICE');
    const [selfDepartmentCode, setSelfDepartmentCode] = useState<string | undefined>(undefined);
    const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
    const [staffReasonInput, setStaffReasonInput] = useState('');
    const [staffFocusType, setStaffFocusType] = useState<FocusLocationType>('AT_OFFICE');
    const [staffDepartmentCode, setStaffDepartmentCode] = useState<string | undefined>(undefined);
    const [useSchedule, setUseSchedule] = useState(false);
    const [scheduledDateTime, setScheduledDateTime] = useState<Dayjs | null>(null);

    useEffect(() => {
        setReasonInput(focusReason);
    }, [focusReason]);

    useEffect(() => {
        if (isPureAdminAccount && !autoAssignDisabled) {
            setFocusTarget('STAFF');
        }
    }, [isPureAdminAccount, autoAssignDisabled]);

    const isVTYT = targetDepartment === 'VTYT';
    const isHCQT = targetDepartment === 'HCQT';

    let title = 'Quản lý yêu cầu CNTT';
    if (isVTYT) title = 'Quản lý yêu cầu Vật tư Y tế';
    if (isHCQT) title = 'Quản lý yêu cầu Hành chính Quản trị';

    let description = 'Quản lý các ticket hỗ trợ gửi lên phòng CNTT';
    if (isVTYT) description = 'Quản lý các ticket hỗ trợ gửi lên phòng Vật tư Y tế';
    if (isHCQT) description = 'Quản lý các ticket hỗ trợ gửi lên phòng Hành chính Quản trị';
    const isDeptMember = user?.role === targetDepartment || user?.role === 'ADMIN' || (
        (targetDepartment === 'CNTT' && user?.ma_khoa === 'KP046') ||
        (targetDepartment === 'VTYT' && user?.ma_khoa === 'KP038') ||
        (targetDepartment === 'HCQT' && user?.ma_khoa === 'KP040')
    );

    // Xác định xem người dùng có phải là Lãnh đạo quản lý phòng không
    const isManager = Boolean(
        user?.isManager ||
        user?.role === 'ADMIN' ||
        user?.isLeader ||
        user?.isDeptLeader ||
        user?.isITLeader ||
        (user?.staff?.chuc_vu_ref?.name && (
            user.staff.chuc_vu_ref.name.toLowerCase().includes('trưởng') ||
            user.staff.chuc_vu_ref.name.toLowerCase().includes('phó')
        ))
    );

    // Lọc danh sách nhân viên khác để Lãnh đạo giao việc
    const subordinateStaff = (staffList || []).filter((s: any) => s.id !== user?.id);
    const selectedStaffObjects = subordinateStaff.filter((s: any) => selectedStaffIds.includes(s.id));
    const activeFocusInSelection = selectedStaffObjects.filter((s: any) => s.autoAssignDisabled);

    const departmentOptions = (departments || []).map((d: any) => ({
        value: d.ma_khoa,
        label: `${d.ten_khoa} (${d.ma_khoa})`
    }));

    const renderFocusLocationSelector = (
        focusTypeVal: FocusLocationType,
        onChangeType: (val: FocusLocationType) => void,
        deptCodeVal: string | undefined,
        onChangeDeptCode: (val: string | undefined) => void
    ) => (
        <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2">
            <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">Hình thức thực hiện:</label>
                <span className="text-[11px] text-slate-400">Mặc định tại phòng</span>
            </div>
            <Segmented
                block
                size="small"
                value={focusTypeVal}
                onChange={(val) => {
                    const nextType = val as FocusLocationType;
                    onChangeType(nextType);
                    if (nextType !== 'ON_SITE') {
                        onChangeDeptCode(undefined);
                    }
                }}
                options={[
                    { label: '🏢 Tập trung tại phòng', value: 'AT_OFFICE' },
                    { label: '🚶 Đi khoa phòng', value: 'ON_SITE' }
                ]}
                className="bg-slate-200/60"
            />
            {focusTypeVal === 'ON_SITE' && (
                <div>
                    <label className="text-[11px] font-medium text-purple-900 block mb-1">
                        Khoa/Phòng đi <span className="text-slate-400 font-normal">(không bắt buộc)</span>:
                    </label>
                    <Select
                        allowClear
                        showSearch
                        size="small"
                        placeholder="Chọn khoa/phòng đi để hiển thị rõ..."
                        value={deptCodeVal}
                        onChange={(val) => onChangeDeptCode(val)}
                        optionFilterProp="label"
                        options={departmentOptions}
                        className="w-full text-xs"
                    />
                </div>
            )}
        </div>
    );

    return (
        <div className="flex flex-col sm:flex-row sm:justify-between items-start sm:items-center bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-slate-100 gap-4">
            <div className="flex items-center gap-3 sm:gap-4">
                <div className="w-10 h-10 sm:w-12 sm:h-12 bg-blue-50 text-blue-600 border border-blue-100 rounded-xl flex items-center justify-center text-xl sm:text-2xl flex-shrink-0">
                    <CarryOutOutlined />
                </div>
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-800 m-0">{title}</h1>
                    <p className="text-sm sm:text-base text-slate-500 m-0">{description}</p>
                </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 w-full sm:w-auto items-stretch sm:items-center mt-3 sm:mt-0">
                {isDeptMember && (
                    <div className="flex items-center gap-2 flex-wrap md:flex-nowrap justify-between sm:justify-start">
                        <Tooltip title="Trạng thái nhận việc tự động của bạn">
                            <div className="flex items-center gap-2 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 whitespace-nowrap shrink-0">
                                <span className="text-xs sm:text-sm font-medium text-slate-600">Nhận việc:</span>
                                <Switch
                                    checked={isAvailable}
                                    loading={togglingAvailability}
                                    onChange={onToggleAvailability}
                                    checkedChildren="Bật"
                                    unCheckedChildren="Tắt"
                                />
                            </div>
                        </Tooltip>

                        {/* Chế độ tập trung (Tự động tạo phiếu và miễn chia việc tự động) */}
                        {onToggleFocusMode && (
                            <Popover
                                trigger="click"
                                open={focusPopoverOpen}
                                onOpenChange={setFocusPopoverOpen}
                                placement="bottomRight"
                                title={
                                    <div className="font-semibold text-slate-800 flex items-center gap-1.5 pb-1 border-b border-slate-100">
                                        <AimOutlined className="text-amber-500 text-base" /> Chế độ tập trung
                                    </div>
                                }
                                content={
                                    <div className="w-[420px] max-w-[90vw] space-y-3 py-1">
                                        {/* Nếu là Lãnh đạo quản lý phòng: Cho phép chọn Cho mình hoặc Giao cho nhân viên */}
                                        {isManager && (
                                            <div className="pb-1 border-b border-slate-100">
                                                <Segmented
                                                    value={focusTarget}
                                                    onChange={(val) => setFocusTarget(val as 'SELF' | 'STAFF')}
                                                    options={[
                                                        {
                                                            label: <span className="flex items-center gap-1.5 font-medium text-xs"><UserOutlined /> Cho chính tôi</span>,
                                                            value: 'SELF'
                                                        },
                                                        {
                                                            label: <span className="flex items-center gap-1.5 font-medium text-xs"><TeamOutlined /> Giao cho nhân viên</span>,
                                                            value: 'STAFF'
                                                        },
                                                    ]}
                                                    block
                                                    size="small"
                                                    className="bg-slate-100"
                                                />
                                            </div>
                                        )}

                                        {focusTarget === 'SELF' ? (
                                            /* LOẠI 1: BẢN THÂN TỰ TẬP TRUNG (KTV HOẶC LÃNH ĐẠO TỰ BẬT) */
                                            <div className="space-y-3">
                                                {isPureAdminAccount && !autoAssignDisabled && (
                                                    <Alert
                                                        type="warning"
                                                        showIcon
                                                        className="rounded-xl text-xs"
                                                        title={<span className="font-semibold text-amber-900">Đang dùng tài khoản Quản trị viên (ADMIN)</span>}
                                                        description={
                                                            <div className="space-y-1.5 text-[11px] text-amber-800">
                                                                <div>Việc tập trung tạo ở mục này sẽ gắn vào tài khoản <strong>ADMIN</strong> thay vì tài khoản kỹ thuật viên cá nhân.</div>
                                                                <Button
                                                                    size="small"
                                                                    type="link"
                                                                    className="p-0 h-auto text-[11px] font-semibold"
                                                                    onClick={() => setFocusTarget('STAFF')}
                                                                >
                                                                    👉 Chuyển sang tab &quot;Giao cho nhân viên&quot;
                                                                </Button>
                                                            </div>
                                                        }
                                                    />
                                                )}
                                                <p className="text-xs text-slate-500 m-0 leading-relaxed">
                                                    Khi bật, hệ thống sẽ <strong>miễn phân công tự động</strong> việc mới từ khoa phòng và <strong>tự động tạo một Yêu cầu</strong> để bạn theo dõi tiến độ.
                                                </p>
                                                {autoAssignDisabled && focusReason && (
                                                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs text-amber-900 space-y-1">
                                                        <div className="font-semibold text-amber-800">🎯 Nhiệm vụ đang tập trung:</div>
                                                        <div className="whitespace-pre-wrap break-words leading-relaxed">{focusReason}</div>
                                                    </div>
                                                )}
                                                {!autoAssignDisabled && renderFocusLocationSelector(
                                                    selfFocusType,
                                                    setSelfFocusType,
                                                    selfDepartmentCode,
                                                    setSelfDepartmentCode
                                                )}
                                                <div>
                                                    <label className="text-xs font-semibold text-slate-700 block mb-1">Nhiệm vụ / Công việc tập trung:</label>
                                                    <Input.TextArea
                                                        placeholder="Ví dụ: Triển khai EMR, Cài máy chủ PACS, Sửa dây mạng server..."
                                                        value={reasonInput}
                                                        onChange={(e) => setReasonInput(e.target.value)}
                                                        rows={3}
                                                        showCount
                                                        style={{ resize: 'vertical' }}
                                                        className="rounded-lg text-xs"
                                                    />
                                                </div>
                                                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                                                    <Button size="small" onClick={() => setFocusPopoverOpen(false)}>Đóng</Button>
                                                    {autoAssignDisabled ? (
                                                        <Button
                                                            size="small"
                                                            type="primary"
                                                            danger
                                                            loading={togglingFocusMode}
                                                            onClick={() => {
                                                                onToggleFocusMode?.(false, '', user?.id);
                                                                setFocusPopoverOpen(false);
                                                            }}
                                                        >
                                                            Tắt & Nhận việc lại
                                                        </Button>
                                                    ) : (
                                                        <Button
                                                            size="small"
                                                            type="primary"
                                                            loading={togglingFocusMode}
                                                            className="bg-amber-500 hover:bg-amber-600 border-amber-500 text-white"
                                                            onClick={() => {
                                                                if (!reasonInput?.trim()) {
                                                                    message.warning('Vui lòng nhập nội dung công việc tập trung!');
                                                                    return;
                                                                }
                                                                if (isPureAdminAccount) {
                                                                    setFocusPopoverOpen(false);
                                                                    Modal.confirm({
                                                                        title: '⚠️ Cảnh báo: Tạo việc tập trung bằng tài khoản ADMIN',
                                                                        centered: true,
                                                                        content: (
                                                                            <div className="space-y-2 text-xs text-slate-700 pt-1">
                                                                                <p className="m-0">
                                                                                    Bạn đang đăng nhập bằng tài khoản quản trị chung <strong>Quản trị viên (ADMIN)</strong>.
                                                                                </p>
                                                                                <p className="m-0">
                                                                                    Nếu tiếp tục, phiếu tập trung sẽ được giao cho tài khoản <strong>ADMIN</strong> và hiển thị thẻ Tập trung cho ADMIN trên bảng nhân sự. Nên đăng nhập bằng tài khoản cá nhân hoặc chuyển sang mục <strong>Giao cho nhân viên</strong>.
                                                                                </p>
                                                                            </div>
                                                                        ),
                                                                        okText: 'Vẫn tạo cho ADMIN',
                                                                        cancelText: 'Chuyển sang Giao nhân viên',
                                                                        okButtonProps: { danger: true },
                                                                        onOk: () => {
                                                                            onToggleFocusMode?.(true, reasonInput, user?.id, {
                                                                                focusType: selfFocusType,
                                                                                focusDepartmentCode: selfFocusType === 'ON_SITE' ? (selfDepartmentCode || null) : null
                                                                            });
                                                                            setSelfFocusType('AT_OFFICE');
                                                                            setSelfDepartmentCode(undefined);
                                                                        },
                                                                        onCancel: () => {
                                                                            setFocusTarget('STAFF');
                                                                            setFocusPopoverOpen(true);
                                                                        },
                                                                    });
                                                                    return;
                                                                }
                                                                onToggleFocusMode?.(true, reasonInput, user?.id, {
                                                                    focusType: selfFocusType,
                                                                    focusDepartmentCode: selfFocusType === 'ON_SITE' ? (selfDepartmentCode || null) : null
                                                                });
                                                                setSelfFocusType('AT_OFFICE');
                                                                setSelfDepartmentCode(undefined);
                                                                setFocusPopoverOpen(false);
                                                            }}
                                                        >
                                                            Bật tập trung & Tạo yêu cầu
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                        ) : (
                                            /* LOẠI 3: LÃNH ĐẠO PHÒNG GIAO VIỆC TẬP TRUNG CHO NHÂN VIÊN (CHỌN NHIỀU & ĐẶT LỊCH GIỜ) */
                                            <div className="space-y-3">
                                                <p className="text-xs text-slate-500 m-0 leading-relaxed">
                                                    👑 <strong>Lãnh đạo phân công nhiệm vụ tập trung / kế hoạch</strong> cho một hoặc nhiều nhân viên cùng lúc.
                                                </p>
                                                <div>
                                                    <div className="flex items-center justify-between mb-1">
                                                        <label className="text-xs font-semibold text-purple-900">
                                                            Chọn nhân viên phòng {targetDepartment} ({selectedStaffIds.length}):
                                                        </label>
                                                        {subordinateStaff.length > 0 && (
                                                            <div className="flex items-center gap-2 text-[11px]">
                                                                <button
                                                                    type="button"
                                                                    className="text-blue-600 hover:underline font-medium bg-transparent border-0 p-0 cursor-pointer"
                                                                    onClick={() => setSelectedStaffIds(subordinateStaff.map((s: any) => s.id))}
                                                                >
                                                                    Chọn tất cả
                                                                </button>
                                                                {selectedStaffIds.length > 0 && (
                                                                    <button
                                                                        type="button"
                                                                        className="text-slate-500 hover:underline bg-transparent border-0 p-0 cursor-pointer"
                                                                        onClick={() => setSelectedStaffIds([])}
                                                                    >
                                                                        Bỏ chọn
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <Select
                                                        mode="multiple"
                                                        allowClear
                                                        showSearch
                                                        maxTagCount="responsive"
                                                        placeholder="Chọn một hoặc nhiều nhân viên thực hiện..."
                                                        value={selectedStaffIds}
                                                        onChange={(vals: string[]) => setSelectedStaffIds(vals)}
                                                        optionFilterProp="label"
                                                        className="w-full text-xs"
                                                        size="middle"
                                                        options={subordinateStaff.map((staff: any) => {
                                                            let statusText = '🟢 Sẵn sàng';
                                                            if (staff.autoAssignDisabled) {
                                                                statusText = `🎯 Đang tập trung`;
                                                            } else if (!staff.isAvailable) {
                                                                statusText = '🔴 Tắt nhận việc';
                                                            }
                                                            return {
                                                                value: staff.id,
                                                                label: `${staff.name || staff.username} (${staff.chuc_vu || 'KTV'}) - ${statusText}`
                                                            };
                                                        })}
                                                    />
                                                </div>

                                                {/* Nếu trong nhóm chọn có người đang bật tập trung: hiển thị trạng thái & nút Hủy tập trung nhanh */}
                                                {activeFocusInSelection.length > 0 && (
                                                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                                                        <div className="text-[11px] text-amber-900 font-semibold flex items-center justify-between gap-2">
                                                            <span className="flex items-center gap-1">
                                                                <AimOutlined className="text-amber-600" />
                                                                {activeFocusInSelection.length} nhân viên đang tập trung: {activeFocusInSelection.map((s: any) => s.name || s.username).join(', ')}
                                                            </span>
                                                            <Button
                                                                size="small"
                                                                danger
                                                                type="primary"
                                                                loading={togglingFocusMode}
                                                                onClick={() => {
                                                                    onToggleFocusMode?.(false, '', activeFocusInSelection.map((s: any) => s.id));
                                                                    setFocusPopoverOpen(false);
                                                                }}
                                                                className="text-[11px] h-6 px-2 shrink-0"
                                                            >
                                                                Hủy tập trung ({activeFocusInSelection.length})
                                                            </Button>
                                                        </div>
                                                    </div>
                                                )}

                                                {renderFocusLocationSelector(
                                                    staffFocusType,
                                                    setStaffFocusType,
                                                    staffDepartmentCode,
                                                    setStaffDepartmentCode
                                                )}

                                                {/* Tùy chọn Chọn ngày giờ thực hiện (Kế hoạch) */}
                                                <div className="p-2.5 bg-blue-50/60 border border-blue-200/80 rounded-xl space-y-2">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-xs font-semibold text-blue-950 flex items-center gap-1.5">
                                                            <CalendarOutlined className="text-blue-600" />
                                                            Hẹn ngày giờ thực hiện (Kế hoạch)
                                                        </span>
                                                        <Switch
                                                            size="small"
                                                            checked={useSchedule}
                                                            onChange={(checked) => {
                                                                setUseSchedule(checked);
                                                                if (checked && !scheduledDateTime) {
                                                                    setScheduledDateTime(dayjs().add(1, 'hour').minute(0).second(0));
                                                                }
                                                            }}
                                                            checkedChildren="Hẹn giờ"
                                                            unCheckedChildren="Làm ngay"
                                                        />
                                                    </div>

                                                    {useSchedule ? (
                                                        <div className="space-y-1.5">
                                                            <DatePicker
                                                                showTime={{ format: 'HH:mm' }}
                                                                format="DD/MM/YYYY HH:mm"
                                                                placeholder="Chọn ngày & giờ thực hiện..."
                                                                value={scheduledDateTime}
                                                                onChange={(val) => setScheduledDateTime(val)}
                                                                className="w-full"
                                                                size="small"
                                                                disabledDate={(current) => current && current.isBefore(dayjs().startOf('day'))}
                                                            />
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <span className="text-[10px] text-slate-500">Chọn nhanh:</span>
                                                                <Button
                                                                    size="small"
                                                                    className="text-[10px] h-5 px-1.5"
                                                                    onClick={() => setScheduledDateTime(dayjs().hour(14).minute(0).second(0))}
                                                                >
                                                                    <ClockCircleOutlined /> 14:00 hôm nay
                                                                </Button>
                                                                <Button
                                                                    size="small"
                                                                    className="text-[10px] h-5 px-1.5"
                                                                    onClick={() => setScheduledDateTime(dayjs().add(1, 'day').hour(8).minute(0).second(0))}
                                                                >
                                                                    <ClockCircleOutlined /> 08:00 ngày mai
                                                                </Button>
                                                            </div>
                                                            <div className="text-[11px] text-blue-700 leading-snug">
                                                                📌 Sẽ tạo phiếu <b>Kế hoạch</b> chờ nhận việc (chưa khóa nhận việc tự động ngay). Đến giờ nhân viên bấm <b>Nhận việc</b> sẽ tự bật tập trung.
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="text-[11px] text-slate-500">
                                                            ⚡ Không hẹn giờ: Sẽ <b>bật Chế độ tập trung ngay</b> cho nhân viên và tạo phiếu đang xử lý.
                                                        </div>
                                                    )}
                                                </div>

                                                <div>
                                                    <label className="text-xs font-semibold text-purple-900 block mb-1">Nhiệm vụ / Công việc giao cho nhân viên:</label>
                                                    <Input.TextArea
                                                        placeholder="Ví dụ: Đi kiểm tra chuẩn bị trước khám sức khoẻ, Xử lý mạng Khoa Cấp cứu..."
                                                        value={staffReasonInput}
                                                        onChange={(e) => setStaffReasonInput(e.target.value)}
                                                        rows={3}
                                                        showCount
                                                        style={{ resize: 'vertical' }}
                                                        className="rounded-lg text-xs"
                                                    />
                                                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 mt-2">
                                                        <Button size="small" onClick={() => setFocusPopoverOpen(false)}>Đóng</Button>
                                                        <Button
                                                            size="small"
                                                            type="primary"
                                                            loading={togglingFocusMode}
                                                            disabled={selectedStaffIds.length === 0}
                                                            className={useSchedule ? 'bg-blue-600 hover:bg-blue-700 border-blue-600 text-white' : 'bg-purple-600 hover:bg-purple-700 border-purple-600 text-white'}
                                                            onClick={() => {
                                                                if (selectedStaffIds.length === 0) {
                                                                    message.warning('Vui lòng chọn ít nhất 1 nhân viên được giao việc!');
                                                                    return;
                                                                }
                                                                if (useSchedule && !scheduledDateTime) {
                                                                    message.warning('Vui lòng chọn ngày giờ thực hiện kế hoạch!');
                                                                    return;
                                                                }
                                                                if (!staffReasonInput.trim()) {
                                                                    message.warning('Vui lòng nhập nhiệm vụ tập trung!');
                                                                    return;
                                                                }
                                                                onToggleFocusMode?.(
                                                                    true,
                                                                    staffReasonInput,
                                                                    selectedStaffIds,
                                                                    {
                                                                        scheduledAt: useSchedule && scheduledDateTime ? scheduledDateTime.toISOString() : null,
                                                                        focusType: staffFocusType,
                                                                        focusDepartmentCode: staffFocusType === 'ON_SITE' ? (staffDepartmentCode || null) : null
                                                                    }
                                                                );
                                                                setStaffReasonInput('');
                                                                setSelectedStaffIds([]);
                                                                setStaffFocusType('AT_OFFICE');
                                                                setStaffDepartmentCode(undefined);
                                                                setUseSchedule(false);
                                                                setScheduledDateTime(null);
                                                                setFocusPopoverOpen(false);
                                                            }}
                                                        >
                                                            {useSchedule
                                                                ? `📅 Giao kế hoạch (${selectedStaffIds.length} NV)`
                                                                : `⚡ Giao việc & Bật tập trung (${selectedStaffIds.length} NV)`
                                                            }
                                                        </Button>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                }
                            >
                                <Tooltip
                                    {...(focusPopoverOpen ? { open: false } : {})}
                                    placement="bottom"
                                    classNames={{ root: 'max-w-[380px]' }}
                                    title={
                                        autoAssignDisabled && focusReason ? (
                                            <div className="space-y-1 text-xs">
                                                <div className="font-semibold text-amber-300">🎯 Nhiệm vụ đang tập trung:</div>
                                                <div className="whitespace-pre-wrap break-words leading-relaxed">{focusReason}</div>
                                            </div>
                                        ) : (
                                            'Chế độ tập trung - Miễn nhận việc tự động và tự tạo yêu cầu theo dõi'
                                        )
                                    }
                                >
                                    <button
                                        type="button"
                                        className={`px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-medium flex items-center gap-1.5 transition-all shadow-sm whitespace-nowrap shrink-0 ${autoAssignDisabled
                                                ? 'bg-amber-50 text-amber-700 border-amber-300 hover:bg-amber-100 ring-2 ring-amber-400/20'
                                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-800'
                                            }`}
                                    >
                                        <AimOutlined className={autoAssignDisabled ? 'text-amber-600 text-base animate-pulse' : 'text-slate-400 text-base'} />
                                        <span>
                                            {autoAssignDisabled ? '🎯 Đang tập trung' : '🎯 Chế độ tập trung'}
                                        </span>
                                    </button>
                                </Tooltip>
                            </Popover>
                        )}

                        <Button
                            icon={<SettingOutlined />}
                            onClick={onOpenSettings}
                            title="Cài đặt cảnh báo"
                            size="middle"
                            className="text-slate-500 hover:text-blue-500 rounded-xl shrink-0"
                        />
                    </div>
                )}

                {/* Hàng nút thao tác chính - Tự động xếp hàng ngang như Ảnh 2 */}
                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap w-full sm:w-auto">
                    {isAdmin && (
                        <Link href={`/error-management/config?targetDepartment=${targetDepartment}`} className="shrink-0">
                            <Button
                                type="default"
                                size="middle"
                                icon={<SettingOutlined />}
                                className="text-slate-600 border-slate-200 hover:text-blue-600 hover:border-blue-400 rounded-xl"
                                title="Cấu hình hệ thống"
                            >
                                <span>Cấu hình</span>
                            </Button>
                        </Link>
                    )}
                    {(user?.role === targetDepartment || user?.role === 'ADMIN') && (
                        <>
                            {onOpenWeeklyBriefing && (
                                <Button
                                    type="default"
                                    size="middle"
                                    icon={<BarChartOutlined />}
                                    onClick={onOpenWeeklyBriefing}
                                    className="flex-1 sm:flex-initial font-medium text-indigo-700 bg-indigo-50/80 border-indigo-300 hover:bg-indigo-100 rounded-xl whitespace-nowrap"
                                >
                                    <span>Giao ban Tuần</span>
                                </Button>
                            )}
                            <Link href={`/error-management/vendor-tasks?targetDepartment=${targetDepartment}`} className="flex-1 sm:flex-initial">
                                <Button
                                    type="default"
                                    size="middle"
                                    icon={<ShopOutlined />}
                                    className="w-full sm:w-auto font-medium text-amber-700 bg-amber-50/80 border-amber-300 hover:bg-amber-100 rounded-xl whitespace-nowrap"
                                >
                                    <span>Việc gửi ngoài</span>
                                </Button>
                            </Link>
                        </>
                    )}
                    <Button
                        className="flex-1 sm:flex-initial rounded-xl whitespace-nowrap shadow-sm"
                        type="primary"
                        size="middle"
                        icon={<PlusOutlined />}
                        onClick={onCreateRequest}
                    >
                        <span>Tạo Yêu Cầu</span>
                    </Button>
                </div>
            </div>
        </div>
    );
};
