import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildProfileTextForMatch } from '../../shared/cvText.js';
import {
  buildPortalSearchUrls,
  findMatchedKeywords,
  isAllowedOfferUrl,
  JOB_PORTAL_LABELS,
  offerMatchesCriteria,
  scoreOfferAgainstProfile,
} from '../../shared/jobSearch.js';
import type {
  BrowserProfileMode,
  JobPortal,
  JobSearchCriteria,
  JobSearchRun,
  JobSearchState,
  PortalSearchResult,
  PortalSessionStatus,
  WorkModality,
} from '../../shared/schemas.js';
import type { AppDatabase } from '../db.js';
import { getStoredProfile } from '../profile/repository.js';
import { upsertJobOffer } from './repository.js';
import {
  ensurePrivateProfileDir,
  type LoginPortal,
  type LoginWindow,
  openPortalLoginWindow,
  personalChromeProfileDir,
} from './scrapers/browser.js';
import { createComputrabajoScraper } from './scrapers/computrabajo.js';
import { createIndeedScraper } from './scrapers/indeed.js';
import { createLinkedinScraper } from './scrapers/linkedin.js';
import { PortalScrapeError, type PortalScraper, type RawJobOffer } from './scrapers/types.js';
import {
  getBrowserProfileMode,
  getJobSearchCriteria,
  getLastJobSearchRun,
  saveBrowserProfileMode,
  saveJobSearchCriteria,
  saveLastJobSearchRun,
} from './settings.js';

export class JobSearchServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JobSearchServiceError';
  }
}

export interface JobSearchServiceOptions {
  scrapers?: Partial<Record<JobPortal, PortalScraper>>;
  detailLimits?: Partial<Record<JobPortal, number>>;
  detailDelaysMs?: Partial<Record<JobPortal, number>>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** Carpeta raíz de perfiles de Chrome dedicados por portal. */
  profilesDir?: string;
  /** Para tests: reemplaza la apertura real de la ventana de login. */
  loginWindowOpener?: (portal: LoginPortal, profileDir: string) => Promise<LoginWindow>;
}

export interface StartSearchResult {
  started: boolean;
  criteria: JobSearchCriteria;
}

export interface JobSearchService {
  getState(): JobSearchState;
  getCriteria(): JobSearchCriteria;
  startSearch(criteria?: JobSearchCriteria): Promise<StartSearchResult>;
  runSearch(criteria: JobSearchCriteria): Promise<JobSearchRun>;
  maybeRunDaily(): Promise<boolean>;
  getPortalSessions(): PortalSessionStatus[];
  getBrowserProfileSettings(): {
    profileMode: BrowserProfileMode;
    personalChromeAvailable: boolean;
  };
  setBrowserProfileMode(mode: BrowserProfileMode): BrowserProfileMode;
  openPortalLogin(portal: LoginPortal): Promise<PortalSessionStatus>;
  whenIdle(): Promise<void>;
  close(): Promise<void>;
}

const DEFAULT_DETAIL_LIMITS: Record<JobPortal, number> = {
  computrabajo: 30,
  linkedin: 8,
  indeed: 4,
};

const DEFAULT_DETAIL_DELAYS_MS: Record<JobPortal, number> = {
  computrabajo: 150,
  linkedin: 1_500,
  indeed: 2_000,
};

const DAILY_INTERVAL_MS = 24 * 60 * 60 * 1000;
const LOGIN_PORTALS: LoginPortal[] = ['linkedin', 'indeed'];
const SESSION_MARKER = 'cvtool-session.json';

export function createJobSearchService(
  db: AppDatabase,
  options: JobSearchServiceOptions = {},
): JobSearchService {
  const profileDirFor = (portal: LoginPortal): string | undefined => {
    if (getBrowserProfileMode(db) === 'personal') {
      return personalChromeProfileDir();
    }

    if (options.profilesDir === undefined) {
      return undefined;
    }

    const directory = path.join(options.profilesDir, portal);
    ensurePrivateProfileDir(directory);
    return directory;
  };
  const scrapers: Record<JobPortal, PortalScraper> = {
    computrabajo: options.scrapers?.computrabajo ?? createComputrabajoScraper(),
    linkedin:
      options.scrapers?.linkedin ??
      createLinkedinScraper({ profileDir: () => profileDirFor('linkedin') }),
    indeed:
      options.scrapers?.indeed ??
      createIndeedScraper({ profileDir: () => profileDirFor('indeed') }),
  };
  const detailLimits = { ...DEFAULT_DETAIL_LIMITS, ...options.detailLimits };
  const detailDelays = { ...DEFAULT_DETAIL_DELAYS_MS, ...options.detailDelaysMs };
  const now = options.now ?? (() => new Date());
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let running = false;
  let startedAt: string | null = null;
  let currentPortal: JobPortal | null = null;
  let completedPortals: PortalSearchResult[] = [];
  let abortController: AbortController | null = null;
  let idlePromise: Promise<void> | null = null;
  let cachedLastRun: JobSearchRun | null = null;
  const loginWindows = new Map<LoginPortal, LoginWindow>();
  const loginPending = new Set<LoginPortal>();

  const markerPath = (portal: LoginPortal): string | undefined => {
    if (options.profilesDir === undefined) {
      return undefined;
    }

    return getBrowserProfileMode(db) === 'personal'
      ? path.join(options.profilesDir, `${portal}-personal-session.json`)
      : path.join(options.profilesDir, portal, SESSION_MARKER);
  };

  const readLastLoginAt = (portal: LoginPortal): string | null => {
    const file = markerPath(portal);

    if (file === undefined) {
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));

      if (typeof parsed === 'object' && parsed !== null && 'loginAt' in parsed) {
        const value = (parsed as { loginAt?: unknown }).loginAt;
        return typeof value === 'string' ? value : null;
      }
    } catch {
      // Sin marcador o JSON roto: simplemente no hay fecha registrada.
    }

    return null;
  };

  const writeLoginMarker = (portal: LoginPortal): void => {
    const file = markerPath(portal);

    if (file === undefined) {
      return;
    }

    try {
      const directory = path.dirname(file);
      ensurePrivateProfileDir(directory);
      writeFileSync(file, JSON.stringify({ loginAt: now().toISOString() }), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // No poder guardar la fecha no impide usar la sesión del perfil.
    }
  };

  const getPortalSessions = (): PortalSessionStatus[] =>
    LOGIN_PORTALS.map((portal) => ({
      portal,
      loginOpen: loginWindows.has(portal) || loginPending.has(portal),
      lastLoginAt: readLastLoginAt(portal),
    }));

  const getLastRun = (): JobSearchRun | null => cachedLastRun ?? getLastJobSearchRun(db);

  const beginRun = (): AbortController => {
    running = true;
    startedAt = now().toISOString();
    currentPortal = null;
    completedPortals = [];
    abortController = new AbortController();
    return abortController;
  };

  const finishRun = (): void => {
    running = false;
    currentPortal = null;
    abortController = null;
  };

  const runPortal = async (
    portal: JobPortal,
    criteria: JobSearchCriteria,
    profileText: string,
    signal: AbortSignal,
  ): Promise<PortalSearchResult> => {
    const portalStartedAt = Date.now();
    const searchUrls = buildPortalSearchUrls(criteria)[portal];
    const scraper = scrapers[portal];
    const summary: PortalSearchResult = {
      portal,
      searchUrls,
      found: 0,
      listed: 0,
      added: 0,
      updated: 0,
      error: null,
      detailWarning: null,
      durationMs: 0,
    };

    if (scraper === undefined) {
      summary.error = `${JOB_PORTAL_LABELS[portal]} no está configurado.`;
      return summary;
    }

    try {
      const rawOffers = await scraper.search(criteria, { signal });
      summary.found = rawOffers.length;
      const detailLimit = Math.max(0, detailLimits[portal]);
      const detailDelay = Math.max(0, detailDelays[portal]);
      let detailFetches = 0;
      let detailStopped = false;

      for (const rawOffer of rawOffers) {
        if (signal.aborted) {
          throw new PortalScrapeError('Búsqueda cancelada.');
        }

        let offer = rawOffer;
        const baseMatches = findMatchedKeywords(
          `${offer.title}\n${offer.description}`,
          criteria.keywords,
        );

        if (
          baseMatches.length > 0 &&
          scraper.details !== undefined &&
          !detailStopped &&
          detailFetches < detailLimit
        ) {
          if (detailFetches > 0 && detailDelay > 0) {
            await sleep(detailDelay);
          }

          detailFetches += 1;

          try {
            const extra = await scraper.details(offer, { signal });
            offer = mergeOfferDetails(offer, extra);
          } catch (error) {
            if (error instanceof PortalScrapeError && error.blocked) {
              detailStopped = true;
              summary.detailWarning = error.message;
            } else if (error instanceof PortalScrapeError && /cancelada/i.test(error.message)) {
              throw error;
            } else if (error instanceof PortalScrapeError) {
              summary.detailWarning = error.message;
            }
          }
        }

        const filter = offerMatchesCriteria(
          {
            title: offer.title,
            description: offer.description,
            location: offer.location,
            modalities: offer.modalities,
          },
          criteria,
        );

        if (!filter.listed || !isAllowedOfferUrl(offer.source, offer.url)) {
          continue;
        }

        const description = ensureDescription(offer);
        const scoreText = buildOfferText({ ...offer, description });
        const score = scoreOfferAgainstProfile(scoreText, profileText);
        const result = upsertJobOffer(db, {
          source: offer.source,
          sourceId: offer.sourceId,
          url: offer.url,
          title: offer.title,
          company: offer.company,
          location: offer.location,
          modalities: filter.modalities,
          description,
          postedText: offer.postedText,
          matchPct: score.matchPct,
          matchedKeywords: filter.matchedKeywords,
        });

        summary.listed += 1;
        if (result.added) {
          summary.added += 1;
        } else {
          summary.updated += 1;
        }
      }
    } catch (error) {
      summary.error =
        error instanceof PortalScrapeError
          ? error.message
          : `No pude buscar en ${JOB_PORTAL_LABELS[portal]}. Probá de nuevo o usá el link manual.`;
    }

    summary.durationMs = Math.max(0, Date.now() - portalStartedAt);
    return summary;
  };

  const executeRun = async (
    criteria: JobSearchCriteria,
    signal: AbortSignal,
  ): Promise<JobSearchRun> => {
    const stored = getStoredProfile(db);

    if (stored === null) {
      throw new JobSearchServiceError(
        'Completá y guardá tu perfil maestro antes de buscar ofertas.',
      );
    }

    const profileText = buildProfileTextForMatch(stored.profile);
    const runStartedAt = now().toISOString();
    const portals: PortalSearchResult[] = [];

    for (const portal of criteria.portals) {
      if (signal.aborted) {
        break;
      }

      currentPortal = portal;
      const result = await runPortal(portal, criteria, profileText, signal);
      portals.push(result);
      completedPortals = [...portals];
    }

    currentPortal = null;
    const errors = portals.filter((result) => result.error !== null);
    const warnings = portals.filter(
      (result) => result.error === null && (result.detailWarning ?? null) !== null,
    );
    const status: JobSearchRun['status'] =
      portals.length === 0 || errors.length === portals.length
        ? 'error'
        : errors.length > 0 || warnings.length > 0
          ? 'partial'
          : 'ok';
    const run: JobSearchRun = {
      startedAt: runStartedAt,
      finishedAt: now().toISOString(),
      status,
      criteria,
      portals,
    };

    saveLastJobSearchRun(db, run);
    cachedLastRun = run;

    return run;
  };

  return {
    getState() {
      return {
        running,
        startedAt,
        currentPortal,
        completedPortals: [...completedPortals],
        lastRun: getLastRun(),
        profileReady: getStoredProfile(db) !== null,
      };
    },
    getCriteria() {
      return getJobSearchCriteria(db);
    },
    getPortalSessions,
    getBrowserProfileSettings() {
      return {
        profileMode: getBrowserProfileMode(db),
        personalChromeAvailable: personalChromeProfileDir() !== undefined,
      };
    },
    setBrowserProfileMode(mode) {
      if (running) {
        throw new JobSearchServiceError(
          'Hay una búsqueda de ofertas en curso. Esperá a que termine antes de cambiar el perfil de Chrome.',
        );
      }

      if (loginWindows.size > 0 || loginPending.size > 0) {
        throw new JobSearchServiceError(
          'Cerrá la ventana de inicio de sesión antes de cambiar el perfil de Chrome.',
        );
      }

      return saveBrowserProfileMode(db, mode);
    },
    async openPortalLogin(portal) {
      if (getBrowserProfileMode(db) === 'personal' && personalChromeProfileDir() === undefined) {
        throw new JobSearchServiceError(
          'No encontré tu perfil de Chrome personal. Verificá que Chrome esté instalado o usá el perfil dedicado de cv-tool.',
        );
      }

      const profileDir = profileDirFor(portal);

      if (profileDir === undefined) {
        throw new JobSearchServiceError(
          'No está configurada la carpeta de perfiles de Chrome para iniciar sesión.',
        );
      }

      if (running) {
        throw new JobSearchServiceError(
          'Hay una búsqueda de ofertas en curso. Esperá a que termine antes de abrir la ventana de inicio de sesión.',
        );
      }

      if (loginWindows.has(portal) || loginPending.has(portal)) {
        const existing = getPortalSessions().find((session) => session.portal === portal);

        if (existing !== undefined) {
          return existing;
        }
      }

      const opener =
        options.loginWindowOpener ??
        ((target: LoginPortal, directory: string) => openPortalLoginWindow(target, directory));

      loginPending.add(portal);

      try {
        const windowHandle = await opener(portal, profileDir);
        loginWindows.set(portal, windowHandle);
        void windowHandle
          .waitForClose()
          .catch(() => undefined)
          .finally(() => {
            loginWindows.delete(portal);
            writeLoginMarker(portal);
          });
      } finally {
        loginPending.delete(portal);
      }

      const session = getPortalSessions().find((candidate) => candidate.portal === portal);

      if (session === undefined) {
        throw new JobSearchServiceError('No pude abrir la ventana de inicio de sesión.');
      }

      return session;
    },
    async startSearch(criteria) {
      const normalized = saveJobSearchCriteria(db, criteria ?? getJobSearchCriteria(db));
      const stored = getStoredProfile(db);

      if (stored === null) {
        throw new JobSearchServiceError(
          'Completá y guardá tu perfil maestro antes de buscar ofertas.',
        );
      }

      if (running) {
        return { started: false, criteria: normalized };
      }

      const controller = beginRun();
      const promise = executeRun(normalized, controller.signal);
      idlePromise = promise
        .then(() => undefined)
        .catch((error: unknown) => {
          console.error(
            `[cv-tool] búsqueda de ofertas falló: ${
              error instanceof Error ? error.message : 'error desconocido'
            }`,
          );
        })
        .finally(() => {
          finishRun();
          idlePromise = null;
        });
      void idlePromise;

      return { started: true, criteria: normalized };
    },
    async runSearch(criteria) {
      const normalized = saveJobSearchCriteria(db, criteria);
      const stored = getStoredProfile(db);

      if (stored === null) {
        throw new JobSearchServiceError(
          'Completá y guardá tu perfil maestro antes de buscar ofertas.',
        );
      }

      const controller = beginRun();

      try {
        return await executeRun(normalized, controller.signal);
      } finally {
        finishRun();
      }
    },
    async maybeRunDaily() {
      if (running) {
        return false;
      }

      if (getStoredProfile(db) === null) {
        return false;
      }

      const lastRun = getLastJobSearchRun(db);
      if (lastRun !== null) {
        const lastFinished = Date.parse(lastRun.finishedAt);
        if (Number.isFinite(lastFinished) && now().getTime() - lastFinished < DAILY_INTERVAL_MS) {
          return false;
        }
      }

      const result = await this.startSearch(getJobSearchCriteria(db));
      return result.started;
    },
    async whenIdle() {
      if (idlePromise !== null) {
        await idlePromise;
      }
    },
    async close() {
      abortController?.abort();
      if (idlePromise !== null) {
        await idlePromise;
      }

      for (const windowHandle of [...loginWindows.values()]) {
        await windowHandle.close().catch(() => undefined);
      }
      loginWindows.clear();
    },
  };
}

function mergeOfferDetails(offer: RawJobOffer, extra: Partial<RawJobOffer>): RawJobOffer {
  const modalities = [
    ...new Set([...offer.modalities, ...(extra.modalities ?? [])]),
  ] as WorkModality[];
  const description =
    extra.description !== undefined && extra.description.length > offer.description.length
      ? extra.description
      : offer.description;

  return {
    ...offer,
    ...(extra.title !== undefined && extra.title.length > 0 ? { title: extra.title } : {}),
    ...(extra.company !== undefined && extra.company.length > 0 ? { company: extra.company } : {}),
    ...(extra.location !== undefined && extra.location.length > 0
      ? { location: extra.location }
      : {}),
    ...(extra.postedText !== undefined && extra.postedText !== null
      ? { postedText: extra.postedText }
      : {}),
    ...(extra.url !== undefined && extra.url.length > 0 ? { url: extra.url } : {}),
    ...(extra.sourceId !== undefined ? { sourceId: extra.sourceId } : {}),
    modalities,
    description,
  };
}

function ensureDescription(offer: RawJobOffer): string {
  if (offer.description.trim().length > 0) {
    return offer.description.trim();
  }

  return [offer.title, offer.company, offer.location].filter((part) => part.length > 0).join('\n');
}

function buildOfferText(offer: RawJobOffer): string {
  return [offer.title, offer.company, offer.location, offer.description]
    .filter((part) => part.length > 0)
    .join('\n');
}
