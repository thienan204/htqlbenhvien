export type PriorityKey =
    | 'PATIENT_TIME_CONSTRAINT'
    | 'SERVICE_STAFF_MAPPING'
    | 'DOCTOR_TIME_RANGE'
    | 'SERVICE_SHIFT'
    | 'PATIENT_SHIFT'
    | 'STAFF_SHIFT';

export interface PriorityRuleItem {
    key: PriorityKey;
    enabled: boolean;
}

export interface PriorityRuleMeta {
    key: PriorityKey;
    label: string;
    shortLabel: string;
    description: string;
    tagColor: string;
}

export const DEFAULT_PRIORITY_RULES: PriorityRuleItem[] = [
    { key: 'PATIENT_TIME_CONSTRAINT', enabled: true },
    { key: 'SERVICE_STAFF_MAPPING', enabled: true },
    { key: 'DOCTOR_TIME_RANGE', enabled: true },
    { key: 'SERVICE_SHIFT', enabled: true },
    { key: 'PATIENT_SHIFT', enabled: true },
    { key: 'STAFF_SHIFT', enabled: true },
];

export const PRIORITY_META_MAP: Record<PriorityKey, PriorityRuleMeta> = {
    PATIENT_TIME_CONSTRAINT: {
        key: 'PATIENT_TIME_CONSTRAINT',
        label: 'Giờ hẹn xong trước của Bệnh nhân',
        shortLabel: 'Giờ hẹn BN',
        description: 'Ưu tiên xếp sớm cho bệnh nhân có giờ hẹn ra viện, chuyển khoa...',
        tagColor: 'volcano',
    },
    SERVICE_STAFF_MAPPING: {
        key: 'SERVICE_STAFF_MAPPING',
        label: 'Gán Dịch vụ cho đích danh Người thực hiện',
        shortLabel: 'Gán đích danh',
        description: 'Ưu tiên hoặc khóa cứng nhân sự được chỉ định riêng cho từng DVKT.',
        tagColor: 'blue',
    },
    DOCTOR_TIME_RANGE: {
        key: 'DOCTOR_TIME_RANGE',
        label: 'Bác sĩ làm việc theo khung giờ riêng',
        shortLabel: 'Khung giờ BS',
        description: 'Giới hạn khung giờ cụ thể bác sĩ có mặt để thực hiện DVKT trong ngày.',
        tagColor: 'cyan',
    },
    SERVICE_SHIFT: {
        key: 'SERVICE_SHIFT',
        label: 'Dịch vụ kỹ thuật ưu tiên theo buổi (Sáng / Chiều)',
        shortLabel: 'Ca Dịch vụ',
        description: 'Chỉ xếp các DVKT đã cấu hình vào đúng buổi Sáng hoặc Chiều.',
        tagColor: 'purple',
    },
    PATIENT_SHIFT: {
        key: 'PATIENT_SHIFT',
        label: 'Bệnh nhân ưu tiên theo buổi (Sáng / Chiều)',
        shortLabel: 'Ca Bệnh nhân',
        description: 'Chỉ xếp các ca của bệnh nhân đã chọn vào đúng buổi Sáng hoặc Chiều.',
        tagColor: 'orange',
    },
    STAFF_SHIFT: {
        key: 'STAFF_SHIFT',
        label: 'Người thực hiện theo buổi (Sáng / Chiều)',
        shortLabel: 'Ca Nhân viên',
        description: 'Cố định ca hoặc ưu tiên phân bổ nhân sự theo buổi đã đăng ký.',
        tagColor: 'geekblue',
    },
};

export function normalizePriorityConfig(input?: PriorityRuleItem[] | null): PriorityRuleItem[] {
    if (!Array.isArray(input) || input.length === 0) {
        return DEFAULT_PRIORITY_RULES.map(r => ({ ...r }));
    }
    const validKeys = new Set<PriorityKey>(DEFAULT_PRIORITY_RULES.map(r => r.key));
    const seen = new Set<PriorityKey>();
    const result: PriorityRuleItem[] = [];

    for (const item of input) {
        if (item && validKeys.has(item.key) && !seen.has(item.key)) {
            seen.add(item.key);
            result.push({
                key: item.key,
                enabled: item.enabled !== false,
            });
        }
    }

    for (const def of DEFAULT_PRIORITY_RULES) {
        if (!seen.has(def.key)) {
            result.push({ ...def });
        }
    }

    return result;
}

