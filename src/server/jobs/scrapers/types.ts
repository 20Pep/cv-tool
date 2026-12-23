import type { JobPortal, JobSearchCriteria, WorkModality } from '../../../shared/schemas.js';

export interface RawJobOffer {
  source: JobPortal;
  sourceId: string | null;
  url: string;
  title: string;
  company: string;
  location: string;
  modalities: WorkModality[];
  description: string;
  postedText: string | null;
}

export interface ScrapeContext {
  signal?: AbortSignal;
}

export interface PortalScraper {
  readonly id: JobPortal;
  search(criteria: JobSearchCriteria, context?: ScrapeContext): Promise<RawJobOffer[]>;
  details?(offer: RawJobOffer, context?: ScrapeContext): Promise<Partial<RawJobOffer>>;
}

export class PortalScrapeError extends Error {
  /** El portal respondió con un bloqueo explícito (captcha, 403/429, login). */
  readonly blocked: boolean;

  constructor(message: string, options: { blocked?: boolean } = {}) {
    super(message);
    this.name = 'PortalScrapeError';
    this.blocked = options.blocked ?? false;
  }
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof PortalScrapeError) {
    return error.message;
  }

  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

export function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted === true) {
    throw new PortalScrapeError('Búsqueda cancelada.', { blocked: false });
  }
}
