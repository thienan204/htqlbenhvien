'use server';

import prisma from '@/lib/prisma';
import { revalidatePath } from 'next/cache';

export async function getDuplicateRules(ruleType?: string) {
    try {
        const whereClause = ruleType && ruleType !== 'ALL' ? { ruleType } : {};
        const rules = await prisma.duplicateRule.findMany({
            where: whereClause,
            orderBy: {
                createdAt: 'desc'
            }
        });
        // Đọc bổ sung các trường mở rộng bằng queryRaw để tương thích cả khi dev server chưa restart PrismaClient
        let extraRows: Array<{
            id: string;
            ruleKind: string | null;
            conditionLogic: string | null;
            conditions: any;
            errorMessage: string | null;
        }> = [];
        try {
            extraRows = await prisma.$queryRaw`
                SELECT "id", "ruleKind", "conditionLogic", "conditions", "errorMessage"
                FROM "DuplicateRule"
            `;
        } catch {
            // Fallback nếu DB chưa có cột
        }
        const extraMap = new Map(extraRows.map(r => [r.id, r]));
        const merged = rules.map(r => {
            const ext = extraMap.get(r.id);
            return {
                ...r,
                ruleKind: (ext?.ruleKind || (r as any).ruleKind || 'TIME_OVERLAP') as string,
                conditionLogic: (ext?.conditionLogic || (r as any).conditionLogic || 'AND') as string,
                conditions: ext?.conditions ?? (r as any).conditions ?? null,
                errorMessage: ext?.errorMessage ?? (r as any).errorMessage ?? null,
            };
        });
        return { success: true, data: merged };
    } catch (error) {
        console.error("Error fetching rules:", error);
        return { success: false, error: "Failed to fetch rules" };
    }
}

export interface ExcelRowConditionPayload {
    id?: string;
    colName: string;
    operator: string;
    value?: string;
    values?: string[];
    compareCol?: string;
    catalogKey?: string;
    splitDelimiter?: string;
}

export async function createDuplicateRule(data: {
    ruleType?: string;
    ruleKind?: string;
    conditionLogic?: string;
    conditions?: ExcelRowConditionPayload[];
    errorMessage?: string;
    name: string;
    machineCols?: string[];
    serviceCol?: string;
    startCol?: string;
    endCol?: string;
    ignoreMaMayMinusOne?: boolean;
    ignoreNullValues?: boolean;
    active?: boolean;
    serviceValues?: string[];
    excludedServiceValues?: string[];
    ignoreIfSameField?: string;
    rateCol?: string;
    ignoredRates?: string[];
    minGapMinutes?: number;
    departmentExclusions?: any;
    allowedOverlapGroups?: any;
}) {
    try {
        const newRule = await prisma.duplicateRule.create({
            data: {
                ruleType: data.ruleType || 'EXCEL',
                name: data.name,
                machineCols: data.machineCols || [],
                serviceCol: data.serviceCol,
                startCol: data.startCol || '',
                endCol: data.endCol || '',
                ignoreMaMayMinusOne: Boolean(data.ignoreMaMayMinusOne),
                ignoreNullValues: data.ignoreNullValues || false,
                active: data.active !== undefined ? data.active : true,
                serviceValues: data.serviceValues || [],
                excludedServiceValues: data.excludedServiceValues || [],
                minGapMinutes: data.minGapMinutes || 0,
                departmentExclusions: data.departmentExclusions || null,
                allowedOverlapGroups: data.allowedOverlapGroups || null,
            }
        });
        const ruleKindVal = data.ruleKind || 'TIME_OVERLAP';
        const conditionLogicVal = data.conditionLogic || 'AND';
        const conditionsJson = data.conditions ? JSON.stringify(data.conditions) : null;
        const errorMessageVal = data.errorMessage || null;
        await prisma.$executeRaw`
            UPDATE "DuplicateRule"
            SET "ruleKind" = ${ruleKindVal},
                "conditionLogic" = ${conditionLogicVal},
                "conditions" = ${conditionsJson}::jsonb,
                "errorMessage" = ${errorMessageVal}
            WHERE "id" = ${newRule.id}
        `;
        if ('ignoreIfSameField' in data) {
            await prisma.$executeRaw`UPDATE "DuplicateRule" SET "ignoreIfSameField" = ${data.ignoreIfSameField || null} WHERE "id" = ${newRule.id}`;
        }
        if ('rateCol' in data) {
            await prisma.$executeRaw`UPDATE "DuplicateRule" SET "rateCol" = ${data.rateCol || null} WHERE "id" = ${newRule.id}`;
        }
        if ('ignoredRates' in data && Array.isArray(data.ignoredRates)) {
            await prisma.$executeRaw`UPDATE "DuplicateRule" SET "ignoredRates" = ${data.ignoredRates} WHERE "id" = ${newRule.id}`;
        }
        revalidatePath('/doc-file-excel');
        revalidatePath('/excel-rules');
        revalidatePath('/excel-check/[type]');
        return { success: true, data: newRule };
    } catch (error) {
        console.error("Error creating rule:", error);
        return { success: false, error: "Failed to create rule" };
    }
}

export async function updateDuplicateRule(id: string, data: {
    ruleType?: string;
    ruleKind?: string;
    conditionLogic?: string;
    conditions?: ExcelRowConditionPayload[];
    errorMessage?: string;
    name: string;
    machineCols?: string[];
    serviceCol?: string;
    startCol?: string;
    endCol?: string;
    ignoreMaMayMinusOne?: boolean;
    ignoreNullValues?: boolean;
    active?: boolean;
    serviceValues?: string[];
    excludedServiceValues?: string[];
    ignoreIfSameField?: string;
    rateCol?: string;
    ignoredRates?: string[];
    minGapMinutes?: number;
    departmentExclusions?: any;
    allowedOverlapGroups?: any;
}) {
    try {
        const updatedRule = await prisma.duplicateRule.update({
            where: { id },
            data: {
                ruleType: data.ruleType,
                name: data.name,
                machineCols: data.machineCols || [],
                serviceCol: data.serviceCol,
                startCol: data.startCol || '',
                endCol: data.endCol || '',
                ignoreMaMayMinusOne: Boolean(data.ignoreMaMayMinusOne),
                ignoreNullValues: data.ignoreNullValues || false,
                active: data.active,
                serviceValues: data.serviceValues || [],
                excludedServiceValues: data.excludedServiceValues || [],
                minGapMinutes: data.minGapMinutes || 0,
                departmentExclusions: data.departmentExclusions || null,
                allowedOverlapGroups: data.allowedOverlapGroups || null,
            }
        });
        const ruleKindVal = data.ruleKind || 'TIME_OVERLAP';
        const conditionLogicVal = data.conditionLogic || 'AND';
        const conditionsJson = data.conditions !== undefined ? (data.conditions ? JSON.stringify(data.conditions) : null) : null;
        const errorMessageVal = data.errorMessage || null;
        await prisma.$executeRaw`
            UPDATE "DuplicateRule"
            SET "ruleKind" = ${ruleKindVal},
                "conditionLogic" = ${conditionLogicVal},
                "conditions" = ${conditionsJson}::jsonb,
                "errorMessage" = ${errorMessageVal}
            WHERE "id" = ${id}
        `;
        if ('ignoreIfSameField' in data) {
            await prisma.$executeRaw`UPDATE "DuplicateRule" SET "ignoreIfSameField" = ${data.ignoreIfSameField || null} WHERE "id" = ${id}`;
        }
        if ('rateCol' in data) {
            await prisma.$executeRaw`UPDATE "DuplicateRule" SET "rateCol" = ${data.rateCol || null} WHERE "id" = ${id}`;
        }
        if ('ignoredRates' in data && Array.isArray(data.ignoredRates)) {
            await prisma.$executeRaw`UPDATE "DuplicateRule" SET "ignoredRates" = ${data.ignoredRates} WHERE "id" = ${id}`;
        }
        revalidatePath('/doc-file-excel');
        revalidatePath('/excel-rules');
        revalidatePath('/excel-check/[type]');
        return { success: true, data: updatedRule };
    } catch (error) {
        console.error("Error updating rule:", error);
        return { success: false, error: "Failed to update rule" };
    }
}

export async function deleteDuplicateRule(id: string) {
    try {
        await prisma.duplicateRule.delete({
            where: { id }
        });
        revalidatePath('/doc-file-excel');
        return { success: true };
    } catch (error) {
        console.error("Error deleting rule:", error);
        return { success: false, error: "Failed to delete rule" };
    }
}
