import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getProcurementUserContext, isDomainAdmin } from '@/lib/annual-procurement/auth-helper';
import { getDomainMetadata } from '@/lib/annual-procurement/domain-config';
import {
    getOcrSettingsInternal,
    maskOcrSecret,
    OCR_KEY_API_KEY,
    OCR_KEY_ENDPOINT,
    OCR_KEY_MODEL,
    OCR_KEY_PROVIDER,
} from '@/lib/annual-procurement/ocr-settings';
import type { OcrVisionSettingsDTO } from '@/lib/annual-procurement/types';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const s = await getOcrSettingsInternal();
        const dto: OcrVisionSettingsDTO = {
            provider: s.provider,
            endpointUrl: s.endpointUrl,
            modelName: s.modelName,
            hasApiKey: !!s.apiKey,
            maskedApiKey: maskOcrSecret(s.apiKey),
        };
        return NextResponse.json(dto);
    } catch (error) {
        console.error('GET ocr-settings error:', error);
        return NextResponse.json({ error: 'Lỗi đọc cấu hình OCR/Vision' }, { status: 500 });
    }
}

interface UpdateSettingsBody {
    domain?: string;
    provider: OcrVisionSettingsDTO['provider'];
    endpointUrl?: string;
    modelName?: string;
    apiKey?: string;
    clearApiKey?: boolean;
}

export async function POST(req: Request) {
    try {
        const ctx = await getProcurementUserContext();
        if (!ctx.authenticated) {
            return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
        }

        const body = (await req.json()) as UpdateSettingsBody;
        const domain = getDomainMetadata(body.domain).domain;
        if (!isDomainAdmin(ctx, domain)) {
            return NextResponse.json({ error: 'Chỉ quản trị viên / Phòng phụ trách mới được cấu hình OCR' }, { status: 403 });
        }

        const actor = ctx.username || ctx.name;
        const entries: Array<{ key: string; value: string }> = [
            { key: OCR_KEY_PROVIDER, value: body.provider || 'LOCAL_BROWSER_OCR' },
            { key: OCR_KEY_ENDPOINT, value: (body.endpointUrl || '').trim() },
            { key: OCR_KEY_MODEL, value: (body.modelName || '').trim() },
        ];

        if (body.clearApiKey) {
            entries.push({ key: OCR_KEY_API_KEY, value: '' });
        } else if (body.apiKey && body.apiKey.trim()) {
            entries.push({ key: OCR_KEY_API_KEY, value: body.apiKey.trim() });
        }

        await prisma.$transaction(
            entries.map((entry) =>
                prisma.annualProcurementSetting.upsert({
                    where: { key: entry.key },
                    update: { value: entry.value, updatedBy: actor },
                    create: { key: entry.key, value: entry.value, updatedBy: actor },
                })
            )
        );

        const s = await getOcrSettingsInternal();
        return NextResponse.json({
            provider: s.provider,
            endpointUrl: s.endpointUrl,
            modelName: s.modelName,
            hasApiKey: !!s.apiKey,
            maskedApiKey: maskOcrSecret(s.apiKey),
        });
    } catch (error) {
        console.error('POST ocr-settings error:', error);
        return NextResponse.json({ error: 'Lỗi lưu cấu hình OCR/Vision' }, { status: 500 });
    }
}

