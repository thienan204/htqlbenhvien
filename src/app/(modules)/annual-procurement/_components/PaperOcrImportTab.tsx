'use client';

import React, { useEffect, useState } from 'react';
import {
    Alert,
    AutoComplete,
    Button,
    Card,
    Col,
    DatePicker,
    Divider,
    Form,
    Input,
    InputNumber,
    Modal,
    Progress,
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
    FileImageOutlined,
    PlusOutlined,
    SafetyCertificateOutlined,
    ScanOutlined,
    ScissorOutlined,
    SettingOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import type { UploadProps } from 'antd';
import dayjs from 'dayjs';
import CameraCaptureAndEnhanceModal, {
    type CameraEnhancedResult,
} from './CameraCaptureAndEnhanceModal';
import type { ImageQualityReport } from '@/lib/annual-procurement/image-quality';
import { runSmartLocalOcr } from '@/lib/annual-procurement/ocr-client';
import type {
    CampaignDTO,
    CatalogSuggestionDTO,
    DepartmentOptionDTO,
    OcrVisionSettingsDTO,
    ParsedPaperResultDTO,
    ProcurementItemDTO,
} from '@/lib/annual-procurement/types';

const { Text } = Typography;

interface PaperOcrImportTabProps {
    campaign: CampaignDTO | null;
    leadDeptName: string;
    departments: DepartmentOptionDTO[];
    catalogs: CatalogSuggestionDTO[];
    unitSuggestions: string[];
    onImported: () => void;
}

interface EditableRow extends ProcurementItemDTO {
    _rowKey: string;
}

function makeKey(): string {
    return `ocr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function PaperOcrImportTab({
    campaign,
    leadDeptName,
    departments,
    catalogs,
    unitSuggestions,
    onImported,
}: PaperOcrImportTabProps) {
    const [settings, setSettings] = useState<OcrVisionSettingsDTO | null>(null);
    const [settingsModalOpen, setSettingsModalOpen] = useState(false);
    const [settingsForm] = Form.useForm();
    const [savingSettings, setSavingSettings] = useState(false);

    const [parsing, setParsing] = useState(false);
    const [ocrProgress, setOcrProgress] = useState<number>(0);
    const [ocrStatusLabel, setOcrStatusLabel] = useState<string>('');

    const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
    const [uploadedScanUrl, setUploadedScanUrl] = useState<string | null>(null);
    const [uploadedScanName, setUploadedScanName] = useState<string | null>(null);
    const [cameraModalOpen, setCameraModalOpen] = useState<boolean>(false);
    const [cropInitialFile, setCropInitialFile] = useState<File | null>(null);
    const [lastImageFile, setLastImageFile] = useState<File | null>(null);
    const [imageQuality, setImageQuality] = useState<ImageQualityReport | null>(null);
    const [rawText, setRawText] = useState<string>('');
    const [engineUsed, setEngineUsed] = useState<string>('');
    const [warnings, setWarnings] = useState<string[]>([]);

    const [selectedMaKhoa, setSelectedMaKhoa] = useState<string>('');
    const [reportDate, setReportDate] = useState<string>(dayjs().format('YYYY-MM-DD'));
    const [preparerName, setPreparerName] = useState<string>('');
    const [deptHeadName, setDeptHeadName] = useState<string>('');
    const [items, setItems] = useState<EditableRow[]>([]);
    const [savingRequest, setSavingRequest] = useState(false);

    const loadSettings = async () => {
        try {
            const res = await fetch('/api/annual-procurement/ocr-settings');
            if (res.ok) {
                const data = (await res.json()) as OcrVisionSettingsDTO;
                setSettings(data);
            }
        } catch {
            // ignore
        }
    };

    useEffect(() => {
        loadSettings();
    }, []);

    const applyParsedResult = (parsed: ParsedPaperResultDTO) => {
        setRawText(parsed.rawText || '');
        setEngineUsed(parsed.engineUsed || '');
        setWarnings(parsed.warnings || []);
        if (parsed.matched_ma_khoa) setSelectedMaKhoa(parsed.matched_ma_khoa);
        if (parsed.reportDate_detected) setReportDate(parsed.reportDate_detected);
        if (parsed.preparerName_detected) setPreparerName(parsed.preparerName_detected);
        if (parsed.deptHeadName_detected) setDeptHeadName(parsed.deptHeadName_detected);
        setItems(
            (parsed.items || []).map((it, idx) => ({
                ...it,
                rowOrder: idx,
                _rowKey: makeKey(),
            }))
        );
    };

    const runLocalBrowserOcr = async (file: File) => {
        const out = await runSmartLocalOcr(file, (prog) => {
            setOcrStatusLabel(prog.statusLabel);
            setOcrProgress(prog.percent);
        });

        setOcrStatusLabel('Đang tách dòng bảng từ văn bản...');
        const parseRes = await fetch('/api/annual-procurement/parse-document', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                rawText: out.text,
                year: campaign?.year || new Date().getFullYear() + 1,
                engineUsed: out.usedGrid
                    ? `OCR Lưới Bảng Cục bộ (Độ tin cậy ${out.confidence}%)`
                    : `OCR Cục bộ toàn trang (Độ tin cậy ${out.confidence}%)`,
            }),
        });
        const parsed = await parseRes.json();
        if (!parseRes.ok) {
            throw new Error(parsed.error || 'Lỗi tách bảng từ văn bản OCR');
        }
        applyParsedResult(parsed as ParsedPaperResultDTO);
        message.success(
            out.usedGrid
                ? `Đã nhận dạng xong theo lưới bảng (${out.lineCount} dòng, tin cậy ${out.confidence}%)!`
                : 'Đã đọc xong ảnh bản giấy bằng OCR cục bộ!'
        );
    };

    const handleProcessFile = async (file: File) => {
        if (!campaign) {
            message.warning('Vui lòng chọn đợt dự trù trước');
            return;
        }

        const isImage = file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(file.name);
        if (isImage) {
            // Mở khung cắt & kiểm tra chất lượng trước khi đọc OCR giúp loại bỏ mặt bàn/viền thừa
            setLastImageFile(file);
            setCropInitialFile(file);
            setCameraModalOpen(true);
            return;
        }
        setPreviewImageUrl(null);
        setImageQuality(null);
        setLastImageFile(null);

        setParsing(true);
        setOcrProgress(0);
        setWarnings([]);

        try {
            // 1. Luôn upload lưu file gốc lên server làm bằng chứng (chỉ nội bộ server BV)
            const uploadFd = new FormData();
            uploadFd.append('file', file);
            const upRes = await fetch('/api/annual-procurement/upload-scan', {
                method: 'POST',
                body: uploadFd,
            });
            if (upRes.ok) {
                const upData = await upRes.json();
                setUploadedScanUrl(upData.url);
                setUploadedScanName(upData.name);
            }

            // 2. Bóc tách dữ liệu từ file mềm (.doc, .docx, .xls, .xlsx, .pdf)
            const parseFd = new FormData();
            parseFd.append('file', file);
            parseFd.append('year', String(campaign.year));
            const res = await fetch('/api/annual-procurement/parse-document', {
                method: 'POST',
                body: parseFd,
            });
            const data = await res.json();

            if (!res.ok) {
                message.error(data.error || 'Lỗi đọc tài liệu');
                return;
            }

            applyParsedResult(data as ParsedPaperResultDTO);
            message.success('Đã bóc tách dữ liệu từ tài liệu!');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Lỗi xử lý bản giấy';
            message.error(msg);
        } finally {
            setParsing(false);
            setOcrProgress(0);
            setOcrStatusLabel('');
        }
    };

    const handleCameraConfirmed = async (result: CameraEnhancedResult) => {
        if (!campaign) return;
        setLastImageFile(result.originalFile);
        setImageQuality(result.quality);
        setPreviewImageUrl(URL.createObjectURL(result.ocrReadyFile));
        setParsing(true);
        setWarnings([]);

        try {
            // 1. Lưu ảnh gốc đã xoay thẳng lên server làm bằng chứng
            const uploadFd = new FormData();
            uploadFd.append('file', result.originalFile);
            const upRes = await fetch('/api/annual-procurement/upload-scan', {
                method: 'POST',
                body: uploadFd,
            });
            if (upRes.ok) {
                const upData = await upRes.json();
                setUploadedScanUrl(upData.url);
                setUploadedScanName(upData.name);
            }

            // 2. Nếu người dùng đã chạy đọc thử OCR trong Modal và dùng OCR cục bộ -> dùng ngay kết quả đó
            const currentProvider = settings?.provider || 'LOCAL_BROWSER_OCR';
            if (result.quickOcr && currentProvider === 'LOCAL_BROWSER_OCR') {
                const parseRes = await fetch('/api/annual-procurement/parse-document', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        rawText: result.quickOcr.text,
                        year: campaign.year,
                        engineUsed: `OCR Cục bộ vùng đã cắt (Độ tin cậy ${result.quickOcr.confidence}%)`,
                    }),
                });
                const parsed = await parseRes.json();
                if (!parseRes.ok) {
                    message.error(parsed.error || 'Lỗi tách dữ liệu từ OCR');
                    return;
                }
                applyParsedResult(parsed as ParsedPaperResultDTO);
                message.success('Đã đưa dữ liệu từ vùng ảnh đã cắt vào bảng đối soát!');
                return;
            }

            // 3. Chạy OCR hoặc AI Vision trên đúng vùng ảnh ĐÃ CẮT (ocrReadyFile)
            const parseFd = new FormData();
            parseFd.append('file', result.ocrReadyFile);
            parseFd.append('year', String(campaign.year));
            const res = await fetch('/api/annual-procurement/parse-document', {
                method: 'POST',
                body: parseFd,
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi đọc ảnh chụp');
                return;
            }
            if (data.requireBrowserOcr) {
                await runLocalBrowserOcr(result.ocrReadyFile);
            } else {
                applyParsedResult(data as ParsedPaperResultDTO);
                message.success('Đã bóc tách dữ liệu từ vùng ảnh đã cắt!');
            }
        } catch (err) {
            message.error(err instanceof Error ? err.message : 'Lỗi xử lý ảnh chụp');
        } finally {
            setParsing(false);
            setOcrProgress(0);
            setOcrStatusLabel('');
        }
    };

    const uploadProps: UploadProps = {
        accept: '.jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xls,.xlsx',
        showUploadList: false,
        beforeUpload: (file) => {
            handleProcessFile(file);
            return false;
        },
    };

    const handleParsePastedText = async () => {
        if (!rawText.trim()) {
            message.warning('Chưa có văn bản để tách dòng');
            return;
        }
        setParsing(true);
        try {
            const res = await fetch('/api/annual-procurement/parse-document', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    rawText,
                    year: campaign?.year || new Date().getFullYear() + 1,
                    engineUsed: 'Tách từ văn bản thô',
                }),
            });
            const parsed = await res.json();
            if (!res.ok) {
                message.error(parsed.error || 'Lỗi tách dữ liệu');
                return;
            }
            applyParsedResult(parsed as ParsedPaperResultDTO);
            message.success('Đã cập nhật bảng từ văn bản');
        } finally {
            setParsing(false);
        }
    };

    const handleSaveAndReceive = async () => {
        if (!campaign) return;
        if (!selectedMaKhoa) {
            message.warning('Vui lòng chọn Khoa / Phòng cho phiếu này');
            return;
        }
        const validItems = items.filter((it) => it.itemName.trim().length > 0);
        if (validItems.length === 0) {
            message.warning('Vui lòng có ít nhất 1 dòng hàng hóa');
            return;
        }

        setSavingRequest(true);
        try {
            const dept = departments.find((d) => d.ma_khoa === selectedMaKhoa);
            const res = await fetch('/api/annual-procurement/requests', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    campaignId: campaign.id,
                    ma_khoa: selectedMaKhoa,
                    ten_khoa: dept?.ten_khoa || selectedMaKhoa,
                    reportDate,
                    preparerName,
                    deptHeadName,
                    signedScanUrl: uploadedScanUrl,
                    signedScanName: uploadedScanName,
                    sourceType: uploadedScanName && /\.(doc|docx|xls|xlsx|pdf)$/i.test(uploadedScanName)
                        ? 'FILE_IMPORT'
                        : 'PAPER_OCR',
                    action: 'ADMIN_RECEIVE',
                    items: validItems,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi lưu phiếu cho khoa');
                return;
            }
            message.success(`Đã lưu & tiếp nhận phiếu dự trù của ${dept?.ten_khoa || selectedMaKhoa}!`);
            onImported();
        } catch {
            message.error('Lỗi kết nối khi lưu phiếu');
        } finally {
            setSavingRequest(false);
        }
    };

    const openSettingsModal = () => {
        settingsForm.setFieldsValue({
            provider: settings?.provider || 'LOCAL_BROWSER_OCR',
            endpointUrl: settings?.endpointUrl || 'http://127.0.0.1:11434/v1/chat/completions',
            modelName: settings?.modelName || 'qwen2.5vl:7b',
            apiKey: '',
        });
        setSettingsModalOpen(true);
    };

    const handleSaveSettings = async (values: {
        provider: OcrVisionSettingsDTO['provider'];
        endpointUrl?: string;
        modelName?: string;
        apiKey?: string;
    }) => {
        setSavingSettings(true);
        try {
            const res = await fetch('/api/annual-procurement/ocr-settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    domain: campaign?.asset_domain || 'CNTT',
                    ...values,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                message.error(data.error || 'Lỗi lưu cấu hình');
                return;
            }
            setSettings(data as OcrVisionSettingsDTO);
            setSettingsModalOpen(false);
            message.success('Đã lưu cấu hình đọc bản giấy');
        } finally {
            setSavingSettings(false);
        }
    };

    const updateRow = (rowKey: string, patch: Partial<EditableRow>) => {
        setItems((prev) => prev.map((r) => (r._rowKey === rowKey ? { ...r, ...patch } : r)));
    };

    if (!campaign) {
        return <Card>Chưa chọn đợt dự trù.</Card>;
    }

    const providerLabel =
        settings?.provider === 'INTERNAL_OLLAMA_VISION'
            ? `AI Vision Nội bộ (${settings.modelName})`
            : settings?.provider === 'OPENAI_COMPATIBLE'
            ? `OpenAI-Compatible (${settings.modelName})`
            : settings?.provider === 'GEMINI'
            ? `Gemini Vision (${settings.modelName})`
            : 'OCR Cục bộ trên trình duyệt (Không gửi dữ liệu ra ngoài)';

    return (
        <div className="space-y-4">
            <Card
                size="small"
                title={
                    <Space>
                        <ScanOutlined />
                        <span>Số hóa nhanh từ Ảnh chụp Bản giấy / File Word / Excel / PDF</span>
                    </Space>
                }
                extra={
                    <Space wrap>
                        <Tag icon={<SafetyCertificateOutlined />} color="green">
                            Chế độ hiện tại: {providerLabel}
                        </Tag>
                        <Button icon={<SettingOutlined />} onClick={openSettingsModal}>
                            Cấu hình OCR / AI Vision
                        </Button>
                    </Space>
                }
            >
                <Alert
                    type="info"
                    showIcon
                    className="mb-3"
                    title="Bảo mật dữ liệu bệnh viện: Mặc định hệ thống chạy OCR cục bộ trên trình duyệt (Tesseract.js) và đọc .docx/.xlsx/.pdf hoàn toàn nội bộ. Nếu bệnh viện có máy chủ Ollama Vision nội bộ, có thể cấu hình tại nút Cấu hình OCR / AI Vision."
                />

                <Space wrap>
                    <Button
                        type="primary"
                        icon={<CameraOutlined />}
                        loading={parsing}
                        onClick={() => {
                            setCropInitialFile(null);
                            setCameraModalOpen(true);
                        }}
                    >
                        Chụp trực tiếp (Camera) & Cắt ảnh
                    </Button>
                    <Upload {...uploadProps}>
                        <Button icon={<UploadOutlined />} loading={parsing}>
                            Hoặc tải Ảnh (.jpg, .png), Word (.doc, .docx), Excel (.xls, .xlsx), PDF
                        </Button>
                    </Upload>
                    {imageQuality && (
                        <Tag
                            color={
                                imageQuality.status === 'GOOD'
                                    ? 'green'
                                    : imageQuality.status === 'WARN'
                                    ? 'gold'
                                    : 'red'
                            }
                        >
                            Chất lượng ảnh: {imageQuality.score}/100 ({imageQuality.status === 'GOOD' ? 'Đạt chuẩn OCR' : imageQuality.status === 'WARN' ? 'Tạm ổn' : 'Mờ/Tối'})
                        </Tag>
                    )}
                    {uploadedScanName && <Tag color="blue">Đã lưu tệp gốc: {uploadedScanName}</Tag>}
                    {engineUsed && <Tag color="purple">{engineUsed}</Tag>}
                </Space>

                {parsing && (
                    <div className="mt-3">
                        <Text type="secondary">{ocrStatusLabel || 'Đang bóc tách dữ liệu...'}</Text>
                        {ocrProgress > 0 && <Progress percent={ocrProgress} status="active" />}
                    </div>
                )}

                {warnings.length > 0 && (
                    <Alert
                        className="mt-3"
                        type="warning"
                        showIcon
                        title="Lưu ý kiểm tra đối soát"
                        description={
                            <ul className="list-disc pl-5 m-0">
                                {warnings.map((w, idx) => (
                                    <li key={idx}>{w}</li>
                                ))}
                            </ul>
                        }
                    />
                )}
            </Card>

            {/* Giao diện đối soát 2 cột */}
            <Row gutter={[16, 16]}>
                {/* Cột Trái: Ảnh bản giấy gốc & văn bản OCR */}
                <Col xs={24} lg={8} xl={7}>
                    <Card
                        size="small"
                        title={
                            <Space>
                                <FileImageOutlined />
                                <span>Bản giấy gốc đối chiếu</span>
                            </Space>
                        }
                        extra={
                            lastImageFile && (
                                <Button
                                    size="small"
                                    icon={<ScissorOutlined />}
                                    loading={parsing}
                                    onClick={() => {
                                        setCropInitialFile(lastImageFile);
                                        setCameraModalOpen(true);
                                    }}
                                >
                                    Cắt lại vùng ảnh & Đọc OCR
                                </Button>
                            )
                        }
                    >
                        {previewImageUrl ? (
                            <div className="border rounded overflow-auto max-h-[420px] bg-slate-50 p-2 mb-3">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src={previewImageUrl}
                                    alt="Ảnh bản giấy dự trù"
                                    className="w-full h-auto object-contain"
                                />
                            </div>
                        ) : uploadedScanUrl && /\.pdf$/i.test(uploadedScanName || '') ? (
                            <div className="mb-3">
                                <Button
                                    icon={<FileImageOutlined />}
                                    onClick={() => window.open(uploadedScanUrl, '_blank', 'noopener,noreferrer')}
                                >
                                    Mở file PDF gốc trong tab mới
                                </Button>
                            </div>
                        ) : (
                            <div className="text-center py-8 text-slate-400 border border-dashed rounded mb-3">
                                Chưa có ảnh chụp bản giấy (hoặc đang đọc từ file mềm)
                            </div>
                        )}

                        <div className="text-xs font-medium text-slate-600 mb-1">
                            Văn bản thô / Kết quả nhận diện (có thể sửa và bấm Tách lại):
                        </div>
                        <Input.TextArea
                            rows={6}
                            value={rawText}
                            onChange={(e) => setRawText(e.target.value)}
                            placeholder="Văn bản OCR hoặc nội dung dán trực tiếp từ Word..."
                        />
                        <div className="mt-2 flex justify-end">
                            <Button size="small" onClick={handleParsePastedText} loading={parsing}>
                                Tách dòng lại từ văn bản
                            </Button>
                        </div>
                    </Card>
                </Col>

                {/* Cột Phải: Bảng bóc tách chỉnh nhanh & Lưu tiếp nhận */}
                <Col xs={24} lg={16} xl={17}>
                    <Card
                        size="small"
                        title="Dữ liệu bóc tách (Kiểm tra nhanh rồi bấm Lưu & Tiếp nhận)"
                        extra={
                            <Button
                                size="small"
                                type="dashed"
                                icon={<PlusOutlined />}
                                onClick={() =>
                                    setItems((prev) => [
                                        ...prev,
                                        {
                                            _rowKey: makeKey(),
                                            rowOrder: prev.length,
                                            itemName: '',
                                            unit: 'Cái',
                                            requestedQty: 1,
                                            purpose: 'Làm chuyên môn',
                                            reason: 'Thay thế cái hỏng',
                                            note: '',
                                        },
                                    ])
                                }
                            >
                                Thêm dòng
                            </Button>
                        }
                    >
                        <Row gutter={[12, 12]} className="mb-3">
                            <Col xs={24} md={10}>
                                <div className="text-xs text-slate-600 mb-1">Khoa / Phòng nộp phiếu *</div>
                                <Select
                                    className="w-full"
                                    showSearch
                                    optionFilterProp="label"
                                    placeholder="Chọn Khoa / Phòng"
                                    value={selectedMaKhoa || undefined}
                                    options={departments.map((d) => ({
                                        value: d.ma_khoa,
                                        label: `${d.ten_khoa} (${d.ma_khoa})`,
                                    }))}
                                    onChange={setSelectedMaKhoa}
                                />
                            </Col>
                            <Col xs={24} md={5}>
                                <div className="text-xs text-slate-600 mb-1">Ngày lập</div>
                                <DatePicker
                                    className="w-full"
                                    format="DD/MM/YYYY"
                                    value={reportDate ? dayjs(reportDate) : null}
                                    onChange={(d) =>
                                        setReportDate(d ? d.format('YYYY-MM-DD') : dayjs().format('YYYY-MM-DD'))
                                    }
                                />
                            </Col>
                            <Col xs={12} md={4}>
                                <div className="text-xs text-slate-600 mb-1">Người lập biểu</div>
                                <Input
                                    value={preparerName}
                                    onChange={(e) => setPreparerName(e.target.value)}
                                />
                            </Col>
                            <Col xs={12} md={5}>
                                <div className="text-xs text-slate-600 mb-1">Phụ trách khoa</div>
                                <Input
                                    value={deptHeadName}
                                    onChange={(e) => setDeptHeadName(e.target.value)}
                                />
                            </Col>
                        </Row>

                        <Table<EditableRow>
                            rowKey="_rowKey"
                            size="small"
                            tableLayout="fixed"
                            pagination={false}
                            scroll={{ x: 960 }}
                            dataSource={items}
                            columns={[
                                {
                                    title: 'Stt',
                                    width: 44,
                                    align: 'center',
                                    render: (_, __, idx) => idx + 1,
                                },
                                {
                                    title: 'Tên hàng',
                                    width: 185,
                                    render: (_, row) => (
                                        <AutoComplete
                                            className="w-full"
                                            value={row.itemName}
                                            options={catalogs.map((c) => ({
                                                value: c.standard_name,
                                                label: c.standard_name,
                                            }))}
                                            onChange={(val) => updateRow(row._rowKey, { itemName: val })}
                                        />
                                    ),
                                },
                                {
                                    title: 'ĐVT',
                                    width: 78,
                                    render: (_, row) => (
                                        <AutoComplete
                                            className="w-full"
                                            value={row.unit}
                                            options={unitSuggestions.map((u) => ({ value: u, label: u }))}
                                            onChange={(val) => updateRow(row._rowKey, { unit: val })}
                                        />
                                    ),
                                },
                                {
                                    title: 'SL',
                                    width: 68,
                                    render: (_, row) => (
                                        <InputNumber
                                            className="w-full"
                                            min={1}
                                            value={row.requestedQty}
                                            onChange={(val) =>
                                                updateRow(row._rowKey, { requestedQty: Number(val) || 1 })
                                            }
                                        />
                                    ),
                                },
                                {
                                    title: 'Mục đích',
                                    width: 175,
                                    render: (_, row) => (
                                        <Input.TextArea
                                            autoSize={{ minRows: 1, maxRows: 3 }}
                                            value={row.purpose || ''}
                                            placeholder="Làm chuyên môn"
                                            onChange={(e) => updateRow(row._rowKey, { purpose: e.target.value })}
                                        />
                                    ),
                                },
                                {
                                    title: 'Lý do dự trù',
                                    width: 215,
                                    render: (_, row) => (
                                        <Input.TextArea
                                            autoSize={{ minRows: 1, maxRows: 3 }}
                                            value={row.reason || ''}
                                            placeholder="Thay thế cái hỏng"
                                            onChange={(e) => updateRow(row._rowKey, { reason: e.target.value })}
                                        />
                                    ),
                                },
                                {
                                    title: 'Ghi chú',
                                    width: 155,
                                    render: (_, row) => (
                                        <Input.TextArea
                                            autoSize={{ minRows: 1, maxRows: 3 }}
                                            value={row.note || ''}
                                            placeholder="Ghi chú"
                                            onChange={(e) => updateRow(row._rowKey, { note: e.target.value })}
                                        />
                                    ),
                                },
                                {
                                    title: '',
                                    width: 38,
                                    render: (_, row) => (
                                        <Button
                                            type="text"
                                            danger
                                            size="small"
                                            icon={<DeleteOutlined />}
                                            onClick={() =>
                                                setItems((prev) => prev.filter((r) => r._rowKey !== row._rowKey))
                                            }
                                        />
                                    ),
                                },
                            ]}
                        />

                        <Divider className="my-3" />
                        <div className="flex justify-end">
                            <Button
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                loading={savingRequest}
                                disabled={items.length === 0 || !selectedMaKhoa}
                                onClick={handleSaveAndReceive}
                            >
                                {selectedMaKhoa
                                    ? `Lưu & Tiếp nhận phiếu của ${
                                          departments.find((d) => d.ma_khoa === selectedMaKhoa)?.ten_khoa ||
                                          selectedMaKhoa
                                      }`
                                    : `Lưu & Tiếp nhận (${leadDeptName})`}
                            </Button>
                        </div>
                    </Card>
                </Col>
            </Row>

            {/* Modal cấu hình OCR / AI Vision */}
            <Modal
                open={settingsModalOpen}
                onCancel={() => setSettingsModalOpen(false)}
                title="Cấu hình công cụ đọc bản giấy (OCR / AI Vision)"
                onOk={() => settingsForm.submit()}
                okText="Lưu cấu hình"
                confirmLoading={savingSettings}
            >
                <Form form={settingsForm} layout="vertical" onFinish={handleSaveSettings}>
                    <Form.Item
                        name="provider"
                        label="Chế độ đọc ảnh bản giấy"
                        rules={[{ required: true }]}
                    >
                        <Select
                            options={[
                                {
                                    value: 'LOCAL_BROWSER_OCR',
                                    label: 'OCR Cục bộ trên trình duyệt (Tesseract.js - An toàn dữ liệu 100%)',
                                },
                                {
                                    value: 'INTERNAL_OLLAMA_VISION',
                                    label: 'AI Vision Nội bộ (Ollama / vLLM trên server BV - Không ra ngoài)',
                                },
                                {
                                    value: 'OPENAI_COMPATIBLE',
                                    label: 'OpenAI-Compatible Vision API (Tùy chọn)',
                                },
                                {
                                    value: 'GEMINI',
                                    label: 'Google Gemini Vision API (Tùy chọn - Cần API Key)',
                                },
                            ]}
                        />
                    </Form.Item>

                    <Form.Item
                        noStyle
                        shouldUpdate={(prev, cur) => prev.provider !== cur.provider}
                    >
                        {({ getFieldValue }) => {
                            const p = getFieldValue('provider');
                            if (p === 'LOCAL_BROWSER_OCR') {
                                return (
                                    <Alert
                                        type="success"
                                        showIcon
                                        title="Ảnh chụp được xử lý trực tiếp trên máy tính của bạn, không gửi ra bên ngoài."
                                    />
                                );
                            }
                            return (
                                <>
                                    {p !== 'GEMINI' && (
                                        <Form.Item
                                            name="endpointUrl"
                                            label="Endpoint URL (Chat Completions)"
                                            rules={[{ required: true, message: 'Nhập URL endpoint' }]}
                                        >
                                            <Input placeholder="http://127.0.0.1:11434/v1/chat/completions" />
                                        </Form.Item>
                                    )}
                                    <Form.Item
                                        name="modelName"
                                        label="Tên Model Vision"
                                        rules={[{ required: true, message: 'Nhập tên model' }]}
                                    >
                                        <Input
                                            placeholder={
                                                p === 'GEMINI' ? 'gemini-2.0-flash' : 'qwen2.5vl:7b'
                                            }
                                        />
                                    </Form.Item>
                                    <Form.Item
                                        name="apiKey"
                                        label={`API Key ${settings?.hasApiKey ? `(Đã lưu: ${settings.maskedApiKey} - để trống nếu giữ nguyên)` : '(Tùy chọn với Ollama nội bộ)'}`}
                                    >
                                        <Input.Password placeholder="Nhập API Key mới nếu cần thay đổi" />
                                    </Form.Item>
                                </>
                            );
                        }}
                    </Form.Item>
                </Form>
            </Modal>

            <CameraCaptureAndEnhanceModal
                open={cameraModalOpen}
                onClose={() => {
                    setCameraModalOpen(false);
                    setCropInitialFile(null);
                }}
                onConfirm={handleCameraConfirmed}
                enableQuickOcrTest
                initialFile={cropInitialFile}
            />
        </div>
    );
}

