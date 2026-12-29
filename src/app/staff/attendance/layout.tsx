'use client';

import React from 'react';
import dayjs from 'dayjs';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Card, Tabs, Select, DatePicker, Input, Button, Tag, Dropdown, Tooltip, Alert, Popconfirm, message, Modal, Radio, Badge, type MenuProps } from 'antd';
import {
    ScheduleOutlined,
    CalendarOutlined,
    ClockCircleOutlined,
    SwapOutlined,
    SearchOutlined,
    ReloadOutlined,
    DownloadOutlined,
    ThunderboltOutlined,
    LockOutlined,
    UserOutlined,
    InfoCircleOutlined,
    FileExcelOutlined,
    FileTextOutlined,
    SettingOutlined,
    ExperimentOutlined,
    CloudSyncOutlined,
    SaveOutlined,
    SolutionOutlined
} from '@ant-design/icons';
import { AttendanceProvider, useAttendance } from './AttendanceContext';
import { NoteEditModal } from './_components/NoteEditModal';
import { HospitalAttendanceConfigModal } from './_components/HospitalAttendanceConfigModal';
import { AttendanceDriveConfigModal } from './_components/AttendanceDriveConfigModal';
import { AttendanceDriveSyncModal } from './_components/AttendanceDriveSyncModal';
import { ATTENDANCE_SCROLL_TO_DAY_EVENT } from './_components/useScrollToTargetDay';
import { useAuth } from '@/contexts/AuthContext';

const AttendanceLayoutInner: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const pathname = usePathname();
    const router = useRouter();
    const { user } = useAuth();
    const {
        selectedDate,
        setSelectedDate,
        selectedDept,
        setSelectedDept,
        searchText,
        setSearchText,
        loading,
        matrixData,
        canEditCurrentDept,
        fetchData,
        showGuide,
        setShowGuide
    } = useAttendance();

    const [hospitalConfigOpen, setHospitalConfigOpen] = React.useState(false);
    const [driveConfigOpen, setDriveConfigOpen] = React.useState(false);
    const [driveSyncOpen, setDriveSyncOpen] = React.useState(false);

    // Xác định tab đang active dựa theo URL
    const activeKey = React.useMemo(() => {
        if (pathname.includes('/duty')) return 'CHAM_TRUC';
        if (pathname.includes('/compensatory')) return 'SO_NGHI_BU';
        if (pathname.includes('/overtime')) return 'CHAM_THEM_GIO';
        if (pathname.includes('/hazard')) return 'CHAM_DOC_HAI';
        if (pathname.includes('/assignments')) return 'QUYET_DINH';
        return 'CHAM_CONG';
    }, [pathname]);

    const userMaKhoaUpper = (user?.ma_khoa || '').toUpperCase();
    const isTccbOrDirector = Boolean(
        user?.role === 'TCCB' ||
        ['TCCB', 'TC_CB', 'P02'].includes(userMaKhoaUpper) ||
        user?.userLevel === 'LEVEL_1_BGD' ||
        user?.isDirector
    );
    const canManageAllDepts = user?.role === 'ADMIN' || isTccbOrDirector || !user?.ma_khoa;

    // Chuyển tab liên kết URL
    const handleTabChange = (key: string) => {
        if (key === 'CHAM_CONG') router.push('/staff/attendance');
        else if (key === 'CHAM_TRUC') router.push('/staff/attendance/duty');
        else if (key === 'SO_NGHI_BU') router.push('/staff/attendance/compensatory');
        else if (key === 'CHAM_THEM_GIO') router.push('/staff/attendance/overtime');
        else if (key === 'CHAM_DOC_HAI') router.push('/staff/attendance/hazard');
        else if (key === 'QUYET_DINH') router.push('/staff/attendance/assignments');
    };

    const getBasePath = () => {
        if (typeof window !== 'undefined') {
            const parts = window.location.pathname.split('/staff');
            return parts.length > 1 ? parts[0] : '';
        }
        return '';
    };

    // Xuất Excel
    const handleExportExcel = (type: 'CHAM_CONG' | 'CHAM_TRUC' | 'SO_DOI_SOAT' | 'TRUC_KEM' | 'TRUC_THUONG_TRU' | 'CHAM_THEM_GIO' | 'CHAM_DOC_HAI') => {
        const basePath = getBasePath();
        const monthYear = selectedDate.format('YYYY-MM');
        window.open(`${basePath}/api/staff/attendance/export-excel?monthYear=${monthYear}&ma_khoa=${selectedDept}&type=${type}`, '_blank');
    };

    const exportMenuItems: MenuProps['items'] = [
        {
            key: 'export_cong',
            label: '1. Xuất Bảng Chấm Công Chuẩn Mẫu',
            icon: <FileExcelOutlined className="text-emerald-600" />,
            onClick: () => handleExportExcel('CHAM_CONG')
        },
        {
            key: 'export_truc',
            label: '2. Xuất Bảng Chấm Trực (Ngày thường, T7/CN, Lễ tết)',
            icon: <FileExcelOutlined className="text-blue-600" />,
            onClick: () => handleExportExcel('CHAM_TRUC')
        },
        {
            key: 'export_doi_soat',
            label: '3. Xuất Sổ Theo Dõi & Đối Soát Nghỉ Bù',
            icon: <FileExcelOutlined className="text-purple-600" />,
            onClick: () => handleExportExcel('SO_DOI_SOAT')
        },
        {
            key: 'export_truc_kem',
            label: '4. Xuất Bảng Trực Kèm (Tk)',
            icon: <FileExcelOutlined className="text-teal-600" />,
            onClick: () => handleExportExcel('TRUC_KEM')
        },
        {
            key: 'export_truc_thuong_tru',
            label: '5. Xuất Bảng Trực Thường Trú (TT)',
            icon: <FileExcelOutlined className="text-indigo-600" />,
            onClick: () => handleExportExcel('TRUC_THUONG_TRU')
        },
        {
            key: 'export_them_gio',
            label: '6. Xuất Bảng Chấm Thêm Giờ',
            icon: <FileExcelOutlined className="text-amber-600" />,
            onClick: () => handleExportExcel('CHAM_THEM_GIO')
        },
        {
            key: 'export_doc_hai',
            label: '7. Xuất Bảng Chấm Công Bồi Dưỡng Hiện Vật (Độc Hại)',
            icon: <FileExcelOutlined className="text-rose-600" />,
            onClick: () => handleExportExcel('CHAM_DOC_HAI')
        },
        { type: 'divider' },
        {
            key: 'sync_all_backup',
            label: '💾 Lưu trọn bộ 5 bảng (Máy tính & Drive)',
            icon: <SaveOutlined className="text-blue-600" />,
            onClick: () => setDriveSyncOpen(true)
        },
        {
            key: 'config_google_drive',
            label: '⚙️ Cài đặt Sao lưu & Google Drive (3 phương thức)',
            icon: <SettingOutlined className="text-slate-500" />,
            onClick: () => setDriveConfigOpen(true)
        }
    ];

    // Chấm nhanh cả khoa
    const handleBulkSelectedDate = async () => {
        try {
            const basePath = getBasePath();
            const dateStr = selectedDate.format('YYYY-MM-DD');
            const res = await fetch(`${basePath}/api/staff/attendance/bulk-daily`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ma_khoa: selectedDept,
                    date: dateStr,
                    code: '+'
                })
            });
            if (!res.ok) {
                try {
                    const errData = await res.json();
                    message.error(errData.error || 'Chấm nhanh thất bại');
                } catch {
                    message.error('Lỗi máy chủ khi chấm nhanh');
                }
                return;
            }
            const data = await res.json();
            if (data.success) {
                message.success(data.message || 'Đã chấm nhanh thành công');
                fetchData();
            } else {
                message.error(data.error || 'Chấm nhanh thất bại');
            }
        } catch (e) {
            message.error('Lỗi kết nối khi chấm nhanh');
        }
    };

    // Khởi tạo cả tháng
    const [isInitModalOpen, setIsInitModalOpen] = React.useState(false);
    const [initCode, setInitCode] = React.useState<'+' | 'x'>('+');
    const [initLoading, setInitLoading] = React.useState(false);

    // Đọc cấu hình từ Module Cấu hình
    const [allowChooseSymbol, setAllowChooseSymbol] = React.useState(false);
    const [defaultInitSymbol, setDefaultInitSymbol] = React.useState<'+' | 'x'>('+');

    React.useEffect(() => {
        const fetchAttendanceConfigs = async () => {
            try {
                const basePath = getBasePath();
                const res = await fetch(`${basePath}/api/system-config?module=CHAM_CONG`);
                if (res.ok) {
                    const text = await res.text();
                    try {
                        const data = JSON.parse(text);
                        if (Array.isArray(data.configs)) {
                            const chooseConf = data.configs.find((c: any) => c.key === 'ATTENDANCE_ALLOW_CHOOSE_SYMBOL_ON_INIT');
                            if (chooseConf) {
                                setAllowChooseSymbol(chooseConf.value === 'true' || chooseConf.value === '1');
                            }
                            const defaultSymbolConf = data.configs.find((c: any) => c.key === 'ATTENDANCE_DEFAULT_INIT_SYMBOL');
                            if (defaultSymbolConf?.value === 'x' || defaultSymbolConf?.value === '+') {
                                setDefaultInitSymbol(defaultSymbolConf.value);
                                setInitCode(defaultSymbolConf.value);
                            }
                        }
                    } catch {
                        // Bỏ qua nếu phản hồi không phải JSON
                    }
                }
            } catch (e) {}
        };
        fetchAttendanceConfigs();
    }, []);

    const handleInitMonth = async (customCode?: '+' | 'x') => {
        const codeToUse = customCode || initCode || defaultInitSymbol;
        try {
            setInitLoading(true);
            const basePath = getBasePath();
            const monthYear = selectedDate.format('YYYY-MM');
            const res = await fetch(`${basePath}/api/staff/attendance/init-month`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ma_khoa: selectedDept,
                    monthYear,
                    code: codeToUse
                })
            });
            if (!res.ok) {
                try {
                    const errData = await res.json();
                    message.error(errData.error || 'Khởi tạo thất bại');
                } catch {
                    message.error('Lỗi máy chủ khi khởi tạo');
                }
                return;
            }
            const data = await res.json();
            if (data.success) {
                message.success(data.message || `Khởi tạo công cả tháng với ký hiệu "${codeToUse}" thành công`);
                setIsInitModalOpen(false);
                fetchData();
            } else {
                message.error(data.error || 'Khởi tạo thất bại');
            }
        } catch (e) {
            message.error('Lỗi kết nối khi khởi tạo');
        } finally {
            setInitLoading(false);
        }
    };

    const handleClickInitButton = () => {
        if (allowChooseSymbol) {
            // Khi BẬT trong Module Cấu hình -> Mở Modal cho chọn giữa + và x
            setIsInitModalOpen(true);
        } else {
            // Khi TẮT trong Module Cấu hình (mặc định) -> Xác nhận nhanh và điền ký hiệu mặc định toàn viện ngay
            Modal.confirm({
                title: `⚡ Khởi tạo công cả tháng ${selectedDate.format('MM/YYYY')}?`,
                content: (
                    <div className="text-xs space-y-1.5 py-1 text-slate-600">
                        <p>Tự động điền công (<b>{defaultInitSymbol}</b>) cho tất cả cán bộ trong tháng <b>{selectedDate.format('MM/YYYY')}</b>.</p>
                        <p className="text-emerald-700 font-medium">✓ Điền Thứ 2 - Thứ 6 (tự động bỏ qua Thứ 7 & CN).</p>
                        <p className="text-purple-700 font-medium">✓ Tự động bỏ qua ngày nghỉ Lễ/Tết toàn viện.</p>
                        <p className="text-slate-400 italic">✓ Không ghi đè các ô đã chấm trước đó.</p>
                    </div>
                ),
                okText: 'Khởi tạo ngay',
                cancelText: 'Hủy',
                onOk: () => handleInitMonth(defaultInitSymbol)
            });
        }
    };

    // Thông tin ngày đang chọn từ ma trận (đã tính đến ngày nghỉ lễ & ngày làm bù toàn viện)
    const selectedDayInfo = React.useMemo(() => {
        const dateStr = selectedDate.format('YYYY-MM-DD');
        return matrixData?.daysInfo?.find((d) => d.dateStr === dateStr);
    }, [matrixData?.daysInfo, selectedDate]);

    // Ngày cuối tuần bị khóa (nếu là ngày làm bù đã cấu hình thì không bị khóa)
    const isSelectedWeekend = React.useMemo(() => {
        if (selectedDayInfo) {
            return !!selectedDayInfo.isWeekend;
        }
        return selectedDate.day() === 0 || selectedDate.day() === 6;
    }, [selectedDayInfo, selectedDate]);

    return (
        <div className="p-4 md:p-6 bg-slate-50 min-h-screen">
            {/* Header Màn hình */}
            <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 mb-4">
                {/* HÀNG 1: Tiêu đề + Các nút tiện ích */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <ScheduleOutlined className="text-blue-600 text-2xl shrink-0" />
                        <h1 className="text-base md:text-lg lg:text-xl font-bold text-slate-800 m-0 truncate">
                            Quản Lý Chấm Công, Chấm Trực, Trực Kèm, Thêm Giờ: {matrixData?.ten_khoa || 'Khoa / Phòng'}
                        </h1>
                        <Tag color="cyan" className="font-mono font-bold shrink-0">Mã: {selectedDept}</Tag>
                        {canEditCurrentDept ? (
                            <Tag color="success" className="font-medium shrink-0">🟢 Có quyền chấm công</Tag>
                        ) : (
                            <Tag color="default" className="font-medium shrink-0">👁️ Chế độ chỉ xem</Tag>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {canManageAllDepts && (
                            <Button
                                icon={<SettingOutlined className="text-purple-600" />}
                                size="small"
                                onClick={() => setHospitalConfigOpen(true)}
                                className="border-purple-300 text-purple-700 hover:bg-purple-50 font-medium"
                                title="Cấu hình ngày nghỉ lễ, ngày làm bù, khung giờ chấm công toàn viện"
                            >
                                ⚙️ Cấu Hình Toàn Viện
                            </Button>
                        )}
                        <Button
                            size="small"
                            icon={<CloudSyncOutlined className="text-blue-500" />}
                            onClick={() => setDriveConfigOpen(true)}
                            className="border-blue-300 text-blue-700 hover:bg-blue-50 font-medium"
                            title="Cấu hình sao lưu Google Drive (Apps Script, OAuth, Drive Viện)"
                        >
                            ☁️ Cài Đặt Google Drive
                        </Button>
                        <Button
                            type="text"
                            size="small"
                            icon={<InfoCircleOutlined className={showGuide ? "text-blue-600" : "text-slate-400"} />}
                            onClick={() => setShowGuide(!showGuide)}
                            className="text-slate-600 hover:text-blue-600 font-medium"
                        >
                            {showGuide ? 'Ẩn hướng dẫn' : 'Hướng dẫn thao tác'}
                        </Button>
                        <Link href="/staff/leave-management">
                            <Button icon={<FileTextOutlined className="text-blue-600" />} size="small" className="border-blue-300 text-blue-700 hover:bg-blue-50 font-medium">
                                📝 Đơn Nghỉ Phép
                            </Button>
                        </Link>
                        <Link href="/staff/my-attendance">
                            <Button icon={<UserOutlined />} size="small">
                                Lịch Của Tôi
                            </Button>
                        </Link>
                        <Button icon={<ReloadOutlined />} onClick={fetchData} loading={loading} size="small" title="Tải lại dữ liệu" />
                    </div>
                </div>

                {/* HÀNG 2: Toàn bộ bộ lọc & các nút tác vụ nghiệp vụ */}
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                        {/* Bộ chọn Khoa / Phòng */}
                        <Select
                            value={selectedDept}
                            onChange={setSelectedDept}
                            disabled={!canManageAllDepts}
                            className="w-64 font-medium"
                            showSearch
                            placeholder="Chọn Khoa / Phòng"
                            filterOption={(input, option) =>
                                ((option?.label as string) ?? '').toLowerCase().includes(input.toLowerCase())
                            }
                            options={(matrixData?.departments || []).map((d: any) => ({
                                value: d.ma_khoa,
                                label: `${d.ten_khoa} (${d.ma_khoa})`
                            }))}
                        />

                        {/* Bộ chọn Ngày/Tháng/Năm */}
                        <DatePicker
                            value={selectedDate}
                            onChange={(val) => val && setSelectedDate(val)}
                            format="DD/MM/YYYY"
                            allowClear={false}
                            className="w-36 font-semibold border-blue-400 text-blue-700 shadow-sm"
                            placeholder="Chọn ngày chấm công"
                        />

                        <Button
                            onClick={() => {
                                const today = dayjs();
                                setSelectedDate(today);
                                if (typeof window !== 'undefined') {
                                    window.dispatchEvent(
                                        new CustomEvent(ATTENDANCE_SCROLL_TO_DAY_EVENT, {
                                            detail: { dateStr: today.format('YYYY-MM-DD') },
                                        })
                                    );
                                }
                            }}
                            className="font-semibold text-blue-600 border-blue-200 hover:bg-blue-50"
                            title="Nhảy về và cuộn tới cột ngày hôm nay"
                        >
                            Hôm nay
                        </Button>

                        {/* Bộ lọc Tìm kiếm theo Tên viết tắt (VD: "Nguyễn Thiện An" -> "nta") */}
                        <Input
                            placeholder="🔍 Tìm nhân viên (VD: nta, hdd...)"
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            allowClear
                            className="w-64 font-medium"
                            prefix={<SearchOutlined className="text-slate-400" />}
                        />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {/* Nút Quản Lý Quyết Định Tăng Cường / Biệt Phái (Chuyển nhanh sang Tab 6) */}
                        <Badge count={matrixData?.pendingOutboundAckCount || 0} size="small" offset={[-4, 2]}>
                            <Button
                                icon={<SolutionOutlined className="text-indigo-600" />}
                                onClick={() => {
                                    const targetTab = (matrixData?.pendingOutboundAckCount || 0) > 0 ? '?tab=OUTBOUND' : '';
                                    router.push(`/staff/attendance/assignments${targetTab}`);
                                }}
                                className="font-semibold text-indigo-700 border-indigo-300 bg-indigo-50/60 hover:bg-indigo-100"
                                title="Mở Tab Danh sách Quyết định điều động / tăng cường"
                            >
                                📋 QĐ Tăng Cường
                                {(matrixData?.inboundCount || 0) > 0 && (
                                    <Tag color="blue" className="ml-1.5 mr-0 text-[10px] px-1 py-0 leading-4 font-bold">
                                        +{matrixData?.inboundCount}
                                    </Tag>
                                )}
                            </Button>
                        </Badge>

                        {/* Nút Chấm Nhanh & Khởi Tạo Công (Chỉ Lãnh đạo có quyền chấm công mới hiển thị) */}
                        {canEditCurrentDept && (
                            <>
                                <Tooltip
                                    title={
                                        isSelectedWeekend
                                            ? `Ngày nghỉ cuối tuần (${selectedDate.format('dddd, DD/MM/YYYY')}): Cán bộ không đi làm hành chính, không thể chấm nhanh cả khoa!`
                                            : `Chấm nhanh đi làm cả khoa ngày ${selectedDate.format('DD/MM/YYYY')}`
                                    }
                                >
                                    <span>
                                        <Button
                                            type="primary"
                                            icon={<ThunderboltOutlined />}
                                            disabled={isSelectedWeekend}
                                            onClick={handleBulkSelectedDate}
                                            className={isSelectedWeekend ? 'bg-slate-300 text-slate-500 font-medium' : 'bg-amber-600 hover:bg-amber-500 font-medium'}
                                        >
                                            {isSelectedWeekend
                                                ? `🚫 Nghỉ ${selectedDate.format('DD/MM')} (Khóa)`
                                                : `Chấm Nhanh Ngày ${selectedDate.format('DD/MM')}`
                                            }
                                        </Button>
                                    </span>
                                </Tooltip>

                                <Button 
                                    icon={<ThunderboltOutlined className="text-amber-500" />}
                                    onClick={handleClickInitButton}
                                    className="font-semibold text-slate-700 hover:text-amber-600 border-amber-300 hover:border-amber-400 bg-amber-50/50"
                                >
                                    ⚡ Khởi Tạo Công Cả Tháng
                                </Button>
                            </>
                        )}

                        {/* Modal Lựa chọn ký hiệu chấm công (+ hoặc x) khi khởi tạo cả tháng */}
                        <Modal
                            title={
                                <div className="flex items-center gap-2 text-slate-800 pb-2 border-b border-slate-100">
                                    <ThunderboltOutlined className="text-amber-500 text-lg" />
                                    <span className="font-bold text-base">Khởi Tạo Công Cả Tháng: {selectedDate.format('MM/YYYY')}</span>
                                </div>
                            }
                            open={isInitModalOpen}
                            onCancel={() => !initLoading && setIsInitModalOpen(false)}
                            onOk={() => handleInitMonth()}
                            confirmLoading={initLoading}
                            okText="Khởi tạo ngay"
                            cancelText="Hủy"
                            centered
                            width={460}
                        >
                            <div className="py-3 space-y-4">
                                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs text-slate-600">
                                    <p className="font-bold text-slate-800 text-sm flex items-center gap-1.5">
                                        <span>📋</span> Quy tắc tự động điền công:
                                    </p>
                                    <p className="text-emerald-700 font-medium flex items-center gap-1.5">
                                        <span>✓</span> <b>Mặc định điền Thứ 2 - Thứ 6</b> (tự động bỏ qua Thứ 7 & Chủ Nhật).
                                    </p>
                                    <p className="text-purple-700 font-medium flex items-center gap-1.5">
                                        <span>✓</span> Tự động bỏ qua các ngày nghỉ Lễ/Tết đã cấu hình.
                                    </p>
                                    <p className="text-blue-700 flex items-center gap-1.5">
                                        <span>✓</span> Tự động điền ngày cuối tuần nếu có lịch làm bù.
                                    </p>
                                    <p className="text-slate-500 italic flex items-center gap-1.5">
                                        <span>✓</span> <b>Không ghi đè</b> lên các ô đã chấm trước đó.
                                    </p>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-2">
                                        Chọn ký hiệu công đi làm:
                                    </label>
                                    <Radio.Group
                                        value={initCode}
                                        onChange={e => setInitCode(e.target.value)}
                                        className="w-full grid grid-cols-2 gap-3"
                                    >
                                        <Radio.Button
                                            value="+"
                                            className={`!h-13 !flex !items-center !justify-center !rounded-xl !border font-medium text-xs sm:text-sm ${
                                                initCode === '+' 
                                                    ? '!border-blue-500 !bg-blue-50/60 !text-blue-700 ring-2 ring-blue-500/20' 
                                                    : '!border-slate-200 hover:!border-slate-300'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <span className="text-2xl font-bold text-blue-600 leading-none pb-0.5">+</span>
                                                <div className="text-left">
                                                    <div className="font-bold">Ký hiệu +</div>
                                                    <div className="text-[11px] text-slate-400 font-normal">(Mặc định)</div>
                                                </div>
                                            </div>
                                        </Radio.Button>

                                        <Radio.Button
                                            value="x"
                                            className={`!h-13 !flex !items-center !justify-center !rounded-xl !border font-medium text-xs sm:text-sm ${
                                                initCode === 'x' 
                                                    ? '!border-emerald-500 !bg-emerald-50/60 !text-emerald-700 ring-2 ring-emerald-500/20' 
                                                    : '!border-slate-200 hover:!border-slate-300'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <span className="text-2xl font-bold text-emerald-600 leading-none">x</span>
                                                <div className="text-left">
                                                    <div className="font-bold">Ký hiệu x</div>
                                                    <div className="text-[11px] text-slate-400 font-normal">(Theo dõi x)</div>
                                                </div>
                                            </div>
                                        </Radio.Button>
                                    </Radio.Group>
                                </div>
                            </div>
                        </Modal>

                        {/* Nút Lưu Trọn Bộ Máy Tính & Đồng bộ Google Drive */}
                        <Button
                            type="primary"
                            icon={<SaveOutlined />}
                            onClick={() => setDriveSyncOpen(true)}
                            className="bg-blue-600 hover:bg-blue-500 font-medium text-white shadow-sm"
                            title="Lưu trọn bộ 5 bảng Excel vào máy tính (nhớ thư mục) và đồng bộ Google Drive"
                        >
                            💾 Lưu Máy Tính & Drive
                        </Button>

                        {/* Nút Xuất Excel */}
                        <Dropdown menu={{ items: exportMenuItems }}>
                            <Button type="primary" icon={<DownloadOutlined />} className="bg-emerald-600 hover:bg-emerald-500 font-medium">
                                Xuất Excel Chuẩn Mẫu
                            </Button>
                        </Dropdown>
                    </div>
                </div>
            </div>

            {/* Thông báo nhắc Khoa gốc đối soát nhân sự vừa được điều động đi tăng cường */}
            {(matrixData?.pendingOutboundAckCount ?? 0) > 0 && (
                <Alert
                    type="warning"
                    showIcon
                    title={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-amber-900">
                                Có {matrixData?.pendingOutboundAckCount} Quyết định điều động / tăng cường mới liên quan đến cán bộ khoa mình!
                            </span>
                            <Button
                                size="small"
                                type="primary"
                                onClick={() => {
                                    router.push('/staff/attendance/assignments?tab=OUTBOUND');
                                }}
                                className="bg-amber-600 hover:bg-amber-500 font-semibold text-xs"
                            >
                                Xem & Xác nhận QĐ
                            </Button>
                        </div>
                    }
                    description={
                        <div className="text-xs text-slate-700 space-y-0.5 mt-1">
                            {(matrixData?.outboundDecisions || [])
                                .filter(d => d.unacknowledgedCount > 0)
                                .map(d => (
                                    <div key={d.decisionId}>
                                        • QĐ <b>{d.decisionNumber}</b> ({d.startDate} → {d.endDate}) đến <b>{d.targetDeptName}</b>: {d.staffNames.join(', ')}
                                    </div>
                                ))}
                        </div>
                    }
                    className="mb-4 border-amber-300"
                />
            )}

            {/* Thông báo hướng dẫn nhanh */}
            {showGuide && (
                <Alert
                    title="Hướng dẫn thao tác nhanh:"
                    description={
                        <div className="text-xs text-slate-600 grid grid-cols-1 md:grid-cols-4 gap-2 mt-1">
                            <div>• <b>Chấm Công:</b> Nhấp chuột trực tiếp vào ô để chọn ký hiệu (<Tag color="success">x</Tag> đi làm, <Tag color="warning">Nb</Tag> nghỉ bù, <Tag color="processing">P</Tag> phép, <Tag color="purple">L</Tag> lễ...).</div>
                            <div>• <b>Chấm Trực:</b> Chọn tab Bảng Chấm Trực, nhấp vào ô để chọn (<Tag color="blue">T</Tag> thường, <Tag color="volcano">C</Tag> thứ 7/CN, <Tag color="magenta">L ⭐2d</Tag> trực lễ, <Tag color="cyan">Tk</Tag> trực kèm, <Tag color="geekblue">TT</Tag> thường trú).</div>
                            <div>• <b>Đồng bộ CNTT:</b> Kỹ thuật viên khi được chấm đi làm hôm nay sẽ <b>tự động bật Nhận việc</b> tại Quản lý yêu cầu CNTT. Lãnh đạo không tự động ép nhận việc.</div>
                            <div>• <b>Ghi chú tháng:</b> Nhấp vào cột <b>Ghi Chú</b> để mở hộp thoại nhập nhanh ghi chú lưu vào Cột AK file Excel bệnh viện.</div>
                        </div>
                    }
                    type="info"
                    showIcon
                    closable
                    onClose={() => setShowGuide(false)}
                    className="mb-4"
                />
            )}

            {/* Route-based Tabs - Chuẩn Ant Design type="card" */}
            <Card className="shadow-sm border-slate-200">
                <Tabs
                    activeKey={activeKey}
                    onChange={handleTabChange}
                    type="card"
                    items={[
                        {
                            key: 'CHAM_CONG',
                            label: (
                                <span className="font-semibold px-2">
                                    <CalendarOutlined /> 1. Bảng Chấm Công
                                </span>
                            ),
                            children: null
                        },
                        {
                            key: 'CHAM_TRUC',
                            label: (
                                <span className="font-semibold px-2">
                                    <ClockCircleOutlined /> 2. Bảng Chấm Trực (Kèm & Thường Trú)
                                </span>
                            ),
                            children: null
                        },
                        {
                            key: 'SO_NGHI_BU',
                            label: (
                                <span className="font-semibold px-2">
                                    <SwapOutlined /> 3. Sổ Theo Dõi & Đối Soát Nghỉ Bù
                                </span>
                            ),
                            children: null
                        },
                        {
                            key: 'CHAM_THEM_GIO',
                            label: (
                                <span className="font-semibold px-2">
                                    <ClockCircleOutlined /> 4. Bảng Chấm Thêm Giờ
                                </span>
                            ),
                            children: null
                        },
                        {
                            key: 'CHAM_DOC_HAI',
                            label: (
                                <span className="font-semibold px-2">
                                    <ExperimentOutlined /> 5. Bảng Chấm Độc Hại (Bồi Dưỡng Hiện Vật)
                                </span>
                            ),
                            children: null
                        },
                        {
                            key: 'QUYET_DINH',
                            label: (
                                <span className="font-semibold px-2 flex items-center gap-1.5">
                                    <SolutionOutlined /> 6. Danh Sách Quyết Định
                                    {(matrixData?.pendingOutboundAckCount || 0) > 0 && (
                                        <Badge count={matrixData?.pendingOutboundAckCount} size="small" />
                                    )}
                                </span>
                            ),
                            children: null
                        }
                    ]}
                />

                {/* Nội dung Sub-page tương ứng của Tab */}
                <div className="mt-2">
                    {children}
                </div>
            </Card>

            {/* Scoped CSS cho các cột cố định (Freeze Panes) và Đường Viền Rõ Nét của các Bảng Ma Trận */}
            <style dangerouslySetInnerHTML={{ __html: `
                /* 0. Triệt tiêu hoàn toàn dòng ẩn đo đạc của Ant Design, không cho chiếm chiều cao hay có viền */
                .attendance-matrix-table tr.ant-table-measure-row,
                .attendance-matrix-table tr.ant-table-measure-row td,
                .attendance-matrix-table tr.ant-table-measure-row th {
                    padding: 0 !important;
                    border: none !important;
                    height: 0 !important;
                    font-size: 0 !important;
                    line-height: 0 !important;
                    visibility: hidden !important;
                }

                /* Đường viền lưới rõ nét (#94a3b8 / #64748b) cho các dòng và ô dữ liệu thực tế */
                .attendance-matrix-table.ant-table-wrapper .ant-table-container {
                    border-top: 1px solid #64748b !important;
                    border-left: 1px solid #64748b !important;
                }
                .attendance-matrix-table tr:not(.ant-table-measure-row) > .ant-table-cell {
                    border-color: #94a3b8 !important;
                }
                .attendance-matrix-table.ant-table-wrapper .ant-table.ant-table-bordered > .ant-table-container > .ant-table-header > table > thead > tr > th,
                .attendance-matrix-table.ant-table-wrapper .ant-table.ant-table-bordered > .ant-table-container > .ant-table-body > table > tbody > tr:not(.ant-table-measure-row) > td,
                .attendance-matrix-table.ant-table-wrapper .ant-table.ant-table-bordered > .ant-table-container > .ant-table-content > table > thead > tr > th,
                .attendance-matrix-table.ant-table-wrapper .ant-table.ant-table-bordered > .ant-table-container > .ant-table-content > table > tbody > tr:not(.ant-table-measure-row) > td,
                .attendance-matrix-table.ant-table-wrapper .ant-table.ant-table-bordered > .ant-table-container > .ant-table-summary > table > tfoot > tr > td,
                .attendance-matrix-table .ant-table-thead > tr > th,
                .attendance-matrix-table .ant-table-tbody > tr:not(.ant-table-measure-row) > td {
                    border-right: 1px solid #94a3b8 !important;
                    border-bottom: 1px solid #94a3b8 !important;
                }
                .attendance-matrix-table .ant-table-thead > tr > th {
                    border-bottom: 1px solid #94a3b8 !important;
                }

                /* 1. Vùng cố định TRÁI: STT và Họ & Tên */
                .attendance-matrix-table .ant-table-cell-fix-left {
                    background-color: #f8fafc !important;
                }
                .attendance-matrix-table tr:hover > td.ant-table-cell-fix-left {
                    background-color: #f1f5f9 !important;
                }
                .attendance-matrix-table .ant-table-thead > tr > th.ant-table-cell-fix-left {
                    background-color: #e2e8f0 !important;
                    color: #1e293b !important;
                    font-weight: 700 !important;
                }
                .attendance-matrix-table .ant-table-cell-fix-left-last {
                    border-right: 2px solid #64748b !important;
                    box-shadow: 3px 0 6px -2px rgba(0, 0, 0, 0.16) !important;
                }

                /* 2. Vùng cố định PHẢI: Lương TG, Không lương, Hưởng BHXH, Ghi Chú */
                .attendance-matrix-table .ant-table-cell-fix-right {
                    background-color: #f8fafc !important;
                }
                .attendance-matrix-table .ant-table-cell-fix-right-first {
                    border-left: 2px solid #64748b !important;
                    box-shadow: -3px 0 6px -2px rgba(0, 0, 0, 0.16) !important;
                }
                .attendance-matrix-table .ant-table-thead > tr > th.ant-table-cell-fix-right {
                    background-color: #f1f5f9 !important;
                    color: #1e293b !important;
                    font-weight: 700 !important;
                }

                /* 3. Màu nền riêng cho từng cột tổng kết công bên phải */
                .attendance-matrix-table td.col-luong-tg,
                .attendance-matrix-table .col-luong-tg {
                    background-color: #ecfdf5 !important;
                    color: #065f46 !important;
                    font-weight: 700 !important;
                }
                .attendance-matrix-table tr:hover > td.col-luong-tg {
                    background-color: #d1fae5 !important;
                }

                .attendance-matrix-table td.col-khong-luong,
                .attendance-matrix-table .col-khong-luong {
                    background-color: #f8fafc !important;
                    color: #475569 !important;
                    font-weight: 600 !important;
                }
                .attendance-matrix-table tr:hover > td.col-khong-luong {
                    background-color: #f1f5f9 !important;
                }

                .attendance-matrix-table td.col-huong-bhxh,
                .attendance-matrix-table .col-huong-bhxh {
                    background-color: #fff1f2 !important;
                    color: #be123c !important;
                    font-weight: 700 !important;
                }
                .attendance-matrix-table tr:hover > td.col-huong-bhxh {
                    background-color: #ffe4e6 !important;
                }

                .attendance-matrix-table td.col-ghi-chu,
                .attendance-matrix-table .col-ghi-chu {
                    background-color: #fffbeb !important;
                    color: #334155 !important;
                }
                .attendance-matrix-table tr:hover > td.col-ghi-chu {
                    background-color: #fef3c7 !important;
                }
            ` }} />

            {/* Modal Ghi Chú Tháng */}
            <NoteEditModal />

            {/* Modal Cấu Hình Toàn Viện (Ngày lễ, ngày làm bù, khung giờ) */}
            {canManageAllDepts && (
                <HospitalAttendanceConfigModal
                    open={hospitalConfigOpen}
                    onClose={() => setHospitalConfigOpen(false)}
                />
            )}

            {/* Modal Cấu Hình Sao Lưu Google Drive */}
            <AttendanceDriveConfigModal
                open={driveConfigOpen}
                onClose={() => setDriveConfigOpen(false)}
                ma_khoa={selectedDept}
                deptName={matrixData?.ten_khoa || selectedDept}
            />

            {/* Modal Tiến Trình Đồng Bộ Google Drive */}
            <AttendanceDriveSyncModal
                open={driveSyncOpen}
                onClose={() => setDriveSyncOpen(false)}
                onOpenConfig={() => {
                    setDriveSyncOpen(false);
                    setDriveConfigOpen(true);
                }}
                monthYear={selectedDate.format('YYYY-MM')}
                selectedDateStr={selectedDate.format('YYYY-MM-DD')}
                ma_khoa={selectedDept}
                deptName={matrixData?.ten_khoa || selectedDept}
            />
        </div>
    );
};

export default function AttendanceLayout({ children }: { children: React.ReactNode }) {
    const pathname = usePathname();

    // Trang Lịch trực kế hoạch (/staff/attendance/duty/schedule) dành cho toàn viện xem
    // Không bọc các Tab và thanh công cụ quản trị chấm công hành chính
    if (pathname.includes('/duty/schedule')) {
        return <>{children}</>;
    }

    return (
        <AttendanceProvider>
            <AttendanceLayoutInner>
                {children}
            </AttendanceLayoutInner>
        </AttendanceProvider>
    );
}
