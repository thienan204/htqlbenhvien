'use client';

import React, { useEffect, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Col,
    DatePicker,
    Form,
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
    CalendarOutlined,
    CheckCircleOutlined,
    DownloadOutlined,
    LockOutlined,
    PlusOutlined,
    ReloadOutlined,
    UnlockOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { REQUEST_STATUS_META } from '@/lib/annual-procurement/domain-config';
import type {
    CampaignDTO,
    CampaignStatus,
    CampaignType,
    ProcurementDomain,
    SummaryByItemDTO,
} from '@/lib/annual-procurement/types';

const { Text } = Typography;

interface SummaryAndCampaignTabProps {
    domain: ProcurementDomain;
    domainLabel: string;
    leadDeptName: string;
    campaigns: CampaignDTO[];
    activeCampaign: CampaignDTO | null;
    refreshSignal: number;
    onSelectCampaign: (campaignId: string) => void;
    onCampaignsChanged: () => void;
}

interface SummaryApiResponse {
    campaign: CampaignDTO;
    stats: {
        submittedDepartmentsCount: number;
        distinctItemsCount: number;
        totalRequestedAll: number;
        totalApprovedAll: number;
        unstandardizedCount: number;
    };
    itemsSummary: SummaryByItemDTO[];
}

export default function SummaryAndCampaignTab({
    domain,
    domainLabel,
    leadDeptName,
    campaigns,
    activeCampaign,
    refreshSignal,
    onSelectCampaign,
    onCampaignsChanged,
}: SummaryAndCampaignTabProps) {
    const [loading, setLoading] = useState(false);
    const [includeDraft, setIncludeDraft] = useState(false);
    const [summaryData, setSummaryData] = useState<SummaryApiResponse | null>(null);

    const [campaignModalOpen, setCampaignModalOpen] = useState(false);
    const [savingCampaign, setSavingCampaign] = useState(false);
    const [campaignForm] = Form.useForm();

    const fetchSummary = async () => {
        if (!activeCampaign) return;
        setLoading(true);
        try {
            const res = await fetch(
                `/api/annual-procurement/summary?campaignId=${encodeURIComponent(activeCampaign.id)}&includeDraft=${includeDraft}`
            );
            if (!res.ok) {
                const err = await res.json();
                message.error(err.error || 'Lỗi tải tổng hợp toàn viện');
                return;
            }
            setSummaryData((await res.json()) as SummaryApiResponse);
        } catch {
            message.error('Lỗi kết nối khi tải tổng hợp');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchSummary();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeCampaign?.id, includeDraft, refreshSignal]);

    const handleDownloadExcel = () => {
        if (!activeCampaign) return;
        const url = `/htqlbenhvien/api/annual-procurement/summary?campaignId=${encodeURIComponent(activeCampaign.id)}&includeDraft=${includeDraft}&export=excel`;
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleCreateCampaign = async (values: {
        year: number;
        title: string;
        campaignType: CampaignType;
        reportTitle?: string;
        deadline?: dayjs.Dayjs | null;
        description?: string;
    }) => {
        setSavingCampaign(true);
        try {
            const res = await fetch('/api/annual-procurement/campaigns', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    asset_domain: domain,
                    year: values.year,
                    title: values.title,
                    campaignType: values.campaignType,
                    reportTitle: values.reportTitle,
                    deadline: values.deadline ? values.deadline.toISOString() : null,
                    description: values.description,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi tạo đợt dự trù');
                return;
            }
            message.success('Đã mở đợt dự trù mới!');
            setCampaignModalOpen(false);
            campaignForm.resetFields();
            onCampaignsChanged();
            onSelectCampaign(data.id);
        } finally {
            setSavingCampaign(false);
        }
    };

    const handleToggleCampaignStatus = async (camp: CampaignDTO) => {
        const nextStatus: CampaignStatus = camp.status === 'OPEN' ? 'CLOSED' : 'OPEN';
        const res = await fetch('/api/annual-procurement/campaigns', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: camp.id, status: nextStatus }),
        });
        if (!res.ok) {
            const err = await res.json();
            message.error(err.error || 'Không thể đổi trạng thái đợt');
            return;
        }
        message.success(nextStatus === 'CLOSED' ? 'Đã đóng đợt dự trù' : 'Đã mở lại đợt dự trù');
        onCampaignsChanged();
    };

    return (
        <div className="space-y-4">
            {/* Tổng hợp toàn viện */}
            {activeCampaign && (
                <>
                    <Row gutter={[12, 12]}>
                        <Col xs={12} md={6}>
                            <Card size="small">
                                <Statistic
                                    title="Khoa đã nộp tổng hợp"
                                    value={summaryData?.stats.submittedDepartmentsCount ?? 0}
                                />
                            </Card>
                        </Col>
                        <Col xs={12} md={6}>
                            <Card size="small">
                                <Statistic
                                    title="Số nhóm mặt hàng"
                                    value={summaryData?.stats.distinctItemsCount ?? 0}
                                />
                            </Card>
                        </Col>
                        <Col xs={12} md={6}>
                            <Card size="small">
                                <Statistic
                                    title="Tổng SL Khoa đề xuất"
                                    value={summaryData?.stats.totalRequestedAll ?? 0}
                                />
                            </Card>
                        </Col>
                        <Col xs={12} md={6}>
                            <Card size="small">
                                <Statistic
                                    title="Tổng SL Thẩm định duyệt"
                                    value={summaryData?.stats.totalApprovedAll ?? 0}
                                    styles={{ content: { color: '#16a34a' } }}
                                />
                            </Card>
                        </Col>
                    </Row>

                    {(summaryData?.stats.unstandardizedCount ?? 0) > 0 && (
                        <Alert
                            type="warning"
                            showIcon
                            message={`Còn ${summaryData?.stats.unstandardizedCount} dòng mặt hàng chưa qua bước Đồng nhất tên`}
                            description="Anh/chị nên sang tab 'Đồng nhất tên dự trù' để gộp các tên gần giống (VD: Máy tính để bàn / Cây máy tính) trước khi xuất Excel tổng hợp toàn viện."
                        />
                    )}

                    <Card
                        size="small"
                        title={`Bảng Tổng hợp toàn Bệnh viện — ${activeCampaign.title}`}
                        extra={
                            <Space wrap>
                                <Checkbox
                                    checked={includeDraft}
                                    onChange={(e) => setIncludeDraft(e.target.checked)}
                                >
                                    Gồm cả phiếu Nháp
                                </Checkbox>
                                <Button icon={<ReloadOutlined />} onClick={fetchSummary} loading={loading}>
                                    Làm mới
                                </Button>
                                <Button
                                    type="primary"
                                    icon={<DownloadOutlined />}
                                    onClick={handleDownloadExcel}
                                >
                                    Xuất Excel Tổng hợp (.xlsx)
                                </Button>
                            </Space>
                        }
                    >
                        <Table<SummaryByItemDTO>
                            rowKey="key"
                            loading={loading}
                            size="small"
                            dataSource={summaryData?.itemsSummary || []}
                            pagination={{ pageSize: 20, showSizeChanger: true }}
                            expandable={{
                                expandedRowRender: (record) => (
                                    <Table
                                        size="small"
                                        pagination={false}
                                        rowKey={(r) => `${r.ma_khoa}-${r.rawName}`}
                                        dataSource={record.departmentsBreakdown}
                                        columns={[
                                            { title: 'Khoa / Phòng', dataIndex: 'ten_khoa', width: 230 },
                                            { title: 'Tên gốc Khoa ghi', dataIndex: 'rawName', width: 220 },
                                            {
                                                title: 'SL Đề xuất',
                                                dataIndex: 'requestedQty',
                                                width: 100,
                                                align: 'center',
                                            },
                                            {
                                                title: 'SL Duyệt',
                                                width: 100,
                                                align: 'center',
                                                render: (_, d) => (
                                                    <Text strong>{d.approvedQty ?? d.requestedQty}</Text>
                                                ),
                                            },
                                            { title: 'Mục đích', dataIndex: 'purpose' },
                                            { title: 'Lý do', dataIndex: 'reason' },
                                            {
                                                title: 'Trạng thái',
                                                dataIndex: 'status',
                                                width: 160,
                                                render: (st: keyof typeof REQUEST_STATUS_META) => (
                                                    <Tag color={REQUEST_STATUS_META[st]?.color}>
                                                        {REQUEST_STATUS_META[st]?.label || st}
                                                    </Tag>
                                                ),
                                            },
                                        ]}
                                    />
                                ),
                            }}
                            columns={[
                                {
                                    title: 'STT',
                                    width: 55,
                                    align: 'center',
                                    render: (_, __, idx) => idx + 1,
                                },
                                {
                                    title: 'Tên hàng chuẩn thống nhất',
                                    dataIndex: 'displayName',
                                    render: (val: string, row) => (
                                        <div>
                                            <Text strong>{val}</Text>
                                            {!row.isStandardized && (
                                                <Tag color="orange" className="ml-2 text-xs">
                                                    Chưa đồng nhất
                                                </Tag>
                                            )}
                                            {row.rawNames.length > 1 && (
                                                <div className="text-xs text-slate-500 mt-0.5">
                                                    Gồm: {row.rawNames.map((r) => `${r.rawName} (${r.qty})`).join(' | ')}
                                                </div>
                                            )}
                                        </div>
                                    ),
                                },
                                {
                                    title: 'ĐVT',
                                    dataIndex: 'unit',
                                    width: 85,
                                    align: 'center',
                                },
                                {
                                    title: 'Số Khoa dự trù',
                                    dataIndex: 'departmentCount',
                                    width: 120,
                                    align: 'center',
                                    render: (v: number) => <Tag color="blue">{v} khoa</Tag>,
                                },
                                {
                                    title: 'Tổng SL Đề xuất',
                                    dataIndex: 'totalRequestedQty',
                                    width: 135,
                                    align: 'center',
                                },
                                {
                                    title: 'Tổng SL Duyệt',
                                    dataIndex: 'totalApprovedQty',
                                    width: 135,
                                    align: 'center',
                                    render: (v: number) => (
                                        <Text strong className="text-green-700 text-base">
                                            {v}
                                        </Text>
                                    ),
                                },
                            ]}
                        />
                    </Card>
                </>
            )}

            {/* Quản lý các Đợt dự trù */}
            <Card
                size="small"
                title={
                    <Space>
                        <CalendarOutlined />
                        <span>Quản lý Đợt dự trù ({domainLabel} — {leadDeptName})</span>
                    </Space>
                }
                extra={
                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => {
                            const nextYear = new Date().getFullYear() + 1;
                            campaignForm.setFieldsValue({
                                year: nextYear,
                                campaignType: 'MAIN',
                                title: `Dự trù thiết bị tin học năm ${nextYear} (Đợt chính thức)`,
                                reportTitle: `DỰ TRÙ THIẾT BỊ TIN HỌC NĂM ${nextYear}`,
                            });
                            setCampaignModalOpen(true);
                        }}
                    >
                        Mở Đợt dự trù mới
                    </Button>
                }
            >
                <Table<CampaignDTO>
                    rowKey="id"
                    size="small"
                    pagination={false}
                    dataSource={campaigns}
                    columns={[
                        {
                            title: 'Năm',
                            dataIndex: 'year',
                            width: 75,
                            align: 'center',
                            render: (y: number) => <Tag color="purple">{y}</Tag>,
                        },
                        {
                            title: 'Tên đợt dự trù',
                            dataIndex: 'title',
                            render: (val: string, row) => (
                                <div>
                                    <Button
                                        type="link"
                                        className="p-0 h-auto font-semibold"
                                        onClick={() => onSelectCampaign(row.id)}
                                    >
                                        {val}
                                    </Button>
                                    {row.id === activeCampaign?.id && (
                                        <Tag color="green" className="ml-2">
                                            Đang chọn
                                        </Tag>
                                    )}
                                </div>
                            ),
                        },
                        {
                            title: 'Loại',
                            dataIndex: 'campaignType',
                            width: 120,
                            render: (t: string) =>
                                t === 'SUPPLEMENT' ? <Tag color="cyan">Bổ sung</Tag> : <Tag color="blue">Chính thức</Tag>,
                        },
                        {
                            title: 'Hạn nộp',
                            dataIndex: 'deadline',
                            width: 120,
                            render: (d: string | null) => (d ? dayjs(d).format('DD/MM/YYYY') : '-'),
                        },
                        {
                            title: 'Số phiếu',
                            width: 90,
                            align: 'center',
                            render: (_, row) => row._count?.requests ?? 0,
                        },
                        {
                            title: 'Trạng thái',
                            dataIndex: 'status',
                            width: 115,
                            render: (st: CampaignStatus) =>
                                st === 'OPEN' ? (
                                    <Tag color="green" icon={<CheckCircleOutlined />}>
                                        Đang mở
                                    </Tag>
                                ) : (
                                    <Tag color="default" icon={<LockOutlined />}>
                                        Đã đóng
                                    </Tag>
                                ),
                        },
                        {
                            title: 'Thao tác',
                            width: 150,
                            align: 'center',
                            render: (_, row) => (
                                <Button
                                    size="small"
                                    icon={row.status === 'OPEN' ? <LockOutlined /> : <UnlockOutlined />}
                                    onClick={() => handleToggleCampaignStatus(row)}
                                >
                                    {row.status === 'OPEN' ? 'Đóng đợt' : 'Mở lại'}
                                </Button>
                            ),
                        },
                    ]}
                />
            </Card>

            <Modal
                open={campaignModalOpen}
                onCancel={() => setCampaignModalOpen(false)}
                title="Mở Đợt dự trù mới"
                okText="Tạo & Mở đợt"
                confirmLoading={savingCampaign}
                onOk={() => campaignForm.submit()}
            >
                <Form form={campaignForm} layout="vertical" onFinish={handleCreateCampaign}>
                    <Row gutter={12}>
                        <Col span={10}>
                            <Form.Item name="year" label="Năm dự trù" rules={[{ required: true }]}>
                                <InputNumber className="w-full" min={2024} max={2050} />
                            </Form.Item>
                        </Col>
                        <Col span={14}>
                            <Form.Item name="campaignType" label="Loại đợt" rules={[{ required: true }]}>
                                <Select
                                    options={[
                                        { value: 'MAIN', label: 'Đợt chính thức hàng năm' },
                                        { value: 'SUPPLEMENT', label: 'Đợt dự trù bổ sung' },
                                    ]}
                                />
                            </Form.Item>
                        </Col>
                    </Row>
                    <Form.Item
                        name="title"
                        label="Tên đợt dự trù"
                        rules={[{ required: true, message: 'Nhập tên đợt dự trù' }]}
                    >
                        <Input placeholder="VD: Dự trù thiết bị tin học năm 2027 (Đợt chính thức)" />
                    </Form.Item>
                    <Form.Item name="reportTitle" label="Tiêu đề in trên mẫu biểu">
                        <Input placeholder="VD: DỰ TRÙ THIẾT BỊ TIN HỌC NĂM 2027" />
                    </Form.Item>
                    <Form.Item name="deadline" label="Hạn nộp (tùy chọn)">
                        <DatePicker className="w-full" format="DD/MM/YYYY" />
                    </Form.Item>
                    <Form.Item name="description" label="Ghi chú hướng dẫn các Khoa">
                        <Input.TextArea rows={2} placeholder="Lưu ý cho các khoa khi lập dự trù..." />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
}

