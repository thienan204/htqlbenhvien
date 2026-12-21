'use client';

import React, { useState } from 'react';
import { Table, Button, Tag, Space, Popconfirm, message, Image as AntImage, Badge, Tooltip, Modal, Input, Dropdown } from 'antd';
import { DeleteOutlined, FileTextOutlined, MessageOutlined, CheckCircleOutlined, LoadingOutlined, PaperClipOutlined, LinkOutlined, ShareAltOutlined, PauseCircleOutlined, PlayCircleOutlined, EditOutlined, EllipsisOutlined, ExportOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { TicketImage } from '@/components/shared/TicketImage';
import { Ticket } from '../types';
import { openXmlErrorDestination, isXmlTicket } from '../utils/xmlTicketUtils';
import { getFocusTaskDisplayMeta } from '../utils/focusTaskUtils';
import { getBasePath } from '@/utils/config';
import { copyTicketShareLink, shareTicketToVendorZalo, getVendorSendHistory, getZaloShareButtonMeta } from '../utils/shareUtils';
import { getDefaultPagination } from '@/utils/pagination';
import { TicketCardList } from './TicketCardList';
import { VendorSendHistoryBadge } from './VendorSendHistoryBadge';
import { VendorExternalStatusTag } from './VendorExternalStatusTag';
import { renderTextWithLinks } from '@/components/common/LinkifiedText';
import { PhoneCallActions } from '@/components/common/PhoneCallActions';

interface TicketTableProps {
    tickets: Ticket[];
    loading: boolean;
    departments: any[];
    user: any;
    hasPermission: (menuCode: string, action?: 'VIEW' | 'EDIT' | 'DELETE') => boolean;
    assignmentMode: string;
    onFetchTickets: () => void;
    onDeleteTicket: (id: string) => void;
    onReceiveTicket?: (id: string) => Promise<void>;
    onPauseTicket?: (ticket: Ticket, reason?: string) => Promise<void> | void;
    onResumeTicket?: (ticket: Ticket) => Promise<void> | void;
    onProcessClick: (ticket: Ticket) => void;
    onEditClick?: (ticket: Ticket) => void;
    onChatClick?: (ticket: Ticket) => void;
    onOpenXmlGroup?: (ticket: Ticket) => void;
    onOpenXmlPage?: (tickets: Ticket[]) => void;
    targetDepartment?: string;
    viewMode?: 'AUTO' | 'TABLE' | 'CARD';
}

export const TicketTable: React.FC<TicketTableProps> = ({
    tickets,
    loading,
    departments,
    user,
    hasPermission,
    assignmentMode,
    onFetchTickets,
    onDeleteTicket,
    onReceiveTicket,
    onPauseTicket,
    onResumeTicket,
    onProcessClick,
    onEditClick,
    onChatClick,
    onOpenXmlGroup,
    onOpenXmlPage,
    targetDepartment = 'CNTT',
    viewMode = 'AUTO'
}) => {
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [resolvingId, setResolvingId] = useState<string | null>(null);
    const [togglingOnSiteId, setTogglingOnSiteId] = useState<string | null>(null);

    const handleToggleOnSite = async (ticket: Ticket) => {
        const nextState = !ticket.isFocusTask;
        setTogglingOnSiteId(ticket.id);
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: ticket.id,
                    isFocusTask: nextState
                })
            });
            if (res.ok) {
                message.success(nextState
                    ? 'Đã bật chế độ Đi khoa phòng (Tạm ngưng nhận việc tự động)!'
                    : 'Đã tắt chế độ Đi khoa phòng (Sẵn sàng nhận việc tự động)!'
                );
                onFetchTickets();
            } else {
                message.error('Lỗi khi cập nhật trạng thái');
            }
        } catch (err) {
            message.error('Lỗi kết nối khi cập nhật');
        } finally {
            setTogglingOnSiteId(null);
        }
    };

    const handleQuickResolve = async (id: string) => {
        setResolvingId(id);
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: id,
                    status: 'RESOLVED'
                })
            });
            if (res.ok) {
                message.success('Đã chuyển trạng thái Hoàn thành thành công!');
                onFetchTickets();
            } else {
                const data = await res.json();
                message.error(data.error || 'Lỗi khi cập nhật hoàn thành');
            }
        } catch (err) {
            message.error('Lỗi kết nối khi cập nhật');
        } finally {
            setResolvingId(null);
        }
    };

    const handleReceiveTicket = async (id: string) => {
        if (onReceiveTicket) {
            await onReceiveTicket(id);
            return;
        }
        try {
            const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: id,
                    assigneeId: user?.id,
                    status: 'IN_PROGRESS'
                })
            });
            if (res.ok) {
                message.success('Đã nhận việc!');
                onFetchTickets();
            }
        } catch (err) {
            message.error('Lỗi nhận việc');
        }
    };

    const handleTransferResponse = async (id: string, action: 'ACCEPT_TRANSFER' | 'REJECT_TRANSFER') => {
        const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, action })
        });
        if (res.ok) {
            message.success(action === 'ACCEPT_TRANSFER' ? 'Đã nhận chuyển giao!' : 'Đã từ chối chuyển giao');
            onFetchTickets();
        }
    };

    const columns = [
        {
            title: 'STT',
            key: 'stt',
            width: 65,
            align: 'center' as const,
            render: (_: any, __: any, index: number) => (
                <span className="text-slate-500 font-medium font-mono text-[13px]">
                    {(currentPage - 1) * pageSize + index + 1}
                </span>
            )
        },
        {
            title: 'Lỗi yêu cầu',
            dataIndex: 'ten_loi',
            key: 'ten_loi',
            width: 320,
            render: (text: string, record: Ticket) => {
                if (record.isXmlGroupRow && record.xmlGroupTickets) {
                    const items = record.xmlGroupTickets;
                    const maLks = Array.from(
                        new Set(
                            items
                                .map((t) => String((t.dynamicFields as Record<string, unknown>)?.['Mã LK'] || t.ma_ba || '').trim())
                                .filter(Boolean)
                        )
                    );
                    const handleOpenBatchXml = () => {
                        if (onOpenXmlPage) {
                            onOpenXmlPage(items);
                        } else {
                            openXmlErrorDestination(items);
                        }
                    };
                    return (
                        <div className="space-y-2 py-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <Tag color="blue" className="m-0 font-bold text-xs px-2.5 py-0.5 inline-flex items-center gap-1">
                                    <FileTextOutlined />
                                    <span>Xử lý hồ sơ XML ({items.length} hồ sơ)</span>
                                </Tag>
                                <button
                                    type="button"
                                    onClick={() => onOpenXmlGroup?.(record)}
                                    className="text-xs font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer bg-blue-50 border border-blue-200 rounded px-2 py-0.5"
                                >
                                    Xem chi tiết ({items.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={handleOpenBatchXml}
                                    className="text-xs text-slate-600 hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer bg-transparent border-0 p-0"
                                >
                                    <span>Trang XML</span>
                                    <ExportOutlined className="text-[10px]" />
                                </button>
                            </div>
                            {maLks.length > 0 && (
                                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-1">
                                    <span className="text-slate-400">Mã LK:</span>
                                    {maLks.slice(0, 4).map((lk) => (
                                        <span key={lk} className="font-mono font-semibold text-blue-700 bg-blue-50/70 border border-blue-100 rounded px-1.5 py-0.2">
                                            {lk}
                                        </span>
                                    ))}
                                    {maLks.length > 4 && (
                                        <span className="text-slate-500 font-medium">+{maLks.length - 4} mã khác</span>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                }

                const hasDetails = !!record.ma_ba || (record.dynamicFields && Object.keys(record.dynamicFields).length > 0);
                const isXmlItem = isXmlTicket(record);
                const focusMeta = getFocusTaskDisplayMeta(record, departments);
                return (
                    <div className="min-w-0 max-w-full">
                        <div className="font-medium text-slate-800 flex items-center gap-1.5 flex-wrap min-w-0">
                            {focusMeta && (
                                <Tooltip title={focusMeta.tooltip}>
                                    <Tag color={focusMeta.tagColor} className={focusMeta.tagClassName}>
                                        <span>{focusMeta.label}</span>
                                    </Tag>
                                </Tooltip>
                            )}
                            {(record.dynamicFields?.['Thời gian thực hiện'] || record.dynamicFields?.scheduledAt) && (
                                <Tooltip title="Công việc theo lịch kế hoạch do Lãnh đạo giao">
                                    <Tag color="indigo" className="m-0 font-semibold border-indigo-300 bg-indigo-50 text-indigo-700 shadow-2xs inline-flex items-center gap-1 cursor-default shrink-0">
                                        <span>📅 Kế hoạch: {record.dynamicFields['Thời gian thực hiện'] || dayjs(record.dynamicFields.scheduledAt).format('HH:mm DD/MM/YYYY')}</span>
                                    </Tag>
                                </Tooltip>
                            )}
                            <Tooltip 
                                title={text && text.length > 50 ? text : undefined} 
                                placement="topLeft"
                                classNames={{ root: "max-w-[450px]" }}
                            >
                                <span className="min-w-0 break-words leading-relaxed [overflow-wrap:anywhere] cursor-default">
                                    {renderTextWithLinks(text)}
                                </span>
                            </Tooltip>
                        </div>
                        {hasDetails && (
                            <div className="mt-1.5 flex flex-col gap-2 min-w-0 max-w-full">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
                                    {record.ma_ba && (
                                        <>
                                            <span className="text-xs font-mono font-bold text-blue-700 bg-blue-50/90 border border-blue-200 rounded px-2 py-0.5 inline-flex items-center gap-1 shadow-2xs">
                                                📄 {isXmlItem ? 'Mã LK' : 'Mã BA'}: {record.ma_ba}
                                            </span>
                                            {isXmlItem && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => onOpenXmlGroup?.(record)}
                                                        className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5"
                                                    >
                                                        Chi tiết & Copy
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => (onOpenXmlPage ? onOpenXmlPage([record]) : openXmlErrorDestination([record]))}
                                                        className="text-[11px] font-medium text-blue-600 hover:underline inline-flex items-center gap-1 bg-white border border-blue-200 rounded px-1.5 py-0.5 cursor-pointer"
                                                    >
                                                        <span>Mở lỗi XML</span>
                                                        <ExportOutlined className="text-[10px]" />
                                                    </button>
                                                </>
                                            )}
                                        </>
                                    )}
                                    {record.dynamicFields && Object.keys(record.dynamicFields).length > 0 && (() => {
                                        const excludeKeys = [
                                            'Hình ảnh đính kèm', 'Tệp đính kèm', 'File đính kèm', 'Tài liệu đính kèm', 'tệp đính kèm', 'hình ảnh đính kèm',
                                            'Mã LK', 'Nguồn tạo', 'Lý do phân việc', 'assignReason', 'Lý do tạm dừng', 'pauseReason',
                                            'scheduledAt', 'Thời gian thực hiện', 'vendorSendHistory', 'vendorResponse', 'Phản hồi của đối tác',
                                            'focusType', 'Hình thức tập trung', 'Khoa phòng đi',
                                            'createdById', 'creatorUsername', 'creatorStaffId', 'creatorName', 'senderId', 'nguoi_bao_id', 'ma_nv',
                                            ...(isXmlItem ? [
                                                'Mã BN', 'Mã thẻ', 'Loại lỗi', 'Người báo', 'Tên khoa',
                                                'Mã DV', 'Ngày vào', 'Ngày ra', 'NGAY_YL', 'NGAY_TH_YL', 'NGAY_KQ',
                                                'Bác sĩ', 'Người TH', 'Mã máy', 'Khoảng trùng'
                                            ] : [])
                                        ];
                                        return Object.entries(record.dynamicFields)
                                            .filter(([k]) => !excludeKeys.includes(k) && !k.startsWith('creator') && !k.startsWith('created') && !k.endsWith('Id'))
                                            .map(([k, v]) => {
                                                if (k === 'SĐT' || k.toLowerCase() === 'sdt' || k === 'Số điện thoại') {
                                                    const phoneVal = String(v || '').trim();
                                                    return (
                                                        <div key={k} className="flex items-center gap-1.5 flex-wrap">
                                                            <div className="text-sm text-red-600 font-bold bg-red-50 border border-red-200 rounded px-2 py-0.5 w-fit">
                                                                SĐT: {phoneVal}
                                                            </div>
                                                            <PhoneCallActions phone={phoneVal} />
                                                        </div>
                                                    );
                                                }
                                                const strVal = String(v ?? '');
                                                const tagEl = (
                                                    <Tag
                                                        className="text-xs !whitespace-normal break-words [overflow-wrap:anywhere] h-auto py-0.5 m-0 min-w-0 max-w-full leading-snug"
                                                        style={{ whiteSpace: 'normal', marginInlineEnd: 0 }}
                                                    >
                                                        <b>{k}:</b> {strVal}
                                                    </Tag>
                                                );
                                                if (strVal.length > 40) {
                                                    return (
                                                        <Tooltip key={k} title={`${k}: ${strVal}`} placement="topLeft" classNames={{ root: "max-w-[400px]" }}>
                                                            {tagEl}
                                                        </Tooltip>
                                                    );
                                                }
                                                return <span key={k} className="inline-flex max-w-full min-w-0">{tagEl}</span>;
                                            });
                                    })()}
                                    {record.sdt && !record.dynamicFields?.['SĐT'] && !record.dynamicFields?.['sdt'] && (
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <div className="text-sm text-red-600 font-bold bg-red-50 border border-red-200 rounded px-2 py-0.5 w-fit">
                                                SĐT: {record.sdt}
                                            </div>
                                            <PhoneCallActions phone={record.sdt} />
                                        </div>
                                    )}
                                </div>
                                {(() => {
                                    const attachmentKeys = ['Hình ảnh đính kèm', 'Tệp đính kèm', 'File đính kèm', 'Tài liệu đính kèm', 'tệp đính kèm', 'hình ảnh đính kèm'];
                                    const rawAttachments: string[] = [];
                                    if (record.dynamicFields && typeof record.dynamicFields === 'object') {
                                        attachmentKeys.forEach(k => {
                                            const val = record.dynamicFields[k];
                                            if (Array.isArray(val)) {
                                                rawAttachments.push(...val);
                                            } else if (typeof val === 'string' && val.startsWith('/uploads/')) {
                                                rawAttachments.push(val);
                                            }
                                        });
                                    }
                                    const attachments = Array.from(new Set(rawAttachments)).filter(Boolean);

                                    if (attachments.length === 0) return null;

                                    return (
                                        <div className="flex flex-col gap-1 mt-1 pt-1 border-t border-slate-100">
                                            <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                                                <PaperClipOutlined className="text-blue-500" /> Tệp đính kèm ({attachments.length}):
                                            </span>
                                            <div className="flex flex-wrap gap-1.5 items-center">
                                                {attachments.map((url: string, idx: number) => (
                                                    <TicketImage key={idx} url={url} />
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>
                        )}
                    </div>
                );
            }
        },
        {
            title: 'Tên khoa',
            key: 'ten_khoa',
            width: 200,
            render: (_: any, record: Ticket) => {
                if (record.isXmlGroupRow && record.xmlGroupTickets) {
                    const uniqueMaKhoas = Array.from(new Set(record.xmlGroupTickets.map(t => t.ma_khoa).filter(Boolean)));
                    if (uniqueMaKhoas.length > 1) {
                        return <span className="text-slate-600 font-medium">Nhiều khoa ({uniqueMaKhoas.length} khoa)</span>;
                    }
                    const singleDept = departments.find(d => d.ma_khoa === uniqueMaKhoas[0]);
                    return <span className="text-slate-600 font-medium">{singleDept?.ten_khoa || uniqueMaKhoas[0] || ''}</span>;
                }
                const dept = departments.find(d => d.ma_khoa === record.ma_khoa);
                return <span className="text-slate-600 font-medium">{dept?.ten_khoa || ''}</span>;
            }
        },
        {
            title: 'Người xử lý',
            key: 'assigneeName',
            width: 170,
            render: (_: any, record: Ticket) => {
                if (record.status === 'TRANSFERRING' && record.transferToName) {
                    return <Tag color="warning" className="whitespace-normal leading-tight py-1">{record.assigneeName} ➜ {record.transferToName}</Tag>
                }
                const assignReason = record.dynamicFields?.['Lý do phân việc'] || record.dynamicFields?.['assignReason'];
                const canViewReason = user?.role === 'ADMIN' || user?.role === 'CNTT' || (targetDepartment && user?.role === targetDepartment);

                return (
                    <div className="flex flex-col items-start gap-1">
                        <div className="flex items-center gap-1 flex-wrap">
                            <Tag color="purple">{record.assigneeName}</Tag>
                            {canViewReason && assignReason && (
                                <Tooltip
                                    placement="topLeft"
                                    styles={{ container: { maxWidth: 450 } }}
                                    title={
                                        <div className="whitespace-pre-line text-xs py-1 leading-relaxed font-sans text-slate-100 max-w-[450px]">
                                            {assignReason}
                                        </div>
                                    }
                                >
                                    <span className="cursor-help inline-flex items-center gap-0.5 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded px-1.5 py-0.2 shadow-2xs transition-colors">
                                        🤖 Lý do
                                    </span>
                                </Tooltip>
                            )}
                        </div>
                        {record.assigneePhone && (
                            <div className="flex flex-col items-start gap-1 mt-0.5">
                                <div className="text-[11px] font-semibold text-gray-600 bg-gray-50 border border-gray-200 px-1.5 py-0.5 rounded-sm">
                                    📞 {record.assigneePhone}
                                </div>
                                <PhoneCallActions phone={record.assigneePhone} />
                            </div>
                        )}
                    </div>
                );
            }
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 140,
            render: (status: string, record: Ticket) => {
                if (record.isXmlGroupRow && record.xmlGroupTickets) {
                    const items = record.xmlGroupTickets;
                    const pendingCount = items.filter(t => t.status === 'PENDING').length;
                    const progressCount = items.filter(t => t.status === 'IN_PROGRESS').length;
                    const pausedCount = items.filter(t => t.status === 'PAUSED').length;
                    return (
                        <div className="flex flex-col items-start gap-1">
                            {pendingCount > 0 && <Tag color="warning" className="m-0">{pendingCount} Chờ xử lý</Tag>}
                            {progressCount > 0 && <Tag color="blue" className="m-0">{progressCount} Đang xử lý</Tag>}
                            {pausedCount > 0 && <Tag color="purple" className="m-0">{pausedCount} Tạm dừng</Tag>}
                        </div>
                    );
                }
                if (status === 'WAITING_VENDOR') {
                    let isOverdue = false;
                    let overdueDays = 0;
                    if (record.vendorExpectedReturnAt) {
                        const expected = dayjs(record.vendorExpectedReturnAt).endOf('day');
                        const now = dayjs();
                        if (now.isAfter(expected)) {
                            isOverdue = true;
                            overdueDays = now.diff(expected, 'day') + 1;
                        }
                    }

                    const dept = departments.find(d => d.ma_khoa === record.ma_khoa);

                    return (
                        <div className="flex flex-col items-start gap-1">
                            <Tag color="orange" className="font-semibold m-0 flex items-center gap-1 border-amber-300">
                                🏢 Chờ đối tác
                            </Tag>
                            <VendorExternalStatusTag ticket={record} showPending compact />
                            {record.vendorName && (
                                <span className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded leading-tight max-w-[150px] truncate" title={record.vendorName}>
                                    {record.vendorName}
                                </span>
                            )}
                            {record.vendorExpectedReturnAt ? (
                                isOverdue ? (
                                    <Tag color="error" className="text-[10px] m-0 font-bold border-red-300 animate-pulse">
                                        ⚠️ Quá hạn {overdueDays} ngày
                                    </Tag>
                                ) : (
                                    <span className="text-[10px] text-slate-500 font-medium">
                                        Hẹn: {dayjs(record.vendorExpectedReturnAt).format('DD/MM/YYYY')}
                                    </span>
                                )
                            ) : (
                                <span className="text-[10px] text-slate-400 italic">
                                    Chưa hẹn ngày
                                </span>
                            )}
                            {(() => {
                                const vResponse = record.vendorResponse || (record.dynamicFields as any)?.vendorResponse || (record.dynamicFields as any)?.['Phản hồi của đối tác'];
                                if (!vResponse) return null;
                                return (
                                    <Tooltip title={`Ý kiến đối tác: ${vResponse}`}>
                                        <div className="text-[10px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded leading-tight max-w-[150px] truncate flex items-center gap-1 cursor-pointer">
                                            <span>💬</span>
                                            <span className="truncate">{vResponse}</span>
                                        </div>
                                    </Tooltip>
                                );
                            })()}
                            <VendorSendHistoryBadge ticket={record} />
                            <div className="flex flex-col items-start gap-1 mt-0.5">
                                <Tooltip title="Sao chép Link xem phiếu gửi đối tác">
                                    <Button
                                        size="small"
                                        type="text"
                                        className="h-5 px-1.5 text-[11px] text-slate-600 hover:text-blue-600 flex items-center gap-0.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded"
                                        icon={<LinkOutlined className="text-[10px]" />}
                                        onClick={() => copyTicketShareLink(record.id)}
                                    >
                                        Link
                                    </Button>
                                </Tooltip>
                                {(() => {
                                    const nextAttempt = getVendorSendHistory(record).length + 1;
                                    const zaloMeta = getZaloShareButtonMeta(nextAttempt);
                                    return (
                                        <Tooltip title={zaloMeta.tooltipText}>
                                            <Button
                                                size="small"
                                                type="text"
                                                className={zaloMeta.compactClassName}
                                                icon={<ShareAltOutlined className="text-[10px]" />}
                                                onClick={() => shareTicketToVendorZalo(record, {
                                                    deptName: dept?.ten_khoa,
                                                    onLogged: () => onFetchTickets()
                                                })}
                                            >
                                                {zaloMeta.shortText}
                                            </Button>
                                        </Tooltip>
                                    );
                                })()}
                            </div>
                        </div>
                    );
                }

                let color = 'default';
                let label = '⏳ Chờ xử lý';
                if (status === 'IN_PROGRESS') { color = 'blue'; label = '🔄 Đang xử lý'; }
                if (status === 'PAUSED') { color = 'purple'; label = '⏸️ Tạm dừng'; }
                if (status === 'RESOLVED') { color = 'success'; label = '✅ Hoàn thành'; }
                if (status === 'TRANSFERRING') { color = 'warning'; label = '🔀 Chờ chuyển giao'; }
                return <Tag color={color}>{label}</Tag>;
            }
        },
        {
            title: targetDepartment === 'CNTT' ? 'Phản hồi CNTT' : `Phản hồi ${targetDepartment}`,
            dataIndex: 'it_note',
            key: 'it_note',
            width: 300,
            render: (text: string, record: Ticket) => {
                const hasImages = Array.isArray(record.it_images) && record.it_images.length > 0;
                const pauseReason = record.dynamicFields?.['Lý do tạm dừng'] || record.dynamicFields?.['pauseReason'];
                return (
                    <div className="space-y-1.5 min-w-0 max-w-full">
                        {text ? (
                            <div className="text-slate-700 whitespace-pre-wrap leading-relaxed break-words [overflow-wrap:anywhere]">
                                {renderTextWithLinks(text)}
                            </div>
                        ) : (
                            (!pauseReason || record.status !== 'PAUSED') && <div className="text-slate-400 italic">-</div>
                        )}
                        {record.status === 'PAUSED' && pauseReason && (
                            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 leading-relaxed break-words [overflow-wrap:anywhere]">
                                ⏸️ <b>Lý do tạm dừng:</b> {renderTextWithLinks(pauseReason)}
                            </div>
                        )}
                        {(() => {
                            const vResp = record.vendorResponse || (record.dynamicFields as any)?.vendorResponse || (record.dynamicFields as any)?.['Phản hồi của đối tác'];
                            if (!vResp) return null;
                            return (
                                <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded px-2 py-1 leading-relaxed break-words [overflow-wrap:anywhere]">
                                    💬 <b>Đối tác ({record.vendorName || 'Đối tác ngoài'}):</b> {renderTextWithLinks(vResp)}
                                </div>
                            );
                        })()}
                        {hasImages && (
                            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100">
                                <AntImage.PreviewGroup>
                                    {record.it_images!.map((url: string, idx: number) => (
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
            title: 'Thời gian',
            key: 'time',
            width: 170,
            render: (_: any, record: Ticket) => {
                const created = dayjs(record.createdAt);
                if (record.status === 'RESOLVED' && record.updatedAt) {
                    const resolved = dayjs(record.updatedAt);
                    const diffMins = resolved.diff(created, 'minute');
                    const kpiText = diffMins > 60
                        ? `${Math.floor(diffMins / 60)}h ${diffMins % 60}m`
                        : `${diffMins} phút`;

                    return (
                        <div className="text-xs">
                            <div className="text-slate-500">Tạo: {created.format('DD/MM HH:mm')}</div>
                            <div className="text-green-600 font-medium mt-1">Xong: {resolved.format('DD/MM HH:mm')}</div>
                            <Tag color="green" className="mt-1">KPI: {kpiText}</Tag>
                        </div>
                    );
                }
                return <div className="text-slate-500">{created.format('DD/MM/YYYY HH:mm')}</div>;
            }
        },
        {
            title: 'Thao tác',
            key: 'action',
            width: 145,
            fixed: 'right' as const,
            align: 'center' as const,
            onCell: () => ({
                style: { paddingLeft: 6, paddingRight: 6 }
            }),
            onHeaderCell: () => ({
                style: { paddingLeft: 6, paddingRight: 6 }
            }),
            render: (_: any, record: Ticket) => {
                if (record.isXmlGroupRow && record.xmlGroupTickets) {
                    const items = record.xmlGroupTickets;
                    const count = items.length;
                    return (
                        <div className="flex flex-col items-center justify-center gap-1.5 py-1 w-full">
                            <Button
                                size="small"
                                type="primary"
                                className="bg-blue-600 hover:bg-blue-700 whitespace-nowrap font-medium text-xs px-2.5 w-full max-w-[125px]"
                                onClick={() => onOpenXmlGroup?.(record)}
                            >
                                Chi tiết ({count})
                            </Button>
                            <button
                                type="button"
                                onClick={() => (onOpenXmlPage ? onOpenXmlPage(items) : openXmlErrorDestination(items))}
                                className="text-[11px] font-medium text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer bg-transparent border-0 p-0"
                            >
                                <span>Mở trang XML</span>
                                <ExportOutlined className="text-[10px]" />
                            </button>
                        </div>
                    );
                }
                const isMyTask = Boolean(record.assigneeId) && record.assigneeId === user?.id;
                const isManager = Boolean(user?.isManager || user?.role === 'ADMIN');
                const isDeptStaff = Boolean(user?.role === 'ADMIN' || (targetDepartment && (user?.role === targetDepartment || user?.ma_khoa === targetDepartment)));
                // Chỉ nhân viên thuộc phòng ban kỹ thuật phụ trách (hoặc Admin) mới có quyền nhận việc
                const canReceive = isDeptStaff && (
                    !record.assigneeId ||
                    (isMyTask && record.status === 'PENDING')
                );
                const isTransferringToMe = record.status === 'TRANSFERRING' && record.transferToId === user?.id;
                // Quyền xử lý sự cố kỹ thuật (Dành cho nhân viên phòng kỹ thuật CNTT/Admin hoặc người được giao xử lý)
                const canProcess = Boolean(isDeptStaff || isMyTask);
                const canQuickResolve = record.status !== 'RESOLVED' && !canReceive && isMyTask;

                const dyn = record.dynamicFields as any;
                const isCreator = Boolean(
                    user?.role === 'ADMIN' ||
                    (dyn && (
                        (dyn.createdById && (dyn.createdById === user?.id || dyn.createdById === user?.staffId)) ||
                        (dyn.creatorStaffId && (dyn.creatorStaffId === user?.id || dyn.creatorStaffId === user?.staffId)) ||
                        (dyn.nguoi_bao_id && (dyn.nguoi_bao_id === user?.id || dyn.nguoi_bao_id === user?.staffId)) ||
                        (dyn['Người báo'] && user?.name && dyn['Người báo'].trim().toLowerCase() === user.name.trim().toLowerCase()) ||
                        (dyn.creatorUsername && dyn.creatorUsername === user?.username) ||
                        (dyn.ma_nv && user?.ma_nv && dyn.ma_nv === user.ma_nv)
                    )) ||
                    ((record as any).senderId && ((record as any).senderId === user?.id || (record as any).senderId === user?.staffId))
                );

                const canEdit = record.status === 'PENDING' && isCreator;
                const canDelete = record.status === 'PENDING' && (isCreator || hasPermission('MENU_ERROR_REQUESTS', 'DELETE'));

                return (
                    <div className="flex flex-col items-center justify-center gap-1.5 py-1 w-full">
                        {/* 1. Nhận việc (khi chờ nhận) */}
                        {canReceive && (
                            <Button
                                size="small"
                                type="primary"
                                className="bg-green-600 hover:bg-green-500 whitespace-nowrap font-medium text-xs px-2.5 w-full max-w-[105px]"
                                onClick={() => handleReceiveTicket(record.id)}
                            >
                                Nhận việc
                            </Button>
                        )}

                        {/* Nút Xử lý chính (Khi đã tiếp nhận hoặc đang xử lý/tạm dừng - Đúng vị trí chính phía trên) */}
                        {!canReceive && canProcess && (
                            <Button
                                size="small"
                                type="primary"
                                ghost
                                className="whitespace-nowrap font-medium text-xs px-2.5 w-full max-w-[105px] border-blue-400 text-blue-600 hover:bg-blue-50"
                                onClick={() => onProcessClick(record)}
                            >
                                {record.status === 'RESOLVED' ? 'Xem lại' : (isMyTask || isManager ? 'Xử lý' : 'Xem phiếu')}
                            </Button>
                        )}

                        {/* 2. Tiếp tục (khi đang Tạm dừng) */}
                        {record.status === 'PAUSED' && isMyTask && (
                            <Button
                                size="small"
                                type="primary"
                                className="bg-amber-600 hover:bg-amber-500 whitespace-nowrap font-medium text-xs px-2 flex items-center justify-center gap-1 w-full max-w-[105px]"
                                onClick={() => onResumeTicket ? onResumeTicket(record) : handleReceiveTicket(record.id)}
                            >
                                <PlayCircleOutlined /> Tiếp tục
                            </Button>
                        )}

                        {/* 3. Tạm dừng (khi đang Xử lý - 1 row riêng) */}
                        {record.status === 'IN_PROGRESS' && isMyTask && onPauseTicket && (
                            <Button
                                size="small"
                                type="default"
                                className="text-amber-700 border-amber-300 hover:bg-amber-50 whitespace-nowrap font-medium text-xs px-2 flex items-center justify-center gap-1 w-full max-w-[105px]"
                                onClick={() => {
                                    let reasonText = '';
                                    Modal.confirm({
                                        title: <span className="text-amber-700 font-bold">⏸️ TẠM DỪNG XỬ LÝ PHIẾU NÀY</span>,
                                        content: (
                                            <div className="py-2 space-y-2 text-xs">
                                                <p>Nhập lý do tạm dừng (đang vướng, chờ khoa phản hồi, chờ dữ liệu...):</p>
                                                <Input.TextArea
                                                    rows={3}
                                                    placeholder="VD: Đã làm được 50%, đang chờ Khoa Dược gửi lại mẫu..."
                                                    onChange={(e) => { reasonText = e.target.value; }}
                                                />
                                            </div>
                                        ),
                                        okText: 'Tạm dừng',
                                        cancelText: 'Hủy bỏ',
                                        onOk: () => {
                                            onPauseTicket(record, reasonText);
                                        }
                                    });
                                }}
                            >
                                <PauseCircleOutlined /> Tạm dừng
                            </Button>
                        )}

                        {/* 4. Đi khoa / Về VP (khi đang Xử lý - 1 row riêng, không hiển thị cho việc tập trung tại phòng) */}
                        {record.status === 'IN_PROGRESS' && isMyTask && !getFocusTaskDisplayMeta(record, departments)?.isAtOffice && (
                            <Tooltip title={record.isFocusTask ? "Đã xong việc tại khoa phòng, bấm để báo về văn phòng & tiếp tục nhận phân việc tự động" : "Bấm khi rời phòng xuống khoa phòng để tạm ngưng nhận chia việc tự động"}>
                                <Button
                                    size="small"
                                    loading={togglingOnSiteId === record.id}
                                    type={record.isFocusTask ? "primary" : "default"}
                                    className={record.isFocusTask
                                        ? "!bg-purple-600 hover:!bg-purple-500 whitespace-nowrap font-medium text-xs px-2 flex items-center justify-center gap-1 shadow-2xs w-full max-w-[105px]"
                                        : "text-purple-700 border-purple-300 hover:bg-purple-50 whitespace-nowrap font-medium text-xs px-2 flex items-center justify-center gap-1 w-full max-w-[105px]"
                                    }
                                    onClick={() => handleToggleOnSite(record)}
                                >
                                    {record.isFocusTask ? '🏢 Về VP' : '🚶 Đi khoa'}
                                </Button>
                            </Tooltip>
                        )}

                        {/* Chuyển giao: Đồng ý / Từ chối */}
                        {isTransferringToMe && (
                            <div className="flex items-center justify-center gap-1 w-full max-w-[105px]">
                                <Button
                                    size="small"
                                    type="primary"
                                    className="bg-green-600 hover:bg-green-500 whitespace-nowrap text-xs px-1.5 flex-1"
                                    onClick={() => handleTransferResponse(record.id, 'ACCEPT_TRANSFER')}
                                >
                                    Đồng ý
                                </Button>
                                <Button
                                    size="small"
                                    danger
                                    className="whitespace-nowrap text-xs px-1.5 flex-1"
                                    onClick={() => handleTransferResponse(record.id, 'REJECT_TRANSFER')}
                                >
                                    Từ chối
                                </Button>
                            </div>
                        )}

                        {/* Hàng dưới: Thảo luận, XML, Sửa, Xóa */}
                        <div className="flex items-center justify-center gap-1.5 flex-nowrap">
                            {(() => {
                                // Gom các thao tác phụ vào menu 3 chấm khi đã có quyền Xử lý (như tài khoản Admin/CNTT)
                                const moreMenuItems: any[] = [];
                                if (canEdit && onEditClick) {
                                    moreMenuItems.push({
                                        key: 'edit',
                                        icon: <EditOutlined className="text-blue-600" />,
                                        label: <span className="font-medium text-slate-700">Sửa yêu cầu</span>,
                                        onClick: () => onEditClick(record)
                                    });
                                }
                                if (canDelete) {
                                    moreMenuItems.push({
                                        key: 'delete',
                                        danger: true,
                                        icon: <DeleteOutlined />,
                                        label: <span className="font-medium">Xóa yêu cầu</span>,
                                        onClick: () => {
                                            Modal.confirm({
                                                title: 'Xóa yêu cầu?',
                                                content: 'Bạn có chắc chắn muốn xóa yêu cầu này không?',
                                                okText: 'Xóa',
                                                okType: 'danger',
                                                cancelText: 'Hủy',
                                                onOk: () => onDeleteTicket(record.id)
                                            });
                                        }
                                    });
                                }
                                if (record.ma_ba && record.hasXml) {
                                    moreMenuItems.push({
                                        key: 'xml',
                                        icon: <FileTextOutlined className="text-purple-600" />,
                                        label: <span>Xem hồ sơ XML</span>,
                                        onClick: () => window.open(`/xml1-viewer?search=${record.ma_ba}`, '_blank')
                                    });
                                }
                                moreMenuItems.push({
                                    key: 'share',
                                    icon: <LinkOutlined className="text-slate-500" />,
                                    label: <span>Sao chép Link</span>,
                                    onClick: () => copyTicketShareLink(record.id)
                                });

                                return (
                                    <>
                                        {/* Nếu KHÔNG có nút Xử lý (ví dụ Khoa phòng) mà có XML riêng */}
                                        {!canProcess && record.ma_ba && record.hasXml && (
                                            <Button
                                                size="small"
                                                type="default"
                                                icon={<FileTextOutlined />}
                                                title="Xem hồ sơ XML gốc"
                                                onClick={() => window.open(`/xml1-viewer?search=${record.ma_ba}`, '_blank')}
                                            />
                                        )}

                                        {/* Nút Xử lý phụ (chỉ hiển thị ở hàng dưới khi đang ở trạng thái Chờ nhận việc) */}
                                        {canReceive && canProcess && (
                                            <Button size="small" type="primary" ghost className="whitespace-nowrap font-medium" onClick={() => onProcessClick(record)}>
                                                Xử lý
                                            </Button>
                                        )}

                                        {/* Nút Chat thảo luận */}
                                        {onChatClick && (
                                            <Badge count={record.unreadMessageCount || 0} size="small" offset={[-4, 4]}>
                                                <Button
                                                    size="small"
                                                    type="dashed"
                                                    icon={<MessageOutlined />}
                                                    title={record.unreadMessageCount ? `${record.unreadMessageCount} tin chưa đọc` : 'Thảo luận'}
                                                    onClick={() => onChatClick(record)}
                                                />
                                            </Badge>
                                        )}

                                        {/* KHI CÓ NÚT XỬ LÝ (ADMIN / CNTT): Gom Sửa, Xóa vào menu 3 chấm để cột Thao tác luôn gọn gàng */}
                                        {canProcess ? (
                                            moreMenuItems.length > 0 && (
                                                <Dropdown menu={{ items: moreMenuItems }} trigger={['click']} placement="bottomRight">
                                                    <Button
                                                        size="small"
                                                        type="text"
                                                        icon={<EllipsisOutlined className="text-slate-600 text-base" />}
                                                        className="hover:bg-slate-100 rounded-md"
                                                        title="Thao tác khác"
                                                    />
                                                </Dropdown>
                                            )
                                        ) : (
                                            /* KHI LÀ KHOA PHÒNG (KHÔNG CÓ NÚT XỬ LÝ): Hiển thị trực tiếp nút Sửa & Xóa 1 chạm */
                                            <>
                                                {canEdit && onEditClick && (
                                                    <Tooltip title="Chỉnh sửa nội dung yêu cầu">
                                                        <Button
                                                            size="small"
                                                            type="default"
                                                            icon={<EditOutlined className="text-blue-600" />}
                                                            className="hover:border-blue-500 hover:bg-blue-50 text-blue-600 rounded-md font-medium"
                                                            onClick={() => onEditClick(record)}
                                                        >
                                                            <span className="hidden xl:inline text-xs ml-0.5">Sửa</span>
                                                        </Button>
                                                    </Tooltip>
                                                )}

                                                {canDelete && (
                                                    <Popconfirm
                                                        title="Xóa yêu cầu?"
                                                        description="Bạn có chắc chắn muốn xóa yêu cầu này không?"
                                                        onConfirm={() => onDeleteTicket(record.id)}
                                                        disabled={record.status !== 'PENDING'}
                                                        okText="Xóa"
                                                        cancelText="Hủy"
                                                    >
                                                        <Button
                                                            size="small"
                                                            danger
                                                            icon={<DeleteOutlined />}
                                                            disabled={record.status !== 'PENDING'}
                                                            title={record.status !== 'PENDING' ? 'Chỉ có thể xóa yêu cầu đang Chờ xử lý' : 'Xóa yêu cầu'}
                                                        />
                                                    </Popconfirm>
                                                )}
                                            </>
                                        )}
                                    </>
                                );
                            })()}
                        </div>

                        {/* Nút Hoàn thành 1-Click (Nhiệm vụ của ai người đó mới được hoàn thành) */}
                        {canQuickResolve && (
                            <button
                                type="button"
                                disabled={resolvingId === record.id}
                                onClick={() => handleQuickResolve(record.id)}
                                className="inline-flex items-center justify-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full text-emerald-700 bg-emerald-50 hover:bg-emerald-600 hover:text-white border border-emerald-300 hover:border-emerald-600 shadow-2xs hover:shadow transition-all duration-200 cursor-pointer active:scale-95 disabled:opacity-50 mt-0.5 w-full max-w-[105px] whitespace-nowrap"
                                title="Xác nhận hoàn thành nhiệm vụ này"
                            >
                                {resolvingId === record.id ? (
                                    <LoadingOutlined className="text-xs animate-spin shrink-0" />
                                ) : (
                                    <CheckCircleOutlined className="text-xs text-emerald-600 group-hover:text-white shrink-0" />
                                )}
                                <span className="whitespace-nowrap">Hoàn thành</span>
                            </button>
                        )}
                    </div>
                );
            }
        }
    ];

    return (
        <div className="w-full">
            {/* 1. DẠNG THẺ (CARD VIEW): Hiển thị khi viewMode === 'CARD' hoặc tự động trên mobile / tablet nhỏ (< md) */}
            <div className={viewMode === 'CARD' ? 'block p-2 sm:p-3' : viewMode === 'TABLE' ? 'hidden' : 'block md:hidden p-2 sm:p-3'}>
                <TicketCardList
                    tickets={tickets}
                    loading={loading}
                    departments={departments}
                    user={user}
                    hasPermission={hasPermission}
                    assignmentMode={assignmentMode}
                    onFetchTickets={onFetchTickets}
                    onDeleteTicket={onDeleteTicket}
                    onReceiveTicket={onReceiveTicket}
                    onPauseTicket={onPauseTicket}
                    onResumeTicket={onResumeTicket}
                    onProcessClick={onProcessClick}
                    onEditClick={onEditClick}
                    onChatClick={onChatClick}
                    onOpenXmlGroup={onOpenXmlGroup}
                    onOpenXmlPage={onOpenXmlPage}
                    targetDepartment={targetDepartment}
                    currentPage={currentPage}
                    pageSize={pageSize}
                    onPageChange={(page, size) => {
                        setCurrentPage(page);
                        setPageSize(size);
                    }}
                />
            </div>

            {/* 2. DẠNG BẢNG (DESKTOP TABLE): Hiển thị khi viewMode === 'TABLE' hoặc tự động trên màn hình lớn (>= md) */}
            <div className={viewMode === 'TABLE' ? 'block' : viewMode === 'CARD' ? 'hidden' : 'hidden md:block'}>
                <Table
                    bordered
                    dataSource={tickets}
                    columns={columns}
                    rowKey="id"
                    loading={loading}
                    pagination={getDefaultPagination({
                        current: currentPage,
                        pageSize: pageSize,
                        unit: 'yêu cầu',
                        onChange: (page, size) => {
                            setCurrentPage(page);
                            setPageSize(size);
                        }
                    })}
                    scroll={{ x: 1390 }}
                    sticky
                    rowClassName={(record) => record.status === 'RESOLVED' ? 'bg-green-50/50' : ''}
                />
            </div>
        </div>
    );
};
