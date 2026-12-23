import { normalizeForMatch } from '../../shared/keywords.js';
import {
  type BrowserProfileMode,
  BrowserProfileMode as BrowserProfileModeSchema,
  DEFAULT_JOB_SEARCH_CRITERIA,
  type JobPortal,
  JobSearchCriteria,
  type JobSearchRun,
  JobSearchRun as JobSearchRunSchema,
  type WorkModality,
} from '../../shared/schemas.js';
import type { AppDatabase } from '../db.js';

const CRITERIA_KEY = 'jobSearch.criteria';
const LAST_RUN_KEY = 'jobSearch.lastRun';
const PROFILE_MODE_KEY = 'jobSearch.browserProfileMode';

export function getBrowserProfileMode(db: AppDatabase): BrowserProfileMode {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(PROFILE_MODE_KEY) as
    | { value: string }
    | undefined;

  if (row === undefined) {
    return 'dedicated';
  }

  try {
    const parsed = BrowserProfileModeSchema.safeParse(JSON.parse(row.value));
    return parsed.success ? parsed.data : 'dedicated';
  } catch {
    return 'dedicated';
  }
}

export function saveBrowserProfileMode(
  db: AppDatabase,
  mode: BrowserProfileMode,
): BrowserProfileMode {
  const parsed = BrowserProfileModeSchema.parse(mode);
  writeJsonSetting(db, PROFILE_MODE_KEY, parsed);
  return parsed;
}

export function getJobSearchCriteria(db: AppDatabase): JobSearchCriteria {
  return readJsonSetting(db, CRITERIA_KEY, JobSearchCriteria) ?? { ...DEFAULT_JOB_SEARCH_CRITERIA };
}

export function saveJobSearchCriteria(
  db: AppDatabase,
  criteria: JobSearchCriteria,
): JobSearchCriteria {
  const normalized = normalizeCriteria(criteria);
  writeJsonSetting(db, CRITERIA_KEY, normalized);

  return normalized;
}

export function getLastJobSearchRun(db: AppDatabase): JobSearchRun | null {
  return readJsonSetting(db, LAST_RUN_KEY, JobSearchRunSchema);
}

export function saveLastJobSearchRun(db: AppDatabase, run: JobSearchRun): void {
  writeJsonSetting(db, LAST_RUN_KEY, JobSearchRunSchema.parse(run));
}

/** Ordena y deduplica listas para que la búsqueda sea estable y repetible. */
export function normalizeCriteria(criteria: JobSearchCriteria): JobSearchCriteria {
  const parsed = JobSearchCriteria.parse(criteria);
  const seenKeywords = new Set<string>();
  const keywords = parsed.keywords.filter((keyword) => {
    const key = normalizeForMatch(keyword);
    if (key.length === 0 || seenKeywords.has(key)) {
      return false;
    }

    seenKeywords.add(key);
    return true;
  });
  const modalities = [...new Set(parsed.modalities)] as WorkModality[];
  const portals = [...new Set(parsed.portals)] as JobPortal[];

  return JobSearchCriteria.parse({
    ...parsed,
    query: parsed.query.trim().replace(/\s+/g, ' '),
    keywords,
    location: parsed.location.trim().replace(/\s+/g, ' '),
    modalities,
    portals,
  });
}

function readJsonSetting<T>(
  db: AppDatabase,
  key: string,
  schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } },
): T | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;

  if (row === undefined) {
    return null;
  }

  try {
    const parsed = schema.safeParse(JSON.parse(row.value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeJsonSetting(db: AppDatabase, key: string, value: unknown): void {
  db.prepare(
    `
      INSERT INTO settings (key, value)
      VALUES (?, ?)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value
    `,
  ).run(key, JSON.stringify(value));
}
