'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
    Badge,
    Button,
    Card,
    Col,
    Drawer,
    Input,
    InputNumber,
    Modal,
    Row,
    Select,
    Space,
    Statistic,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    EyeOutlined,
    FileSearchOutlined,
    LockOutlined,
    PrinterOutlined,
    ReloadOutlined,
    RollbackOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import { REQUEST_STATUS_META } from '@/lib/annual-procurement/domain-config';
import type {
    CampaignDTO,
    DepartmentProgressDTO,
    ProcurementRequestDTO,
    ProcurementRequestStatus,
} from '@/lib/annual-procurement/types';
import PrintableFormModal from './PrintableFormModal';

const { Text } = Typography;

interface ProgressAndReviewTabProps {
    campaign: CampaignDTO | null;
    leadDeptName: string;
    refreshSignal: number;
    onReviewed: () => void;
}

export default function ProgressAndReviewTab({
    campaign,
    leadDeptName,
    refreshSignal,
    onReviewed,
}: ProgressAndReviewTabProps) {
    const [loading, setLoading] = useState(false);
    const [progress, setProgress] = useState<DepartmentProgressDTO[]>([]);
    const [requests, setRequests] = useState<ProcurementRequestDTO[]>([]);
    const [statusFilter, setStatusFilter] = useState<string>('ALL');
    const [searchText, setSearchText] = useState<string>('');

    const [activeRequest, setActiveRequest] = useState<ProcurementRequestDTO | null>(null);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [reviewDraft, setReviewDraft] = useState<
        Record<string, { approvedQty: number | null; reviewNote: string }>
    >({});
    const [submittingReview, setSubmittingReview] = useState(false);

    const [returnModalOpen, setReturnModalOpen] = useState(false);
    const [returnReason, setReturnReason] = useState('');
    const [printRequest, setPrintRequest] = useState<ProcurementRequestDTO | null>(null);

    const fetchProgress = async () => {
        if (!campaign) return;
        setLoading(true);
        try {
            const res = await fetch(
                `/api/annual-procurement/requests?campaignId=${encodeURIComponent(campaign.id)}&mode=progress`
            );
            if (!res.ok) {
                const err = await res.json();
                message.error(err.error || 'Lỗi tải tiến độ nộp dự trù');
                return;
            }
            const data = (await res.json()) as {
                progress: DepartmentProgressDTO[];
                requests: ProcurementRequestDTO[];
            };
            setProgress(data.progress || []);
            setRequests(data.requests || []);
        } catch {
            message.error('Lỗi kết nối khi tải tiến độ');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchProgress();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [campaign?.id, refreshSignal]);

    const openReviewDrawer = (maKhoa: string) => {
        const reqDoc = requests.find((r) => r.ma_khoa === maKhoa);
        if (!reqDoc) return;
        setActiveRequest(reqDoc);
        const draft: Record<string, { approvedQty: number | null; reviewNote: string }> = {};
        for (const it of reqDoc.items) {
            if (!it.id) continue;
            draft[it.id] = {
                approvedQty: it.approvedQty ?? it.requestedQty,
                reviewNote: it.reviewNote || '',
            };
        }
        setReviewDraft(draft);
        setDrawerOpen(true);
    };

    const handleReviewAction = async (action: 'RECEIVE' | 'RETURN' | 'SAVE_REVIEW' | 'APPROVE') => {
        if (!activeRequest) return;
        if (action === 'RETURN' && !returnReason.trim()) {
            message.warning('Vui lòng nhập lý do trả lại');
            return;
        }

        setSubmittingReview(true);
        try {
            const itemsPayload = activeRequest.items
                .filter((it) => !!it.id)
                .map((it) => ({
                    id: it.id as string,
                    approvedQty: reviewDraft[it.id as string]?.approvedQty ?? it.requestedQty,
                    reviewNote: reviewDraft[it.id as string]?.reviewNote || '',
                }));

            const res = await fetch(`/api/annual-procurement/requests/${activeRequest.id}/review`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action,
                    returnReason: action === 'RETURN' ? returnReason.trim() : undefined,
                    items: itemsPayload,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi xử lý thẩm định');
                return;
            }

            message.success(
                action === 'RETURN'
                    ? 'Đã trả lại phiếu cho Khoa chỉnh sửa'
                    : action === 'APPROVE'
                    ? 'Đã duyệt và chốt số lượng tổng hợp!'
                    : action === 'RECEIVE'
                    ? 'Đã tiếp nhận và khóa phiếu của Khoa'
                    : 'Đã lưu số lượng thẩm định'
            );
            setReturnModalOpen(false);
            setReturnReason('');
            setActiveRequest(data as ProcurementRequestDTO);
            await fetchProgress();
            onReviewed();
        } catch {
            message.error('Lỗi kết nối khi thẩm định phiếu');
        } finally {
            setSubmittingReview(false);
        }
    };

    const stats = useMemo(() => {
        const total = progress.length;
        const notStarted = progress.filter((p) => p.status === 'NOT_STARTED').length;
        const draft = progress.filter((p) => p.status === 'DRAFT' || p.status === 'RETURNED').length;
        const submitted = progress.filter((p) => p.status === 'SUBMITTED').length;
        const receivedOrApproved = progress.filter(
            (p) => p.status === 'RECEIVED' || p.status === 'APPROVED'
        ).length;
        return { total, notStarted, draft, submitted, receivedOrApproved };
    }, [progress]);

    const filteredRows = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        const priority: Record<ProcurementRequestStatus | 'NOT_STARTED', number> = {
            SUBMITTED: 0,
            RECEIVED: 1,
            APPROVED: 2,
            RETURNED: 3,
            DRAFT: 4,
            NOT_STARTED: 5,
        };
        return progress
            .filter((row) => {
                if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
                if (q && !row.ten_khoa.toLowerCase().includes(q) && !row.ma_khoa.toLowerCase().includes(q)) {
                    return false;
                }
                return true;
            })
            .sort((a, b) => {
                const pDiff = priority[a.status] - priority[b.status];
                if (pDiff !== 0) return pDiff;
                if (a.updatedAt && b.updatedAt && a.updatedAt !== b.updatedAt) {
                    return b.updatedAt.localeCompare(a.updatedAt);
                }
                return a.ten_khoa.localeCompare(b.ten_khoa);
            });
    }, [progress, statusFilter, searchText]);

    if (!campaign) {
        return <Card>Chưa chọn đợt dự trù.</Card>;
    }

    return (
        <div className="space-y-4">
            <Row gutter={[12, 12]}>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic title="Tổng Khoa / Phòng" value={stats.total} />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic
                            title="Đã tiếp nhận / Duyệt"
                            value={stats.receivedOrApproved}
                            styles={{ content: { color: '#16a34a' } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic
                            title="Chờ tiếp nhận"
                            value={stats.submitted}
                            styles={{ content: { color: '#d97706' } }}
                        />
                    </Card>
                </Col>
                <Col xs={12} md={6}>
                    <Card size="small">
                        <Statistic
                            title="Chưa nộp / Đang soạn"
                            value={stats.notStarted + stats.draft}
                            styles={{ content: { color: '#64748b' } }}
                        />
                    </Card>
                </Col>
            </Row>

            <Card
                size="small"
                title={`Tiến độ nộp & Tiếp nhận tại ${leadDeptName}`}
                extra={
                    <Space wrap>
                        <Input
                            allowClear
                            prefix={<SearchOutlined />}
                            placeholder="Tìm tên hoặc mã khoa..."
                            style={{ width: 210 }}
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                        />
                        <Select
                            style={{ width: 190 }}
                            value={statusFilter}
                            onChange={setStatusFilter}
                            options={[
                                { value: 'ALL', label: 'Tất cả trạng thái' },
                                { value: 'SUBMITTED', label: 'Đã gửi chờ tiếp nhận' },
                                { value: 'RECEIVED', label: 'Đã tiếp nhận (Khóa)' },
                                { value: 'APPROVED', label: 'Đã thẩm định duyệt' },
                                { value: 'DRAFT', label: 'Đang soạn (Nháp)' },
                                { value: 'RETURNED', label: 'Trả lại sửa' },
                                { value: 'NOT_STARTED', label: 'Chưa lập phiếu' },
                            ]}
                        />
                        <Button icon={<ReloadOutlined />} onClick={fetchProgress} loading={loading}>
                            Làm mới
                        </Button>
                    </Space>
                }
            >
                <Table<DepartmentProgressDTO>
                    rowKey="ma_khoa"
                    loading={loading}
                    size="small"
                    dataSource={filteredRows}
                    pagination={{ pageSize: 20, showSizeChanger: true }}
                    columns={[
                        {
                            title: 'Khoa / Phòng',
                            dataIndex: 'ten_khoa',
                            render: (val: string, row) => (
                                <div>
                                    <div className="font-medium">{val}</div>
                                    <Text type="secondary" className="text-xs">
                                        {row.ma_khoa}
                                    </Text>
                                </div>
                            ),
                        },
                        {
                            title: 'Trạng thái',
                            dataIndex: 'status',
                            width: 185,
                            render: (st: ProcurementRequestStatus | 'NOT_STARTED') => {
                                const meta = REQUEST_STATUS_META[st];
                                return <Tag color={meta.color}>{meta.label}</Tag>;
                            },
                        },
                        {
                            title: 'Nguồn',
                            dataIndex: 'sourceType',
                            width: 115,
                            render: (src: string | null) => {
                                if (!src) return '-';
                                if (src === 'PAPER_OCR') return <Tag color="cyan">Bản giấy OCR</Tag>;
                                if (src === 'FILE_IMPORT') return <Tag color="geekblue">File Import</Tag>;
                                return <Tag>Web Form</Tag>;
                            },
                        },
                        {
                            title: 'Số dòng / SL đề xuất',
                            width: 150,
                            align: 'center',
                            render: (_, row) =>
                                row.requestId ? (
                                    <span>
                                        <b>{row.itemCount}</b> mục / <b>{row.totalRequestedQty}</b> cái
                                    </span>
                                ) : (
                                    '-'
                                ),
                        },
                        {
                            title: 'SL duyệt',
                            width: 95,
                            align: 'center',
                            render: (_, row) =>
                                row.requestId ? (
                                    <Badge
                                        count={row.totalApprovedQty}
                                        showZero
                                        color={
                                            row.status === 'APPROVED' || row.status === 'RECEIVED'
                                                ? '#16a34a'
                                                : '#94a3b8'
                                        }
                                    />
                                ) : (
                                    '-'
                                ),
                        },
                        {
                            title: 'Người ký trên biểu',
                            width: 210,
                            render: (_, row) =>
                                row.requestId ? (
                                    <div className="text-xs">
                                        <div>Lập: {row.preparerName || '-'}</div>
                                        <div>PT: {row.deptHeadName || '-'}</div>
                                    </div>
                                ) : (
                                    '-'
                                ),
                        },
                        {
                            title: 'Bản ký',
                            width: 90,
                            align: 'center',
                            render: (_, row) =>
                                row.signedScanUrl ? (
                                    <Button
                                        size="small"
                                        icon={<EyeOutlined />}
                                        onClick={() =>
                                            window.open(row.signedScanUrl as string, '_blank', 'noopener,noreferrer')
                                        }
                                    >
                                        Scan
                                    </Button>
                                ) : (
                                    '-'
                                ),
                        },
                        {
                            title: 'Thao tác',
                            width: 150,
                            align: 'center',
                            render: (_, row) =>
                                row.requestId ? (
                                    <Button
                                        type="primary"
                                        ghost
                                        size="small"
                                        icon={<FileSearchOutlined />}
                                        onClick={() => openReviewDrawer(row.ma_khoa)}
                                    >
                                        Xem & Thẩm định
                                    </Button>
                                ) : null,
                        },
                    ]}
                />
            </Card>

            {/* Drawer Thẩm định & Tiếp nhận */}
            <Drawer
                open={drawerOpen}
                onClose={() => setDrawerOpen(false)}
                width={1020}
                title={
                    activeRequest ? (
                        <Space>
                            <span>Thẩm định phiếu dự trù: {activeRequest.ten_khoa}</span>
                            <Tag color={REQUEST_STATUS_META[activeRequest.status].color}>
                                {REQUEST_STATUS_META[activeRequest.status].label}
                            </Tag>
                        </Space>
                    ) : (
                        'Thẩm định phiếu'
                    )
                }
                extra={
                    activeRequest && (
                        <Space>
                            <Button
                                icon={<PrinterOutlined />}
                                onClick={() => setPrintRequest(activeRequest)}
                            >
                                In mẫu A4
                            </Button>
                            {activeRequest.signedScanUrl && (
                                <Button
                                    icon={<EyeOutlined />}
                                    onClick={() =>
                                        window.open(
                                            activeRequest.signedScanUrl as string,
                                            '_blank',
                                            'noopener,noreferrer'
                                        )
                                    }
                                >
                                    Xem bản ký tươi
                                </Button>
                            )}
                        </Space>
                    )
                }
                footer={
                    activeRequest && (
                        <div className="flex justify-between items-center flex-wrap gap-2">
                            <Button
                                danger
                                icon={<RollbackOutlined />}
                                loading={submittingReview}
                                onClick={() => setReturnModalOpen(true)}
                            >
                                Trả lại Khoa sửa
                            </Button>
                            <Space wrap>
                                <Button
                                    icon={<LockOutlined />}
                                    loading={submittingReview}
                                    onClick={() => handleReviewAction('RECEIVE')}
                                >
                                    Tiếp nhận & Khóa
                                </Button>
                                <Button
                                    loading={submittingReview}
                                    onClick={() => handleReviewAction('SAVE_REVIEW')}
                                >
                                    Lưu SL thẩm định
                                </Button>
                                <Button
                                    type="primary"
                                    icon={<CheckCircleOutlined />}
                                    loading={submittingReview}
                                    onClick={() => handleReviewAction('APPROVE')}
                                >
                                    Chốt duyệt Tổng hợp
                                </Button>
                            </Space>
                        </div>
                    )
                }
            >
                {activeRequest && (
                    <div className="space-y-4">
                        <Card size="small" className="bg-slate-50">
                            <Row gutter={[16, 8]}>
                                <Col span={8}>
                                    <Text type="secondary">Người lập biểu:</Text>{' '}
                                    <Text strong>{activeRequest.preparerName || '-'}</Text>
                                </Col>
                                <Col span={8}>
                                    <Text type="secondary">Phụ trách khoa:</Text>{' '}
                                    <Text strong>{activeRequest.deptHeadName || '-'}</Text>
                                </Col>
                                <Col span={8}>
                                    <Text type="secondary">Nguồn nộp:</Text>{' '}
                                    <Text strong>{activeRequest.sourceType}</Text>
                                </Col>
                            </Row>
                        </Card>

                        <Table
                            rowKey={(r) => r.id || String(r.rowOrder)}
                            pagination={false}
                            size="small"
                            scroll={{ x: 880 }}
                            dataSource={activeRequest.items}
                            columns={[
                                {
                                    title: 'Stt',
                                    width: 48,
                                    align: 'center',
                                    render: (_, __, idx) => idx + 1,
                                },
                                {
                                    title: 'Tên hàng Khoa đề xuất',
                                    dataIndex: 'itemName',
                                    width: 220,
                                    render: (val: string, row) => (
                                        <div>
                                            <div className="font-medium">{val}</div>
                                            {row.standardName && row.standardName !== val && (
                                                <Tag color="blue" className="mt-1 text-xs">
                                                    Chuẩn: {row.standardName}
                                                </Tag>
                                            )}
                                        </div>
                                    ),
                                },
                                {
                                    title: 'ĐVT',
                                    dataIndex: 'unit',
                                    width: 70,
                                    align: 'center',
                                },
                                {
                                    title: 'SL Khoa',
                                    dataIndex: 'requestedQty',
                                    width: 80,
                                    align: 'center',
                                    render: (v: number) => <Text strong>{v}</Text>,
                                },
                                {
                                    title: 'SL CNTT duyệt',
                                    width: 110,
                                    render: (_, row) =>
                                        row.id ? (
                                            <InputNumber
                                                min={0}
                                                max={9999}
                                                className="w-full"
                                                value={reviewDraft[row.id]?.approvedQty ?? row.requestedQty}
                                                onChange={(val) =>
                                                    setReviewDraft((prev) => ({
                                                        ...prev,
                                                        [row.id as string]: {
                                                            approvedQty: val !== null ? Number(val) : 0,
                                                            reviewNote: prev[row.id as string]?.reviewNote || '',
                                                        },
                                                    }))
                                                }
                                            />
                                        ) : null,
                                },
                                {
                                    title: 'Mục đích & Lý do',
                                    width: 210,
                                    render: (_, row) => (
                                        <div className="text-xs">
                                            <div>
                                                <Text type="secondary">MĐ:</Text> {row.purpose || '-'}
                                            </div>
                                            <div>
                                                <Text type="secondary">Lý do:</Text> {row.reason || '-'}
                                            </div>
                                        </div>
                                    ),
                                },
                                {
                                    title: 'Ghi chú thẩm định',
                                    width: 180,
                                    render: (_, row) =>
                                        row.id ? (
                                            <Input
                                                placeholder="Ghi chú duyệt..."
                                                value={reviewDraft[row.id]?.reviewNote || ''}
                                                onChange={(e) =>
                                                    setReviewDraft((prev) => ({
                                                        ...prev,
                                                        [row.id as string]: {
                                                            approvedQty:
                                                                prev[row.id as string]?.approvedQty ??
                                                                row.requestedQty,
                                                            reviewNote: e.target.value,
                                                        },
                                                    }))
                                                }
                                            />
                                        ) : null,
                                },
                            ]}
                        />
                    </div>
                )}
            </Drawer>

            <Modal
                open={returnModalOpen}
                onCancel={() => setReturnModalOpen(false)}
                title="Trả lại phiếu để Khoa chỉnh sửa"
                okText="Xác nhận trả lại"
                okButtonProps={{ danger: true, loading: submittingReview }}
                onOk={() => handleReviewAction('RETURN')}
            >
                <div className="space-y-2">
                    <Text>Nhập lý do trả lại (Khoa sẽ thấy thông báo này và được mở khóa để sửa lại):</Text>
                    <Input.TextArea
                        rows={3}
                        value={returnReason}
                        onChange={(e) => setReturnReason(e.target.value)}
                        placeholder="VD: Số lượng hộp mực vượt định mức, đề nghị Khoa điều chỉnh lại..."
                    />
                </div>
            </Modal>

            <PrintableFormModal
                open={!!printRequest}
                onClose={() => setPrintRequest(null)}
                requestData={printRequest}
            />
        </div>
    );
}

