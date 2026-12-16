'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Button, Modal, Popconfirm, Space, Spin, Table, Tag, Tooltip, message } from 'antd';
import {
    CheckCircleOutlined,
    CopyOutlined,
    ExportOutlined,
    FileTextOutlined,
    PlayCircleOutlined,
    ToolOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { Ticket } from '../types';
import { getBasePath } from '@/utils/config';
import { isUnfinishedTicket, openXmlErrorDestination } from '../utils/xmlTicketUtils';

interface XmlErrorDetailRecord {
    id: string;
    itRequestId: string | null;
    ma_lk: string | null;
    ma_bn: string | null;
    ho_ten: string | null;
    ma_the: string | null;
    ma_khoa: string | null;
    ten_khoa: string | null;
    ngay_vao: string | null;
    ngay_ra: string | null;
    ngay_yl: string | null;
    ngay_th_yl: string | null;
    ngay_kq: string | null;
    ma_dv: string | null;
    ten_dv: string | null;
    ten_bac_si: string | null;
    ten_nguoi_th: string | null;
    ma_may: string | null;
    chi_tiet_loi: string | null;
    khoang_thoi_gian_trung: string | null;
    sourceType: string | null;
}

interface MergedXmlRow {
    ticket: Ticket;
    maLk: string;
    maBn: string;
    hoTen: string;
    maThe: string;
    khoa: string;
    ngayVao: string;
    ngayRa: string;
    ngayYl: string;
    ngayThYl: string;
    ngayKq: string;
    maDv: string;
    tenDv: string;
    bacSi: string;
    nguoiTh: string;
    maMay: string;
    chiTietLoi: string;
    khoangTrung: string;
    ghiChu: string;
}

interface XmlBatchDetailModalProps {
    open: boolean;
    onCancel: () => void;
    assigneeName: string;
    tickets: Ticket[];
    user: {
        id?: string;
        role?: string;
        isManager?: boolean;
        isLeader?: boolean;
        isDeptLeader?: boolean;
        isITLeader?: boolean;
    } | null;
    onRefresh: () => void;
    onProcessClick: (ticket: Ticket) => void;
    onOpenXmlPage?: (tickets: Ticket[]) => void;
}

function formatDateTimeValue(val: unknown): string {
    if (!val) return '';
    const d = dayjs(String(val));
    if (!d.isValid()) return String(val);
    return d.format('DD/MM/YYYY HH:mm');
}

async function copyToClipboard(text: string, label: string) {
    if (!text) return;
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
        } else {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            document.execCommand('copy');
            document.body.removeChild(textarea);
        }
        message.success(`Đã copy ${label}: ${text.length > 60 ? `${text.slice(0, 60)}...` : text}`, 2);
    } catch {
        message.error('Không thể copy tự động, vui lòng bôi đen copy thủ công');
    }
}

export const XmlBatchDetailModal: React.FC<XmlBatchDetailModalProps> = ({
    open,
    onCancel,
    assigneeName,
    tickets,
    user,
    onRefresh,
    onProcessClick,
    onOpenXmlPage,
}) => {
    const [busyId, setBusyId] = useState<string | null>(null);
    const [batchLoading, setBatchLoading] = useState(false);
    const [loadingDetails, setLoadingDetails] = useState(false);
    const [detailsByTicketId, setDetailsByTicketId] = useState<Record<string, XmlErrorDetailRecord>>({});

    const ticketIdsKey = useMemo(
        () => tickets.map((t) => t.id).sort().join(','),
        [tickets]
    );

    useEffect(() => {
        if (!open || !ticketIdsKey) {
            setDetailsByTicketId({});
            return;
        }
        let cancelled = false;
        const loadXmlDetails = async () => {
            setLoadingDetails(true);
            try {
                const res = await fetch(
                    `${getBasePath()}/api/error-management/it-requests/bulk?ticketIds=${encodeURIComponent(ticketIdsKey)}`
                );
                if (res.ok && !cancelled) {
                    const data = await res.json();
                    setDetailsByTicketId(data.detailsByTicketId || {});
                }
            } catch (err) {
                console.error('Lỗi tải chi tiết XmlErrorRecord:', err);
            } finally {
                if (!cancelled) setLoadingDetails(false);
            }
        };
        loadXmlDetails();
        return () => {
            cancelled = true;
        };
    }, [open, ticketIdsKey]);

    const isManager = Boolean(
        user?.role === 'ADMIN' ||
            user?.isManager ||
            user?.isLeader ||
            user?.isDeptLeader ||
            user?.isITLeader
    );
    const isAdminOrIT = user?.role === 'ADMIN' || user?.role === 'CNTT';

    const mergedRows: MergedXmlRow[] = useMemo(() => {
        return tickets.map((ticket) => {
            const dbRec = detailsByTicketId[ticket.id];
            const df = (ticket.dynamicFields || {}) as Record<string, unknown>;
            return {
                ticket,
                maLk: String(dbRec?.ma_lk || df['Mã LK'] || ticket.ma_ba || '').trim(),
                maBn: String(dbRec?.ma_bn || df['Mã BN'] || '').trim(),
                hoTen: String(
                    dbRec?.ho_ten ||
                        ticket.ten_loi
                            ?.replace('[Hỗ trợ Lỗi Hồ sơ] Bệnh nhân: ', '')
                            .replace('[Hỗ trợ Lỗi Hồ sơ] ', '')
                            .replace('[Khoa tự xử lý - Duyệt lại BA] Bệnh nhân: ', '')
                            .replace('[Khoa tự xử lý - Duyệt lại BA] ', '') ||
                        ''
                ).trim(),
                maThe: String(dbRec?.ma_the || df['Mã thẻ'] || '').trim(),
                khoa: String(dbRec?.ten_khoa || dbRec?.ma_khoa || df['Tên khoa'] || ticket.ma_khoa || '').trim(),
                ngayVao: formatDateTimeValue(dbRec?.ngay_vao || df['Ngày vào']),
                ngayRa: formatDateTimeValue(dbRec?.ngay_ra || df['Ngày ra']),
                ngayYl: formatDateTimeValue(dbRec?.ngay_yl || df['NGAY_YL']),
                ngayThYl: formatDateTimeValue(dbRec?.ngay_th_yl || df['NGAY_TH_YL']),
                ngayKq: formatDateTimeValue(dbRec?.ngay_kq || df['NGAY_KQ']),
                maDv: String(dbRec?.ma_dv || df['Mã DV'] || '').trim(),
                tenDv: String(dbRec?.ten_dv || df['Dịch vụ'] || '').trim(),
                bacSi: String(dbRec?.ten_bac_si || df['Bác sĩ'] || '').trim(),
                nguoiTh: String(dbRec?.ten_nguoi_th || df['Người TH'] || '').trim(),
                maMay: String(dbRec?.ma_may || df['Mã máy'] || '').trim(),
                chiTietLoi: String(dbRec?.chi_tiet_loi || df['Chi tiết vi phạm'] || '').trim(),
                khoangTrung: String(dbRec?.khoang_thoi_gian_trung || df['Khoảng trùng'] || '').trim(),
                ghiChu: String(df['Ghi chú'] || '').trim(),
            };
        });
    }, [tickets, detailsByTicketId]);

    const unfinishedTickets = useMemo(
        () => tickets.filter((t) => isUnfinishedTicket(t)),
        [tickets]
    );

    const counts = useMemo(() => {
        return {
            pending: tickets.filter((t) => t.status === 'PENDING').length,
            inProgress: tickets.filter((t) => t.status === 'IN_PROGRESS').length,
            paused: tickets.filter((t) => t.status === 'PAUSED').length,
        };
    }, [tickets]);

    const pendingActionable = useMemo(() => {
        if (!user?.id) return [];
        return tickets.filter(
            (t) =>
                t.status === 'PENDING' &&
                (t.assigneeId === user.id || !t.assigneeId || isManager) &&
                isAdminOrIT
        );
    }, [tickets, user?.id, isManager, isAdminOrIT]);

    const resolvableTickets = useMemo(() => {
        if (!user?.id) return [];
        return unfinishedTickets.filter(
            (t) => (t.assigneeId === user.id || isManager) && isAdminOrIT
        );
    }, [unfinishedTickets, user?.id, isManager, isAdminOrIT]);

    const updateSingleTicketStatus = async (
        ticketId: string,
        status: 'IN_PROGRESS' | 'RESOLVED',
        extraAssigneeId?: string
    ) => {
        setBusyId(ticketId);
        try {
            const payload: Record<string, string> = { id: ticketId, status };
            if (extraAssigneeId) payload.assigneeId = extraAssigneeId;
            const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || 'Không cập nhật được trạng thái');
            }
            message.success(
                status === 'RESOLVED' ? 'Đã hoàn thành xử lý hồ sơ XML!' : 'Đã nhận việc xử lý!'
            );
            onRefresh();
        } catch (err: unknown) {
            message.error(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái');
        } finally {
            setBusyId(null);
        }
    };

    const handleBatchAction = async (
        targetTickets: Ticket[],
        status: 'IN_PROGRESS' | 'RESOLVED'
    ) => {
        if (targetTickets.length === 0) return;
        setBatchLoading(true);
        let okCount = 0;
        try {
            for (const t of targetTickets) {
                const payload: Record<string, string> = { id: t.id, status };
                if (status === 'IN_PROGRESS' && !t.assigneeId && user?.id) {
                    payload.assigneeId = user.id;
                }
                const res = await fetch(`${getBasePath()}/api/error-management/it-requests`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
                if (res.ok) okCount += 1;
            }
            message.success(
                status === 'RESOLVED'
                    ? `Đã hoàn thành ${okCount}/${targetTickets.length} hồ sơ XML!`
                    : `Đã nhận xử lý ${okCount}/${targetTickets.length} hồ sơ XML!`
            );
            onRefresh();
        } catch {
            message.error('Có lỗi xảy ra khi cập nhật hàng loạt');
        } finally {
            setBatchLoading(false);
        }
    };

    const buildRowCopyText = (row: MergedXmlRow) => {
        const parts = [
            row.maLk ? `Mã LK: ${row.maLk}` : '',
            row.maBn ? `Mã BN: ${row.maBn}` : '',
            row.hoTen ? `Bệnh nhân: ${row.hoTen}` : '',
            row.maThe ? `Mã thẻ: ${row.maThe}` : '',
            row.khoa ? `Khoa: ${row.khoa}` : '',
            row.maDv || row.tenDv ? `DV: ${[row.maDv, row.tenDv].filter(Boolean).join(' - ')}` : '',
            row.ngayVao ? `Ngày vào: ${row.ngayVao}` : '',
            row.ngayRa ? `Ngày ra: ${row.ngayRa}` : '',
            row.ngayYl ? `NGAY_YL: ${row.ngayYl}` : '',
            row.ngayThYl ? `NGAY_TH_YL: ${row.ngayThYl}` : '',
            row.ngayKq ? `NGAY_KQ: ${row.ngayKq}` : '',
            row.chiTietLoi ? `Chi tiết lỗi: ${row.chiTietLoi}` : '',
            row.khoangTrung ? `Khoảng trùng: ${row.khoangTrung}` : '',
        ].filter(Boolean);
        return parts.join(' | ');
    };

    const handleCopyAllTsv = () => {
        const header = [
            'Mã LK',
            'Mã BN',
            'Họ tên',
            'Mã thẻ',
            'Khoa',
            'Mã DV',
            'Tên DV',
            'Ngày vào',
            'Ngày ra',
            'NGAY_YL',
            'NGAY_TH_YL',
            'NGAY_KQ',
            'Chi tiết lỗi',
        ].join('\t');
        const lines = mergedRows.map((r) =>
            [
                r.maLk,
                r.maBn,
                r.hoTen,
                r.maThe,
                r.khoa,
                r.maDv,
                r.tenDv,
                r.ngayVao,
                r.ngayRa,
                r.ngayYl,
                r.ngayThYl,
                r.ngayKq,
                r.chiTietLoi.replace(/\s+/g, ' '),
            ].join('\t')
        );
        copyToClipboard(`${header}\n${lines.join('\n')}`, `${mergedRows.length} dòng XML (TSV)`);
    };

    const copyablePill = (label: string, value: string, colorClass = 'bg-blue-50 text-blue-700 border-blue-200') => (
        <Tooltip title={`Bấm để copy ${label}`}>
            <button
                type="button"
                onClick={() => copyToClipboard(value, label)}
                className={`inline-flex items-center gap-1 text-[11px] font-mono font-semibold border rounded px-1.5 py-0.5 cursor-pointer hover:opacity-80 active:scale-95 transition ${colorClass}`}
            >
                <span>
                    {label}: {value}
                </span>
                <CopyOutlined className="text-[10px] opacity-75" />
            </button>
        </Tooltip>
    );

    const columns = [
        {
            title: 'STT',
            key: 'stt',
            width: 48,
            align: 'center' as const,
            render: (_: unknown, __: unknown, idx: number) => idx + 1,
        },
        {
            title: 'Hồ sơ BN (Bấm vào mã để Copy đưa vào HIS)',
            key: 'patient',
            width: 245,
            render: (_: unknown, row: MergedXmlRow) => {
                return (
                    <div className="space-y-1 text-xs">
                        <div className="flex flex-wrap items-center gap-1">
                            <span className="font-bold text-slate-800">{row.hoTen || '-'}</span>
                            {row.khoa && (
                                <Tag color="cyan" className="m-0 text-[11px]">
                                    {row.khoa}
                                </Tag>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                            {row.maLk && copyablePill('Mã LK', row.maLk)}
                            {row.maBn && copyablePill('Mã BN', row.maBn, 'bg-slate-50 text-slate-700 border-slate-200')}
                            {row.maThe && copyablePill('Thẻ', row.maThe, 'bg-teal-50 text-teal-700 border-teal-200')}
                        </div>
                        <div>
                            <button
                                type="button"
                                onClick={() =>
                                    onOpenXmlPage
                                        ? onOpenXmlPage([row.ticket])
                                        : openXmlErrorDestination([row.ticket])
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800 hover:underline cursor-pointer bg-transparent border-0 p-0"
                            >
                                <span>Mở lỗi XML</span>
                                <ExportOutlined className="text-[10px]" />
                            </button>
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Chi tiết lỗi',
            key: 'chiTietLoi',
            width: 255,
            render: (_: unknown, row: MergedXmlRow) => (
                <div className="space-y-1.5 text-xs">
                    <div className="text-red-700 font-medium whitespace-pre-wrap break-words select-text">
                        {row.chiTietLoi || '-'}
                    </div>
                    {row.khoangTrung && (
                        <div className="text-[11px] text-orange-700 bg-orange-50 border border-orange-200 rounded px-1.5 py-0.5">
                            Khoảng trùng: {row.khoangTrung}
                        </div>
                    )}
                    {row.ghiChu && <div className="text-slate-500 italic">Ghi chú: {row.ghiChu}</div>}
                    {row.chiTietLoi && (
                        <Button
                            size="small"
                            type="text"
                            icon={<CopyOutlined />}
                            onClick={() => copyToClipboard(row.chiTietLoi, 'Chi tiết lỗi')}
                            className="h-5 px-1.5 text-[11px] text-slate-600 bg-slate-100 hover:bg-slate-200 rounded"
                        >
                            Copy lỗi
                        </Button>
                    )}
                </div>
            ),
        },
        {
            title: 'Thời gian XML (Bấm để Copy)',
            key: 'times',
            width: 220,
            render: (_: unknown, row: MergedXmlRow) => {
                const hasAnyTime = row.ngayYl || row.ngayThYl || row.ngayKq || row.ngayVao || row.ngayRa;
                if (!hasAnyTime) {
                    return <span className="text-xs text-slate-400 italic">Chưa có mốc giờ chi tiết</span>;
                }
                const timeLine = (label: string, val: string, highlight = false) =>
                    val ? (
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                            <span className="text-slate-500 font-medium">{label}:</span>
                            <button
                                type="button"
                                onClick={() => copyToClipboard(val, label)}
                                title={`Bấm copy ${label}`}
                                className={`font-mono px-1 rounded hover:bg-blue-100 cursor-pointer inline-flex items-center gap-1 ${
                                    highlight ? 'font-bold text-blue-700 bg-blue-50' : 'text-slate-700'
                                }`}
                            >
                                <span>{val}</span>
                                <CopyOutlined className="text-[9px] opacity-60" />
                            </button>
                        </div>
                    ) : null;

                return (
                    <div className="space-y-0.5">
                        {timeLine('NGAY_YL', row.ngayYl, true)}
                        {timeLine('NGAY_TH_YL', row.ngayThYl, true)}
                        {timeLine('NGAY_KQ', row.ngayKq, true)}
                        {timeLine('Ngày vào', row.ngayVao)}
                        {timeLine('Ngày ra', row.ngayRa)}
                    </div>
                );
            },
        },
        {
            title: 'MA_DICH_VU / TEN_DICH_VU',
            key: 'service',
            width: 245,
            render: (_: unknown, row: MergedXmlRow) => (
                <div className="space-y-1 text-xs">
                    {row.maDv && copyablePill('Mã DV', row.maDv, 'bg-indigo-50 text-indigo-700 border-indigo-200')}
                    {row.tenDv && (
                        <div className="text-slate-800 font-medium break-words flex items-start gap-1">
                            <span className="flex-1 select-text">{row.tenDv}</span>
                            <button
                                type="button"
                                onClick={() => copyToClipboard(row.tenDv, 'Tên dịch vụ')}
                                title="Copy Tên dịch vụ"
                                className="text-slate-400 hover:text-blue-600 cursor-pointer shrink-0 pt-0.5"
                            >
                                <CopyOutlined className="text-[11px]" />
                            </button>
                        </div>
                    )}
                    {(row.bacSi || row.nguoiTh || row.maMay) && (
                        <div className="text-[11px] text-slate-600 space-y-0.5">
                            {row.bacSi && <div>BS: {row.bacSi}</div>}
                            {row.nguoiTh && <div>Người TH: {row.nguoiTh}</div>}
                            {row.maMay && <div>Mã máy: {row.maMay}</div>}
                        </div>
                    )}
                    {!row.maDv && !row.tenDv && !row.bacSi && <span className="text-slate-400">-</span>}
                </div>
            ),
        },
        {
            title: 'Trạng thái',
            key: 'status',
            width: 110,
            render: (_: unknown, row: MergedXmlRow) => {
                const { status } = row.ticket;
                if (status === 'IN_PROGRESS') return <Tag color="blue">🔄 Đang xử lý</Tag>;
                if (status === 'PAUSED') return <Tag color="purple">⏸️ Tạm dừng</Tag>;
                if (status === 'WAITING_VENDOR') return <Tag color="orange">🏢 Chờ đối tác</Tag>;
                if (status === 'RESOLVED') return <Tag color="success">✅ Hoàn thành</Tag>;
                return <Tag color="warning">⏳ Chờ xử lý</Tag>;
            },
        },
        {
            title: 'Thao tác',
            key: 'action',
            width: 165,
            fixed: 'right' as const,
            render: (_: unknown, row: MergedXmlRow) => {
                const record = row.ticket;
                const isMine = Boolean(user?.id && record.assigneeId === user.id);
                const canOperate = isAdminOrIT && (isMine || isManager || !record.assigneeId);
                const canResolve =
                    isAdminOrIT && isUnfinishedTicket(record) && (isMine || isManager);

                return (
                    <Space size={4} wrap>
                        <Button
                            size="small"
                            icon={<CopyOutlined />}
                            onClick={() => copyToClipboard(buildRowCopyText(row), `hồ sơ ${row.maLk || 'XML'}`)}
                            className="text-xs"
                            title="Copy đầy đủ thông tin dòng này để dán vào HIS"
                        >
                            Copy đủ
                        </Button>
                        {canOperate && record.status === 'PENDING' && (
                            <Button
                                size="small"
                                type="primary"
                                icon={<PlayCircleOutlined />}
                                loading={busyId === record.id}
                                onClick={() =>
                                    updateSingleTicketStatus(
                                        record.id,
                                        'IN_PROGRESS',
                                        !record.assigneeId ? user?.id : undefined
                                    )
                                }
                                className="bg-emerald-600 hover:bg-emerald-700 text-xs"
                            >
                                Nhận
                            </Button>
                        )}
                        {isAdminOrIT && (
                            <Button
                                size="small"
                                icon={<ToolOutlined />}
                                onClick={() => onProcessClick(record)}
                                className="text-xs"
                            >
                                Xử lý
                            </Button>
                        )}
                        {canResolve && (
                            <Button
                                size="small"
                                type="primary"
                                ghost
                                icon={<CheckCircleOutlined />}
                                loading={busyId === record.id}
                                onClick={() => updateSingleTicketStatus(record.id, 'RESOLVED')}
                                className="text-emerald-700 border-emerald-400 hover:bg-emerald-50 text-xs"
                            >
                                Xong
                            </Button>
                        )}
                    </Space>
                );
            },
        },
    ];

    return (
        <Modal
            title={
                <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                    <div className="flex items-center gap-2">
                        <FileTextOutlined className="text-blue-600" />
                        <span>
                            Xử lý hồ sơ XML — {assigneeName || 'Chưa phân công'} ({tickets.length} hồ sơ)
                        </span>
                    </div>
                    <Space size={8} wrap>
                        <Button
                            size="small"
                            icon={<CopyOutlined />}
                            onClick={handleCopyAllTsv}
                            disabled={mergedRows.length === 0}
                        >
                            Copy toàn bộ bảng (HIS / Excel)
                        </Button>
                        <button
                            type="button"
                            onClick={() =>
                                onOpenXmlPage
                                    ? onOpenXmlPage(tickets)
                                    : openXmlErrorDestination(tickets)
                            }
                            className="text-xs font-medium text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer bg-transparent border-0 p-0"
                        >
                            <span>Mở trang Danh sách lỗi XML</span>
                            <ExportOutlined />
                        </button>
                    </Space>
                </div>
            }
            open={open}
            onCancel={onCancel}
            width={1260}
            footer={
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs">
                        {counts.pending > 0 && (
                            <Tag color="warning" className="m-0">
                                {counts.pending} Chờ xử lý
                            </Tag>
                        )}
                        {counts.inProgress > 0 && (
                            <Tag color="blue" className="m-0">
                                {counts.inProgress} Đang xử lý
                            </Tag>
                        )}
                        {counts.paused > 0 && (
                            <Tag color="purple" className="m-0">
                                {counts.paused} Tạm dừng
                            </Tag>
                        )}
                    </div>
                    <Space wrap>
                        {pendingActionable.length > 1 && (
                            <Button
                                type="default"
                                icon={<PlayCircleOutlined />}
                                loading={batchLoading}
                                onClick={() =>
                                    handleBatchAction(pendingActionable, 'IN_PROGRESS')
                                }
                                className="border-emerald-400 text-emerald-700 hover:bg-emerald-50"
                            >
                                Nhận tất cả ({pendingActionable.length})
                            </Button>
                        )}
                        {resolvableTickets.length > 1 && (
                            <Popconfirm
                                title={`Hoàn thành tất cả ${resolvableTickets.length} hồ sơ XML?`}
                                description="Các hồ sơ này sẽ chuyển sang trạng thái Hoàn thành và hiển thị về bình thường."
                                okText="Xác nhận xong hết"
                                cancelText="Hủy"
                                onConfirm={() => handleBatchAction(resolvableTickets, 'RESOLVED')}
                            >
                                <Button
                                    type="primary"
                                    icon={<CheckCircleOutlined />}
                                    loading={batchLoading}
                                    className="bg-emerald-600 hover:bg-emerald-700"
                                >
                                    Hoàn thành tất cả ({resolvableTickets.length})
                                </Button>
                            </Popconfirm>
                        )}
                        <Button onClick={onCancel}>Đóng</Button>
                    </Space>
                </div>
            }
        >
            <Spin spinning={loadingDetails} tip="Đang tải đầy đủ thông tin từ hồ sơ XML...">
                <Table
                    size="small"
                    rowKey={(r) => r.ticket.id}
                    dataSource={mergedRows}
                    columns={columns}
                    pagination={{ pageSize: 8, showSizeChanger: false, size: 'small' }}
                    scroll={{ x: 1120 }}
                    rowClassName={(r) => (r.ticket.status === 'RESOLVED' ? 'bg-green-50/50' : '')}
                />
            </Spin>
        </Modal>
    );
};
