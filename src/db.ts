import * as SQLite from 'expo-sqlite';

import type { JobResult } from '../modules/brux-analyzer';
import { dateFromName } from './dateFromName';

export type SavedRow = {
    id: number;
    job_id: string;
    file_name: string;
    rec_date: string;
    count: number;
    episodes: number;
    possible: number;
    duration_sec: number;
    created_at: string;
};

/** A result as stored in a backup file (no local id). */
export type BackupRow = Omit<SavedRow, 'id'>;

/** Current schema version, stored in PRAGMA user_version. */
const SCHEMA_VERSION = 2;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Runs pending migrations once, inside one transaction.
 * v1: results table (phones that already have it keep their data: CREATE IF NOT EXISTS).
 * v2: settings table.
 */
async function migrate(db: SQLite.SQLiteDatabase): Promise<void> {
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    const current = row?.user_version ?? 0;
    if (current >= SCHEMA_VERSION) return;

    await db.withTransactionAsync(async () => {
        if (current < 1) {
            await db.execAsync(`
        CREATE TABLE IF NOT EXISTS results (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          job_id       TEXT UNIQUE NOT NULL,
          file_name    TEXT NOT NULL,
          rec_date     TEXT NOT NULL,
          count        INTEGER NOT NULL,
          episodes     INTEGER NOT NULL,
          possible     INTEGER NOT NULL,
          duration_sec REAL NOT NULL,
          created_at   TEXT NOT NULL
        );
      `);
        }
        if (current < 2) {
            await db.execAsync(
                'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);'
            );
        }
        await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    });
    console.log(`[db] migrated user_version ${current} -> ${SCHEMA_VERSION}`);
}

function getDb(): Promise<SQLite.SQLiteDatabase> {
    if (!dbPromise) {
        dbPromise = (async () => {
            const db = await SQLite.openDatabaseAsync('brux.db');
            await migrate(db);
            return db;
        })().catch((e) => {
            dbPromise = null;
            throw e;
        });
    }
    return dbPromise;
}

export async function getSetting(key: string): Promise<string | null> {
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM settings WHERE key = ?',
        [key]
    );
    return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
    const db = await getDb();
    await db.runAsync(
        `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [key, value]
    );
}

export async function getAllResults(): Promise<SavedRow[]> {
    const db = await getDb();
    return db.getAllAsync<SavedRow>(
        'SELECT * FROM results ORDER BY rec_date, id'
    );
}

/** Inserts the result. Returns true if a new row was added, false if this jobId was already saved. */
export async function saveResult(r: JobResult): Promise<boolean> {
    if (r.status !== 'done') return false;
    const db = await getDb();
    const res = await db.runAsync(
        `INSERT OR IGNORE INTO results
       (job_id, file_name, rec_date, count, episodes, possible, duration_sec, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            r.jobId,
            r.fileName,
            dateFromName(r.fileName, r.analyzedAt),
            r.count,
            r.episodes,
            r.possible,
            r.durationSec,
            r.analyzedAt,
        ]
    );
    const inserted = res.changes > 0;
    const total = await db.getFirstAsync<{ n: number }>(
        'SELECT COUNT(*) AS n FROM results'
    );
    console.log(
        `[db] save ${r.jobId} (${r.fileName}) -> ${inserted ? 'inserted' : 'duplicate, ignored'}; rows=${total?.n ?? '?'}`
    );
    return inserted;
}

export async function deleteResult(id: number): Promise<void> {
    const db = await getDb();
    await db.runAsync('DELETE FROM results WHERE id = ?', [id]);
    console.log(`[db] deleted row ${id}`);
}

/**
 * Inserts backup rows with INSERT OR IGNORE on job_id, in one transaction.
 * Never updates or deletes existing rows.
 */
export async function importRows(
    rows: BackupRow[]
): Promise<{ added: number; skipped: number }> {
    const db = await getDb();
    let added = 0;
    await db.withTransactionAsync(async () => {
        for (const r of rows) {
            const res = await db.runAsync(
                `INSERT OR IGNORE INTO results
           (job_id, file_name, rec_date, count, episodes, possible, duration_sec, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    r.job_id,
                    r.file_name,
                    r.rec_date,
                    r.count,
                    r.episodes,
                    r.possible,
                    r.duration_sec,
                    r.created_at,
                ]
            );
            added += res.changes;
        }
    });
    console.log(
        `[db] import: ${rows.length} rows in file, ${added} added, ${rows.length - added} skipped`
    );
    return { added, skipped: rows.length - added };
}