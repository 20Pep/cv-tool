import {
  type JobOfferDetail,
  type JobOfferInfo,
  JobOfferStatus,
  JobPortal,
  WorkModality,
} from '../../shared/schemas.js';
import type { AppDatabase } from '../db.js';

export interface UpsertJobOfferInput {
  source: JobPortal;
  sourceId: string | null;
  url: string;
  title: string;
  company: string;
  location: string;
  modalities: WorkModality[];
  description: string;
  postedText: string | null;
  matchPct: number;
  matchedKeywords: string[];
}

export interface JobOfferFilters {
  status?: JobOfferStatus;
  source?: JobPortal;
  limit?: number;
}

interface RawOfferRow {
  id: number;
  source: string;
  sourceId: string | null;
  url: string;
  title: string;
  company: string;
  location: string;
  modalities: string;
  description?: string;
  descriptionPreview?: string;
  postedText: string | null;
  matchPct: number;
  matchedKeywords: string;
  status: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

const OFFER_COLUMNS = `
  id, source, source_id AS sourceId, url, title, company, location,
  modalities, posted_text AS postedText, match_pct AS matchPct,
  matched_keywords AS matchedKeywords, status,
  first_seen_at AS firstSeenAt, last_seen_at AS lastSeenAt
`;

export function listJobOffers(db: AppDatabase, filters: JobOfferFilters = {}): JobOfferInfo[] {
  const clauses: string[] = [];
  const parameters: unknown[] = [];

  if (filters.status !== undefined) {
    clauses.push('status = ?');
    parameters.push(filters.status);
  }

  if (filters.source !== undefined) {
    clauses.push('source = ?');
    parameters.push(filters.source);
  }

  const where = clauses.length === 0 ? '' : `WHERE ${clauses.join(' AND ')}`;
  const limit = Math.min(Math.max(filters.limit ?? 500, 1), 1000);
  const rows = db
    .prepare(
      `
        SELECT
          ${OFFER_COLUMNS},
          substr(description, 1, 321) AS descriptionPreview
        FROM job_offers
        ${where}
        ORDER BY match_pct DESC, first_seen_at DESC, id DESC
        LIMIT ?
      `,
    )
    .all(...parameters, limit) as RawOfferRow[];

  return rows.map(toJobOfferInfo);
}

export function getJobOffer(db: AppDatabase, id: number): JobOfferDetail | null {
  const row = db
    .prepare(
      `
        SELECT
          ${OFFER_COLUMNS},
          description
        FROM job_offers
        WHERE id = ?
      `,
    )
    .get(id) as RawOfferRow | undefined;

  if (row === undefined) {
    return null;
  }

  return {
    ...toJobOfferInfo({ ...row, descriptionPreview: row.description ?? '' }),
    description: row.description ?? '',
  };
}

export function upsertJobOffer(
  db: AppDatabase,
  input: UpsertJobOfferInput,
): { id: number; added: boolean } {
  const existing = db
    .prepare('SELECT id FROM job_offers WHERE source = ? AND url = ?')
    .get(input.source, input.url) as { id: number } | undefined;

  if (existing !== undefined) {
    db.prepare(
      `
        UPDATE job_offers SET
          source_id = ?,
          title = ?,
          company = ?,
          location = ?,
          modalities = ?,
          description = ?,
          posted_text = ?,
          match_pct = ?,
          matched_keywords = ?,
          last_seen_at = datetime('now')
        WHERE id = ?
      `,
    ).run(
      input.sourceId,
      input.title,
      input.company,
      input.location,
      JSON.stringify(input.modalities),
      input.description,
      input.postedText,
      Math.round(input.matchPct),
      JSON.stringify(input.matchedKeywords),
      existing.id,
    );

    return { id: existing.id, added: false };
  }

  const result = db
    .prepare(
      `
        INSERT INTO job_offers (
          source, source_id, url, title, company, location, modalities,
          description, posted_text, match_pct, matched_keywords
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
    )
    .run(
      input.source,
      input.sourceId,
      input.url,
      input.title,
      input.company,
      input.location,
      JSON.stringify(input.modalities),
      input.description,
      input.postedText,
      Math.round(input.matchPct),
      JSON.stringify(input.matchedKeywords),
    );

  return { id: Number(result.lastInsertRowid), added: true };
}

export function updateJobOfferStatus(
  db: AppDatabase,
  id: number,
  status: JobOfferStatus,
): JobOfferDetail | null {
  const existing = getJobOffer(db, id);

  if (existing === null) {
    return null;
  }

  db.prepare('UPDATE job_offers SET status = ? WHERE id = ?').run(status, id);

  return getJobOffer(db, id);
}

function toJobOfferInfo(row: RawOfferRow): JobOfferInfo {
  const previewRaw = row.descriptionPreview ?? '';
  const descriptionPreview =
    previewRaw.length > 320 ? `${previewRaw.slice(0, 319).trimEnd()}…` : previewRaw;

  return {
    id: row.id,
    source: JobPortal.parse(row.source),
    sourceId: row.sourceId,
    url: row.url,
    title: row.title,
    company: row.company,
    location: row.location,
    modalities: parseModalities(row.modalities),
    descriptionPreview,
    postedText: row.postedText,
    matchPct: row.matchPct,
    matchedKeywords: parseStringArray(row.matchedKeywords),
    status: JobOfferStatus.parse(row.status),
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
  };
}

function parseModalities(raw: string): WorkModality[] {
  return parseStringArray(raw).flatMap((value) => {
    const parsed = WorkModality.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter((value): value is string => typeof value === 'string');
  } catch {
    return [];
  }
}
