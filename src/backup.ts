import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import {
    getAllResults,
    importRows,
    type BackupRow,
    type SavedRow,
} from './db';

export const NOT_BACKUP_MESSAGE = 'This is not a Brux Counter backup file.';

const APP_ID = 'brux-counter';
const FORMAT = 1;

function pad(n: number): string {
    return n < 10 ? `0${n}` : String(n);
}

function stamp(d: Date): string {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function toBackupRow(r: SavedRow): BackupRow {
    return {
        job_id: r.job_id,
        file_name: r.file_name,
        rec_date: r.rec_date,
        count: r.count,
        episodes: r.episodes,
        possible: r.possible,
        duration_sec: r.duration_sec,
        created_at: r.created_at,
    };
}

async function shareTextFile(
    fileName: string,
    content: string,
    mimeType: string,
    uti: string
): Promise<void> {
    const file = new File(Paths.cache, fileName);
    file.create({ overwrite: true });
    await file.write(content);
    if (!(await Sharing.isAvailableAsync())) {
        throw new Error('Sharing is not available on this device.');
    }
    await Sharing.shareAsync(file.uri, {
        mimeType,
        dialogTitle: fileName,
        UTI: uti,
    });
}

/** Returns 'empty' if there is nothing to export, otherwise opens the share sheet. */
export async function shareBackup(): Promise<'shared' | 'empty'> {
    const rows = await getAllResults();
    if (rows.length === 0) return 'empty';
    const now = new Date();
    const payload = {
        app: APP_ID,
        format: FORMAT,
        exportedAt: now.toISOString(),
        rows: rows.map(toBackupRow),
    };
    await shareTextFile(
        `brux-backup-${stamp(now)}.json`,
        JSON.stringify(payload, null, 2),
        'application/json',
        'public.json'
    );
    return 'shared';
}

function csvCell(v: string | number): string {
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function shareCsv(): Promise<'shared' | 'empty'> {
    const rows = await getAllResults();
    if (rows.length === 0) return 'empty';
    const lines = ['date,count,episodes,possible,duration_min,file_name'];
    for (const r of rows) {
        const durationMin = Math.round((r.duration_sec / 60) * 10) / 10;
        lines.push(
            [
                r.rec_date,
                r.count,
                r.episodes,
                r.possible,
                durationMin,
                r.file_name,
            ]
                .map(csvCell)
                .join(',')
        );
    }
    // BOM so Excel reads file names as UTF-8.
    const content = '\uFEFF' + lines.join('\r\n') + '\r\n';
    await shareTextFile(
        `brux-export-${stamp(new Date())}.csv`,
        content,
        'text/csv',
        'public.comma-separated-values-text'
    );
    return 'shared';
}

function isNonNegInt(v: unknown): v is number {
    return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function isRow(v: unknown): v is BackupRow {
    if (typeof v !== 'object' || v === null) return false;
    const r = v as Record<string, unknown>;
    return (
        typeof r.job_id === 'string' &&
        r.job_id.length > 0 &&
        typeof r.file_name === 'string' &&
        typeof r.rec_date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(r.rec_date) &&
        isNonNegInt(r.count) &&
        isNonNegInt(r.episodes) &&
        isNonNegInt(r.possible) &&
        typeof r.duration_sec === 'number' &&
        Number.isFinite(r.duration_sec) &&
        r.duration_sec >= 0 &&
        typeof r.created_at === 'string' &&
        !Number.isNaN(Date.parse(r.created_at))
    );
}

/** Parses and validates backup text. Throws Error(NOT_BACKUP_MESSAGE) if anything is wrong. */
export function parseBackup(text: string): BackupRow[] {
    let data: unknown;
    try {
        data = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
        throw new Error(NOT_BACKUP_MESSAGE);
    }
    if (typeof data !== 'object' || data === null) {
        throw new Error(NOT_BACKUP_MESSAGE);
    }
    const d = data as Record<string, unknown>;
    if (d.app !== APP_ID || d.format !== FORMAT || !Array.isArray(d.rows)) {
        throw new Error(NOT_BACKUP_MESSAGE);
    }
    if (!d.rows.every(isRow)) {
        throw new Error(NOT_BACKUP_MESSAGE);
    }
    return d.rows as BackupRow[];
}

export type ImportOutcome =
    | { status: 'cancelled' }
    | { status: 'ok'; added: number; skipped: number };

/** Lets the user pick a backup file and merges it in. Never deletes or overwrites. */
export async function importBackup(): Promise<ImportOutcome> {
    const picked = await DocumentPicker.getDocumentAsync({
        // Some phones label .json files as octet-stream; the content is validated below anyway.
        type: ['application/json', 'application/octet-stream'],
        copyToCacheDirectory: true,
        multiple: false,
    });
    if (picked.canceled || picked.assets.length === 0) {
        return { status: 'cancelled' };
    }
    const text = await new File(picked.assets[0].uri).text();
    const rows = parseBackup(text);
    const { added, skipped } = await importRows(rows);
    return { status: 'ok', added, skipped };
}