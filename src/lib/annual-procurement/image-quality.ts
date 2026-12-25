export type ImageQualityStatus = 'GOOD' | 'WARN' | 'POOR';

export interface ImageQualityReport {
    score: number;
    status: ImageQualityStatus;
    statusLabel: string;
    width: number;
    height: number;
    resolutionOk: boolean;
    sharpnessVariance: number;
    sharpnessScore: number;
    meanBrightness: number;
    brightnessScore: number;
    glareRatio: number;
    contrastSpread: number;
    contrastScore: number;
    issues: string[];
}

/**
 * Đánh giá chất lượng ảnh chụp văn bản/bảng biểu ngay trên Canvas trình duyệt:
 * - Độ nét (Laplacian 3x3 variance) -> phát hiện rung tay / out nét
 * - Độ sáng & tỷ lệ lóa -> phát hiện thiếu sáng / chói đèn
 * - Độ tương phản P95-P05 -> phát hiện chữ mờ nhạt
 * - Độ phân giải -> đảm bảo đủ pixel cho OCR tiếng Việt
 */
export function analyzeCanvasImageQuality(sourceCanvas: HTMLCanvasElement): ImageQualityReport {
    const origW = sourceCanvas.width;
    const origH = sourceCanvas.height;
    const maxDim = Math.max(origW, origH);
    const minDim = Math.min(origW, origH);
    const resolutionOk = maxDim >= 1000 && minDim >= 650;

    // Thu mẫu về cạnh dài ~480px để tính trong ~5-12ms (phù hợp real-time camera)
    const sampleScale = maxDim > 480 ? 480 / maxDim : 1;
    const w = Math.max(32, Math.round(origW * sampleScale));
    const h = Math.max(32, Math.round(origH * sampleScale));

    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = w;
    sampleCanvas.height = h;
    const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
        return {
            score: 0,
            status: 'POOR',
            statusLabel: 'Không đọc được khung hình',
            width: origW,
            height: origH,
            resolutionOk,
            sharpnessVariance: 0,
            sharpnessScore: 0,
            meanBrightness: 0,
            brightnessScore: 0,
            glareRatio: 0,
            contrastSpread: 0,
            contrastScore: 0,
            issues: ['Trình duyệt không hỗ trợ Canvas 2D'],
        };
    }

    ctx.drawImage(sourceCanvas, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h).data;
    const totalPixels = w * h;
    const gray = new Float32Array(totalPixels);
    const hist = new Uint32Array(256);

    let sumLuma = 0;
    let glarePixels = 0;

    for (let i = 0; i < totalPixels; i++) {
        const idx = i * 4;
        const luma = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
        gray[i] = luma;
        sumLuma += luma;
        const bin = Math.min(255, Math.max(0, Math.round(luma)));
        hist[bin] += 1;
        if (luma >= 248) glarePixels += 1;
    }

    const meanBrightness = sumLuma / totalPixels;
    const glareRatio = glarePixels / totalPixels;

    // Tính P05 và P95 để đánh giá độ tương phản chữ-nền
    let acc = 0;
    let p05 = 0;
    let p95 = 255;
    const target05 = totalPixels * 0.05;
    const target95 = totalPixels * 0.95;
    let found05 = false;
    for (let b = 0; b < 256; b++) {
        acc += hist[b];
        if (!found05 && acc >= target05) {
            p05 = b;
            found05 = true;
        }
        if (acc >= target95) {
            p95 = b;
            break;
        }
    }
    const contrastSpread = p95 - p05;

    // Laplacian 3x3 trên vùng trung tâm (bỏ 10% rìa ngoài để tập trung vào tờ giấy)
    const xStart = Math.max(1, Math.floor(w * 0.1));
    const xEnd = Math.min(w - 1, Math.floor(w * 0.9));
    const yStart = Math.max(1, Math.floor(h * 0.1));
    const yEnd = Math.min(h - 1, Math.floor(h * 0.9));

    let lapSum = 0;
    let lapSqSum = 0;
    let lapCount = 0;

    for (let y = yStart; y < yEnd; y++) {
        const rowOffset = y * w;
        for (let x = xStart; x < xEnd; x++) {
            const p = rowOffset + x;
            const lap =
                gray[p - w] +
                gray[p + w] +
                gray[p - 1] +
                gray[p + 1] -
                4 * gray[p];
            lapSum += lap;
            lapSqSum += lap * lap;
            lapCount += 1;
        }
    }

    const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
    const sharpnessVariance = lapCount > 0 ? Math.max(0, lapSqSum / lapCount - lapMean * lapMean) : 0;

    // Quy đổi điểm 0..100
    const sharpnessScore = Math.min(100, Math.round((sharpnessVariance / 320) * 100));

    let brightnessScore = 100;
    if (meanBrightness < 75) {
        brightnessScore = Math.max(10, Math.round((meanBrightness / 75) * 70));
    } else if (meanBrightness > 225) {
        brightnessScore = Math.max(20, Math.round(((255 - meanBrightness) / 30) * 70));
    }
    if (glareRatio > 0.35) {
        brightnessScore = Math.min(brightnessScore, 45);
    }

    const contrastScore = Math.min(100, Math.round((contrastSpread / 145) * 100));
    const resScore = resolutionOk ? 100 : maxDim >= 800 ? 65 : 35;

    const totalScore = Math.round(
        sharpnessScore * 0.45 +
        brightnessScore * 0.25 +
        contrastScore * 0.20 +
        resScore * 0.10
    );

    const issues: string[] = [];
    if (sharpnessVariance < 110) {
        issues.push('Ảnh bị mờ / rung tay — hãy giữ chắc máy và lấy nét lại vào chữ');
    } else if (sharpnessVariance < 180) {
        issues.push('Độ nét chữ hơi thấp — nên đưa camera lại gần tờ giấy hơn một chút');
    }

    if (meanBrightness < 75) {
        issues.push('Ảnh thiếu sáng — bật thêm đèn hoặc hướng ra chỗ sáng');
    } else if (meanBrightness > 225 || glareRatio > 0.35) {
        issues.push('Ảnh bị lóa ánh sáng — nghiêng nhẹ máy tránh bóng đèn chiếu thẳng');
    }

    if (contrastSpread < 65) {
        issues.push('Độ tương phản chữ – nền thấp, nên bật bộ lọc "Tăng nét Scan"');
    }

    if (!resolutionOk) {
        issues.push(`Độ phân giải thấp (${origW}×${origH}), khuyên từ 1000px trở lên`);
    }

    let status: ImageQualityStatus = 'GOOD';
    let statusLabel = 'ĐẠT CHUẨN OCR — Sẵn sàng sử dụng';

    if (totalScore < 55 || sharpnessVariance < 95 || meanBrightness < 55) {
        status = 'POOR';
        statusLabel = 'CHƯA ĐẠT — Ảnh mờ/tối, nên chụp lại';
    } else if (totalScore < 75 || issues.length > 0) {
        status = 'WARN';
        statusLabel = 'TẠM ỔN — Có thể dùng hoặc chụp nét hơn';
    }

    return {
        score: totalScore,
        status,
        statusLabel,
        width: origW,
        height: origH,
        resolutionOk,
        sharpnessVariance: Math.round(sharpnessVariance),
        sharpnessScore,
        meanBrightness: Math.round(meanBrightness),
        brightnessScore,
        glareRatio: Number(glareRatio.toFixed(2)),
        contrastSpread: Math.round(contrastSpread),
        contrastScore,
        issues,
    };
}

/**
 * Xoay ảnh và tăng nét chữ (Grayscale + Contrast Stretching P2..P98 + Gamma) cho Tesseract OCR
 */
export function transformCanvasForOcr(
    sourceCanvas: HTMLCanvasElement,
    options: { rotationDeg: 0 | 90 | 180 | 270; enhanceScan: boolean }
): HTMLCanvasElement {
    const { rotationDeg, enhanceScan } = options;
    const swap = rotationDeg === 90 || rotationDeg === 270;
    const outW = swap ? sourceCanvas.height : sourceCanvas.width;
    const outH = swap ? sourceCanvas.width : sourceCanvas.height;

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!ctx) return out;

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    ctx.drawImage(sourceCanvas, -sourceCanvas.width / 2, -sourceCanvas.height / 2);
    ctx.restore();

    if (!enhanceScan) return out;

    const imageData = ctx.getImageData(0, 0, outW, outH);
    const data = imageData.data;
    const totalPixels = outW * outH;
    const hist = new Uint32Array(256);

    for (let i = 0; i < totalPixels; i++) {
        const idx = i * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        // Khử sắc đỏ (gạch chân chính tả Word, dấu mộc đỏ) -> đẩy thành nền sáng
        const luma =
            r - Math.max(g, b) > 28
                ? Math.min(255, Math.round(r))
                : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        hist[Math.min(255, Math.max(0, luma))] += 1;
    }

    // Kéo dãn dải sáng P2 -> 0, P92 -> 255 để nền giấy trắng sạch, chữ đen rõ
    let acc = 0;
    let lowCut = 0;
    let highCut = 255;
    const targetLow = totalPixels * 0.02;
    const targetHigh = totalPixels * 0.90;
    let gotLow = false;
    for (let b = 0; b < 256; b++) {
        acc += hist[b];
        if (!gotLow && acc >= targetLow) {
            lowCut = b;
            gotLow = true;
        }
        if (acc >= targetHigh) {
            highCut = b;
            break;
        }
    }

    const span = Math.max(20, highCut - lowCut);
    for (let i = 0; i < totalPixels; i++) {
        const idx = i * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const luma =
            r - Math.max(g, b) > 28
                ? Math.min(255, r)
                : 0.299 * r + 0.587 * g + 0.114 * b;
        let stretched = ((luma - lowCut) / span) * 255;
        stretched = Math.min(255, Math.max(0, stretched));
        // S-curve nhẹ đẩy vùng sáng về trắng và vùng chữ đậm hơn mà vẫn giữ chi tiết dấu tiếng Việt
        const norm = stretched / 255;
        const boosted = norm < 0.55 ? Math.pow(norm, 1.35) * 255 : Math.min(255, (1 - Math.pow(1 - norm, 1.5)) * 255);
        const val = Math.round(boosted);
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
    }

    ctx.putImageData(imageData, 0, 0);
    return out;
}

function clusterLinePositions(indices: number[], maxGap = 4): number[] {
    if (indices.length === 0) return [];
    const groups: number[][] = [[indices[0]]];
    for (let i = 1; i < indices.length; i++) {
        const prev = groups[groups.length - 1];
        if (indices[i] - prev[prev.length - 1] <= maxGap) {
            prev.push(indices[i]);
        } else {
            groups.push([indices[i]]);
        }
    }
    return groups.map((g) => Math.round(g.reduce((a, b) => a + b, 0) / g.length));
}

function cropAndUpscaleCanvasToBlob(
    src: HTMLCanvasElement,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    scale: number,
    enhanceScan: boolean
): Promise<Blob | null> {
    const cw = Math.max(1, x1 - x0);
    const ch = Math.max(1, y1 - y0);
    const cropped = document.createElement('canvas');
    cropped.width = Math.round(cw * scale);
    cropped.height = Math.round(ch * scale);
    const ctx = cropped.getContext('2d');
    if (!ctx) return Promise.resolve(null);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cropped.width, cropped.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, x0, y0, cw, ch, 0, 0, cropped.width, cropped.height);

    const processed = enhanceScan
        ? transformCanvasForOcr(cropped, { rotationDeg: 0, enhanceScan: true })
        : cropped;

    return new Promise((resolve) => {
        processed.toBlob((blob) => resolve(blob), 'image/png');
    });
}

export interface TableGridOcrRegions {
    detectedGrid: boolean;
    headerBlob: Blob | null;
    footerBlob: Blob | null;
    rows: Array<Array<Blob>>;
    fallbackFullBlob: Blob | null;
}

/**
 * Phát hiện lưới bảng 6-7 cột trên ảnh để cắt từng ô (bỏ đường kẻ & gạch đỏ chính tả)
 * rồi phóng đại 3x giúp Tesseract đọc chính xác hơn nhiều so với đọc nguyên trang bảng.
 */
export async function extractTableGridRegionsFromCanvas(
    sourceCanvas: HTMLCanvasElement
): Promise<TableGridOcrRegions> {
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;

    // Tạo bản grayscale khử sắc đỏ để tìm đường kẻ bảng chính xác
    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const ctx = work.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
        return { detectedGrid: false, headerBlob: null, footerBlob: null, rows: [], fallbackFullBlob: null };
    }
    ctx.drawImage(sourceCanvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const gray = new Uint8Array(w * h);

    for (let i = 0; i < w * h; i++) {
        const idx = i * 4;
        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];
        const luma =
            r - Math.max(g, b) > 28
                ? Math.min(255, r)
                : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        gray[i] = luma;
        d[idx] = luma;
        d[idx + 1] = luma;
        d[idx + 2] = luma;
    }
    ctx.putImageData(imgData, 0, 0);

    // 1. Tìm đường kẻ ngang dài > 42% bề ngang ảnh
    const rawH: number[] = [];
    for (let y = 0; y < h; y++) {
        let darkRun = 0;
        let maxRun = 0;
        const rowOff = y * w;
        for (let x = 0; x < w; x++) {
            if (gray[rowOff + x] < 165) {
                darkRun += 1;
                if (darkRun > maxRun) maxRun = darkRun;
            } else {
                darkRun = 0;
            }
        }
        if (maxRun > w * 0.42) rawH.push(y);
    }
    const hLines = clusterLinePositions(rawH, 4);

    // 2. Tìm đường kẻ dọc trong khoảng chiều cao của bảng
    const topY = hLines[0] ?? 0;
    const botY = hLines[hLines.length - 1] ?? h - 1;
    const tableH = Math.max(1, botY - topY);
    const rawV: number[] = [];
    if (hLines.length >= 3 && tableH > 40) {
        for (let x = 0; x < w; x++) {
            let darkCount = 0;
            for (let y = topY; y <= botY; y++) {
                if (gray[y * w + x] < 165) darkCount += 1;
            }
            if (darkCount > tableH * 0.62) rawV.push(x);
        }
    }
    const vLines = clusterLinePositions(rawV, 4);

    const upscaleFull = w < 1600 ? 2 : 1.3;
    const fallbackFullBlob = await cropAndUpscaleCanvasToBlob(work, 0, 0, w, h, upscaleFull, true);

    if (hLines.length < 3 || vLines.length < 5) {
        return {
            detectedGrid: false,
            headerBlob: null,
            footerBlob: null,
            rows: [],
            fallbackFullBlob,
        };
    }

    const headerBlob =
        topY > 24 ? await cropAndUpscaleCanvasToBlob(work, 0, 0, w, Math.max(20, topY - 2), 2.5, true) : null;
    const footerBlob =
        h - botY > 28
            ? await cropAndUpscaleCanvasToBlob(work, 0, Math.min(h - 1, botY + 3), w, h, 2.5, true)
            : null;

    // Bỏ hàng đầu tiên (hLines[0]..hLines[1] là tiêu đề cột) hoặc giữ toàn bộ nếu không chắc, ở đây bắt đầu từ r=1
    const cellScale = w < 1400 ? 3 : 2;
    const rows: Array<Array<Blob>> = [];
    for (let r = 1; r < hLines.length - 1; r++) {
        const y0 = hLines[r] + 3;
        const y1 = hLines[r + 1] - 3;
        if (y1 - y0 < 10) continue;

        const cells: Blob[] = [];
        for (let c = 0; c < vLines.length - 1; c++) {
            const x0 = vLines[c] + 3;
            const x1 = vLines[c + 1] - 3;
            if (x1 - x0 < 8) continue;
            const blob = await cropAndUpscaleCanvasToBlob(work, x0, y0, x1, y1, cellScale, true);
            if (blob) cells.push(blob);
        }
        if (cells.length >= 4) {
            rows.push(cells);
        }
    }

    return {
        detectedGrid: rows.length > 0,
        headerBlob,
        footerBlob,
        rows,
        fallbackFullBlob,
    };
}

export function loadImageFileToCanvas(file: Blob): Promise<HTMLCanvasElement> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                reject(new Error('Không khởi tạo được Canvas'));
                return;
            }
            ctx.drawImage(img, 0, 0);
            resolve(canvas);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Không đọc được tệp ảnh'));
        };
        img.src = url;
    });
}

export function canvasToFile(
    canvas: HTMLCanvasElement,
    fileName: string,
    mimeType = 'image/jpeg',
    quality = 0.92
): Promise<File> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (!blob) {
                    reject(new Error('Không xuất được ảnh từ Canvas'));
                    return;
                }
                resolve(new File([blob], fileName, { type: mimeType }));
            },
            mimeType,
            quality
        );
    });
}

