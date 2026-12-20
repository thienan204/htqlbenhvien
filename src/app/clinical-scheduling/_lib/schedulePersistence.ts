import { PriorityRuleItem } from './priorityConfig';

export interface LastScheduleContext {
    selectedDate?: string;
    selectedDept?: string;
}

export interface DeptSchedulePreferences {
    enableAdvancedPriority?: boolean;
    heuristic?: string;
    useSavedSchedule?: boolean;
    enableStaffMapping?: boolean;
    serviceStaffMappings?: Record<string, string[]>;
    morningStaffs?: string[];
    afternoonStaffs?: string[];
    staffShiftMode?: 'STRICT' | 'FLEXIBLE';
    dateSourceColumn?: string;
    selectedTemplateId?: string | null;
    activeInnerTab?: string;
    deptPriorityDraft?: PriorityRuleItem[] | null;
}

export interface UploadedFileWorkspace {
    uploadedData: any[];
    excelHeaders: string[];
    uniqueServices: string[];
    uniqueServiceCodes: string[];
    selectedServices: string[];
    updatedAt: number;
}

export interface DayScheduleSession {
    morningPatients: string[];
    afternoonPatients: string[];
    patientTimeConstraints: {
        ma_ba: string;
        startTime?: string;
        endTime: string;
        note?: string;
    }[];
    scheduledData: any[];
    failedData: any[];
    runComparison: {
        prev?: { modeLabel: string; algoLabel: string; successCount: number; failedCount: number; timestamp: string };
        curr?: { modeLabel: string; algoLabel: string; successCount: number; failedCount: number; timestamp: string };
    };
    updatedAt: number;
}

export const LAST_CONTEXT_KEY = 'clinical_scheduling_last_context';
const DEPT_PREFS_PREFIX = 'clinical_scheduling_dept_prefs_';
const UPLOADED_FILE_PREFIX = 'clinical_scheduling_uploaded_file_';
const DAY_SESSION_PREFIX = 'clinical_scheduling_day_session_';

export const getDeptPrefsKey = (maKhoa: string) => `${DEPT_PREFS_PREFIX}${maKhoa}`;
export const getUploadedFileKey = (maKhoa: string) => `${UPLOADED_FILE_PREFIX}${maKhoa}`;
export const getDaySessionKey = (maKhoa: string, date: string) => `${DAY_SESSION_PREFIX}${maKhoa}_${date}`;

export function safeGetStorage<T>(key: string): T | null {
    if (typeof window === 'undefined') return null;
    try {
        const raw = window.localStorage.getItem(key);
        if (!raw) return null;
        return JSON.parse(raw) as T;
    } catch {
        return null;
    }
}

function pruneOldScheduleSnapshots(excludeKey: string): boolean {
    if (typeof window === 'undefined') return false;
    try {
        const candidates: { key: string; updatedAt: number }[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i);
            if (!k || k === excludeKey) continue;
            if (k.startsWith(DAY_SESSION_PREFIX) || k.startsWith(UPLOADED_FILE_PREFIX)) {
                let updatedAt = 0;
                try {
                    const parsed = JSON.parse(window.localStorage.getItem(k) || '{}');
                    if (typeof parsed?.updatedAt === 'number') updatedAt = parsed.updatedAt;
                } catch {}
                candidates.push({ key: k, updatedAt });
            }
        }
        if (candidates.length === 0) return false;
        candidates.sort((a, b) => a.updatedAt - b.updatedAt);
        // Xóa nửa số bản cũ nhất để giải phóng dung lượng
        const removeCount = Math.max(1, Math.ceil(candidates.length / 2));
        for (let i = 0; i < removeCount; i++) {
            window.localStorage.removeItem(candidates[i].key);
        }
        return true;
    } catch {
        return false;
    }
}

export function safeSetStorage(key: string, value: unknown): boolean {
    if (typeof window === 'undefined') return false;
    try {
        window.localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch {
        // Thử dọn bớt cache ngày cũ nếu đầy bộ nhớ localStorage
        if (pruneOldScheduleSnapshots(key)) {
            try {
                window.localStorage.setItem(key, JSON.stringify(value));
                return true;
            } catch {
                return false;
            }
        }
        return false;
    }
}

export function safeRemoveStorage(key: string): void {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.removeItem(key);
    } catch {}
}

