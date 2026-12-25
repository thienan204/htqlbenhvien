'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Col,
    Modal,
    Progress,
    Row,
    Space,
    Switch,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    CameraOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    ExclamationCircleOutlined,
    ReloadOutlined,
    RotateLeftOutlined,
    RotateRightOutlined,
    ScanOutlined,
    SwapOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import {
    analyzeCanvasImageQuality,
    canvasToFile,
    loadImageFileToCanvas,
    transformCanvasForOcr,
    type ImageQualityReport,
} from '@/lib/annual-procurement/image-quality';
import { runSmartLocalOcr } from '@/lib/annual-procurement/ocr-client';

const { Text } = Typography;

export interface CameraEnhancedResult {
    originalFile: File;
    ocrReadyFile: File;
    quality: ImageQualityReport;
    quickOcr?: {
        confidence: number;
        text: string;
        lineCount: number;
    };
}

interface CameraCaptureAndEnhanceModalProps {
    open: boolean;
    onClose: () => void;
    onConfirm: (result: CameraEnhancedResult) => void;
    enableQuickOcrTest?: boolean;
}

export default function CameraCaptureAndEnhanceModal({
    open,
    onClose,
    onConfirm,
    enableQuickOcrTest = true,
}: CameraCaptureAndEnhanceModalProps) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const fallbackInputRef = useRef<HTMLInputElement | null>(null);
    const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);

    const [stage, setStage] = useState<'CAMERA' | 'REVIEW'>('CAMERA');
    const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
    const [cameraError, setCameraError] = useState<string | null>(null);
    const [cameraReady, setCameraReady] = useState(false);

    const [liveQuality, setLiveQuality] = useState<ImageQualityReport | null>(null);
    const [reviewQuality, setReviewQuality] = useState<ImageQualityReport | null>(null);

    const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
    const [enhanceScan, setEnhanceScan] = useState<boolean>(true);
    const [reviewPreviewUrl, setReviewPreviewUrl] = useState<string | null>(null);

    const [testingOcr, setTestingOcr] = useState(false);
    const [ocrTestProgress, setOcrTestProgress] = useState(0);
    const [quickOcr, setQuickOcr] = useState<{
        confidence: number;
        text: string;
        lineCount: number;
    } | null>(null);
    const [confirming, setConfirming] = useState(false);

    const stopCamera = useCallback(() => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        }
        setCameraReady(false);
    }, []);

    const startCamera = useCallback(async () => {
        stopCamera();
        setCameraError(null);

        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
            setCameraError(
                'Trình duyệt không cho phép mở Camera trực tiếp (thường do đang chạy HTTP thay vì HTTPS/localhost). Anh/chị hãy bấm nút "Mở Camera điện thoại / Chọn ảnh" bên dưới.'
            );
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: { ideal: facingMode },
                    width: { ideal: 1920 },
                    height: { ideal: 1080 },
                },
                audio: false,
            });
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
                setCameraReady(true);
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Không truy cập được Camera';
            setCameraError(
                `Không mở được Camera trực tiếp (${msg}). Hãy cấp quyền Camera hoặc dùng nút "Mở Camera điện thoại / Chọn ảnh".`
            );
        }
    }, [facingMode, stopCamera]);

    // Bật camera khi mở modal ở stage CAMERA
    useEffect(() => {
        if (!open) {
            stopCamera();
            setStage('CAMERA');
            setQuickOcr(null);
            setRotationDeg(0);
            setLiveQuality(null);
            setReviewQuality(null);
            return;
        }
        if (stage === 'CAMERA') {
            startCamera();
        } else {
            stopCamera();
        }
        return () => stopCamera();
    }, [open, stage, startCamera, stopCamera]);

    // Đo chất lượng ảnh real-time mỗi 450ms trên luồng Camera
    useEffect(() => {
        if (!open || stage !== 'CAMERA' || !cameraReady) return;

        const timer = setInterval(() => {
            const video = videoRef.current;
            if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.drawImage(video, 0, 0);
            setLiveQuality(analyzeCanvasImageQuality(canvas));
        }, 450);

        return () => clearInterval(timer);
    }, [open, stage, cameraReady]);

    // Render lại ảnh xem trước & chấm điểm khi xoay hoặc bật/tắt Scan Đen-Trắng
    const updateReviewPreview = useCallback(
        (deg: 0 | 90 | 180 | 270, scan: boolean) => {
            const base = baseCanvasRef.current;
            if (!base) return;
            const rotatedOriginal = transformCanvasForOcr(base, { rotationDeg: deg, enhanceScan: false });
            setReviewQuality(analyzeCanvasImageQuality(rotatedOriginal));

            const displayCanvas = scan
                ? transformCanvasForOcr(base, { rotationDeg: deg, enhanceScan: true })
                : rotatedOriginal;
            setReviewPreviewUrl(displayCanvas.toDataURL('image/jpeg', 0.92));
        },
        []
    );

    useEffect(() => {
        if (stage === 'REVIEW') {
            updateReviewPreview(rotationDeg, enhanceScan);
        }
    }, [stage, rotationDeg, enhanceScan, updateReviewPreview]);

    const handleCaptureFrame = () => {
        const video = videoRef.current;
        if (!video || video.videoWidth === 0) {
            message.warning('Camera chưa sẵn sàng');
            return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0);
        baseCanvasRef.current = canvas;
        setRotationDeg(0);
        setQuickOcr(null);
        setStage('REVIEW');
    };

    const handleFallbackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
            const canvas = await loadImageFileToCanvas(file);
            baseCanvasRef.current = canvas;
            setRotationDeg(0);
            setQuickOcr(null);
            setStage('REVIEW');
        } catch {
            message.error('Không đọc được tệp ảnh vừa chọn');
        }
    };

    const handleRunQuickOcrTest = async () => {
        const base = baseCanvasRef.current;
        if (!base) return;
        setTestingOcr(true);
        setOcrTestProgress(10);
        try {
            // Giữ ảnh đã xoay chưa nén threshold cứng để runSmartLocalOcr tự phát hiện lưới bảng & khử sắc đỏ
            const rotatedCanvas = transformCanvasForOcr(base, {
                rotationDeg,
                enhanceScan: false,
            });
            const ocrFile = await canvasToFile(rotatedCanvas, 'ocr-test.png', 'image/png', 1);
            const out = await runSmartLocalOcr(ocrFile, (prog) => {
                setOcrTestProgress(prog.percent);
            });
            setQuickOcr({
                confidence: out.confidence,
                text: out.text,
                lineCount: out.lineCount,
            });
            if (out.confidence >= 65 && out.lineCount >= 2) {
                message.success(`OCR đọc thử đạt ${out.confidence}% (${out.lineCount} dòng) — Rất tốt!`);
            } else {
                message.warning(`Độ tin cậy OCR mới đạt ${out.confidence}% — nên kiểm tra lại độ nét hoặc chụp gần hơn.`);
            }
        } catch {
            message.error('Lỗi khi chạy kiểm tra đọc thử OCR');
        } finally {
            setTestingOcr(false);
            setOcrTestProgress(0);
        }
    };

    const handleConfirmImage = async () => {
        const base = baseCanvasRef.current;
        if (!base || !reviewQuality) return;
        setConfirming(true);
        try {
            const rotatedOriginal = transformCanvasForOcr(base, {
                rotationDeg,
                enhanceScan: false,
            });
            const ocrCanvas = transformCanvasForOcr(base, {
                rotationDeg,
                enhanceScan,
            });
            const ts = Date.now();
            const [originalFile, ocrReadyFile] = await Promise.all([
                canvasToFile(rotatedOriginal, `scan-goc-${ts}.jpg`),
                canvasToFile(ocrCanvas, `scan-ocr-${ts}.jpg`),
            ]);
            onConfirm({
                originalFile,
                ocrReadyFile,
                quality: reviewQuality,
                quickOcr: quickOcr || undefined,
            });
            onClose();
        } finally {
            setConfirming(false);
        }
    };

    const renderQualityTag = (report: ImageQualityReport | null) => {
        if (!report) return <Tag>Đang phân tích khung hình...</Tag>;
        if (report.status === 'GOOD') {
            return (
                <Tag color="green" icon={<CheckCircleOutlined />} className="text-sm py-0.5 px-2.5">
                    {report.statusLabel} ({report.score}/100)
                </Tag>
            );
        }
        if (report.status === 'WARN') {
            return (
                <Tag color="gold" icon={<ExclamationCircleOutlined />} className="text-sm py-0.5 px-2.5">
                    {report.statusLabel} ({report.score}/100)
                </Tag>
            );
        }
        return (
            <Tag color="red" icon={<CloseCircleOutlined />} className="text-sm py-0.5 px-2.5">
                {report.statusLabel} ({report.score}/100)
            </Tag>
        );
    };

    return (
        <Modal
            open={open}
            onCancel={onClose}
            width={920}
            title={
                <Space>
                    <CameraOutlined />
                    <span>Chụp bản giấy trực tiếp & Kiểm tra chất lượng đạt chuẩn OCR</span>
                </Space>
            }
            footer={null}
            destroyOnHidden
        >
            <input
                ref={fallbackInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handleFallbackFile}
            />

            {stage === 'CAMERA' ? (
                <div className="space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        {renderQualityTag(liveQuality)}
                        <Space>
                            <Button
                                size="small"
                                icon={<SwapOutlined />}
                                onClick={() =>
                                    setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                                }
                            >
                                Đổi Camera
                            </Button>
                            <Button
                                size="small"
                                icon={<UploadOutlined />}
                                onClick={() => fallbackInputRef.current?.click()}
                            >
                                Mở Camera điện thoại / Chọn ảnh
                            </Button>
                        </Space>
                    </div>

                    {cameraError ? (
                        <Alert
                            type="warning"
                            showIcon
                            message="Không thể mở luồng Camera nhúng"
                            description={
                                <div className="space-y-2">
                                    <div>{cameraError}</div>
                                    <Button
                                        type="primary"
                                        icon={<CameraOutlined />}
                                        onClick={() => fallbackInputRef.current?.click()}
                                    >
                                        Chụp bằng ứng dụng Camera / Chọn ảnh từ máy
                                    </Button>
                                </div>
                            }
                        />
                    ) : (
                        <div className="relative bg-black rounded-lg overflow-hidden flex justify-center items-center min-h-[360px] max-h-[60vh]">
                            <video
                                ref={videoRef}
                                playsInline
                                muted
                                className="max-h-[60vh] w-auto object-contain"
                            />
                            {/* Khung viền căn lề tờ giấy */}
                            <div
                                className={`pointer-events-none absolute inset-6 border-2 border-dashed rounded-md ${
                                    liveQuality?.status === 'GOOD'
                                        ? 'border-green-400'
                                        : liveQuality?.status === 'WARN'
                                        ? 'border-amber-400'
                                        : 'border-red-400'
                                }`}
                            />
                        </div>
                    )}

                    {/* Thanh chỉ số live */}
                    {liveQuality && (
                        <Card size="small" className="bg-slate-50">
                            <Row gutter={[12, 8]}>
                                <Col xs={12} md={6}>
                                    <div className="text-xs text-slate-500">Độ sắc nét (Chống rung)</div>
                                    <Progress
                                        percent={liveQuality.sharpnessScore}
                                        size="small"
                                        status={liveQuality.sharpnessScore >= 55 ? 'success' : 'exception'}
                                    />
                                </Col>
                                <Col xs={12} md={6}>
                                    <div className="text-xs text-slate-500">Ánh sáng</div>
                                    <Progress
                                        percent={liveQuality.brightnessScore}
                                        size="small"
                                        status={liveQuality.brightnessScore >= 65 ? 'success' : 'exception'}
                                    />
                                </Col>
                                <Col xs={12} md={6}>
                                    <div className="text-xs text-slate-500">Độ tương phản chữ</div>
                                    <Progress
                                        percent={liveQuality.contrastScore}
                                        size="small"
                                        status={liveQuality.contrastScore >= 55 ? 'success' : 'normal'}
                                    />
                                </Col>
                                <Col xs={12} md={6}>
                                    <div className="text-xs text-slate-500">Độ phân giải</div>
                                    <Tag color={liveQuality.resolutionOk ? 'green' : 'orange'}>
                                        {liveQuality.width} × {liveQuality.height}
                                    </Tag>
                                </Col>
                            </Row>
                            {liveQuality.issues.length > 0 && (
                                <div className="text-xs text-amber-700 mt-2">
                                    Gợi ý: {liveQuality.issues.join(' • ')}
                                </div>
                            )}
                        </Card>
                    )}

                    <div className="flex justify-end gap-2">
                        <Button onClick={onClose}>Hủy</Button>
                        <Button
                            type="primary"
                            size="large"
                            icon={<CameraOutlined />}
                            disabled={!cameraReady}
                            onClick={handleCaptureFrame}
                        >
                            {liveQuality?.status === 'GOOD'
                                ? 'Chụp ngay (Đạt chuẩn OCR)'
                                : 'Chụp ảnh này'}
                        </Button>
                    </div>
                </div>
            ) : (
                <div className="space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        {renderQualityTag(reviewQuality)}
                        <Space wrap>
                            <Button
                                size="small"
                                icon={<RotateLeftOutlined />}
                                onClick={() =>
                                    setRotationDeg((d) => (((d + 270) % 360) as 0 | 90 | 180 | 270))
                                }
                            >
                                Xoay trái 90°
                            </Button>
                            <Button
                                size="small"
                                icon={<RotateRightOutlined />}
                                onClick={() =>
                                    setRotationDeg((d) => (((d + 90) % 360) as 0 | 90 | 180 | 270))
                                }
                            >
                                Xoay phải 90°
                            </Button>
                            <Space size={6}>
                                <Switch
                                    size="small"
                                    checked={enhanceScan}
                                    onChange={(v) => {
                                        setEnhanceScan(v);
                                        setQuickOcr(null);
                                    }}
                                />
                                <Text className="text-xs font-medium">Tăng nét Scan Đen-Trắng</Text>
                            </Space>
                        </Space>
                    </div>

                    <Row gutter={[16, 12]}>
                        <Col xs={24} md={14}>
                            <div className="border rounded-lg bg-slate-100 p-2 flex justify-center items-center max-h-[430px] overflow-auto">
                                {reviewPreviewUrl && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={reviewPreviewUrl}
                                        alt="Ảnh kiểm tra chất lượng"
                                        className="max-h-[400px] w-auto object-contain"
                                    />
                                )}
                            </div>
                        </Col>

                        <Col xs={24} md={10} className="space-y-3">
                            {reviewQuality && (
                                <Card size="small" title="Đánh giá ảnh chụp">
                                    <div className="space-y-2 text-xs">
                                        <div className="flex justify-between">
                                            <span>Độ sắc nét:</span>
                                            <Text strong>{reviewQuality.sharpnessScore}/100</Text>
                                        </div>
                                        <div className="flex justify-between">
                                            <span>Ánh sáng:</span>
                                            <Text strong>{reviewQuality.brightnessScore}/100</Text>
                                        </div>
                                        <div className="flex justify-between">
                                            <span>Tương phản chữ:</span>
                                            <Text strong>{reviewQuality.contrastScore}/100</Text>
                                        </div>
                                        <div className="flex justify-between">
                                            <span>Kích thước:</span>
                                            <Text strong>
                                                {reviewQuality.width} × {reviewQuality.height}
                                            </Text>
                                        </div>
                                    </div>
                                    {reviewQuality.issues.length > 0 && (
                                        <Alert
                                            className="mt-2"
                                            type={reviewQuality.status === 'POOR' ? 'error' : 'warning'}
                                            showIcon
                                            message={reviewQuality.issues[0]}
                                        />
                                    )}
                                </Card>
                            )}

                            {enableQuickOcrTest && (
                                <Card size="small" title="Kiểm chứng OCR đọc thử">
                                    <Space direction="vertical" className="w-full" size={8}>
                                        <Button
                                            block
                                            icon={<ScanOutlined />}
                                            loading={testingOcr}
                                            onClick={handleRunQuickOcrTest}
                                        >
                                            Chạy đọc thử OCR kiểm tra ngay
                                        </Button>
                                        {testingOcr && (
                                            <Progress percent={ocrTestProgress} size="small" status="active" />
                                        )}
                                        {quickOcr && (
                                            <Alert
                                                type={
                                                    quickOcr.confidence >= 65 && quickOcr.lineCount >= 3
                                                        ? 'success'
                                                        : 'warning'
                                                }
                                                showIcon
                                                message={`Độ tin cậy OCR: ${quickOcr.confidence}% (${quickOcr.lineCount} dòng)`}
                                                description={
                                                    <div className="max-h-28 overflow-y-auto text-xs whitespace-pre-wrap mt-1 bg-white p-1.5 rounded border">
                                                        {quickOcr.text.slice(0, 350) || '(Không đọc được chữ)'}
                                                    </div>
                                                }
                                            />
                                        )}
                                    </Space>
                                </Card>
                            )}
                        </Col>
                    </Row>

                    <div className="flex justify-between flex-wrap gap-2 pt-2">
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={() => {
                                setQuickOcr(null);
                                setStage('CAMERA');
                            }}
                        >
                            Chụp lại
                        </Button>
                        <Space>
                            <Button onClick={onClose}>Đóng</Button>
                            <Button
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                loading={confirming}
                                onClick={handleConfirmImage}
                            >
                                Dùng ảnh này
                            </Button>
                        </Space>
                    </div>
                </div>
            )}
        </Modal>
    );
}

