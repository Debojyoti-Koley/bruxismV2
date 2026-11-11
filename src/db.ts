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

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

function getDb(): Promise<SQLite.SQLiteDatabase> {
    if (!dbPromise) {
        dbPromise = (async () => {
            const db = await SQLite.openDatabaseAsync('brux.db');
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
            return db;
        })().catch((e) => {
            dbPromise = null;
            throw e;
        });
    }
    return dbPromise;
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