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

function clusterLinePositions(indices: number[], maxGap = 4, maxThickness = 18): number[] {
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
    return groups
        .filter((g) => g[g.length - 1] - g[0] <= maxThickness)
        .map((g) => Math.round(g.reduce((a, b) => a + b, 0) / g.length));
}

function buildIntegralImage(gray: Uint8Array, w: number, h: number): Float64Array {
    const stride = w + 1;
    const integ = new Float64Array(stride * (h + 1));
    for (let y = 0; y < h; y++) {
        let rowSum = 0;
        const grayOff = y * w;
        const prevRowOff = y * stride;
        const curRowOff = (y + 1) * stride;
        for (let x = 0; x < w; x++) {
            rowSum += gray[grayOff + x];
            integ[curRowOff + x + 1] = integ[prevRowOff + x + 1] + rowSum;
        }
    }
    return integ;
}

function computeLocalDarkMap(
    gray: Uint8Array,
    w: number,
    h: number,
    radius: number,
    diffThreshold: number
): Uint8Array {
    const stride = w + 1;
    const integ = buildIntegralImage(gray, w, h);
    const dark = new Uint8Array(w * h);

    for (let y = 0; y < h; y++) {
        const y1 = Math.max(0, y - radius);
        const y2 = Math.min(h - 1, y + radius);
        const r1Off = y1 * stride;
        const r2Off = (y2 + 1) * stride;
        const rowOff = y * w;
        for (let x = 0; x < w; x++) {
            const x1 = Math.max(0, x - radius);
            const x2 = Math.min(w - 1, x + radius);
            const area = (x2 - x1 + 1) * (y2 - y1 + 1);
            const sum =
                integ[r2Off + x2 + 1] -
                integ[r1Off + x2 + 1] -
                integ[r2Off + x1] +
                integ[r1Off + x1];
            const mean = sum / area;
            const v = gray[rowOff + x];
            if (v < mean - diffThreshold && v < 215) {
                dark[rowOff + x] = 1;
            }
        }
    }
    return dark;
}

/**
 * Ước lượng góc nghiêng (-5.5°..+5.5°) bằng Projection Profile Variance trên bản đồ nét tối
 */
function estimateSkewAngle(dark: Uint8Array, w: number, h: number): number {
    const step = w > 1100 ? 3 : w > 650 ? 2 : 1;
    let bestAngle = 0;
    let bestScore = -1;
    const cx = w / 2;
    const cy = h / 2;
    const yMin = Math.floor(h * 0.15);
    const yMax = Math.floor(h * 0.92);
    const xMin = Math.floor(w * 0.06);
    const xMax = Math.floor(w * 0.94);

    for (let deg = -5.5; deg <= 5.5; deg += 0.25) {
        const rad = (deg * Math.PI) / 180;
        const sin = Math.sin(rad);
        const cos = Math.cos(rad);
        const hist = new Uint32Array(h);

        for (let y = yMin; y < yMax; y += step) {
            const rowOff = y * w;
            const dy = y - cy;
            for (let x = xMin; x < xMax; x += step) {
                if (!dark[rowOff + x]) continue;
                const ny = Math.round((x - cx) * sin + dy * cos + cy);
                if (ny >= 0 && ny < h) hist[ny] += 1;
            }
        }

        let score = 0;
        for (let i = 0; i < h; i++) {
            score += hist[i] * hist[i];
        }
        if (score > bestScore) {
            bestScore = score;
            bestAngle = deg;
        }
    }
    return bestAngle;
}

function rotateGrayCanvas(srcCanvas: HTMLCanvasElement, angleDeg: number): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = srcCanvas.width;
    out.height = srcCanvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return srcCanvas;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate((angleDeg * Math.PI) / 180);
    ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
    return out;
}

function extractRedSuppressedGray(canvas: HTMLCanvasElement): Uint8Array {
    const w = canvas.width;
    const h = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const gray = new Uint8Array(w * h);
    if (!ctx) return gray;
    const d = ctx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < w * h; i++) {
        const idx = i * 4;
        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];
        gray[i] =
            r - Math.max(g, b) > 28
                ? Math.min(255, r)
                : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
    return gray;
}

function buildIlluminationNormalizedCanvas(gray: Uint8Array, w: number, h: number, radius: number): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (!ctx) return out;

    const stride = w + 1;
    const integ = buildIntegralImage(gray, w, h);
    const imgData = ctx.createImageData(w, h);
    const d = imgData.data;

    for (let y = 0; y < h; y++) {
        const y1 = Math.max(0, y - radius);
        const y2 = Math.min(h - 1, y + radius);
        const r1Off = y1 * stride;
        const r2Off = (y2 + 1) * stride;
        const rowOff = y * w;
        for (let x = 0; x < w; x++) {
            const x1 = Math.max(0, x - radius);
            const x2 = Math.min(w - 1, x + radius);
            const area = (x2 - x1 + 1) * (y2 - y1 + 1);
            const mean =
                (integ[r2Off + x2 + 1] -
                    integ[r1Off + x2 + 1] -
                    integ[r2Off + x1] +
                    integ[r1Off + x1]) /
                area;
            const diff = mean - gray[rowOff + x];
            // Khử bóng nền: điểm nào sáng hoặc xấp xỉ nền -> trắng 255; chữ/đường kẻ tối hơn nền -> kéo đậm
            const val =
                diff <= 5
                    ? 255
                    : Math.max(0, Math.min(255, Math.round(255 - (diff - 4) * 3.4)));
            const p = (rowOff + x) * 4;
            d[p] = val;
            d[p + 1] = val;
            d[p + 2] = val;
            d[p + 3] = 255;
        }
    }
    ctx.putImageData(imgData, 0, 0);
    return out;
}

function cropAndUpscaleCanvasToBlob(
    src: HTMLCanvasElement,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    scale: number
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

    return new Promise((resolve) => {
        cropped.toBlob((blob) => resolve(blob), 'image/png');
    });
}

export interface TableGridOcrRegions {
    detectedGrid: boolean;
    headerBlob: Blob | null;
    footerBlob: Blob | null;
    rows: Array<Array<Blob | null>>;
    fallbackFullBlob: Blob | null;
}

function hasVisibleContentInRect(
    normalizedCanvas: HTMLCanvasElement,
    x0: number,
    y0: number,
    x1: number,
    y1: number
): boolean {
    const ctx = normalizedCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return true;
    const cw = x1 - x0;
    const ch = y1 - y0;
    const padX = Math.max(2, Math.round(cw * 0.12));
    const padY = Math.max(2, Math.round(ch * 0.14));
    const ix0 = x0 + padX;
    const iy0 = y0 + padY;
    const iw = cw - padX * 2;
    const ih = ch - padY * 2;
    if (iw <= 2 || ih <= 2) return false;

    const data = ctx.getImageData(ix0, iy0, iw, ih).data;
    let darkPixels = 0;
    const total = iw * ih;
    for (let i = 0; i < total; i++) {
        if (data[i * 4] < 185) darkPixels += 1;
    }
    return darkPixels >= 14 && darkPixels / total >= 0.004;
}

/**
 * Phát hiện lưới bảng 6-7 cột cho cả ảnh chụp điện thoại thật (nghiêng nhẹ, có bóng nền, có viền bàn):
 * 1) Khử sắc đỏ -> Tính bản đồ tối cục bộ (Integral Image)
 * 2) Tự động xoay thẳng góc nghiêng (Auto-Deskew -5.5°..+5.5°)
 * 3) Chuẩn hóa ánh sáng nền -> Tìm đường kẻ bảng mảnh -> Cắt từng ô phóng đại 2-3x
 */
export async function extractTableGridRegionsFromCanvas(
    sourceCanvas: HTMLCanvasElement
): Promise<TableGridOcrRegions> {
    const origW = sourceCanvas.width;
    const origH = sourceCanvas.height;

    const initialGray = extractRedSuppressedGray(sourceCanvas);
    const localRadius = Math.max(14, Math.min(36, Math.round(origW * 0.022)));
    const initialDark = computeLocalDarkMap(initialGray, origW, origH, localRadius, 9);

    // 1. Tự xoay thẳng nếu ảnh hơi nghiêng
    const skewDeg = estimateSkewAngle(initialDark, origW, origH);
    const alignedCanvas =
        Math.abs(skewDeg) >= 0.25 ? rotateGrayCanvas(sourceCanvas, skewDeg) : sourceCanvas;

    const w = alignedCanvas.width;
    const h = alignedCanvas.height;
    const gray = Math.abs(skewDeg) >= 0.25 ? extractRedSuppressedGray(alignedCanvas) : initialGray;
    const darkForH = computeLocalDarkMap(gray, w, h, localRadius, 8);
    const normalizedCanvas = buildIlluminationNormalizedCanvas(gray, w, h, localRadius);

    // 2. Tìm đường kẻ ngang mảnh (loại bỏ mảng mặt bàn đen bằng maxThickness) và ghi nhận biên trái-phải thực tế của từng đường kẻ
    const maxLineThickness = Math.max(10, Math.round(h * 0.015));
    const rawH: number[] = [];
    const rowSpanByY = new Map<number, { left: number; right: number }>();

    for (let y = 0; y < h; y++) {
        let run = 0;
        let maxRun = 0;
        let maxRunEnd = 0;
        let total = 0;
        const rowOff = y * w;
        for (let x = 0; x < w; x++) {
            if (darkForH[rowOff + x]) {
                total += 1;
                run += 1;
                if (run > maxRun) {
                    maxRun = run;
                    maxRunEnd = x;
                }
            } else if (run > 0 && x + 1 < w && darkForH[rowOff + x + 1]) {
                run += 1;
            } else {
                run = 0;
            }
        }
        if (maxRun > w * 0.28 || total > w * 0.42) {
            rawH.push(y);
            rowSpanByY.set(y, {
                left: Math.max(0, maxRunEnd - maxRun + 1),
                right: Math.min(w - 1, maxRunEnd),
            });
        }
    }
    const hLines = clusterLinePositions(rawH, 4, maxLineThickness);

    const topY = hLines[0] ?? 0;
    const botY = hLines[hLines.length - 1] ?? h - 1;
    const tableH = Math.max(1, botY - topY);

    const upscaleFull = w < 1600 ? 2 : 1.3;
    const fallbackFullBlob = await cropAndUpscaleCanvasToBlob(normalizedCanvas, 0, 0, w, h, upscaleFull);

    if (hLines.length < 3 || tableH <= 40) {
        return {
            detectedGrid: false,
            headerBlob: null,
            footerBlob: null,
            rows: [],
            fallbackFullBlob,
        };
    }

    // 3. Tìm vạch dọc theo TỪNG HÀNG (Row-wise) để không bị mất các vạch nghiêng do méo hình thang
    const darkForV = computeLocalDarkMap(gray, w, h, Math.max(10, Math.round(localRadius * 0.7)), 6);

    const findVerticalLinesInBand = (yStart: number, yEnd: number, minRatio: number): number[] => {
        const bandH = yEnd - yStart + 1;
        if (bandH < 8) return [];
        const rawCols: number[] = [];
        for (let x = 0; x < w; x++) {
            let darkCount = 0;
            for (let y = yStart; y <= yEnd; y++) {
                if (darkForV[y * w + x]) darkCount += 1;
            }
            if (darkCount >= bandH * minRatio) rawCols.push(x);
        }
        return clusterLinePositions(rawCols, 3, maxLineThickness);
    };

    // Tìm vạch dọc toàn bảng (nếu thẳng) + vạch dọc từng hàng để ghép 8 đường kẻ (7 cột) chuẩn
    const globalV = findVerticalLinesInBand(topY, botY, 0.42);
    const minColWidth = Math.max(10, Math.round(w * 0.025));

    const headerBlob =
        topY > 24
            ? await cropAndUpscaleCanvasToBlob(normalizedCanvas, 0, 0, w, Math.max(20, topY - 2), 2.5)
            : null;

    const marginPx = Math.max(2, Math.round(Math.min(w, h) * 0.003));
    const cellScale = w < 1400 ? 3 : 2;
    const rows: Array<Array<Blob | null>> = [];

    const rowColsList: number[][] = [];
    for (let r = 0; r < hLines.length - 1; r++) {
        const y0 = hLines[r] + 2;
        const y1 = hLines[r + 1] - 2;
        const bandCols = findVerticalLinesInBand(y0, y1, 0.72);
        const filtered: number[] = [];
        for (const cx of bandCols) {
            if (filtered.length === 0 || cx - filtered[filtered.length - 1] >= minColWidth) {
                filtered.push(cx);
            }
        }
        rowColsList.push(filtered);
    }

    const eightColRow = rowColsList.find((cols) => cols.length === 8);
    const fallbackRefCols = globalV.length === 8 ? globalV : eightColRow || null;
    let effectiveBotY = botY;

    for (let r = 1; r < hLines.length - 1; r++) {
        const y0 = hLines[r] + marginPx;
        const y1 = hLines[r + 1] - marginPx;
        if (y1 - y0 < 10) continue;

        let colsForRow = rowColsList[r];
        if (colsForRow.length !== 8) {
            const neighbor =
                [rowColsList[r - 1], rowColsList[r + 1], fallbackRefCols].find(
                    (c) => c && c.length === 8
                ) || null;
            if (!neighbor) continue;

            const tol = Math.max(12, w * 0.025);
            let matchedCount = 0;
            const snapped = neighbor.map((refX) => {
                const near = colsForRow.find((cx) => Math.abs(cx - refX) <= tol);
                if (near !== undefined) {
                    matchedCount += 1;
                    return near;
                }
                return refX;
            });

            // Nếu hàng này không có đủ ít nhất 4 vạch dọc thật của bảng -> đã xuống vùng chữ ký / chân trang, dừng bảng tại đây!
            if (matchedCount < 4) {
                effectiveBotY = hLines[r];
                break;
            }
            colsForRow = snapped;
        }

        const cells: Array<Blob | null> = [];
        for (let c = 0; c < 7; c++) {
            const x0 = colsForRow[c] + marginPx;
            const x1 = colsForRow[c + 1] - marginPx;
            if (x1 - x0 < 6) {
                cells.push(null);
                continue;
            }
            if (!hasVisibleContentInRect(normalizedCanvas, x0, y0, x1, y1)) {
                cells.push(null);
                continue;
            }
            const blob = await cropAndUpscaleCanvasToBlob(normalizedCanvas, x0, y0, x1, y1, cellScale);
            cells.push(blob);
        }
        if (cells.length === 7) {
            rows.push(cells);
        }
    }

    const footerBlob =
        h - effectiveBotY > 28
            ? await cropAndUpscaleCanvasToBlob(
                  normalizedCanvas,
                  0,
                  Math.min(h - 1, effectiveBotY + 3),
                  w,
                  h,
                  2.5
              )
            : null;

    // Nếu không thu được dòng nào đủ 7 cột -> fallback đọc toàn trang đã chuẩn hóa ánh sáng (không để sai cột!)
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

export interface NormalizedCropRect {
    x: number; // 0..1
    y: number; // 0..1
    w: number; // 0..1
    h: number; // 0..1
}

export function cropCanvasByNormalizedRect(
    sourceCanvas: HTMLCanvasElement,
    rect: NormalizedCropRect
): HTMLCanvasElement {
    const sw = sourceCanvas.width;
    const sh = sourceCanvas.height;
    const rx = Math.min(0.95, Math.max(0, rect.x));
    const ry = Math.min(0.95, Math.max(0, rect.y));
    const rw = Math.min(1 - rx, Math.max(0.05, rect.w));
    const rh = Math.min(1 - ry, Math.max(0.05, rect.h));

    const sx = Math.round(rx * sw);
    const sy = Math.round(ry * sh);
    const cw = Math.max(20, Math.round(rw * sw));
    const ch = Math.max(20, Math.round(rh * sh));

    if (sx <= 1 && sy <= 1 && cw >= sw - 2 && ch >= sh - 2) {
        return sourceCanvas;
    }

    const out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    const ctx = out.getContext('2d');
    if (!ctx) return sourceCanvas;
    ctx.drawImage(sourceCanvas, sx, sy, cw, ch, 0, 0, cw, ch);
    return out;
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

