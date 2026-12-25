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
    ScissorOutlined,
    SwapOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import {
    analyzeCanvasImageQuality,
    canvasToFile,
    cropCanvasByNormalizedRect,
    loadImageFileToCanvas,
    transformCanvasForOcr,
    type ImageQualityReport,
    type NormalizedCropRect,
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
    initialFile?: File | null;
}

type CropDragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const FULL_CROP: NormalizedCropRect = { x: 0, y: 0, w: 1, h: 1 };

export default function CameraCaptureAndEnhanceModal({
    open,
    onClose,
    onConfirm,
    enableQuickOcrTest = true,
    initialFile = null,
}: CameraCaptureAndEnhanceModalProps) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const fallbackInputRef = useRef<HTMLInputElement | null>(null);
    const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const cropBoxRef = useRef<HTMLDivElement | null>(null);
    const dragStateRef = useRef<{
        mode: CropDragMode;
        startX: number;
        startY: number;
        startRect: NormalizedCropRect;
    } | null>(null);

    const [stage, setStage] = useState<'CAMERA' | 'REVIEW'>('CAMERA');
    const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
    const [cameraError, setCameraError] = useState<string | null>(null);
    const [cameraReady, setCameraReady] = useState(false);

    const [liveQuality, setLiveQuality] = useState<ImageQualityReport | null>(null);
    const [reviewQuality, setReviewQuality] = useState<ImageQualityReport | null>(null);

    const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
    const [enhanceScan, setEnhanceScan] = useState<boolean>(false);
    const [cropRect, setCropRect] = useState<NormalizedCropRect>(FULL_CROP);
    const [reviewPreviewUrl, setReviewPreviewUrl] = useState<string | null>(null);
    const [croppedDimensions, setCroppedDimensions] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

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

    // Bật camera khi mở modal ở stage CAMERA, hoặc load thẳng file nếu có initialFile
    useEffect(() => {
        if (!open) {
            stopCamera();
            setStage('CAMERA');
            setQuickOcr(null);
            setRotationDeg(0);
            setCropRect(FULL_CROP);
            setLiveQuality(null);
            setReviewQuality(null);
            return;
        }

        if (initialFile) {
            stopCamera();
            loadImageFileToCanvas(initialFile)
                .then((canvas) => {
                    baseCanvasRef.current = canvas;
                    setRotationDeg(0);
                    setCropRect(FULL_CROP);
                    setQuickOcr(null);
                    setStage('REVIEW');
                })
                .catch(() => {
                    message.error('Không đọc được tệp ảnh để cắt');
                });
            return;
        }

        if (stage === 'CAMERA') {
            startCamera();
        } else {
            stopCamera();
        }
        return () => stopCamera();
    }, [open, initialFile, stage, startCamera, stopCamera]);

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

    // Render lại ảnh xem trước & chấm điểm theo vùng cắt khi xoay / kéo crop / bật Scan
    const updateReviewPreview = useCallback(
        (deg: 0 | 90 | 180 | 270, scan: boolean, rect: NormalizedCropRect) => {
            const base = baseCanvasRef.current;
            if (!base) return;
            const rotatedOriginal = transformCanvasForOcr(base, { rotationDeg: deg, enhanceScan: false });
            const croppedForQuality = cropCanvasByNormalizedRect(rotatedOriginal, rect);
            setReviewQuality(analyzeCanvasImageQuality(croppedForQuality));
            setCroppedDimensions({ w: croppedForQuality.width, h: croppedForQuality.height });

            const displayCanvas = scan
                ? transformCanvasForOcr(base, { rotationDeg: deg, enhanceScan: true })
                : rotatedOriginal;
            setReviewPreviewUrl(displayCanvas.toDataURL('image/jpeg', 0.92));
        },
        []
    );

    useEffect(() => {
        if (stage === 'REVIEW') {
            updateReviewPreview(rotationDeg, enhanceScan, cropRect);
        }
    }, [stage, rotationDeg, enhanceScan, cropRect, updateReviewPreview]);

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
        setCropRect(FULL_CROP);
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
            setCropRect(FULL_CROP);
            setQuickOcr(null);
            setStage('REVIEW');
        } catch {
            message.error('Không đọc được tệp ảnh vừa chọn');
        }
    };

    const handleCropPointerDown = (mode: CropDragMode, e: React.PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        dragStateRef.current = {
            mode,
            startX: e.clientX,
            startY: e.clientY,
            startRect: { ...cropRect },
        };
    };

    const handleCropPointerMove = (e: React.PointerEvent) => {
        const st = dragStateRef.current;
        const box = cropBoxRef.current;
        if (!st || !box) return;
        const rect = box.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        const dx = (e.clientX - st.startX) / rect.width;
        const dy = (e.clientY - st.startY) / rect.height;
        const minSize = 0.12;
        const s = st.startRect;
        let next: NormalizedCropRect = { ...s };

        if (st.mode === 'move') {
            next.x = Math.min(1 - s.w, Math.max(0, s.x + dx));
            next.y = Math.min(1 - s.h, Math.max(0, s.y + dy));
        } else if (st.mode === 'nw') {
            const maxX = s.x + s.w - minSize;
            const maxY = s.y + s.h - minSize;
            const nx = Math.min(maxX, Math.max(0, s.x + dx));
            const ny = Math.min(maxY, Math.max(0, s.y + dy));
            next = { x: nx, y: ny, w: s.x + s.w - nx, h: s.y + s.h - ny };
        } else if (st.mode === 'ne') {
            const maxY = s.y + s.h - minSize;
            const nw = Math.min(1 - s.x, Math.max(minSize, s.w + dx));
            const ny = Math.min(maxY, Math.max(0, s.y + dy));
            next = { x: s.x, y: ny, w: nw, h: s.y + s.h - ny };
        } else if (st.mode === 'sw') {
            const maxX = s.x + s.w - minSize;
            const nx = Math.min(maxX, Math.max(0, s.x + dx));
            const nh = Math.min(1 - s.y, Math.max(minSize, s.h + dy));
            next = { x: nx, y: s.y, w: s.x + s.w - nx, h: nh };
        } else if (st.mode === 'se') {
            const nw = Math.min(1 - s.x, Math.max(minSize, s.w + dx));
            const nh = Math.min(1 - s.y, Math.max(minSize, s.h + dy));
            next = { x: s.x, y: s.y, w: nw, h: nh };
        }

        setCropRect(next);
    };

    const handleCropPointerUp = () => {
        if (dragStateRef.current) {
            dragStateRef.current = null;
            setQuickOcr(null);
        }
    };

    const handleRunQuickOcrTest = async () => {
        const base = baseCanvasRef.current;
        if (!base) return;
        setTestingOcr(true);
        setOcrTestProgress(10);
        try {
            // Xoay + Cắt đúng vùng chọn (chưa nén threshold cứng) để runSmartLocalOcr phát hiện lưới bảng tối ưu
            const rotatedCanvas = transformCanvasForOcr(base, {
                rotationDeg,
                enhanceScan: false,
            });
            const croppedCanvas = cropCanvasByNormalizedRect(rotatedCanvas, cropRect);
            const ocrFile = await canvasToFile(croppedCanvas, 'ocr-test.png', 'image/png', 1);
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
                message.warning(`Độ tin cậy OCR mới đạt ${out.confidence}% — hãy kéo khung cắt gọn vào bảng hơn hoặc kiểm tra độ nét.`);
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
            const croppedForOcr = cropCanvasByNormalizedRect(rotatedOriginal, cropRect);
            const ts = Date.now();
            const [originalFile, ocrReadyFile] = await Promise.all([
                canvasToFile(rotatedOriginal, `scan-goc-${ts}.jpg`),
                canvasToFile(croppedForOcr, `scan-crop-${ts}.png`, 'image/png', 1),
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
                            title="Không thể mở luồng Camera nhúng"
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
                                onClick={() => {
                                    setRotationDeg((d) => (((d + 270) % 360) as 0 | 90 | 180 | 270));
                                    setCropRect(FULL_CROP);
                                    setQuickOcr(null);
                                }}
                            >
                                Xoay trái 90°
                            </Button>
                            <Button
                                size="small"
                                icon={<RotateRightOutlined />}
                                onClick={() => {
                                    setRotationDeg((d) => (((d + 90) % 360) as 0 | 90 | 180 | 270));
                                    setCropRect(FULL_CROP);
                                    setQuickOcr(null);
                                }}
                            >
                                Xoay phải 90°
                            </Button>
                            <Button
                                size="small"
                                icon={<ScissorOutlined />}
                                onClick={() => {
                                    setCropRect(FULL_CROP);
                                    setQuickOcr(null);
                                }}
                            >
                                Đặt lại toàn ảnh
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
                                <Text className="text-xs font-medium">Xem thử Scan Đen-Trắng</Text>
                            </Space>
                        </Space>
                    </div>

                    <Alert
                        type="info"
                        showIcon
                        className="py-1.5"
                        title="Mẹo: Hãy kéo 4 góc xanh dương bao trọn từ dòng TÊN KHOA/PHÒNG phía trên đến hết phần CHỮ KÝ phía dưới (chỉ bỏ mặt bàn và bóng tối xung quanh)."
                    />

                    <Row gutter={[16, 12]}>
                        <Col xs={24} md={14}>
                            <div className="border rounded-lg bg-slate-900 p-2 flex justify-center items-center select-none">
                                {reviewPreviewUrl && (
                                    <div
                                        ref={cropBoxRef}
                                        className="relative inline-block touch-none"
                                        onPointerMove={handleCropPointerMove}
                                        onPointerUp={handleCropPointerUp}
                                        onPointerCancel={handleCropPointerUp}
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={reviewPreviewUrl}
                                            alt="Ảnh kiểm tra & cắt vùng đọc"
                                            draggable={false}
                                            className="max-h-[420px] w-auto block object-contain pointer-events-none"
                                        />

                                        {/* Lớp tối 4 phía ngoài khung cắt */}
                                        <div
                                            className="absolute inset-x-0 top-0 bg-black/45 pointer-events-none"
                                            style={{ height: `${cropRect.y * 100}%` }}
                                        />
                                        <div
                                            className="absolute inset-x-0 bottom-0 bg-black/45 pointer-events-none"
                                            style={{ height: `${(1 - cropRect.y - cropRect.h) * 100}%` }}
                                        />
                                        <div
                                            className="absolute left-0 bg-black/45 pointer-events-none"
                                            style={{
                                                top: `${cropRect.y * 100}%`,
                                                height: `${cropRect.h * 100}%`,
                                                width: `${cropRect.x * 100}%`,
                                            }}
                                        />
                                        <div
                                            className="absolute right-0 bg-black/45 pointer-events-none"
                                            style={{
                                                top: `${cropRect.y * 100}%`,
                                                height: `${cropRect.h * 100}%`,
                                                width: `${(1 - cropRect.x - cropRect.w) * 100}%`,
                                            }}
                                        />

                                        {/* Khung vùng cắt kéo di chuyển & 4 góc */}
                                        <div
                                            className="absolute border-2 border-sky-400 cursor-move"
                                            style={{
                                                left: `${cropRect.x * 100}%`,
                                                top: `${cropRect.y * 100}%`,
                                                width: `${cropRect.w * 100}%`,
                                                height: `${cropRect.h * 100}%`,
                                            }}
                                            onPointerDown={(e) => handleCropPointerDown('move', e)}
                                        >
                                            <div
                                                className="absolute -left-2 -top-2 w-4 h-4 bg-sky-500 border-2 border-white rounded-sm cursor-nwse-resize"
                                                onPointerDown={(e) => handleCropPointerDown('nw', e)}
                                            />
                                            <div
                                                className="absolute -right-2 -top-2 w-4 h-4 bg-sky-500 border-2 border-white rounded-sm cursor-nesw-resize"
                                                onPointerDown={(e) => handleCropPointerDown('ne', e)}
                                            />
                                            <div
                                                className="absolute -left-2 -bottom-2 w-4 h-4 bg-sky-500 border-2 border-white rounded-sm cursor-nesw-resize"
                                                onPointerDown={(e) => handleCropPointerDown('sw', e)}
                                            />
                                            <div
                                                className="absolute -right-2 -bottom-2 w-4 h-4 bg-sky-500 border-2 border-white rounded-sm cursor-nwse-resize"
                                                onPointerDown={(e) => handleCropPointerDown('se', e)}
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        </Col>

                        <Col xs={24} md={10} className="space-y-3">
                            {reviewQuality && (
                                <Card size="small" title="Đánh giá vùng ảnh đang chọn">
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
                                            <span>Kích thước vùng cắt:</span>
                                            <Text strong>
                                                {croppedDimensions.w || reviewQuality.width} ×{' '}
                                                {croppedDimensions.h || reviewQuality.height}
                                            </Text>
                                        </div>
                                    </div>
                                    {reviewQuality.issues.length > 0 && (
                                        <Alert
                                            className="mt-2"
                                            type={reviewQuality.status === 'POOR' ? 'error' : 'warning'}
                                            showIcon
                                            title={reviewQuality.issues[0]}
                                        />
                                    )}
                                </Card>
                            )}

                            {enableQuickOcrTest && (
                                <Card size="small" title="Kiểm chứng OCR đọc thử">
                                    <div className="flex flex-col gap-2 w-full">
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
                                                title={`Độ tin cậy OCR: ${quickOcr.confidence}% (${quickOcr.lineCount} dòng)`}
                                                description={
                                                    <div className="max-h-28 overflow-y-auto text-xs whitespace-pre-wrap mt-1 bg-white p-1.5 rounded border">
                                                        {quickOcr.text.slice(0, 350) || '(Không đọc được chữ)'}
                                                    </div>
                                                }
                                            />
                                        )}
                                    </div>
                                </Card>
                            )}
                        </Col>
                    </Row>

                    <div className="flex justify-between flex-wrap gap-2 pt-2">
                        {initialFile ? (
                            <Button
                                icon={<UploadOutlined />}
                                onClick={() => fallbackInputRef.current?.click()}
                            >
                                Chọn ảnh khác
                            </Button>
                        ) : (
                            <Button
                                icon={<ReloadOutlined />}
                                onClick={() => {
                                    setQuickOcr(null);
                                    setCropRect(FULL_CROP);
                                    setStage('CAMERA');
                                }}
                            >
                                Chụp lại
                            </Button>
                        )}
                        <Space>
                            <Button onClick={onClose}>Đóng</Button>
                            <Button
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                loading={confirming}
                                onClick={handleConfirmImage}
                            >
                                Dùng vùng ảnh này & Đọc
                            </Button>
                        </Space>
                    </div>
                </div>
            )}
        </Modal>
    );
}

