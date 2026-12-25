import type { LocalDate } from '@/domain/time';
import type { SqlValue } from './db';
import { EXPORT_FORMAT_VERSION, type ExportBundle } from './export';
import { DEFAULT_PREFS } from './prefs';
import { LOCAL_USER_TABLES, SCHEMA_VERSION, SYNCED_TABLES, type SyncedTable } from './schema';
import type { Row, Store } from './store';
import { AppError } from './training';

type BackupTable = SyncedTable | (typeof LOCAL_USER_TABLES)[number];
const TABLES: readonly BackupTable[] = [...SYNCED_TABLES, ...LOCAL_USER_TABLES];
const DRAFT_TABLES = ['sessions', 'session_exercises', 'session_sets'];
/** Agreeing to send chats to an AI provider is asked again on every device. */
const PREFS_NOT_RESTORED = ['coachConsent'];

export interface RestoreOptions {
  today: LocalDate;
  /** Replace units, targets, trackers and other settings with the ones in the backup. */
  settings: boolean;
}

export interface RestoreSummary {
  exportedAt: string;
  /** Entries that are not on this device yet, per table (settings are not counted). */
  added: Partial<Record<BackupTable, number>>;
  total: number;
  /** Entries left as they are because this device already has them, or because they were deleted in the account. */
  kept: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCell = (v: unknown): v is SqlValue => v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));

/** Reads an exported file. Anything that is not a complete, readable export is refused before a row is written. */
export function parseBackup(text: string): ExportBundle {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new AppError('backup_invalid');
  }
  if (!isObj(raw) || raw.format !== 'kinset-export' || typeof raw.formatVersion !== 'number' || typeof raw.schemaVersion !== 'number' || !isObj(raw.tables)) throw new AppError('backup_invalid');
  if (raw.formatVersion > EXPORT_FORMAT_VERSION || raw.schemaVersion > SCHEMA_VERSION) throw new AppError('backup_newer');
  for (const t of TABLES) {
    const rows = raw.tables[t];
    if (rows === undefined) continue; // exported before this table existed
    if (!Array.isArray(rows)) throw new AppError('backup_damaged');
    for (const r of rows) if (!isObj(r) || typeof r.id !== 'string' || !r.id || !Object.values(r).every(isCell)) throw new AppError('backup_damaged');
  }
  return raw as unknown as ExportBundle;
}

interface Planned {
  table: BackupTable;
  row: Row & { id: string };
  /** Unfinished workouts stay on this device until they are finished, as everywhere else. */
  draft: boolean;
}

async function plan(store: Store, bundle: ExportBundle, today: LocalDate): Promise<{ rows: Planned[]; kept: number }> {
  const { db } = store;
  const rowsOf = (t: BackupTable) => (bundle.tables[t] ?? []) as (Row & { id: string })[];
  const activeProgram = await db.first<{ id: string }>('SELECT id FROM programs WHERE active = 1 AND deleted_at IS NULL');
  const activeSession = await db.first<{ id: string }>(`SELECT id FROM sessions WHERE status = 'active' AND deleted_at IS NULL`);
  const unfinished = new Set(rowsOf('sessions').filter((s) => s.status === 'active').map((s) => s.id));
  const rows: Planned[] = [];
  let kept = 0;
  for (const table of TABLES) {
    if (table === 'prefs') continue;
    // A deleted entry can come back on a local-only device. In an account deletions are final on every device.
    const live = store.syncEnabled || (LOCAL_USER_TABLES as readonly string[]).includes(table) ? '' : 'WHERE deleted_at IS NULL';
    const here = new Set((await db.all<{ id: string }>(`SELECT id FROM ${table} ${live}`)).map((r) => r.id));
    for (const source of rowsOf(table)) {
      if (here.has(source.id)) {
        kept += 1;
        continue;
      }
      const row = { ...source };
      const draft = DRAFT_TABLES.includes(table) && unfinished.has((table === 'sessions' ? row.id : row.session_id) as string);
      if (draft && activeSession) continue; // one workout at a time: the one running here wins
      if (activeProgram && table === 'programs') row.active = 0;
      // The plan in use here keeps the calendar; the backup's other plan must not book the same days.
      if (activeProgram && table === 'scheduled_workouts' && row.status === 'planned' && row.program_id && row.program_id !== activeProgram.id && String(row.local_date) >= today) continue;
      rows.push({ table, row, draft });
    }
  }
  return { rows, kept };
}

function summarize(bundle: ExportBundle, p: { rows: Planned[]; kept: number }): RestoreSummary {
  const added: RestoreSummary['added'] = {};
  for (const r of p.rows) added[r.table] = (added[r.table] ?? 0) + 1;
  return { exportedAt: bundle.exportedAt, added, total: p.rows.length, kept: p.kept };
}

/** A setting is taken over only if it is one this build knows and has the same shape. */
function fitsPref(id: string, value: unknown): boolean {
  if (!(id in DEFAULT_PREFS) || typeof value !== 'string') return false;
  let v: unknown;
  try {
    v = JSON.parse(value);
  } catch {
    return false;
  }
  const def = (DEFAULT_PREFS as unknown as Record<string, unknown>)[id];
  if (def === null || v === null) return def === null || id === 'quietStart' || id === 'quietEnd';
  return typeof def === typeof v && Array.isArray(def) === Array.isArray(v);
}

/** What a restore would do, without writing anything. */
export async function previewRestore(store: Store, bundle: ExportBundle, today: LocalDate): Promise<RestoreSummary> {
  return summarize(bundle, await plan(store, bundle, today));
}

/**
 * Adds what is missing on this device and never overwrites or removes an entry that is here, so restoring
 * the same file twice is harmless. One transaction: a damaged file changes nothing.
 */
export async function restoreBackup(store: Store, bundle: ExportBundle, opts: RestoreOptions): Promise<RestoreSummary> {
  try {
    return await store.tx(async () => {
      const p = await plan(store, bundle, opts.today);
      const now = store.now();
      for (const { table, row, draft } of p.rows) {
        if ((LOCAL_USER_TABLES as readonly string[]).includes(table)) await store.writeRow(table, row);
        else {
          const full: Row = { ...row, created_at: row.created_at ?? now, updated_at: row.updated_at ?? now, deleted_at: null, rev: 0 };
          await store.writeRow(table, full);
          if (!draft) await store.enqueue(table, row.id, 'upsert', 0, full);
        }
        store.touch(table);
      }
      if (opts.settings) {
        for (const r of bundle.tables.prefs ?? []) {
          const id = r.id as string;
          if (PREFS_NOT_RESTORED.includes(id) || !fitsPref(id, r.value)) continue;
          await store.put('prefs', { id, value: r.value as string });
        }
      }
      return summarize(bundle, p);
    });
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError('backup_damaged');
  }
}
