import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import prisma from '@/lib/prisma';
import { decryptField, encryptField } from '@/lib/staffCrypto';
import { sendTelegramMessage } from '@/lib/telegram';

const execFileAsync = promisify(execFile);

export const BACKUP_CONFIG_KEY = 'SYSTEM_BACKUP_CONFIG';

export type BackupScheduleMode = 'FIXED_HOURS' | 'EVERY_N_HOURS';
export type BackupUploadsMode = 'ALWAYS' | 'AT_HOUR' | 'OFF';

export interface BackupConfigStored {
    enabled: boolean;
    scheduleMode: BackupScheduleMode;
    fixedHours: string[];
    everyNHours: number;
    everyMinute: number;
    uploadsMode: BackupUploadsMode;
    uploadsAtHour: string;
    localBaseDir: string;
    localSubFolder: string;
    localRetentionDays: number;
    lanEnabled: boolean;
    lanHost: string;
    lanShareName: string;
    lanSubPath: string;
    lanDomain: string;
    lanUsername: string;
    lanPasswordEnc: string;
    lanRetentionDays: number;
    notifyTelegramOnError: boolean;
    telegramChatId: string;
}

export interface BackupConfigPublic {
    enabled: boolean;
    scheduleMode: BackupScheduleMode;
    fixedHours: string[];
    everyNHours: number;
    everyMinute: number;
    uploadsMode: BackupUploadsMode;
    uploadsAtHour: string;
    localBaseDir: string;
    localSubFolder: string;
    localRetentionDays: number;
    lanEnabled: boolean;
    lanHost: string;
    lanShareName: string;
    lanSubPath: string;
    lanDomain: string;
    lanUsername: string;
    hasLanPassword: boolean;
    lanRetentionDays: number;
    notifyTelegramOnError: boolean;
    telegramChatId: string;
    resolvedLocalRoot: string;
}

export interface BackupConfigUpdateInput {
    enabled?: boolean;
    scheduleMode?: BackupScheduleMode;
    fixedHours?: string[];
    everyNHours?: number;
    everyMinute?: number;
    uploadsMode?: BackupUploadsMode;
    uploadsAtHour?: string;
    localBaseDir?: string;
    localSubFolder?: string;
    localRetentionDays?: number;
    lanEnabled?: boolean;
    lanHost?: string;
    lanShareName?: string;
    lanSubPath?: string;
    lanDomain?: string;
    lanUsername?: string;
    lanPassword?: string;
    clearLanPassword?: boolean;
    lanRetentionDays?: number;
    notifyTelegramOnError?: boolean;
    telegramChatId?: string;
}

export interface LanConnectionInput {
    lanHost: string;
    lanShareName: string;
    lanSubPath?: string;
    lanDomain?: string;
    lanUsername?: string;
    lanPassword?: string;
    useSavedPassword?: boolean;
}

export interface ParsedDatabaseUrl {
    host: string;
    port: string;
    user: string;
    password: string;
    database: string;
}

export interface VietnamDateTimeParts {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
    hhmm: string;
    dateStamp: string;
    timestampFolder: string;
}

export interface ScheduleEvaluation {
    due: boolean;
    slotKey: string | null;
    includeUploads: boolean;
}

export interface RunBackupOptions {
    triggerType: 'MANUAL' | 'SCHEDULED';
    includeUploads?: boolean;
    scheduleSlotKey?: string | null;
    triggeredBy?: string | null;
}

export const DEFAULT_BACKUP_CONFIG: BackupConfigStored = {
    enabled: false,
    scheduleMode: 'FIXED_HOURS',
    fixedHours: ['12:00', '23:00'],
    everyNHours: 4,
    everyMinute: 0,
    uploadsMode: 'AT_HOUR',
    uploadsAtHour: '23:00',
    localBaseDir: '',
    localSubFolder: '',
    localRetentionDays: 14,
    lanEnabled: false,
    lanHost: '',
    lanShareName: '',
    lanSubPath: 'htqlbenhvien',
    lanDomain: '',
    lanUsername: '',
    lanPasswordEnc: '',
    lanRetentionDays: 30,
    notifyTelegramOnError: true,
    telegramChatId: '',
};

let backupExecutionLock = false;
let lastCheckedMinuteKey = '';

function sanitizeHourToken(val: unknown): string | null {
    const str = String(val ?? '').trim();
    const match = str.match(/^(\d{1,2}):(\d{1,2})$/);
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
        return null;
    }
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function sanitizeFolderToken(val: unknown): string {
    return String(val ?? '')
        .trim()
        .replace(/\\/g, '/')
        .replace(/\.\.+/g, '')
        .replace(/[<>:"|?*\x00-\x1f]/g, '')
        .replace(/\/{2,}/g, '/')
        .replace(/^\/+|\/+$/g, '');
}

export function normalizeSmbSharePath(val: unknown): string[] {
    const clean = sanitizeFolderToken(val);
    if (!clean) return [];
    return clean.split('/').map((s) => s.trim()).filter(Boolean);
}

export function escapeSmbArg(val: string): string {
    return val.replace(/["`$;|&<>]/g, '');
}

export function parseDatabaseUrl(rawUrl?: string | null): ParsedDatabaseUrl {
    const dbUrl = rawUrl ?? process.env.DATABASE_URL ?? '';
    if (!dbUrl) {
        return {
            host: process.env.PGHOST || '127.0.0.1',
            port: process.env.PGPORT || '5432',
            user: process.env.POSTGRES_USER || process.env.PGUSER || 'postgres',
            password: process.env.POSTGRES_PASSWORD || process.env.PGPASSWORD || '',
            database: process.env.POSTGRES_DB || process.env.PGDATABASE || 'readFileXML',
        };
    }

    try {
        const parsed = new URL(dbUrl);
        return {
            host: parsed.hostname || '127.0.0.1',
            port: parsed.port || '5432',
            user: decodeURIComponent(parsed.username || process.env.POSTGRES_USER || 'postgres'),
            password: decodeURIComponent(parsed.password || process.env.POSTGRES_PASSWORD || ''),
            database: decodeURIComponent(parsed.pathname.replace(/^\//, '') || process.env.POSTGRES_DB || 'readFileXML'),
        };
    } catch {
        return {
            host: '127.0.0.1',
            port: '5432',
            user: process.env.POSTGRES_USER || 'postgres',
            password: process.env.POSTGRES_PASSWORD || '',
            database: process.env.POSTGRES_DB || 'readFileXML',
        };
    }
}

export function getVietnamDateTimeParts(date: Date = new Date()): VietnamDateTimeParts {
    const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
    });
    const partsMap: Record<string, string> = {};
    for (const part of formatter.formatToParts(date)) {
        if (part.type !== 'literal') {
            partsMap[part.type] = part.value;
        }
    }
    const year = Number(partsMap.year);
    const month = Number(partsMap.month);
    const day = Number(partsMap.day);
    const rawHour = Number(partsMap.hour);
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = Number(partsMap.minute);
    const second = Number(partsMap.second);

    const yyyy = String(year).padStart(4, '0');
    const mm = String(month).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    const hh = String(hour).padStart(2, '0');
    const mi = String(minute).padStart(2, '0');
    const ss = String(second).padStart(2, '0');

    return {
        year,
        month,
        day,
        hour,
        minute,
        second,
        hhmm: `${hh}:${mi}`,
        dateStamp: `${yyyy}${mm}${dd}`,
        timestampFolder: `${yyyy}${mm}${dd}_${hh}${mi}${ss}`,
    };
}

export function evaluateScheduleDue(config: BackupConfigStored, now: Date = new Date()): ScheduleEvaluation {
    if (!config.enabled) {
        return { due: false, slotKey: null, includeUploads: false };
    }

    const vn = getVietnamDateTimeParts(now);
    let matchedSlot: string | null = null;

    if (config.scheduleMode === 'FIXED_HOURS') {
        if (config.fixedHours.includes(vn.hhmm)) {
            matchedSlot = `${vn.dateStamp}_${vn.hhmm}`;
        }
    } else if (config.scheduleMode === 'EVERY_N_HOURS') {
        const interval = Math.max(1, Math.min(24, Math.floor(config.everyNHours || 1)));
        const targetMin = Math.max(0, Math.min(59, Math.floor(config.everyMinute || 0)));
        if (vn.minute === targetMin && vn.hour % interval === 0) {
            matchedSlot = `${vn.dateStamp}_${vn.hhmm}`;
        }
    }

    if (!matchedSlot) {
        return { due: false, slotKey: null, includeUploads: false };
    }

    let includeUploads = false;
    if (config.uploadsMode === 'ALWAYS') {
        includeUploads = true;
    } else if (config.uploadsMode === 'AT_HOUR') {
        includeUploads = vn.hhmm === config.uploadsAtHour;
    }

    return {
        due: true,
        slotKey: matchedSlot,
        includeUploads,
    };
}

export function getDefaultBackupRootDir(): string {
    if (process.env.BACKUP_DIR && process.env.BACKUP_DIR.trim()) {
        return path.resolve(process.env.BACKUP_DIR.trim());
    }
    if (fs.existsSync('/app/backups')) {
        return '/app/backups';
    }
    return path.resolve(process.cwd(), 'backups');
}

export function resolveLocalBackupRoot(config: Pick<BackupConfigStored, 'localBaseDir' | 'localSubFolder'>): string {
    const defaultRoot = getDefaultBackupRootDir();
    const rawBase = (config.localBaseDir || '').trim();
    let baseDir = defaultRoot;
    if (rawBase) {
        baseDir = path.isAbsolute(rawBase) ? path.resolve(rawBase) : path.resolve(defaultRoot, rawBase);
    }
    const sub = sanitizeFolderToken(config.localSubFolder);
    return sub ? path.join(baseDir, sub) : baseDir;
}

function parseStoredConfig(rawJson?: string | null): BackupConfigStored {
    const cfg: BackupConfigStored = { ...DEFAULT_BACKUP_CONFIG };
    if (!rawJson) return cfg;
    try {
        const parsed = JSON.parse(rawJson) as Partial<BackupConfigStored>;
        if (!parsed || typeof parsed !== 'object') return cfg;

        if (typeof parsed.enabled === 'boolean') cfg.enabled = parsed.enabled;
        if (parsed.scheduleMode === 'FIXED_HOURS' || parsed.scheduleMode === 'EVERY_N_HOURS') {
            cfg.scheduleMode = parsed.scheduleMode;
        }
        if (Array.isArray(parsed.fixedHours)) {
            const valid = Array.from(
                new Set(parsed.fixedHours.map(sanitizeHourToken).filter((x): x is string => Boolean(x)))
            ).sort();
            if (valid.length > 0) cfg.fixedHours = valid;
        }
        if (typeof parsed.everyNHours === 'number' && Number.isFinite(parsed.everyNHours)) {
            cfg.everyNHours = Math.max(1, Math.min(24, Math.floor(parsed.everyNHours)));
        }
        if (typeof parsed.everyMinute === 'number' && Number.isFinite(parsed.everyMinute)) {
            cfg.everyMinute = Math.max(0, Math.min(59, Math.floor(parsed.everyMinute)));
        }
        if (parsed.uploadsMode === 'ALWAYS' || parsed.uploadsMode === 'AT_HOUR' || parsed.uploadsMode === 'OFF') {
            cfg.uploadsMode = parsed.uploadsMode;
        }
        const atHour = sanitizeHourToken(parsed.uploadsAtHour);
        if (atHour) cfg.uploadsAtHour = atHour;

        if (typeof parsed.localBaseDir === 'string') cfg.localBaseDir = parsed.localBaseDir.trim();
        if (typeof parsed.localSubFolder === 'string') cfg.localSubFolder = sanitizeFolderToken(parsed.localSubFolder);
        if (typeof parsed.localRetentionDays === 'number' && Number.isFinite(parsed.localRetentionDays)) {
            cfg.localRetentionDays = Math.max(1, Math.min(365, Math.floor(parsed.localRetentionDays)));
        }

        if (typeof parsed.lanEnabled === 'boolean') cfg.lanEnabled = parsed.lanEnabled;
        if (typeof parsed.lanHost === 'string') cfg.lanHost = parsed.lanHost.trim();
        if (typeof parsed.lanShareName === 'string') cfg.lanShareName = sanitizeFolderToken(parsed.lanShareName);
        if (typeof parsed.lanSubPath === 'string') cfg.lanSubPath = sanitizeFolderToken(parsed.lanSubPath);
        if (typeof parsed.lanDomain === 'string') cfg.lanDomain = parsed.lanDomain.trim();
        if (typeof parsed.lanUsername === 'string') cfg.lanUsername = parsed.lanUsername.trim();
        if (typeof parsed.lanPasswordEnc === 'string') cfg.lanPasswordEnc = parsed.lanPasswordEnc;
        if (typeof parsed.lanRetentionDays === 'number' && Number.isFinite(parsed.lanRetentionDays)) {
            cfg.lanRetentionDays = Math.max(0, Math.min(3650, Math.floor(parsed.lanRetentionDays)));
        }

        if (typeof parsed.notifyTelegramOnError === 'boolean') {
            cfg.notifyTelegramOnError = parsed.notifyTelegramOnError;
        }
        if (typeof parsed.telegramChatId === 'string') cfg.telegramChatId = parsed.telegramChatId.trim();
    } catch {
        // Fallback to defaults
    }
    return cfg;
}

export function toPublicBackupConfig(cfg: BackupConfigStored): BackupConfigPublic {
    return {
        enabled: cfg.enabled,
        scheduleMode: cfg.scheduleMode,
        fixedHours: cfg.fixedHours,
        everyNHours: cfg.everyNHours,
        everyMinute: cfg.everyMinute,
        uploadsMode: cfg.uploadsMode,
        uploadsAtHour: cfg.uploadsAtHour,
        localBaseDir: cfg.localBaseDir,
        localSubFolder: cfg.localSubFolder,
        localRetentionDays: cfg.localRetentionDays,
        lanEnabled: cfg.lanEnabled,
        lanHost: cfg.lanHost,
        lanShareName: cfg.lanShareName,
        lanSubPath: cfg.lanSubPath,
        lanDomain: cfg.lanDomain,
        lanUsername: cfg.lanUsername,
        hasLanPassword: Boolean(cfg.lanPasswordEnc),
        lanRetentionDays: cfg.lanRetentionDays,
        notifyTelegramOnError: cfg.notifyTelegramOnError,
        telegramChatId: cfg.telegramChatId,
        resolvedLocalRoot: resolveLocalBackupRoot(cfg),
    };
}

export async function getBackupConfig(): Promise<BackupConfigStored> {
    const row = await prisma.systemConfig.findUnique({
        where: { key: BACKUP_CONFIG_KEY },
        select: { value: true },
    });
    return parseStoredConfig(row?.value);
}

export async function updateBackupConfig(input: BackupConfigUpdateInput): Promise<BackupConfigStored> {
    const current = await getBackupConfig();
    const next: BackupConfigStored = { ...current };

    if (typeof input.enabled === 'boolean') next.enabled = input.enabled;
    if (input.scheduleMode === 'FIXED_HOURS' || input.scheduleMode === 'EVERY_N_HOURS') {
        next.scheduleMode = input.scheduleMode;
    }
    if (Array.isArray(input.fixedHours)) {
        const cleaned = Array.from(
            new Set(input.fixedHours.map(sanitizeHourToken).filter((x): x is string => Boolean(x)))
        ).sort();
        if (cleaned.length > 0) next.fixedHours = cleaned;
    }
    if (typeof input.everyNHours === 'number' && Number.isFinite(input.everyNHours)) {
        next.everyNHours = Math.max(1, Math.min(24, Math.floor(input.everyNHours)));
    }
    if (typeof input.everyMinute === 'number' && Number.isFinite(input.everyMinute)) {
        next.everyMinute = Math.max(0, Math.min(59, Math.floor(input.everyMinute)));
    }
    if (input.uploadsMode === 'ALWAYS' || input.uploadsMode === 'AT_HOUR' || input.uploadsMode === 'OFF') {
        next.uploadsMode = input.uploadsMode;
    }
    if (input.uploadsAtHour !== undefined) {
        const cleanedAt = sanitizeHourToken(input.uploadsAtHour);
        if (cleanedAt) next.uploadsAtHour = cleanedAt;
    }
    if (typeof input.localBaseDir === 'string') {
        next.localBaseDir = input.localBaseDir.trim();
    }
    if (typeof input.localSubFolder === 'string') {
        next.localSubFolder = sanitizeFolderToken(input.localSubFolder);
    }
    if (typeof input.localRetentionDays === 'number' && Number.isFinite(input.localRetentionDays)) {
        next.localRetentionDays = Math.max(1, Math.min(365, Math.floor(input.localRetentionDays)));
    }
    if (typeof input.lanEnabled === 'boolean') next.lanEnabled = input.lanEnabled;
    if (typeof input.lanHost === 'string') next.lanHost = escapeSmbArg(input.lanHost.trim());
    if (typeof input.lanShareName === 'string') {
        next.lanShareName = escapeSmbArg(sanitizeFolderToken(input.lanShareName));
    }
    if (typeof input.lanSubPath === 'string') {
        next.lanSubPath = escapeSmbArg(sanitizeFolderToken(input.lanSubPath));
    }
    if (typeof input.lanDomain === 'string') next.lanDomain = escapeSmbArg(input.lanDomain.trim());
    if (typeof input.lanUsername === 'string') next.lanUsername = input.lanUsername.trim();

    if (input.clearLanPassword) {
        next.lanPasswordEnc = '';
    } else if (typeof input.lanPassword === 'string' && input.lanPassword.length > 0) {
        next.lanPasswordEnc = encryptField(input.lanPassword) || '';
    }

    if (typeof input.lanRetentionDays === 'number' && Number.isFinite(input.lanRetentionDays)) {
        next.lanRetentionDays = Math.max(0, Math.min(3650, Math.floor(input.lanRetentionDays)));
    }
    if (typeof input.notifyTelegramOnError === 'boolean') {
        next.notifyTelegramOnError = input.notifyTelegramOnError;
    }
    if (typeof input.telegramChatId === 'string') {
        next.telegramChatId = input.telegramChatId.trim();
    }

    await prisma.systemConfig.upsert({
        where: { key: BACKUP_CONFIG_KEY },
        update: { value: JSON.stringify(next) },
        create: {
            key: BACKUP_CONFIG_KEY,
            value: JSON.stringify(next),
            title: 'Cấu hình Backup tự động & Đồng bộ LAN',
            description: 'Lưu lịch sao lưu tự động, thư mục máy chủ và thông số máy Windows chia sẻ SMB trong LAN',
            category: 'SYSTEM',
            module: 'HE_THONG',
            route: '/admin/backup',
            dataType: 'JSON',
        },
    });

    return next;
}

async function verifyGzipFileIntegrity(filePath: string): Promise<number> {
    const stat = await fsp.stat(filePath);
    if (stat.size <= 20) {
        throw new Error(`File nén ${path.basename(filePath)} rỗng hoặc không hợp lệ (${stat.size} bytes)`);
    }
    await pipeline(
        fs.createReadStream(filePath),
        zlib.createGunzip(),
        new (await import('node:stream')).Writable({
            write(_chunk, _enc, cb) {
                cb();
            },
        })
    );
    return stat.size;
}

async function runPgDumpToGzip(outFilePath: string): Promise<number> {
    const dbInfo = parseDatabaseUrl();
    const args = ['-h', dbInfo.host, '-p', dbInfo.port, '-U', dbInfo.user, '-d', dbInfo.database, '--no-password'];

    const child = spawn('pg_dump', args, {
        env: {
            ...process.env,
            PGPASSWORD: dbInfo.password,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrText = '';
    child.stderr?.on('data', (chunk) => {
        stderrText += chunk.toString('utf8');
    });

    const exitPromise = new Promise<void>((resolve, reject) => {
        child.on('error', (err) => {
            reject(new Error(`Không thể chạy pg_dump: ${err.message}`));
        });
        child.on('close', (code) => {
            if (code !== 0) {
                reject(new Error(`pg_dump thất bại (mã ${code}): ${stderrText.trim() || 'Lỗi không xác định'}`));
            } else {
                resolve();
            }
        });
    });

    if (!child.stdout) {
        throw new Error('pg_dump không mở được luồng stdout');
    }

    await Promise.all([
        pipeline(child.stdout, zlib.createGzip({ level: 6 }), fs.createWriteStream(outFilePath)),
        exitPromise,
    ]);

    return verifyGzipFileIntegrity(outFilePath);
}

async function packUploadsAndEnv(outTarGzPath: string): Promise<{ created: boolean; sizeBytes: number }> {
    const cwd = process.cwd();
    const uploadsDir = path.join(cwd, 'public', 'uploads');
    const hostEnvFile = fs.existsSync('/app/.env.host') ? '/app/.env.host' : path.join(cwd, '.env');

    const hasUploads = fs.existsSync(uploadsDir);
    const hasEnv = fs.existsSync(hostEnvFile);
    if (!hasUploads && !hasEnv) {
        return { created: false, sizeBytes: 0 };
    }

    let tempEnvDir: string | null = null;
    try {
        const tarArgs: string[] = ['-czf', outTarGzPath];
        if (hasUploads) {
            tarArgs.push('-C', cwd, 'public/uploads');
        }
        if (hasEnv) {
            if (path.resolve(hostEnvFile) === path.resolve(path.join(cwd, '.env'))) {
                tarArgs.push('-C', cwd, '.env');
            } else {
                tempEnvDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'htql-env-'));
                await fsp.copyFile(hostEnvFile, path.join(tempEnvDir, '.env'));
                tarArgs.push('-C', tempEnvDir, '.env');
            }
        }

        await execFileAsync('tar', tarArgs, { timeout: 10 * 60 * 1000 });
        const sizeBytes = await verifyGzipFileIntegrity(outTarGzPath);
        return { created: true, sizeBytes };
    } finally {
        if (tempEnvDir) {
            await fsp.rm(tempEnvDir, { recursive: true, force: true }).catch(() => {});
        }
    }
}

async function withSmbCredFile<T>(
    username: string,
    password: string,
    domain: string,
    fn: (credFilePath: string) => Promise<T>
): Promise<T> {
    const tmpFile = path.join(
        os.tmpdir(),
        `smb-cred-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.txt`
    );
    const lines: string[] = [];
    if (username) {
        lines.push(`username=${username}`);
        lines.push(`password=${password}`);
        if (domain) lines.push(`domain=${domain}`);
    } else {
        lines.push('guest');
    }
    await fsp.writeFile(tmpFile, `${lines.join('\n')}\n`, { mode: 0o600 });
    try {
        return await fn(tmpFile);
    } finally {
        await fsp.unlink(tmpFile).catch(() => {});
    }
}

async function runSmbCommand(
    host: string,
    shareName: string,
    credFilePath: string,
    command: string
): Promise<string> {
    const shareUnc = `//${escapeSmbArg(host)}/${escapeSmbArg(shareName)}`;
    const args = [shareUnc, '-A', credFilePath, '-c', command];
    const { stdout, stderr } = await execFileAsync('smbclient', args, { timeout: 10 * 60 * 1000 });
    return `${stdout || ''}\n${stderr || ''}`.trim();
}

async function ensureSmbDirectoryTree(
    host: string,
    shareName: string,
    credFilePath: string,
    segments: string[]
): Promise<void> {
    if (segments.length === 0) return;
    let current = '';
    for (const seg of segments) {
        const cleanSeg = escapeSmbArg(seg);
        if (!cleanSeg) continue;
        const parentCmd = current ? `cd "${current}"; ` : '';
        try {
            await runSmbCommand(host, shareName, credFilePath, `${parentCmd}mkdir "${cleanSeg}"`);
        } catch {
            // Directory may already exist (NT_STATUS_OBJECT_NAME_COLLISION); verify by cd below
        }
        current = current ? `${current}/${cleanSeg}` : cleanSeg;
        await runSmbCommand(host, shareName, credFilePath, `cd "${current}"`);
    }
}

export async function testLanConnection(input: LanConnectionInput): Promise<{ ok: boolean; message: string }> {
    const host = escapeSmbArg((input.lanHost || '').trim());
    const shareName = escapeSmbArg(sanitizeFolderToken(input.lanShareName));
    if (!host || !shareName) {
        return { ok: false, message: 'Vui lòng nhập đầy đủ IP/Hostname máy LAN và Tên thư mục Share.' };
    }

    let password = input.lanPassword || '';
    if (!password && input.useSavedPassword) {
        const cfg = await getBackupConfig();
        password = decryptField(cfg.lanPasswordEnc) || '';
    }

    const segments = normalizeSmbSharePath(input.lanSubPath || '');
    const probeLocal = path.join(os.tmpdir(), `htql_lan_probe_${Date.now()}.txt`);
    await fsp.writeFile(probeLocal, `htqlbenhvien LAN backup probe at ${new Date().toISOString()}\n`);

    try {
        await withSmbCredFile((input.lanUsername || '').trim(), password, (input.lanDomain || '').trim(), async (credFile) => {
            await ensureSmbDirectoryTree(host, shareName, credFile, segments);
            const targetPrefix = segments.length > 0 ? `cd "${segments.join('/')}"; ` : '';
            const probeRemoteName = path.basename(probeLocal);
            await runSmbCommand(host, shareName, credFile, `${targetPrefix}put "${probeLocal}" "${probeRemoteName}"`);
            await runSmbCommand(host, shareName, credFile, `${targetPrefix}del "${probeRemoteName}"`).catch(() => {});
        });

        const fullUnc = `\\\\${host}\\${shareName}${segments.length > 0 ? `\\${segments.join('\\')}` : ''}`;
        return {
            ok: true,
            message: `Kết nối & kiểm tra quyền ghi thành công tới ${fullUnc}`,
        };
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
            ok: false,
            message: `Kết nối LAN thất bại: ${msg}`,
        };
    } finally {
        await fsp.unlink(probeLocal).catch(() => {});
    }
}

async function cleanupOldLanBackups(
    host: string,
    shareName: string,
    credFilePath: string,
    subPathSegments: string[],
    retentionDays: number
): Promise<void> {
    if (retentionDays <= 0) return;
    const baseCd = subPathSegments.length > 0 ? `cd "${subPathSegments.join('/')}"; ` : '';
    const listing = await runSmbCommand(host, shareName, credFilePath, `${baseCd}ls`).catch(() => '');
    if (!listing) return;

    const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const folderRegex = /^\s*(\d{8}_\d{6})\s+D\b/gm;
    let match: RegExpExecArray | null;
    while ((match = folderRegex.exec(listing)) !== null) {
        const folderName = match[1];
        const y = Number(folderName.slice(0, 4));
        const mo = Number(folderName.slice(4, 6)) - 1;
        const d = Number(folderName.slice(6, 8));
        const h = Number(folderName.slice(9, 11));
        const mi = Number(folderName.slice(11, 13));
        const s = Number(folderName.slice(13, 15));
        const folderTime = Date.UTC(y, mo, d, h - 7, mi, s);
        if (folderTime < cutoffMs) {
            await runSmbCommand(host, shareName, credFilePath, `${baseCd}deltree "${folderName}"`).catch(() => {});
        }
    }
}

async function uploadBackupFolderToLan(
    cfg: BackupConfigStored,
    folderName: string,
    localDir: string,
    files: string[]
): Promise<{ lanPath: string }> {
    if (!cfg.lanHost || !cfg.lanShareName) {
        throw new Error('Chưa cấu hình IP máy LAN hoặc Tên Share');
    }
    const password = decryptField(cfg.lanPasswordEnc) || '';
    const subSegments = normalizeSmbSharePath(cfg.lanSubPath);
    const fullSegments = [...subSegments, folderName];

    await withSmbCredFile(cfg.lanUsername, password, cfg.lanDomain, async (credFile) => {
        await ensureSmbDirectoryTree(cfg.lanHost, cfg.lanShareName, credFile, fullSegments);
        const cdCmd = `cd "${fullSegments.join('/')}"; `;
        for (const fileName of files) {
            const localFile = path.join(localDir, fileName);
            if (fs.existsSync(localFile)) {
                await runSmbCommand(cfg.lanHost, cfg.lanShareName, credFile, `${cdCmd}put "${localFile}" "${fileName}"`);
            }
        }
        if (cfg.lanRetentionDays > 0) {
            await cleanupOldLanBackups(cfg.lanHost, cfg.lanShareName, credFile, subSegments, cfg.lanRetentionDays);
        }
    });

    const uncPath = `\\\\${cfg.lanHost}\\${cfg.lanShareName}\\${fullSegments.join('\\')}`;
    return { lanPath: uncPath };
}

async function cleanupOldLocalBackups(localRootDir: string, retentionDays: number): Promise<void> {
    if (retentionDays <= 0 || !fs.existsSync(localRootDir)) return;
    const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const entries = await fsp.readdir(localRootDir, { withFileTypes: true });
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (!/^\d{8}_\d{6}$/.test(entry.name)) continue;
        const fullPath = path.join(localRootDir, entry.name);
        const stat = await fsp.stat(fullPath).catch(() => null);
        if (stat && stat.mtimeMs < cutoffMs) {
            await fsp.rm(fullPath, { recursive: true, force: true }).catch(() => {});
        }
    }
}

async function notifyBackupFailure(cfg: BackupConfigStored, subject: string, details: string): Promise<void> {
    if (!cfg.notifyTelegramOnError) return;
    const text = `⚠️ <b>CẢNH BÁO BACKUP HTQLBENHVIEN</b>\n<b>Sự cố:</b> ${subject}\n<b>Chi tiết:</b> ${details}\n<b>Thời gian:</b> ${getVietnamDateTimeParts().timestampFolder}`;
    await sendTelegramMessage(text, cfg.telegramChatId || undefined).catch(() => {});
}

export async function runBackupNow(options: RunBackupOptions) {
    if (backupExecutionLock) {
        throw new Error('Hệ thống đang chạy một tiến trình backup khác, vui lòng đợi hoàn tất.');
    }

    backupExecutionLock = true;
    const startMs = Date.now();
    const cfg = await getBackupConfig();
    const vn = getVietnamDateTimeParts();
    const folderName = vn.timestampFolder;
    const localRoot = resolveLocalBackupRoot(cfg);
    const targetDir = path.join(localRoot, folderName);

    const shouldIncludeUploads =
        options.includeUploads !== undefined
            ? options.includeUploads
            : cfg.uploadsMode !== 'OFF';
    const scope = shouldIncludeUploads ? 'FULL' : 'DB_ONLY';

    const log = await prisma.backupLog.create({
        data: {
            triggerType: options.triggerType,
            scope,
            status: 'RUNNING',
            backupFolder: folderName,
            localPath: targetDir,
            scheduleSlotKey: options.scheduleSlotKey || null,
            triggeredBy: options.triggeredBy || null,
        },
    });

    let dbFileCreated = false;

    try {
        await fsp.mkdir(targetDir, { recursive: true, mode: 0o700 });
        const dbInfo = parseDatabaseUrl();
        const dbFileName = `db_${dbInfo.database || 'htqldb'}.sql.gz`;
        const dbFilePath = path.join(targetDir, dbFileName);

        const dbSizeBytes = await runPgDumpToGzip(dbFilePath);
        await fsp.chmod(dbFilePath, 0o600).catch(() => {});
        dbFileCreated = true;

        const uploadedFiles = [dbFileName];
        let uploadsFileName: string | null = null;
        let uploadsSizeBytes = 0;

        if (shouldIncludeUploads) {
            const tarName = 'uploads.tar.gz';
            const tarPath = path.join(targetDir, tarName);
            const packed = await packUploadsAndEnv(tarPath);
            if (packed.created) {
                await fsp.chmod(tarPath, 0o600).catch(() => {});
                uploadsFileName = tarName;
                uploadsSizeBytes = packed.sizeBytes;
                uploadedFiles.push(tarName);
            }
        }

        const totalSizeBytes = dbSizeBytes + uploadsSizeBytes;
        let lanCopied = false;
        let lanPath: string | null = null;
        let lanError: string | null = null;

        if (cfg.lanEnabled) {
            try {
                const lanRes = await uploadBackupFolderToLan(cfg, folderName, targetDir, uploadedFiles);
                lanCopied = true;
                lanPath = lanRes.lanPath;
            } catch (lanErr: unknown) {
                lanError = lanErr instanceof Error ? lanErr.message : String(lanErr);
                await notifyBackupFailure(cfg, 'Copy file backup sang máy Windows LAN thất bại', lanError);
            }
        }

        // Chỉ dọn bản cũ khi backup mới đã tạo & xác minh toàn vẹn thành công
        await cleanupOldLocalBackups(localRoot, cfg.localRetentionDays);

        const finalStatus = cfg.lanEnabled && !lanCopied ? 'PARTIAL_LAN_FAILED' : 'SUCCESS';
        const updated = await prisma.backupLog.update({
            where: { id: log.id },
            data: {
                status: finalStatus,
                dbFileName,
                dbSizeBytes,
                uploadsFileName,
                uploadsSizeBytes: uploadsFileName ? uploadsSizeBytes : null,
                totalSizeBytes,
                lanCopied,
                lanPath,
                lanError,
                durationMs: Date.now() - startMs,
                finishedAt: new Date(),
            },
        });

        return updated;
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!dbFileCreated) {
            await fsp.rm(targetDir, { recursive: true, force: true }).catch(() => {});
        }
        await notifyBackupFailure(cfg, 'Sao lưu Database thất bại', msg);

        const failed = await prisma.backupLog.update({
            where: { id: log.id },
            data: {
                status: 'FAILED',
                errorMessage: msg,
                durationMs: Date.now() - startMs,
                finishedAt: new Date(),
            },
        });
        throw Object.assign(new Error(msg), { logRecord: failed });
    } finally {
        backupExecutionLock = false;
    }
}

export async function retryLanCopyForLog(logId: string) {
    if (backupExecutionLock) {
        throw new Error('Hệ thống đang bận xử lý tác vụ backup khác.');
    }
    const existing = await prisma.backupLog.findUnique({ where: { id: logId } });
    if (!existing) {
        throw new Error('Không tìm thấy bản ghi backup');
    }
    if (!existing.localPath || !fs.existsSync(existing.localPath)) {
        throw new Error('Thư mục backup trên máy chủ không còn tồn tại để copy sang LAN');
    }

    const cfg = await getBackupConfig();
    if (!cfg.lanEnabled) {
        throw new Error('Chức năng đồng bộ máy Windows LAN đang TẮT trong cấu hình');
    }

    const filesToSend: string[] = [];
    if (existing.dbFileName) filesToSend.push(existing.dbFileName);
    if (existing.uploadsFileName) filesToSend.push(existing.uploadsFileName);
    if (filesToSend.length === 0) {
        throw new Error('Không tìm thấy file hợp lệ trong bản sao lưu này');
    }

    backupExecutionLock = true;
    try {
        const lanRes = await uploadBackupFolderToLan(cfg, existing.backupFolder, existing.localPath, filesToSend);
        return await prisma.backupLog.update({
            where: { id: existing.id },
            data: {
                status: 'SUCCESS',
                lanCopied: true,
                lanPath: lanRes.lanPath,
                lanError: null,
            },
        });
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        await prisma.backupLog.update({
            where: { id: existing.id },
            data: {
                status: 'PARTIAL_LAN_FAILED',
                lanCopied: false,
                lanError: msg,
            },
        });
        throw new Error(msg);
    } finally {
        backupExecutionLock = false;
    }
}

export async function checkAndRunScheduledBackup(): Promise<void> {
    if (backupExecutionLock) return;

    const now = new Date();
    const vn = getVietnamDateTimeParts(now);
    const minuteKey = `${vn.dateStamp}_${vn.hhmm}`;
    if (minuteKey === lastCheckedMinuteKey) return;
    lastCheckedMinuteKey = minuteKey;

    try {
        const cfg = await getBackupConfig();
        const evalResult = evaluateScheduleDue(cfg, now);
        if (!evalResult.due || !evalResult.slotKey) return;

        const alreadyRan = await prisma.backupLog.findFirst({
            where: {
                scheduleSlotKey: evalResult.slotKey,
                status: { in: ['RUNNING', 'SUCCESS', 'PARTIAL_LAN_FAILED'] },
            },
            select: { id: true },
        });
        if (alreadyRan) return;

        await runBackupNow({
            triggerType: 'SCHEDULED',
            includeUploads: evalResult.includeUploads,
            scheduleSlotKey: evalResult.slotKey,
            triggeredBy: 'SCHEDULER',
        });
    } catch (err) {
        console.error('[BackupScheduler] Scheduled backup error:', err);
    }
}

export function startBackupScheduler(): void {
    const g = globalThis as typeof globalThis & { __htqlBackupSchedulerTimer?: NodeJS.Timeout };
    if (g.__htqlBackupSchedulerTimer) return;

    g.__htqlBackupSchedulerTimer = setInterval(() => {
        void checkAndRunScheduledBackup();
    }, 30 * 1000);

    // Đảm bảo timer không giữ node process treo khi shutdown
    if (typeof g.__htqlBackupSchedulerTimer.unref === 'function') {
        g.__htqlBackupSchedulerTimer.unref();
    }
}

export function isBackupBusy(): boolean {
    return backupExecutionLock;
}
