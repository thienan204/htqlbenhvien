'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { useParams, useSearchParams, useRouter, usePathname } from 'next/navigation';
import {
    Card,
    Table,
    Tag,
    Button,
    Input,
    Select,
    Tabs,
    Spin,
    Alert,
    Tooltip,
    Image as AntImage,
    message
} from 'antd';
import {
    ShopOutlined,
    CalendarOutlined,
    PhoneOutlined,
    UserOutlined,
    SearchOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    AlertOutlined,
    ReloadOutlined,
    CopyOutlined,
    LinkOutlined,
    DesktopOutlined,
    CodeOutlined,
    EyeOutlined,
    MessageOutlined,
    FilterOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { TicketImage } from '@/components/shared/TicketImage';
import { getBasePath } from '@/utils/config';
import { renderTextWithLinks } from '@/components/common/LinkifiedText';
import { getDefaultPagination } from '@/utils/pagination';
import { getTicketShareUrl } from '@/app/error-management/it-requests/utils/shareUtils';
import { getVendorStatusMeta } from '@/lib/vendorStatus';
import { VendorExternalStatusTag } from '@/app/error-management/it-requests/components/VendorExternalStatusTag';
import { VendorConfirmDoneModal, VendorConfirmDoneTarget } from '@/app/error-management/it-requests/components/VendorConfirmDoneModal';

interface SharedVendorInfo {
    id: string;
    code: string;
    name: string;
    description?: string | null;
    bhyt_code?: string | null;
    isActive: boolean;
}

interface SharedVendorTicket {
    id: string;
    ten_loi: string;
    ma_ba?: string | null;
    category: string;
    status: string;
    targetDepartment: string;
    ma_khoa: string;
    ten_khoa: string;
    nguoi_bao?: string | null;
    sdt?: string | null;
    assigneeName: string;
    assigneePhone?: string | null;
    vendorId?: string | null;
    vendorName?: string | null;
    vendorTicketCode?: string | null;
    vendorSentAt?: string | null;
    vendorExpectedReturnAt?: string | null;
    vendorResponse?: string | null;
    vendorStatus?: string | null;
    vendorStatusUpdatedAt?: string | null;
    vendorStatusUpdatedBy?: string | null;
    it_note?: string | null;
    dynamicFiles?: string[];
    it_images?: string[];
    createdAt: string;
    updatedAt: string;
    resolvedAt?: string | null;
}

const VALID_STATUS_FILTERS = ['ALL', 'WAITING_VENDOR', 'OVERDUE', 'RESOLVED', 'OTHER'] as const;
type StatusFilterType = (typeof VALID_STATUS_FILTERS)[number];

function isTicketOverdue(ticket: SharedVendorTicket): boolean {
    if (ticket.status !== 'WAITING_VENDOR' || !ticket.vendorExpectedReturnAt) return false;
    return dayjs().isAfter(dayjs(ticket.vendorExpectedReturnAt).endOf('day'));
}

function VendorTasksShareContent() {
    const params = useParams();
    const searchParams = useSearchParams();
    const router = useRouter();
    const pathname = usePathname();

    const vendorId = params?.vendorId as string;
    const targetDepartment = searchParams.get('targetDepartment') || 'ALL';
    const initialStatusParam = (searchParams.get('status') || 'ALL').toUpperCase();
    const initialStatus: StatusFilterType = VALID_STATUS_FILTERS.includes(initialStatusParam as StatusFilterType)
        ? (initialStatusParam as StatusFilterType)
        : 'ALL';

    const [vendor, setVendor] = useState<SharedVendorInfo | null>(null);
    const [tickets, setTickets] = useState<SharedVendorTicket[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const [statusFilter, setStatusFilter] = useState<StatusFilterType>(initialStatus);
    const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
    const [searchKeyword, setSearchKeyword] = useState<string>('');
    const [confirmDoneTarget, setConfirmDoneTarget] = useState<VendorConfirmDoneTarget | null>(null);

    useEffect(() => {
        const paramStatus = (searchParams.get('status') || 'ALL').toUpperCase();
        if (VALID_STATUS_FILTERS.includes(paramStatus as StatusFilterType)) {
            setStatusFilter(paramStatus as StatusFilterType);
        }
    }, [searchParams]);

    const handleStatusChange = (nextStatus: string) => {
        const normalized = VALID_STATUS_FILTERS.includes(nextStatus as StatusFilterType)
            ? (nextStatus as StatusFilterType)
            : 'ALL';
        setStatusFilter(normalized);

        const nextParams = new URLSearchParams(searchParams.toString());
        if (normalized === 'ALL') {
            nextParams.delete('status');
        } else {
            nextParams.set('status', normalized);
        }
        const query = nextParams.toString();
        router.replace(`${pathname}${query ? `?${query}` : ''}`, { scroll: false });
    };

    const fetchSharedVendorTasks = async () => {
        if (!vendorId) return;
        setLoading(true);
        setError(null);
        try {
            const query = targetDepartment && targetDepartment !== 'ALL'
                ? `?targetDepartment=${encodeURIComponent(targetDepartment)}`
                : '';
            const res = await fetch(`${getBasePath()}/api/error-management/vendor-tasks/share/${vendorId}${query}`);
            if (res.ok) {
                const data = await res.json();
                setVendor(data.vendor || null);
                setTickets(Array.isArray(data.tickets) ? data.tickets : []);
            } else {
                const errData = await res.json().catch(() => ({}));
                setError(errData.error || 'Không tìm thấy danh sách công việc cho đơn vị đối tác này');
            }
        } catch (err) {
            console.error(err);
            setError('Lỗi kết nối đến máy chủ bệnh viện');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchSharedVendorTasks();
    }, [vendorId, targetDepartment]);

    const handleCopyCurrentLink = () => {
        if (typeof window !== 'undefined' && navigator.clipboard) {
            navigator.clipboard.writeText(window.location.href)
                .then(() => message.success('Đã sao chép liên kết danh sách công việc!'))
                .catch(() => message.error('Không thể sao chép liên kết'));
        }
    };

    const stats = useMemo(() => {
        const total = tickets.length;
        const waiting = tickets.filter(t => t.status === 'WAITING_VENDOR').length;
        const overdue = tickets.filter(t => isTicketOverdue(t)).length;
        const resolved = tickets.filter(t => t.status === 'RESOLVED').length;
        const other = tickets.filter(t => t.status !== 'WAITING_VENDOR' && t.status !== 'RESOLVED').length;
        return { total, waiting, overdue, resolved, other };
    }, [tickets]);

    const filteredTickets = useMemo(() => {
        let result = tickets;

        if (statusFilter === 'WAITING_VENDOR') {
            result = result.filter(t => t.status === 'WAITING_VENDOR');
        } else if (statusFilter === 'OVERDUE') {
            result = result.filter(t => isTicketOverdue(t));
        } else if (statusFilter === 'RESOLVED') {
            result = result.filter(t => t.status === 'RESOLVED');
        } else if (statusFilter === 'OTHER') {
            result = result.filter(t => t.status !== 'WAITING_VENDOR' && t.status !== 'RESOLVED');
        }

        if (categoryFilter !== 'ALL') {
            result = result.filter(t => t.category === categoryFilter);
        }

        if (searchKeyword.trim()) {
            const kw = searchKeyword.trim().toLowerCase();
            result = result.filter(t => {
                const tenLoi = (t.ten_loi || '').toLowerCase();
                const maBa = (t.ma_ba || '').toLowerCase();
                const ticketCode = (t.vendorTicketCode || '').toLowerCase();
                const tenKhoa = (t.ten_khoa || '').toLowerCase();
                const itNote = (t.it_note || '').toLowerCase();
                const vResp = (t.vendorResponse || '').toLowerCase();
                return (
                    tenLoi.includes(kw) ||
                    maBa.includes(kw) ||
                    ticketCode.includes(kw) ||
                    tenKhoa.includes(kw) ||
                    itNote.includes(kw) ||
                    vResp.includes(kw)
                );
            });
        }

        return result;
    }, [tickets, statusFilter, categoryFilter, searchKeyword]);

    const renderStatusBadge = (record: SharedVendorTicket) => {
        if (record.status === 'RESOLVED') {
            return (
                <div className="space-y-1">
                    <Tag color="success" className="font-semibold m-0 inline-flex items-center gap-1">
                        <CheckCircleOutlined /> Đã hoàn thành
                    </Tag>
                    {record.resolvedAt && (
                        <div className="text-[11px] text-slate-500">
                            Xong: {dayjs(record.resolvedAt).format('DD/MM/YYYY')}
                        </div>
                    )}
                </div>
            );
        }

        if (record.status === 'WAITING_VENDOR') {
            const overdue = isTicketOverdue(record);
            const overdueDays = overdue && record.vendorExpectedReturnAt
                ? dayjs().diff(dayjs(record.vendorExpectedReturnAt).endOf('day'), 'day') + 1
                : 0;
            return (
                <div className="space-y-1">
                    <Tag color="orange" className="font-semibold m-0 inline-flex items-center gap-1">
                        <ClockCircleOutlined /> Chờ đối tác xử lý
                    </Tag>
                    <div>
                        <VendorExternalStatusTag ticket={record} compact />
                    </div>
                    {record.vendorExpectedReturnAt ? (
                        <>
                            <div className="text-xs text-slate-600 flex items-center gap-1">
                                <CalendarOutlined className="text-slate-400" />
                                <span>Hạn: {dayjs(record.vendorExpectedReturnAt).format('DD/MM/YYYY')}</span>
                            </div>
                            {overdue && (
                                <Tag color="error" className="m-0 font-bold text-[11px] border-red-300">
                                    ⚠️ Quá hạn {overdueDays} ngày
                                </Tag>
                            )}
                        </>
                    ) : (
                        <div className="text-[11px] text-slate-400 italic">Chưa hẹn ngày trả</div>
                    )}
                </div>
            );
        }

        const otherLabels: Record<string, { label: string; color: string }> = {
            IN_PROGRESS: { label: 'BV đang xử lý tiếp', color: 'processing' },
            PAUSED: { label: 'Tạm dừng', color: 'purple' },
            PENDING: { label: 'Chờ xử lý', color: 'warning' },
            TRANSFERRING: { label: 'Chuyển giao nội bộ', color: 'cyan' }
        };
        const info = otherLabels[record.status] || { label: record.status, color: 'default' };
        return <Tag color={info.color} className="font-medium m-0">{info.label}</Tag>;
    };

    const columns = [
        {
            title: 'STT',
            key: 'stt',
            width: 55,
            align: 'center' as const,
            render: (_: any, __: any, index: number) => (
                <span className="text-slate-400 font-mono text-xs">{index + 1}</span>
            )
        },
        {
            title: 'Mã ticket & Ngày gửi',
            key: 'ticketMeta',
            width: 170,
            render: (_: any, record: SharedVendorTicket) => (
                <div className="space-y-1">
                    <div className="text-xs font-mono font-bold text-slate-700">
                        Phiếu #{record.id.slice(-6).toUpperCase()}
                    </div>
                    {record.vendorTicketCode && (
                        <div className="text-xs font-mono text-amber-900 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 inline-block">
                            Hãng: <strong>{record.vendorTicketCode}</strong>
                        </div>
                    )}
                    <div className="text-[11px] text-slate-500">
                        {record.vendorSentAt
                            ? `Gửi: ${dayjs(record.vendorSentAt).format('DD/MM/YYYY HH:mm')}`
                            : `Tạo: ${dayjs(record.createdAt).format('DD/MM/YYYY HH:mm')}`}
                    </div>
                </div>
            )
        },
        {
            title: 'Sự cố & Khoa phòng yêu cầu',
            key: 'issue',
            width: 280,
            render: (_: any, record: SharedVendorTicket) => (
                <div className="space-y-1.5 min-w-0 max-w-full">
                    <div className="flex items-start gap-1.5 flex-wrap">
                        {record.category === 'HARDWARE' ? (
                            <Tag color="cyan" className="m-0 text-[11px] font-medium shrink-0">Phần cứng</Tag>
                        ) : (
                            <Tag color="blue" className="m-0 text-[11px] font-medium shrink-0">Phần mềm</Tag>
                        )}
                        <Tooltip
                            title={record.ten_loi && record.ten_loi.length > 50 ? record.ten_loi : undefined}
                            placement="topLeft"
                            classNames={{ root: "max-w-[420px]" }}
                        >
                            <span className="font-semibold text-slate-800 break-words [overflow-wrap:anywhere] leading-relaxed">
                                {renderTextWithLinks(record.ten_loi)}
                            </span>
                        </Tooltip>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span className="font-medium">🏥 {record.ten_khoa}</span>
                        {record.ma_ba && (
                            <span className="font-mono bg-blue-50 text-blue-700 border border-blue-200 rounded px-1.5 py-0.5 text-[11px]">
                                BA: {record.ma_ba}
                            </span>
                        )}
                    </div>
                </div>
            )
        },
        {
            title: 'Yêu cầu kỹ thuật & Phản hồi đối tác',
            key: 'notes',
            width: 320,
            render: (_: any, record: SharedVendorTicket) => {
                const allImages = Array.from(
                    new Set([...(record.dynamicFiles || []), ...(record.it_images || [])])
                ).filter(Boolean);

                return (
                    <div className="space-y-2 min-w-0 max-w-full">
                        <div className="text-xs text-slate-700 whitespace-pre-wrap break-words [overflow-wrap:anywhere] bg-amber-50/60 p-2 rounded-lg border border-amber-200/70">
                            {record.it_note
                                ? renderTextWithLinks(record.it_note)
                                : <span className="text-slate-400 italic">Đề nghị đơn vị kiểm tra, phối hợp xử lý.</span>}
                        </div>
                        {record.vendorResponse && (
                            <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1.5 leading-relaxed break-words [overflow-wrap:anywhere]">
                                <MessageOutlined className="mr-1 text-emerald-600" />
                                <b>Phản hồi đối tác:</b> {renderTextWithLinks(record.vendorResponse)}
                            </div>
                        )}
                        {allImages.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                                <AntImage.PreviewGroup>
                                    {allImages.map((url, idx) => (
                                        <TicketImage key={idx} url={url} />
                                    ))}
                                </AntImage.PreviewGroup>
                            </div>
                        )}
                    </div>
                );
            }
        },
        {
            title: 'Trạng thái & Hẹn trả',
            key: 'status',
            width: 175,
            render: (_: any, record: SharedVendorTicket) => renderStatusBadge(record)
        },
        {
            title: 'KTV Bệnh viện liên hệ',
            key: 'assignee',
            width: 170,
            render: (_: any, record: SharedVendorTicket) => (
                <div className="space-y-1 text-xs">
                    <div className="font-semibold text-slate-800 flex items-center gap-1">
                        <UserOutlined className="text-blue-600" />
                        <span>{record.assigneeName}</span>
                    </div>
                    {record.assigneePhone && (
                        <a
                            href={`tel:${record.assigneePhone}`}
                            className="inline-flex items-center gap-1 text-blue-600 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 hover:bg-blue-100 font-semibold"
                        >
                            <PhoneOutlined /> {record.assigneePhone}
                        </a>
                    )}
                </div>
            )
        },
        {
            title: 'Chi tiết',
            key: 'action',
            width: 120,
            align: 'center' as const,
            fixed: 'right' as const,
            render: (_: any, record: SharedVendorTicket) => {
                const detailUrl = getTicketShareUrl(record.id);
                const vendorMeta = getVendorStatusMeta(record);
                return (
                    <div className="flex flex-col gap-1.5 items-center">
                        {record.status === 'WAITING_VENDOR' && !vendorMeta.isDone && (
                            <Button
                                size="small"
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                onClick={() => setConfirmDoneTarget({
                                    id: record.id,
                                    ten_loi: record.ten_loi,
                                    vendorName: record.vendorName,
                                    vendorResponse: record.vendorResponse,
                                })}
                                className="w-full text-xs font-semibold !bg-emerald-600 hover:!bg-emerald-700 !border-emerald-600"
                            >
                                Đã xong
                            </Button>
                        )}
                        <Button
                            size="small"
                            type="primary"
                            ghost
                            icon={<EyeOutlined />}
                            onClick={() => window.open(detailUrl, '_blank', 'noopener,noreferrer')}
                            className="w-full text-xs"
                        >
                            Xem phiếu
                        </Button>
                        <Button
                            size="small"
                            type="text"
                            icon={<LinkOutlined />}
                            onClick={() => {
                                if (navigator.clipboard) {
                                    navigator.clipboard.writeText(detailUrl);
                                    message.success('Đã sao chép link phiếu lẻ!');
                                }
                            }}
                            className="w-full text-[11px] text-slate-500 hover:text-blue-600"
                        >
                            Copy link
                        </Button>
                    </div>
                );
            }
        }
    ];

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
                <Spin size="large" />
                <p className="mt-4 text-slate-500 font-medium text-sm">
                    Đang tải danh sách công việc gửi đơn vị đối tác...
                </p>
            </div>
        );
    }

    if (error || !vendor) {
        return (
            <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
                <Card className="max-w-md w-full rounded-2xl shadow-sm border-slate-200 text-center p-6">
                    <Alert
                        title="Không thể truy cập danh sách"
                        description={error || 'Liên kết có thể không hợp lệ hoặc đơn vị đối tác không tồn tại.'}
                        type="error"
                        showIcon
                        className="mb-4 text-left"
                    />
                    <Button type="primary" icon={<ReloadOutlined />} onClick={fetchSharedVendorTasks}>
                        Thử lại
                    </Button>
                </Card>
            </div>
        );
    }

    const tabItems = [
        {
            key: 'ALL',
            label: (
                <span className="flex items-center gap-1.5 px-1 font-medium">
                    <ShopOutlined /> Tất cả ({stats.total})
                </span>
            )
        },
        {
            key: 'WAITING_VENDOR',
            label: (
                <span className="flex items-center gap-1.5 px-1 font-medium text-amber-700">
                    <ClockCircleOutlined /> Chờ đối tác xử lý ({stats.waiting})
                </span>
            )
        },
        {
            key: 'OVERDUE',
            label: (
                <span className="flex items-center gap-1.5 px-1 font-bold text-red-600">
                    <AlertOutlined /> Quá hạn hẹn trả ({stats.overdue})
                </span>
            )
        },
        {
            key: 'RESOLVED',
            label: (
                <span className="flex items-center gap-1.5 px-1 font-medium text-emerald-700">
                    <CheckCircleOutlined /> Đã hoàn thành ({stats.resolved})
                </span>
            )
        },
        ...(stats.other > 0
            ? [{
                key: 'OTHER',
                label: (
                    <span className="flex items-center gap-1.5 px-1 font-medium text-slate-600">
                        🔄 BV đang xử lý tiếp ({stats.other})
                    </span>
                )
            }]
            : [])
    ];

    return (
        <div className="min-h-screen bg-slate-100/80 py-5 px-3 sm:px-6">
            <div className="max-w-7xl mx-auto space-y-4">
                {/* Banner tiêu đề */}
                <div className="bg-gradient-to-r from-amber-600 via-orange-600 to-amber-700 rounded-2xl p-5 sm:p-6 text-white shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                        <div className="inline-flex items-center gap-1.5 text-xs uppercase font-bold tracking-wider bg-white/15 px-3 py-1 rounded-full text-amber-100">
                            🏥 BỆNH VIỆN ĐA KHOA TỈNH LẠNG SƠN • CỔNG THEO DÕI ĐỐI TÁC
                        </div>
                        <h1 className="text-xl sm:text-2xl font-bold text-white m-0 flex items-center gap-2">
                            <ShopOutlined /> Danh sách Công việc gửi: {vendor.name}
                        </h1>
                        {vendor.description && (
                            <p className="text-xs sm:text-sm text-amber-50/90 m-0">
                                📞 Thông tin đầu mối đơn vị: {vendor.description}
                            </p>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                            icon={<CopyOutlined />}
                            onClick={handleCopyCurrentLink}
                            className="bg-white/15 text-white border-white/30 hover:!bg-white/25 hover:!text-white hover:!border-white/50 rounded-xl"
                        >
                            Sao chép Link bộ lọc hiện tại
                        </Button>
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={fetchSharedVendorTasks}
                            loading={loading}
                            className="bg-white text-amber-800 border-none hover:!bg-amber-50 font-semibold rounded-xl"
                        >
                            Làm mới
                        </Button>
                    </div>
                </div>

                {/* 4 Thẻ thống kê nhanh */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Card
                        className="rounded-2xl border-slate-200 shadow-2xs cursor-pointer hover:border-blue-300 transition-colors"
                        styles={{ body: { padding: '14px 16px' } }}
                        onClick={() => handleStatusChange('ALL')}
                    >
                        <div className="text-xs font-semibold text-slate-500 uppercase">Tổng số công việc</div>
                        <div className="text-2xl font-bold text-slate-900 mt-1">{stats.total}</div>
                    </Card>
                    <Card
                        className="rounded-2xl border-amber-200 bg-amber-50/50 shadow-2xs cursor-pointer hover:border-amber-400 transition-colors"
                        styles={{ body: { padding: '14px 16px' } }}
                        onClick={() => handleStatusChange('WAITING_VENDOR')}
                    >
                        <div className="text-xs font-semibold text-amber-700 uppercase">Đang chờ xử lý</div>
                        <div className="text-2xl font-bold text-amber-900 mt-1">{stats.waiting}</div>
                    </Card>
                    <Card
                        className={`rounded-2xl shadow-2xs cursor-pointer transition-colors ${stats.overdue > 0 ? 'border-red-300 bg-red-50/70' : 'border-slate-200 bg-white'}`}
                        styles={{ body: { padding: '14px 16px' } }}
                        onClick={() => handleStatusChange('OVERDUE')}
                    >
                        <div className={`text-xs font-semibold uppercase ${stats.overdue > 0 ? 'text-red-700' : 'text-slate-500'}`}>Quá hạn hẹn trả</div>
                        <div className={`text-2xl font-bold mt-1 ${stats.overdue > 0 ? 'text-red-600' : 'text-slate-700'}`}>{stats.overdue}</div>
                    </Card>
                    <Card
                        className="rounded-2xl border-emerald-200 bg-emerald-50/50 shadow-2xs cursor-pointer hover:border-emerald-400 transition-colors"
                        styles={{ body: { padding: '14px 16px' } }}
                        onClick={() => handleStatusChange('RESOLVED')}
                    >
                        <div className="text-xs font-semibold text-emerald-700 uppercase">Đã hoàn thành</div>
                        <div className="text-2xl font-bold text-emerald-800 mt-1">{stats.resolved}</div>
                    </Card>
                </div>

                {/* Khu vực Tabs & Bộ lọc + Bảng danh sách */}
                <Card className="rounded-2xl border-slate-200 shadow-sm" styles={{ body: { padding: '16px 20px' } }}>
                    <Tabs
                        type="card"
                        activeKey={statusFilter}
                        onChange={handleStatusChange}
                        items={tabItems}
                        className="mb-3"
                    />

                    {/* Thanh công cụ lọc Trạng thái, Loại, Tìm kiếm */}
                    <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 mb-4 bg-slate-50/90 p-3 rounded-xl border border-slate-200">
                        <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                                    <FilterOutlined /> Trạng thái:
                                </span>
                                <Select
                                    value={statusFilter}
                                    onChange={handleStatusChange}
                                    className="min-w-[195px]"
                                    options={[
                                        { value: 'ALL', label: `Tất cả trạng thái (${stats.total})` },
                                        { value: 'WAITING_VENDOR', label: `⏳ Chờ đối tác xử lý (${stats.waiting})` },
                                        { value: 'OVERDUE', label: `⚠️ Quá hạn hẹn trả (${stats.overdue})` },
                                        { value: 'RESOLVED', label: `✅ Đã hoàn thành (${stats.resolved})` },
                                        ...(stats.other > 0 ? [{ value: 'OTHER', label: `🔄 BV đang xử lý tiếp (${stats.other})` }] : [])
                                    ]}
                                />
                            </div>

                            <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-slate-600">Phân loại:</span>
                                <Select
                                    value={categoryFilter}
                                    onChange={setCategoryFilter}
                                    className="min-w-[155px]"
                                    options={[
                                        { value: 'ALL', label: 'Tất cả loại lỗi' },
                                        { value: 'HARDWARE', label: '🖥️ Phần cứng / Thiết bị' },
                                        { value: 'SOFTWARE', label: '💻 Phần mềm / HIS' }
                                    ]}
                                />
                            </div>
                        </div>

                        <div className="w-full md:w-80">
                            <Input
                                placeholder="Tìm lỗi, khoa phòng, mã BA, ticket hãng..."
                                prefix={<SearchOutlined className="text-slate-400" />}
                                value={searchKeyword}
                                onChange={e => setSearchKeyword(e.target.value)}
                                allowClear
                            />
                        </div>
                    </div>

                    <Table
                        columns={columns}
                        dataSource={filteredTickets}
                        rowKey="id"
                        loading={loading}
                        pagination={getDefaultPagination({
                            pageSize: 10,
                            unit: 'công việc'
                        })}
                        scroll={{ x: 1150 }}
                        locale={{
                            emptyText: (
                                <div className="py-12 text-center text-slate-400 space-y-2">
                                    <ShopOutlined className="text-4xl text-slate-300" />
                                    <div className="text-sm font-medium">
                                        Không có công việc nào khớp với bộ lọc hiện tại
                                    </div>
                                </div>
                            )
                        }}
                    />
                </Card>

                {/* Chân trang */}
                <div className="text-center text-xs text-slate-400 py-3 space-y-1">
                    <div>Hệ thống Quản lý Sự cố & Yêu cầu Kỹ thuật • Bệnh viện Đa khoa tỉnh Lạng Sơn</div>
                    <div>Thôn Đại Sơn, Xã Hợp Thành, Thành phố Lạng Sơn, Tỉnh Lạng Sơn</div>
                </div>

                <VendorConfirmDoneModal
                    open={Boolean(confirmDoneTarget)}
                    ticket={confirmDoneTarget}
                    onCancel={() => setConfirmDoneTarget(null)}
                    onSuccess={(updatedData) => {
                        const targetId = confirmDoneTarget?.id;
                        setConfirmDoneTarget(null);
                        if (targetId && updatedData) {
                            setTickets(prev =>
                                prev.map(t => (t.id === targetId ? { ...t, ...updatedData } : t))
                            );
                        }
                    }}
                />
            </div>
        </div>
    );
}

export default function VendorTasksSharePage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
                    <Spin size="large" />
                    <p className="mt-4 text-slate-500 text-sm">Đang tải danh sách công việc đối tác...</p>
                </div>
            }
        >
            <VendorTasksShareContent />
        </Suspense>
    );
}

