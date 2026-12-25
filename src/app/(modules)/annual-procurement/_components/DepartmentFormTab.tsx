'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    AutoComplete,
    Button,
    Card,
    Col,
    DatePicker,
    Divider,
    Input,
    InputNumber,
    Popconfirm,
    Row,
    Select,
    Space,
    Table,
    Tag,
    Typography,
    Upload,
    message,
} from 'antd';
import {
    CameraOutlined,
    CheckCircleOutlined,
    DeleteOutlined,
    EyeOutlined,
    LockOutlined,
    PlusOutlined,
    PrinterOutlined,
    SaveOutlined,
    SendOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import type { UploadProps } from 'antd';
import dayjs from 'dayjs';
import { REQUEST_STATUS_META } from '@/lib/annual-procurement/domain-config';
import type {
    CampaignDTO,
    CatalogSuggestionDTO,
    DepartmentOptionDTO,
    ProcurementItemDTO,
    ProcurementRequestDTO,
    ProcurementRequestStatus,
    StaffOptionDTO,
} from '@/lib/annual-procurement/types';
import PrintableFormModal from './PrintableFormModal';
import CameraCaptureAndEnhanceModal, {
    type CameraEnhancedResult,
} from './CameraCaptureAndEnhanceModal';

const { Text } = Typography;

interface DomainMetaClient {
    domain: string;
    label: string;
    leadDeptName: string;
    defaultHospitalName: string;
    defaultLocationName: string;
    purposeSuggestions: string[];
    reasonSuggestions: string[];
    unitSuggestions: string[];
}

interface DepartmentFormTabProps {
    campaign: CampaignDTO | null;
    domainMeta: DomainMetaClient;
    isAdmin: boolean;
    userMaKhoa: string | null;
    userName: string;
    departments: DepartmentOptionDTO[];
    staffList: StaffOptionDTO[];
    catalogs: CatalogSuggestionDTO[];
    onSaved: () => void;
}

interface EditableRow extends ProcurementItemDTO {
    _rowKey: string;
}

function makeRowKey(): string {
    return `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function DepartmentFormTab({
    campaign,
    domainMeta,
    isAdmin,
    userMaKhoa,
    userName,
    departments,
    staffList,
    catalogs,
    onSaved,
}: DepartmentFormTabProps) {
    const [selectedMaKhoa, setSelectedMaKhoa] = useState<string>(userMaKhoa || '');
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [printOpen, setPrintOpen] = useState(false);
    const [cameraOpen, setCameraOpen] = useState(false);

    const [requestId, setRequestId] = useState<string | null>(null);
    const [status, setStatus] = useState<ProcurementRequestStatus>('DRAFT');
    const [hospitalName, setHospitalName] = useState<string>(domainMeta.defaultHospitalName);
    const [tenKhoa, setTenKhoa] = useState<string>('');
    const [reportTitle, setReportTitle] = useState<string>('');
    const [locationName, setLocationName] = useState<string>(domainMeta.defaultLocationName);
    const [reportDate, setReportDate] = useState<string>(dayjs().format('YYYY-MM-DD'));
    const [preparerStaffId, setPreparerStaffId] = useState<string | null>(null);
    const [preparerName, setPreparerName] = useState<string>('');
    const [deptHeadStaffId, setDeptHeadStaffId] = useState<string | null>(null);
    const [deptHeadName, setDeptHeadName] = useState<string>('');
    const [signedScanUrl, setSignedScanUrl] = useState<string | null>(null);
    const [signedScanName, setSignedScanName] = useState<string | null>(null);
    const [returnReason, setReturnReason] = useState<string | null>(null);
    const [items, setItems] = useState<EditableRow[]>([]);

    useEffect(() => {
        if (!selectedMaKhoa) {
            if (userMaKhoa) {
                setSelectedMaKhoa(userMaKhoa);
            } else if (isAdmin && departments.length > 0) {
                setSelectedMaKhoa(departments[0].ma_khoa);
            }
        }
    }, [userMaKhoa, isAdmin, departments, selectedMaKhoa]);

    const deptStaff = useMemo(
        () => staffList.filter((s) => s.ma_khoa === selectedMaKhoa),
        [staffList, selectedMaKhoa]
    );

    const loadDepartmentRequest = async (camp: CampaignDTO, maKhoa: string) => {
        setLoading(true);
        try {
            const res = await fetch(
                `/api/annual-procurement/requests?campaignId=${encodeURIComponent(camp.id)}&ma_khoa=${encodeURIComponent(maKhoa)}`
            );
            if (!res.ok) {
                const err = await res.json();
                message.error(err.error || 'Không tải được phiếu của khoa');
                return;
            }
            const data = (await res.json()) as { request: ProcurementRequestDTO | null };
            const deptInfo = departments.find((d) => d.ma_khoa === maKhoa);
            const fallbackTitle = camp.reportTitle || `DỰ TRÙ THIẾT BỊ TIN HỌC NĂM ${camp.year}`;

            if (data.request) {
                const r = data.request;
                setRequestId(r.id);
                setStatus(r.status);
                setHospitalName(r.hospitalName || camp.hospitalName || domainMeta.defaultHospitalName);
                setTenKhoa(r.ten_khoa || deptInfo?.ten_khoa || maKhoa);
                setReportTitle(r.reportTitle || fallbackTitle);
                setLocationName(r.locationName || domainMeta.defaultLocationName);
                setReportDate(dayjs(r.reportDate).format('YYYY-MM-DD'));
                setPreparerStaffId(r.preparerStaffId);
                setPreparerName(r.preparerName || '');
                setDeptHeadStaffId(r.deptHeadStaffId);
                setDeptHeadName(r.deptHeadName || '');
                setSignedScanUrl(r.signedScanUrl);
                setSignedScanName(r.signedScanName);
                setReturnReason(r.returnReason);
                setItems(
                    (r.items || []).map((it, idx) => ({
                        ...it,
                        rowOrder: idx,
                        _rowKey: it.id || makeRowKey(),
                    }))
                );
            } else {
                setRequestId(null);
                setStatus('DRAFT');
                setHospitalName(camp.hospitalName || domainMeta.defaultHospitalName);
                setTenKhoa(deptInfo?.ten_khoa || maKhoa);
                setReportTitle(fallbackTitle);
                setLocationName(domainMeta.defaultLocationName);
                setReportDate(dayjs().format('YYYY-MM-DD'));
                setPreparerStaffId(null);
                setPreparerName(userName || '');
                const autoLeader = staffList.find(
                    (s) =>
                        s.ma_khoa === maKhoa &&
                        /trưởng khoa|phó khoa|phụ trách|trưởng phòng/i.test(s.chuc_vu || '')
                );
                setDeptHeadStaffId(autoLeader?.id || null);
                setDeptHeadName(autoLeader?.ho_ten || '');
                setSignedScanUrl(null);
                setSignedScanName(null);
                setReturnReason(null);
                setItems([
                    {
                        _rowKey: makeRowKey(),
                        rowOrder: 0,
                        itemName: '',
                        unit: 'Cái',
                        requestedQty: 1,
                        purpose: 'Làm chuyên môn',
                        reason: 'Thay thế cái hỏng',
                        note: '',
                    },
                ]);
            }
        } catch {
            message.error('Lỗi kết nối khi tải phiếu dự trù');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (campaign && selectedMaKhoa) {
            loadDepartmentRequest(campaign, selectedMaKhoa);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [campaign?.id, selectedMaKhoa]);

    const isLockedForCurrentUser = useMemo(() => {
        if (!campaign) return true;
        if (isAdmin) return false;
        if (campaign.status === 'CLOSED') return true;
        return status === 'SUBMITTED' || status === 'RECEIVED' || status === 'APPROVED';
    }, [campaign, isAdmin, status]);

    const handleAddRow = () => {
        setItems((prev) => [
            ...prev,
            {
                _rowKey: makeRowKey(),
                rowOrder: prev.length,
                itemName: '',
                unit: 'Cái',
                requestedQty: 1,
                purpose: 'Làm chuyên môn',
                reason: 'Thay thế cái hỏng',
                note: '',
            },
        ]);
    };

    const handleRemoveRow = (rowKey: string) => {
        setItems((prev) => prev.filter((r) => r._rowKey !== rowKey));
    };

    const updateRow = (rowKey: string, patch: Partial<EditableRow>) => {
        setItems((prev) =>
            prev.map((row) => (row._rowKey === rowKey ? { ...row, ...patch } : row))
        );
    };

    const handleSelectCatalogItem = (rowKey: string, value: string) => {
        const matched = catalogs.find(
            (c) => c.standard_name.toLowerCase() === value.trim().toLowerCase()
        );
        if (matched) {
            updateRow(rowKey, {
                itemName: matched.standard_name,
                catalogId: matched.id,
                standardName: matched.standard_name,
                unit: matched.unit || 'Cái',
            });
        } else {
            updateRow(rowKey, {
                itemName: value,
                catalogId: null,
            });
        }
    };

    const buildCurrentDto = (): ProcurementRequestDTO | null => {
        if (!campaign || !selectedMaKhoa) return null;
        return {
            id: requestId || 'preview',
            campaignId: campaign.id,
            asset_domain: campaign.asset_domain,
            ma_khoa: selectedMaKhoa,
            ten_khoa: tenKhoa || selectedMaKhoa,
            hospitalName,
            reportTitle,
            locationName,
            reportDate,
            preparerStaffId,
            preparerName,
            deptHeadStaffId,
            deptHeadName,
            status,
            sourceType: 'WEB_FORM',
            signedScanUrl,
            signedScanName,
            submittedAt: null,
            submittedBy: null,
            receivedAt: null,
            receivedBy: null,
            returnReason,
            note: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            items: items.filter((it) => it.itemName.trim().length > 0),
        };
    };

    const handleSave = async (action: 'SAVE_DRAFT' | 'SUBMIT') => {
        if (!campaign || !selectedMaKhoa) return;
        const validItems = items.filter((it) => it.itemName.trim().length > 0);
        if (validItems.length === 0) {
            message.warning('Vui lòng nhập ít nhất 1 mặt hàng dự trù');
            return;
        }
        if (action === 'SUBMIT' && (!preparerName.trim() || !deptHeadName.trim())) {
            message.warning('Vui lòng điền đầy đủ họ tên Người lập biểu và Phụ trách khoa trước khi gửi');
            return;
        }

        setSaving(true);
        try {
            const res = await fetch('/api/annual-procurement/requests', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    campaignId: campaign.id,
                    ma_khoa: selectedMaKhoa,
                    ten_khoa: tenKhoa,
                    hospitalName,
                    reportTitle,
                    locationName,
                    reportDate,
                    preparerStaffId,
                    preparerName,
                    deptHeadStaffId,
                    deptHeadName,
                    signedScanUrl,
                    signedScanName,
                    action,
                    items: validItems,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi lưu phiếu dự trù');
                return;
            }

            message.success(
                action === 'SUBMIT'
                    ? `Đã gửi phiếu dự trù của ${tenKhoa} về ${domainMeta.leadDeptName}!`
                    : 'Đã lưu nháp phiếu dự trù'
            );
            await loadDepartmentRequest(campaign, selectedMaKhoa);
            onSaved();
        } catch {
            message.error('Lỗi kết nối khi lưu phiếu');
        } finally {
            setSaving(false);
        }
    };

    const uploadProps: UploadProps = {
        accept: '.jpg,.jpeg,.png,.webp,.pdf',
        showUploadList: false,
        customRequest: async ({ file, onSuccess, onError }) => {
            try {
                const fd = new FormData();
                fd.append('file', file as Blob);
                const res = await fetch('/api/annual-procurement/upload-scan', {
                    method: 'POST',
                    body: fd,
                });
                const data = await res.json();
                if (!res.ok) {
                    message.error(data.error || 'Tải bản scan thất bại');
                    onError?.(new Error(data.error || 'Upload failed'));
                    return;
                }
                setSignedScanUrl(data.url);
                setSignedScanName(data.name);
                message.success('Đã đính kèm bản ký tươi');
                onSuccess?.(data);
            } catch (err) {
                message.error('Lỗi tải tệp lên máy chủ');
                onError?.(err as Error);
            }
        },
    };

    const handleCameraAttach = async (result: CameraEnhancedResult) => {
        try {
            const fd = new FormData();
            fd.append('file', result.originalFile);
            const res = await fetch('/api/annual-procurement/upload-scan', {
                method: 'POST',
                body: fd,
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Tải ảnh chụp thất bại');
                return;
            }
            setSignedScanUrl(data.url);
            setSignedScanName(data.name);
            message.success(`Đã đính kèm ảnh chụp (Chất lượng: ${result.quality.score}/100)`);
        } catch {
            message.error('Lỗi tải ảnh chụp lên máy chủ');
        }
    };

    if (!campaign) {
        return (
            <Alert
                type="info"
                showIcon
                message="Chưa có đợt dự trù nào được mở"
                description={`Vui lòng chờ ${domainMeta.leadDeptName} mở đợt dự trù mới (hoặc vào tab Quản lý Đợt để tạo nếu bạn là Quản trị viên).`}
            />
        );
    }

    const statusMeta = REQUEST_STATUS_META[status];

    const catalogOptions = catalogs.map((c) => ({
        value: c.standard_name,
        label: (
            <div className="flex items-center justify-between gap-2">
                <span>{c.standard_name}</span>
                {c.unit && <Tag className="m-0 text-xs">{c.unit}</Tag>}
            </div>
        ),
    }));

    const unitOptions = domainMeta.unitSuggestions.map((u) => ({ value: u, label: u }));
    const purposeOptions = domainMeta.purposeSuggestions.map((p) => ({ value: p, label: p }));
    const reasonOptions = domainMeta.reasonSuggestions.map((r) => ({ value: r, label: r }));

    return (
        <div className="space-y-4">
            {/* Thanh chọn khoa & trạng thái */}
            <Card size="small" className="shadow-xs border-slate-200">
                <Row gutter={[16, 12]} align="middle">
                    <Col xs={24} md={9}>
                        <div className="text-xs text-slate-500 mb-1 font-medium">Khoa / Phòng lập biểu</div>
                        <Select
                            className="w-full"
                            showSearch
                            optionFilterProp="label"
                            disabled={!isAdmin}
                            value={selectedMaKhoa || undefined}
                            placeholder="Chọn Khoa / Phòng"
                            options={departments.map((d) => ({
                                value: d.ma_khoa,
                                label: `${d.ten_khoa} (${d.ma_khoa})`,
                            }))}
                            onChange={(val) => setSelectedMaKhoa(val)}
                        />
                    </Col>

                    <Col xs={24} md={7}>
                        <div className="text-xs text-slate-500 mb-1 font-medium">Trạng thái phiếu</div>
                        <Space>
                            <Tag color={statusMeta.color} className="text-sm py-0.5 px-2.5">
                                {statusMeta.label}
                            </Tag>
                            {isLockedForCurrentUser && (
                                <Tag icon={<LockOutlined />} color="default">
                                    Đã khóa sửa
                                </Tag>
                            )}
                        </Space>
                    </Col>

                    <Col xs={24} md={8} className="flex justify-end flex-wrap gap-2">
                        <Button
                            icon={<PrinterOutlined />}
                            onClick={() => setPrintOpen(true)}
                            disabled={items.every((i) => !i.itemName.trim())}
                        >
                            Xem mẫu A4 / In / Xuất Word
                        </Button>
                    </Col>
                </Row>

                {returnReason && status === 'RETURNED' && (
                    <Alert
                        className="mt-3"
                        type="error"
                        showIcon
                        message="Phiếu đã bị trả lại để chỉnh sửa"
                        description={`Lý do từ ${domainMeta.leadDeptName}: ${returnReason}`}
                    />
                )}

                {!isAdmin && (status === 'SUBMITTED' || status === 'RECEIVED' || status === 'APPROVED') && (
                    <Alert
                        className="mt-3"
                        type="success"
                        showIcon
                        icon={<CheckCircleOutlined />}
                        message={statusMeta.description}
                        description="Nếu cần điều chỉnh số liệu, vui lòng liên hệ Phòng phụ trách để mở khóa/trả lại phiếu."
                    />
                )}
            </Card>

            {/* Thông tin đầu biểu & chữ ký */}
            <Card size="small" title="1. Thông tin hành chính & Chữ ký trên biểu mẫu" loading={loading}>
                <Row gutter={[12, 12]}>
                    <Col xs={24} md={8}>
                        <div className="text-xs text-slate-600 mb-1">Tên đơn vị (dòng trên)</div>
                        <Input
                            value={hospitalName}
                            disabled={isLockedForCurrentUser}
                            onChange={(e) => setHospitalName(e.target.value)}
                        />
                    </Col>
                    <Col xs={24} md={8}>
                        <div className="text-xs text-slate-600 mb-1">Tên Khoa / Phòng in trên biểu</div>
                        <Input
                            value={tenKhoa}
                            disabled={isLockedForCurrentUser}
                            onChange={(e) => setTenKhoa(e.target.value)}
                        />
                    </Col>
                    <Col xs={24} md={8}>
                        <div className="text-xs text-slate-600 mb-1">Tiêu đề dự trù</div>
                        <Input
                            value={reportTitle}
                            disabled={isLockedForCurrentUser}
                            onChange={(e) => setReportTitle(e.target.value)}
                        />
                    </Col>

                    <Col xs={24} md={6}>
                        <div className="text-xs text-slate-600 mb-1">Địa danh</div>
                        <Input
                            value={locationName}
                            disabled={isLockedForCurrentUser}
                            onChange={(e) => setLocationName(e.target.value)}
                        />
                    </Col>
                    <Col xs={24} md={6}>
                        <div className="text-xs text-slate-600 mb-1">Ngày lập biểu</div>
                        <DatePicker
                            className="w-full"
                            format="DD/MM/YYYY"
                            disabled={isLockedForCurrentUser}
                            value={reportDate ? dayjs(reportDate) : null}
                            onChange={(d) => setReportDate(d ? d.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'))}
                        />
                    </Col>
                    <Col xs={24} md={6}>
                        <div className="text-xs text-slate-600 mb-1">Người lập biểu</div>
                        <AutoComplete
                            className="w-full"
                            disabled={isLockedForCurrentUser}
                            value={preparerName}
                            placeholder="Chọn hoặc gõ họ tên"
                            options={deptStaff.map((s) => ({
                                value: s.ho_ten,
                                label: `${s.ho_ten}${s.chuc_vu ? ` (${s.chuc_vu})` : ''}`,
                            }))}
                            onChange={(val) => {
                                setPreparerName(val);
                                const found = deptStaff.find((s) => s.ho_ten === val);
                                setPreparerStaffId(found?.id || null);
                            }}
                        />
                    </Col>
                    <Col xs={24} md={6}>
                        <div className="text-xs text-slate-600 mb-1">Phụ trách khoa</div>
                        <AutoComplete
                            className="w-full"
                            disabled={isLockedForCurrentUser}
                            value={deptHeadName}
                            placeholder="Chọn hoặc gõ họ tên"
                            options={deptStaff.map((s) => ({
                                value: s.ho_ten,
                                label: `${s.ho_ten}${s.chuc_vu ? ` (${s.chuc_vu})` : ''}`,
                            }))}
                            onChange={(val) => {
                                setDeptHeadName(val);
                                const found = deptStaff.find((s) => s.ho_ten === val);
                                setDeptHeadStaffId(found?.id || null);
                            }}
                        />
                    </Col>
                </Row>
            </Card>

            {/* Bảng nhập liệu 7 cột */}
            <Card
                size="small"
                title={
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        <span>2. Danh sách thiết bị / vật tư dự trù ({items.length} dòng)</span>
                        {!isLockedForCurrentUser && (
                            <Button type="dashed" icon={<PlusOutlined />} onClick={handleAddRow}>
                                Thêm dòng hàng
                            </Button>
                        )}
                    </div>
                }
            >
                <Table<EditableRow>
                    rowKey="_rowKey"
                    pagination={false}
                    size="small"
                    scroll={{ x: 1050 }}
                    dataSource={items}
                    columns={[
                        {
                            title: 'Stt',
                            width: 52,
                            align: 'center',
                            render: (_, __, idx) => <Text strong>{idx + 1}</Text>,
                        },
                        {
                            title: 'Tên hàng (chọn gợi ý hoặc gõ mới)',
                            width: 260,
                            render: (_, row) => (
                                <AutoComplete
                                    className="w-full"
                                    disabled={isLockedForCurrentUser}
                                    value={row.itemName}
                                    placeholder="VD: Máy vi tính để bàn..."
                                    options={catalogOptions}
                                    filterOption={(input, option) =>
                                        (option?.value || '').toLowerCase().includes(input.toLowerCase())
                                    }
                                    onChange={(val) => handleSelectCatalogItem(row._rowKey, val)}
                                />
                            ),
                        },
                        {
                            title: 'ĐVT',
                            width: 95,
                            render: (_, row) => (
                                <AutoComplete
                                    className="w-full"
                                    disabled={isLockedForCurrentUser}
                                    value={row.unit}
                                    options={unitOptions}
                                    onChange={(val) => updateRow(row._rowKey, { unit: val })}
                                />
                            ),
                        },
                        {
                            title: 'Số lượng',
                            width: 95,
                            render: (_, row) => (
                                <InputNumber
                                    className="w-full"
                                    min={1}
                                    max={9999}
                                    disabled={isLockedForCurrentUser}
                                    value={row.requestedQty}
                                    onChange={(val) => updateRow(row._rowKey, { requestedQty: Number(val) || 1 })}
                                />
                            ),
                        },
                        {
                            title: 'Mục đích sử dụng',
                            width: 190,
                            render: (_, row) => (
                                <AutoComplete
                                    className="w-full"
                                    disabled={isLockedForCurrentUser}
                                    value={row.purpose || ''}
                                    placeholder="Làm chuyên môn"
                                    options={purposeOptions}
                                    onChange={(val) => updateRow(row._rowKey, { purpose: val })}
                                />
                            ),
                        },
                        {
                            title: 'Lý do dự trù',
                            width: 210,
                            render: (_, row) => (
                                <AutoComplete
                                    className="w-full"
                                    disabled={isLockedForCurrentUser}
                                    value={row.reason || ''}
                                    placeholder="Thay thế cái hỏng"
                                    options={reasonOptions}
                                    onChange={(val) => updateRow(row._rowKey, { reason: val })}
                                />
                            ),
                        },
                        {
                            title: 'Ghi chú',
                            width: 160,
                            render: (_, row) => (
                                <Input
                                    disabled={isLockedForCurrentUser}
                                    value={row.note || ''}
                                    placeholder="Ghi chú thêm"
                                    onChange={(e) => updateRow(row._rowKey, { note: e.target.value })}
                                />
                            ),
                        },
                        {
                            title: '',
                            width: 50,
                            align: 'center',
                            render: (_, row) =>
                                !isLockedForCurrentUser ? (
                                    <Button
                                        type="text"
                                        danger
                                        size="small"
                                        icon={<DeleteOutlined />}
                                        onClick={() => handleRemoveRow(row._rowKey)}
                                    />
                                ) : null,
                        },
                    ]}
                />

                <Divider className="my-4" />

                {/* Upload bản scan ký tươi & Nút hành động */}
                <Row gutter={[16, 12]} align="middle" justify="space-between">
                    <Col xs={24} md={13}>
                        <Space wrap>
                            <Button
                                icon={<CameraOutlined />}
                                disabled={isLockedForCurrentUser}
                                onClick={() => setCameraOpen(true)}
                            >
                                Chụp bản ký (Camera)
                            </Button>
                            <Upload {...uploadProps} disabled={isLockedForCurrentUser}>
                                <Button icon={<UploadOutlined />} disabled={isLockedForCurrentUser}>
                                    Tải file ảnh/PDF đã ký tươi
                                </Button>
                            </Upload>
                            {signedScanUrl && (
                                <Space>
                                    <Tag color="green">Đã đính kèm: {signedScanName || 'Bản scan'}</Tag>
                                    <Button
                                        size="small"
                                        icon={<EyeOutlined />}
                                        onClick={() => window.open(signedScanUrl, '_blank', 'noopener,noreferrer')}
                                    >
                                        Xem bản ký
                                    </Button>
                                </Space>
                            )}
                        </Space>
                    </Col>

                    <Col xs={24} md={11} className="flex justify-end flex-wrap gap-2">
                        {!isLockedForCurrentUser && (
                            <>
                                <Button
                                    icon={<SaveOutlined />}
                                    loading={saving}
                                    onClick={() => handleSave('SAVE_DRAFT')}
                                >
                                    Lưu nháp
                                </Button>
                                <Popconfirm
                                    title="Xác nhận gửi phiếu dự trù?"
                                    description="Sau khi gửi lên web, phiếu sẽ tạm khóa chỉnh sửa để Phòng phụ trách tiếp nhận và tổng hợp."
                                    okText="Gửi ngay"
                                    cancelText="Kiểm tra lại"
                                    onConfirm={() => handleSave('SUBMIT')}
                                >
                                    <Button type="primary" icon={<SendOutlined />} loading={saving}>
                                        Gửi {domainMeta.leadDeptName}
                                    </Button>
                                </Popconfirm>
                            </>
                        )}
                    </Col>
                </Row>
            </Card>

            <PrintableFormModal
                open={printOpen}
                onClose={() => setPrintOpen(false)}
                requestData={buildCurrentDto()}
            />

            <CameraCaptureAndEnhanceModal
                open={cameraOpen}
                onClose={() => setCameraOpen(false)}
                onConfirm={handleCameraAttach}
                enableQuickOcrTest={false}
            />
        </div>
    );
}

