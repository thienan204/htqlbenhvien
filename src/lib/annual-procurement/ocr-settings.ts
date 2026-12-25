import prisma from '@/lib/prisma';
import type { OcrVisionSettingsDTO } from './types';

export const OCR_KEY_PROVIDER = 'OCR_PROVIDER';
export const OCR_KEY_ENDPOINT = 'OCR_ENDPOINT_URL';
export const OCR_KEY_MODEL = 'OCR_MODEL_NAME';
export const OCR_KEY_API_KEY = 'OCR_API_KEY';

export function maskOcrSecret(val: string): string {
    if (!val) return '';
    if (val.length <= 8) return '********';
    return `${val.slice(0, 4)}...${val.slice(-4)}`;
}

export async function getOcrSettingsInternal(): Promise<{
    provider: OcrVisionSettingsDTO['provider'];
    endpointUrl: string;
    modelName: string;
    apiKey: string;
}> {
    const rows = await prisma.annualProcurementSetting.findMany({
        where: {
            key: {
                in: [OCR_KEY_PROVIDER, OCR_KEY_ENDPOINT, OCR_KEY_MODEL, OCR_KEY_API_KEY],
            },
        },
    });
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const rawProvider = map.get(OCR_KEY_PROVIDER) || 'LOCAL_BROWSER_OCR';
    const provider: OcrVisionSettingsDTO['provider'] =
        rawProvider === 'INTERNAL_OLLAMA_VISION' ||
        rawProvider === 'OPENAI_COMPATIBLE' ||
        rawProvider === 'GEMINI'
            ? rawProvider
            : 'LOCAL_BROWSER_OCR';

    return {
        provider,
        endpointUrl: map.get(OCR_KEY_ENDPOINT) || 'http://127.0.0.1:11434/v1/chat/completions',
        modelName: map.get(OCR_KEY_MODEL) || 'qwen2.5vl:7b',
        apiKey: map.get(OCR_KEY_API_KEY) || '',
    };
}

