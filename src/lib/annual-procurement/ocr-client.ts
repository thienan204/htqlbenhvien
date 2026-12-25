import {
    extractTableGridRegionsFromCanvas,
    loadImageFileToCanvas,
} from './image-quality';
import { cleanOcrCellText } from './normalize';

export interface SmartOcrProgress {
    statusLabel: string;
    percent: number;
}

export interface SmartOcrOutput {
    text: string;
    confidence: number;
    usedGrid: boolean;
    lineCount: number;
}

/**
 * Chạy Tesseract OCR cục bộ thông minh trên trình duyệt:
 * - Tự phát hiện lưới bảng, xóa gạch chân đỏ & đường kẻ bảng
 * - Phóng đại từng ô 3x -> OCR từng ô để không bao giờ bị nhảy cột hay dính "|"
 * - Nếu ảnh không có lưới bảng rõ -> fallback sang ảnh phóng đại đã khử sắc đỏ & tăng nét
 */
export async function runSmartLocalOcr(
    file: Blob,
    onProgress?: (progress: SmartOcrProgress) => void
): Promise<SmartOcrOutput> {
    onProgress?.({ statusLabel: 'Đang phân tích cấu trúc bảng & khử đường kẻ...', percent: 8 });
    const canvas = await loadImageFileToCanvas(file);
    const grid = await extractTableGridRegionsFromCanvas(canvas);

    onProgress?.({ statusLabel: 'Đang nạp bộ nhận dạng tiếng Việt nội bộ...', percent: 15 });
    const Tesseract = await import('tesseract.js');
    const langPath =
        typeof window !== 'undefined'
            ? `${window.location.origin}/htqlbenhvien/api/annual-procurement/tessdata`
            : undefined;
    const worker = await Tesseract.createWorker('vie', 1, {
        ...(langPath ? { langPath, gzip: true } : {}),
    });

    try {
        if (grid.detectedGrid && grid.rows.length > 0) {
            const parts: string[] = [];
            const confidences: number[] = [];
            const totalSteps =
                (grid.headerBlob ? 1 : 0) +
                grid.rows.reduce((acc, r) => acc + r.length, 0) +
                (grid.footerBlob ? 1 : 0);
            let doneSteps = 0;

            const reportStep = (label: string) => {
                doneSteps += 1;
                const pct = 18 + Math.round((doneSteps / Math.max(1, totalSteps)) * 78);
                onProgress?.({ statusLabel: label, percent: Math.min(96, pct) });
            };

            if (grid.headerBlob) {
                const hdr = await worker.recognize(grid.headerBlob);
                if (hdr.data.text) parts.push(hdr.data.text.trim());
                if (typeof hdr.data.confidence === 'number') confidences.push(hdr.data.confidence);
                reportStep('Đã đọc tiêu đề Khoa & Năm dự trù...');
            }

            for (let rIdx = 0; rIdx < grid.rows.length; rIdx++) {
                const rowBlobs = grid.rows[rIdx];
                const cellTexts: string[] = [];
                for (let cIdx = 0; cIdx < rowBlobs.length; cIdx++) {
                    const cellBlob = rowBlobs[cIdx];
                    if (!cellBlob) {
                        cellTexts.push('');
                        reportStep(`Đang đọc dòng ${rIdx + 1}/${grid.rows.length} (cột ${cIdx + 1})...`);
                        continue;
                    }

                    // Cột STT (0) và Số lượng (3): dùng SINGLE_BLOCK (tránh rớt số khi nằm giữa ô cao) kèm whitelist chỉ nhận chữ số
                    if (cIdx === 0 || cIdx === 3) {
                        await worker.setParameters({
                            tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
                            tessedit_char_whitelist: '0123456789',
                        });
                    } else {
                        await worker.setParameters({
                            tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
                            tessedit_char_whitelist: '',
                        });
                    }

                    const res = await worker.recognize(cellBlob);
                    let cleaned = cleanOcrCellText(res.data.text || '', cIdx);
                    if (cIdx === 2 && res.data.confidence < 45 && cleaned.length <= 4) {
                        cleaned = '';
                    }
                    if (cIdx === 3 && !/\d/.test(res.data.text || '')) {
                        cleaned = '';
                    }
                    cellTexts.push(cleaned);
                    if (cleaned && typeof res.data.confidence === 'number') {
                        confidences.push(res.data.confidence);
                    }
                    reportStep(`Đang đọc dòng ${rIdx + 1}/${grid.rows.length} (cột ${cIdx + 1})...`);
                }
                if (cellTexts.some((t, idx) => idx !== 0 && t.length > 0)) {
                    if (!/^\d+$/.test(cellTexts[0])) {
                        cellTexts[0] = String(rIdx + 1);
                    }
                    parts.push(cellTexts.join('\t'));
                }
            }

            // Trả lại chế độ AUTO cho footerBlob
            await worker.setParameters({
                tessedit_pageseg_mode: Tesseract.PSM.AUTO,
                tessedit_char_whitelist: '',
            });

            if (grid.footerBlob) {
                const ftr = await worker.recognize(grid.footerBlob);
                if (ftr.data.text) parts.push(ftr.data.text.trim());
                reportStep('Đã đọc phần ngày lập & chữ ký...');
            }

            const fullText = parts.filter(Boolean).join('\n');
            const avgConf =
                confidences.length > 0
                    ? Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length)
                    : 0;
            onProgress?.({ statusLabel: 'Hoàn tất bóc tách bảng!', percent: 100 });

            return {
                text: fullText,
                confidence: avgConf,
                usedGrid: true,
                lineCount: grid.rows.length,
            };
        }

        // Fallback nếu không thấy lưới bảng
        const targetBlob = grid.fallbackFullBlob || file;
        onProgress?.({ statusLabel: 'Đang nhận dạng toàn trang đã tăng nét...', percent: 45 });
        const fullRes = await worker.recognize(targetBlob);
        const text = fullRes.data.text || '';
        const lines = text
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
        onProgress?.({ statusLabel: 'Hoàn tất nhận dạng!', percent: 100 });

        return {
            text,
            confidence: Math.round(fullRes.data.confidence || 0),
            usedGrid: false,
            lineCount: lines.length,
        };
    } finally {
        await worker.terminate();
    }
}

