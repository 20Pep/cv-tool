import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PortalScraper, RawJobOffer } from '../src/server/jobs/scrapers/types.js';
import { PortalScrapeError } from '../src/server/jobs/scrapers/types.js';
import { createJobSearchService } from '../src/server/jobs/service.js';
import { saveJobSearchCriteria } from '../src/server/jobs/settings.js';
import { saveProfile } from '../src/server/profile/repository.js';
import {
  ApplicationsResponse,
  DEFAULT_JOB_SEARCH_CRITERIA,
  JobOfferResponse,
  JobOffersResponse,
  type JobPortal,
  JobSearchRun,
  JobSearchStatusResponse,
  MasterProfile,
  PortalSessionsResponse,
  StartJobSearchResponse,
  TrackOfferResponse,
  UpdateJobOfferResponse,
  type WorkModality,
} from '../src/shared/schemas.js';
import { createTestContext, TEST_HOST, type TestContext } from './support.js';

const profile = MasterProfile.parse(JSON.parse(readFileSync('fixtures/profile.json', 'utf8')));

let test: TestContext;

afterEach(async () => {
  await test?.cleanup();
});

const authHeaders = () => ({ host: TEST_HOST, cookie: test.cookie });

function rawOffer(
  partial: Partial<RawJobOffer> & Pick<RawJobOffer, 'source' | 'url' | 'title'>,
): RawJobOffer {
  return {
    sourceId: null,
    company: 'Acme',
    location: 'Buenos Aires',
    modalities: [],
    description: '',
    postedText: null,
    ...partial,
  };
}

function fakeScraper(
  id: JobPortal,
  offers: RawJobOffer[],
  details?: (offer: RawJobOffer) => Partial<RawJobOffer>,
  error?: Error,
): PortalScraper {
  return {
    id,
    async search() {
      if (error !== undefined) {
        throw error;
      }

      return offers;
    },
    ...(details === undefined
      ? {}
      : {
          async details(offer: RawJobOffer) {
            return details(offer);
          },
        }),
  };
}

async function seedProfile() {
  const response = await test.context.app.inject({
    method: 'PUT',
    url: '/api/profile',
    headers: authHeaders(),
    payload: { profile },
  });
  expect(response.statusCode).toBe(200);
}

describe('búsqueda de ofertas: servicio, almacenamiento y API', () => {
  it('busca, filtra, rankea por afinidad, deduplica y tolera fallas por portal', async () => {
    const high = rawOffer({
      source: 'computrabajo',
      sourceId: 'high',
      url: 'https://ar.computrabajo.com/ofertas-de-trabajo/high',
      title: 'Desarrollador SQL y Power BI Junior',
      description: 'Requisitos:\nSQL, Power BI, Excel y limpieza de datos. Remoto.',
      modalities: ['remote'],
    });
    const low = rawOffer({
      source: 'computrabajo',
      sourceId: 'low',
      url: 'https://ar.computrabajo.com/ofertas-de-trabajo/low',
      title: 'Programador PHP Semi senior',
      description: 'Requisitos:\nPHP, Laravel, MySQL, Docker. Remoto.',
      modalities: ['remote'],
    });
    const onsite = rawOffer({
      source: 'computrabajo',
      sourceId: 'onsite',
      url: 'https://ar.computrabajo.com/ofertas-de-trabajo/onsite',
      title: 'Programador presencial',
      description: 'Trabajo presencial en oficina.',
      modalities: ['onsite'],
    });
    const irrelevant = rawOffer({
      source: 'computrabajo',
      sourceId: 'other',
      url: 'https://ar.computrabajo.com/ofertas-de-trabajo/other',
      title: 'Analista contable',
      description: 'Impuestos y balances.',
    });
    const linkedin = rawOffer({
      source: 'linkedin',
      sourceId: 'li-1',
      url: 'https://www.linkedin.com/jobs/view/li-1',
      title: 'Programador Backend',
      company: 'LinkedCo',
      description: 'Buscamos Programador con SQL y Power BI.',
      modalities: ['hybrid'],
    });

    test = await createTestContext({
      jobSearchScrapers: {
        computrabajo: fakeScraper('computrabajo', [high, low, onsite, irrelevant], (offer) => ({
          title: offer.title,
          description: offer.description,
        })),
        linkedin: fakeScraper('linkedin', [linkedin]),
        indeed: fakeScraper(
          'indeed',
          [],
          undefined,
          new PortalScrapeError('Indeed bloqueó la búsqueda.'),
        ),
      },
      jobSearchOptions: {
        detailDelaysMs: { computrabajo: 0, linkedin: 0, indeed: 0 },
        sleep: async () => undefined,
      },
    });
    await seedProfile();

    const criteria = {
      ...DEFAULT_JOB_SEARCH_CRITERIA,
      keywords: ['Programador', 'Desarrollador'],
      modalities: ['remote', 'hybrid'] as WorkModality[],
      portals: ['computrabajo', 'linkedin', 'indeed'] as JobPortal[],
    };

    const start = await test.context.app.inject({
      method: 'POST',
      url: '/api/offers/search',
      headers: authHeaders(),
      payload: { criteria },
    });
    expect(start.statusCode).toBe(200);
    expect(StartJobSearchResponse.parse(start.json()).started).toBe(true);

    await test.context.jobSearchService.whenIdle();

    const response = await test.context.app.inject({
      method: 'GET',
      url: '/api/offers?status=all',
      headers: authHeaders(),
    });
    expect(response.statusCode).toBe(200);
    const parsed = JobOffersResponse.parse(response.json());

    expect(parsed.offers).toHaveLength(3);
    expect(parsed.offers.map((offer) => offer.title)).toEqual([
      'Desarrollador SQL y Power BI Junior',
      'Programador Backend',
      'Programador PHP Semi senior',
    ]);
    expect(parsed.offers[0]?.matchPct).toBeGreaterThan(parsed.offers[1]?.matchPct ?? 0);
    expect(parsed.offers[0]?.matchedKeywords).toEqual(['Desarrollador']);
    expect(parsed.offers[2]?.matchPct).toBeLessThan(parsed.offers[0]?.matchPct ?? 0);
    expect(parsed.offers.some((offer) => offer.title === 'Analista contable')).toBe(false);
    expect(parsed.offers.some((offer) => offer.title === 'Programador presencial')).toBe(false);

    const run = parsed.search.lastRun;
    expect(run?.status).toBe('partial');
    expect(run?.portals.map((portal) => portal.portal)).toEqual([
      'computrabajo',
      'linkedin',
      'indeed',
    ]);
    expect(run?.portals[0]?.found).toBe(4);
    expect(run?.portals[0]?.listed).toBe(2);
    expect(run?.portals[0]?.added).toBe(2);
    expect(run?.portals[2]?.error).toBe('Indeed bloqueó la búsqueda.');
    expect(run?.portals[0]?.searchUrls[0]).toContain('computrabajo.com');
  });

  it('actualiza sin duplicar, guarda la descripción y permite descartar/restaurar', async () => {
    const offer = rawOffer({
      source: 'computrabajo',
      sourceId: 'one',
      url: 'https://ar.computrabajo.com/ofertas-de-trabajo/one',
      title: 'Programador SQL',
      description: 'Requisitos: SQL y Excel. Remoto.',
      modalities: ['remote'],
    });
    let description = 'Descripción inicial con SQL y Power BI. Remoto.';
    const scraper = fakeScraper('computrabajo', [offer], () => ({ description }));

    test = await createTestContext({
      jobSearchScrapers: { computrabajo: scraper },
      jobSearchOptions: { detailDelaysMs: { computrabajo: 0 }, sleep: async () => undefined },
    });
    await seedProfile();

    const criteria = {
      ...DEFAULT_JOB_SEARCH_CRITERIA,
      keywords: ['Programador'],
      portals: ['computrabajo'] as JobPortal[],
    };
    const firstRun = await test.context.jobSearchService.runSearch(criteria);
    expect(firstRun.status).toBe('ok');
    expect(firstRun.portals[0]?.added).toBe(1);
    expect(firstRun.portals[0]?.updated).toBe(0);

    const firstList = await test.context.app.inject({
      method: 'GET',
      url: '/api/offers?status=all',
      headers: authHeaders(),
    });
    const firstOffer = JobOffersResponse.parse(firstList.json()).offers[0];
    expect(firstOffer?.id).toBeGreaterThan(0);

    description = 'Descripción actualizada con SQL, Power BI y Excel. Remoto.';
    const secondRun = await test.context.jobSearchService.runSearch(criteria);
    expect(secondRun.portals[0]?.added).toBe(0);
    expect(secondRun.portals[0]?.updated).toBe(1);

    const detailResponse = await test.context.app.inject({
      method: 'GET',
      url: `/api/offers/${firstOffer?.id}`,
      headers: authHeaders(),
    });
    expect(detailResponse.statusCode).toBe(200);
    expect(JobOfferResponse.parse(detailResponse.json()).offer.description).toContain(
      'actualizada',
    );

    const discard = await test.context.app.inject({
      method: 'PATCH',
      url: `/api/offers/${firstOffer?.id}`,
      headers: authHeaders(),
      payload: { status: 'discarded' },
    });
    expect(discard.statusCode).toBe(200);
    expect(UpdateJobOfferResponse.parse(discard.json()).offer.status).toBe('discarded');

    const discardedList = await test.context.app.inject({
      method: 'GET',
      url: '/api/offers?status=discarded',
      headers: authHeaders(),
    });
    expect(JobOffersResponse.parse(discardedList.json()).offers).toHaveLength(1);

    const restore = await test.context.app.inject({
      method: 'PATCH',
      url: `/api/offers/${firstOffer?.id}`,
      headers: authHeaders(),
      payload: { status: 'new' },
    });
    expect(UpdateJobOfferResponse.parse(restore.json()).offer.status).toBe('new');
  });

  it('agrega una oferta al tracker como borrador sin duplicarla', async () => {
    const offer = rawOffer({
      source: 'linkedin',
      sourceId: 'li-track',
      url: 'https://www.linkedin.com/jobs/view/123/',
      title: 'Desarrollador SQL Junior',
      company: 'Acme',
      location: 'Buenos Aires',
      description: 'Buscamos Desarrollador con SQL, Power BI y Excel. Remoto.',
      modalities: ['remote'],
    });
    const scraper = fakeScraper('linkedin', [offer], () => ({ description: offer.description }));

    test = await createTestContext({
      jobSearchScrapers: { linkedin: scraper },
      jobSearchOptions: { detailDelaysMs: { linkedin: 0 }, sleep: async () => undefined },
    });
    await seedProfile();

    const run = await test.context.jobSearchService.runSearch({
      ...DEFAULT_JOB_SEARCH_CRITERIA,
      keywords: ['Desarrollador'],
      portals: ['linkedin'],
    });
    expect(run.status).toBe('ok');

    const list = await test.context.app.inject({
      method: 'GET',
      url: '/api/offers?status=all',
      headers: authHeaders(),
    });
    const savedOffer = JobOffersResponse.parse(list.json()).offers[0];
    expect(savedOffer).toBeDefined();

    const add = await test.context.app.inject({
      method: 'POST',
      url: `/api/offers/${savedOffer?.id}/tracker`,
      headers: authHeaders(),
      payload: {},
    });
    expect(add.statusCode).toBe(201);
    const tracked = TrackOfferResponse.parse(add.json());
    expect(tracked.alreadyTracked).toBe(false);
    expect(tracked.offer.status).toBe('saved');
    expect(tracked.application.status).toBe('draft');
    expect(tracked.application.company).toBe('Acme');
    expect(tracked.application.position).toBe('Desarrollador SQL Junior');
    expect(tracked.application.url).toBe(offer.url);
    expect(tracked.application.cvPath).toBeNull();
    expect(tracked.application.letterPath).toBeNull();
    expect(tracked.application.matchPct).toBeGreaterThan(0);

    const applications = await test.context.app.inject({
      method: 'GET',
      url: '/api/applications',
      headers: authHeaders(),
    });
    expect(ApplicationsResponse.parse(applications.json()).applications).toHaveLength(1);

    const detail = await test.context.app.inject({
      method: 'GET',
      url: `/api/applications/${tracked.application.id}`,
      headers: authHeaders(),
    });
    expect(detail.statusCode).toBe(200);
    expect((detail.json() as { application: { jobText: string } }).application.jobText).toContain(
      'Buscamos Desarrollador con SQL',
    );

    const again = await test.context.app.inject({
      method: 'POST',
      url: `/api/offers/${savedOffer?.id}/tracker`,
      headers: authHeaders(),
      payload: {},
    });
    expect(again.statusCode).toBe(200);
    const duplicate = TrackOfferResponse.parse(again.json());
    expect(duplicate.alreadyTracked).toBe(true);
    expect(duplicate.application.id).toBe(tracked.application.id);

    const after = await test.context.app.inject({
      method: 'GET',
      url: '/api/applications',
      headers: authHeaders(),
    });
    expect(ApplicationsResponse.parse(after.json()).applications).toHaveLength(1);

    const missing = await test.context.app.inject({
      method: 'POST',
      url: '/api/offers/999/tracker',
      headers: authHeaders(),
      payload: {},
    });
    expect(missing.statusCode).toBe(404);
  });

  it('valida criterios, perfil, ids y estados inválidos', async () => {
    test = await createTestContext({
      jobSearchScrapers: {
        computrabajo: fakeScraper('computrabajo', []),
      },
    });

    const withoutProfile = await test.context.app.inject({
      method: 'POST',
      url: '/api/offers/search',
      headers: authHeaders(),
      payload: {
        criteria: { ...DEFAULT_JOB_SEARCH_CRITERIA, portals: ['computrabajo'] },
      },
    });
    expect(withoutProfile.statusCode).toBe(400);
    expect(withoutProfile.json().error).toContain('perfil maestro');

    await seedProfile();

    const invalidCriteria = await test.context.app.inject({
      method: 'POST',
      url: '/api/offers/search',
      headers: authHeaders(),
      payload: { criteria: { ...DEFAULT_JOB_SEARCH_CRITERIA, keywords: [] } },
    });
    expect(invalidCriteria.statusCode).toBe(400);

    const missing = await test.context.app.inject({
      method: 'GET',
      url: '/api/offers/999',
      headers: authHeaders(),
    });
    expect(missing.statusCode).toBe(404);

    const invalidId = await test.context.app.inject({
      method: 'GET',
      url: '/api/offers/abc',
      headers: authHeaders(),
    });
    expect(invalidId.statusCode).toBe(400);

    const badStatus = await test.context.app.inject({
      method: 'PATCH',
      url: '/api/offers/999',
      headers: authHeaders(),
      payload: { status: 'inventado' },
    });
    expect(badStatus.statusCode).toBe(400);

    const status = await test.context.app.inject({
      method: 'GET',
      url: '/api/offers/search/status',
      headers: authHeaders(),
    });
    expect(status.statusCode).toBe(200);
    expect(JobSearchStatusResponse.parse(status.json()).search.profileReady).toBe(true);
  });

  it('abre la ventana de login con perfil dedicado, expone estado y guarda la fecha al cerrar', async () => {
    const opened: Array<{ portal: string; dir: string }> = [];
    let resolveClose: () => void = () => undefined;
    const closePromise = new Promise<void>((resolve) => {
      resolveClose = resolve;
    });

    test = await createTestContext({
      jobSearchScrapers: { computrabajo: fakeScraper('computrabajo', []) },
      jobSearchOptions: {
        loginWindowOpener: async (portal, profileDir) => {
          opened.push({ portal, dir: profileDir });
          return {
            waitForClose: () => closePromise,
            close: async () => {
              resolveClose();
            },
          };
        },
      },
    });

    const initial = await test.context.app.inject({
      method: 'GET',
      url: '/api/offers/sessions',
      headers: authHeaders(),
    });
    expect(initial.statusCode).toBe(200);
    const initialSessions = PortalSessionsResponse.parse(initial.json()).sessions;
    expect(initialSessions).toHaveLength(2);
    expect(initialSessions.every((session) => !session.loginOpen)).toBe(true);
    expect(initialSessions.every((session) => session.lastLoginAt === null)).toBe(true);

    const invalid = await test.context.app.inject({
      method: 'POST',
      url: '/api/offers/sessions/computrabajo/login',
      headers: authHeaders(),
      payload: {},
    });
    expect(invalid.statusCode).toBe(400);

    const login = await test.context.app.inject({
      method: 'POST',
      url: '/api/offers/sessions/linkedin/login',
      headers: authHeaders(),
      payload: {},
    });
    expect(login.statusCode).toBe(200);
    const linkedin = PortalSessionsResponse.parse(login.json()).sessions.find(
      (session) => session.portal === 'linkedin',
    );
    expect(linkedin?.loginOpen).toBe(true);
    expect(opened).toHaveLength(1);
    expect(opened[0]?.portal).toBe('linkedin');
    expect(opened[0]?.dir).toBe(path.join(test.dataDir, 'browser-profiles', 'linkedin'));

    // Si se vuelve a pedir mientras está abierta, no abre otra ventana.
    await test.context.app.inject({
      method: 'POST',
      url: '/api/offers/sessions/linkedin/login',
      headers: authHeaders(),
      payload: {},
    });
    expect(opened).toHaveLength(1);

    resolveClose();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const after = await test.context.app.inject({
      method: 'GET',
      url: '/api/offers/sessions',
      headers: authHeaders(),
    });
    const closedSession = PortalSessionsResponse.parse(after.json()).sessions.find(
      (session) => session.portal === 'linkedin',
    );
    expect(closedSession?.loginOpen).toBe(false);
    expect(closedSession?.lastLoginAt).not.toBeNull();

    const marker = JSON.parse(
      readFileSync(
        path.join(test.dataDir, 'browser-profiles', 'linkedin', 'cvtool-session.json'),
        'utf8',
      ),
    ) as { loginAt?: string };
    expect(marker.loginAt).toBe(closedSession?.lastLoginAt);
  });

  it('permite cambiar al perfil de Chrome personal y usa esa carpeta para el login', async () => {
    const personalDir = mkdtempSync(path.join(tmpdir(), 'cvtool-chrome-'));
    const previous = process.env.CVTOOL_CHROME_PROFILE_DIR;
    process.env.CVTOOL_CHROME_PROFILE_DIR = personalDir;
    const opened: Array<{ portal: string; dir: string }> = [];
    let resolveClose: () => void = () => undefined;
    const closePromise = new Promise<void>((resolve) => {
      resolveClose = resolve;
    });

    try {
      test = await createTestContext({
        jobSearchScrapers: { computrabajo: fakeScraper('computrabajo', []) },
        jobSearchOptions: {
          loginWindowOpener: async (portal, profileDir) => {
            opened.push({ portal, dir: profileDir });
            return {
              waitForClose: () => closePromise,
              close: async () => resolveClose(),
            };
          },
        },
      });

      const initial = await test.context.app.inject({
        method: 'GET',
        url: '/api/offers/sessions',
        headers: authHeaders(),
      });
      const initialParsed = PortalSessionsResponse.parse(initial.json());
      expect(initialParsed.profileMode).toBe('dedicated');
      expect(initialParsed.personalChromeAvailable).toBe(true);

      const change = await test.context.app.inject({
        method: 'PUT',
        url: '/api/offers/sessions/settings',
        headers: authHeaders(),
        payload: { profileMode: 'personal' },
      });
      expect(change.statusCode).toBe(200);
      expect(PortalSessionsResponse.parse(change.json()).profileMode).toBe('personal');

      const login = await test.context.app.inject({
        method: 'POST',
        url: '/api/offers/sessions/linkedin/login',
        headers: authHeaders(),
        payload: {},
      });
      expect(login.statusCode).toBe(200);
      expect(opened[0]?.dir).toBe(personalDir);

      const blockedChange = await test.context.app.inject({
        method: 'PUT',
        url: '/api/offers/sessions/settings',
        headers: authHeaders(),
        payload: { profileMode: 'dedicated' },
      });
      expect(blockedChange.statusCode).toBe(400);

      resolveClose();
      await new Promise((resolve) => setTimeout(resolve, 10));
      const dedicated = await test.context.app.inject({
        method: 'PUT',
        url: '/api/offers/sessions/settings',
        headers: authHeaders(),
        payload: { profileMode: 'dedicated' },
      });
      expect(dedicated.statusCode).toBe(200);
    } finally {
      if (previous === undefined) {
        delete process.env.CVTOOL_CHROME_PROFILE_DIR;
      } else {
        process.env.CVTOOL_CHROME_PROFILE_DIR = previous;
      }
      rmSync(personalDir, { recursive: true, force: true });
    }
  });

  it('corre la búsqueda diaria solo si pasaron 24 horas', async () => {
    test = await createTestContext({
      jobSearchScrapers: { computrabajo: fakeScraper('computrabajo', []) },
    });

    let current = new Date('2026-12-22T12:00:00.000Z');
    const service = createJobSearchService(test.context.db, {
      scrapers: {
        computrabajo: fakeScraper('computrabajo', [
          rawOffer({
            source: 'computrabajo',
            url: 'https://ar.computrabajo.com/ofertas-de-trabajo/daily',
            title: 'Programador',
            description: 'Requisitos:\nSQL y Excel.',
          }),
        ]),
      },
      now: () => current,
      detailLimits: { computrabajo: 0 },
      detailDelaysMs: { computrabajo: 0 },
      sleep: async () => undefined,
    });

    await expect(service.maybeRunDaily()).resolves.toBe(false);
    await service.close();

    saveProfile(test.context.db, profile);
    saveJobSearchCriteria(test.context.db, {
      ...DEFAULT_JOB_SEARCH_CRITERIA,
      portals: ['computrabajo'],
      keywords: ['Programador'],
    });
    await expect(service.maybeRunDaily()).resolves.toBe(true);
    await service.whenIdle();
    const afterFirst = service.getState().lastRun;
    expect(afterFirst).not.toBeNull();
    expect(JobSearchRun.parse(afterFirst).status).toBe('ok');

    current = new Date('2026-12-23T11:00:00.000Z');
    await expect(service.maybeRunDaily()).resolves.toBe(false);

    current = new Date('2026-12-23T13:00:00.000Z');
    await expect(service.maybeRunDaily()).resolves.toBe(true);
    await service.whenIdle();
    await service.close();
  });
});
