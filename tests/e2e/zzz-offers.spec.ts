import { expect, test } from '@playwright/test';

const baseCriteria = {
  query: 'Programador',
  keywords: ['Programador', 'Desarrollador', 'JR', 'Semi senior'],
  location: 'CABA y GBA',
  modalities: ['remote', 'hybrid', 'onsite'],
  portals: ['computrabajo', 'linkedin', 'indeed'],
  maxAgeHours: 168,
};

const highOffer = {
  id: 1,
  source: 'computrabajo',
  sourceId: 'high',
  url: 'https://ar.computrabajo.com/ofertas-de-trabajo/high',
  title: 'Desarrollador SQL y Power BI Junior',
  company: 'Datos SA',
  location: 'Capital Federal',
  modalities: ['remote'],
  descriptionPreview: 'Requisitos: SQL, Power BI y Excel.',
  postedText: 'Hace 2 horas',
  matchPct: 80,
  matchedKeywords: ['Desarrollador', 'JR'],
  status: 'new',
  firstSeenAt: '2026-12-22 10:00:00',
  lastSeenAt: '2026-12-22 10:00:00',
};

const lowOffer = {
  ...highOffer,
  id: 2,
  source: 'linkedin',
  sourceId: 'low',
  url: 'https://www.linkedin.com/jobs/view/222/',
  title: 'Programador PHP Semi senior',
  company: 'WebCo',
  modalities: ['onsite'],
  matchPct: 20,
  matchedKeywords: ['Programador', 'Semi senior'],
};

const lastRun = {
  startedAt: '2026-12-22T10:00:00.000Z',
  finishedAt: '2026-12-22T10:00:05.000Z',
  status: 'partial',
  criteria: baseCriteria,
  portals: [
    {
      portal: 'computrabajo',
      searchUrls: ['https://ar.computrabajo.com/trabajo-de-programador-en-capital-federal'],
      found: 2,
      listed: 2,
      added: 2,
      updated: 0,
      error: null,
      detailWarning: null,
      durationMs: 1200,
    },
    {
      portal: 'linkedin',
      searchUrls: ['https://www.linkedin.com/jobs/search?keywords=Programador'],
      found: 0,
      listed: 0,
      added: 0,
      updated: 0,
      error: 'LinkedIn bloqueó la consulta automática.',
      detailWarning: null,
      durationMs: 800,
    },
  ],
};

test('ofertas: listado ordenado, descartar, detalle y adaptar CV', async ({ page }) => {
  let highStatus: 'new' | 'discarded' = 'new';

  await page.context().addCookies([
    {
      name: 'cvtool_session',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
    },
  ]);

  await page.route('**/api/providers', (route) =>
    route.fulfill({
      json: {
        provider: { id: 'opencode', name: 'OpenCode', available: true, version: 'e2e' },
        models: [],
        current: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
      },
    }),
  );

  await page.route('**/api/offers/sessions', (route) =>
    route.fulfill({
      json: {
        sessions: [
          { portal: 'linkedin', loginOpen: false, lastLoginAt: null },
          { portal: 'indeed', loginOpen: false, lastLoginAt: '2026-12-20T10:00:00.000Z' },
        ],
        profileMode: 'dedicated',
        personalChromeAvailable: true,
      },
    }),
  );

  await page.route('**/api/offers?status=all', (route) =>
    route.fulfill({
      json: {
        offers: [{ ...highOffer, status: highStatus }, lowOffer],
        criteria: baseCriteria,
        search: {
          running: false,
          startedAt: null,
          currentPortal: null,
          completedPortals: [],
          lastRun,
          profileReady: true,
        },
      },
    }),
  );

  await page.route('**/api/offers/1', async (route) => {
    if (route.request().method() === 'PATCH') {
      highStatus = 'discarded';
      return route.fulfill({ json: { offer: { ...highOffer, status: 'discarded' } } });
    }

    return route.fulfill({
      json: {
        offer: {
          ...highOffer,
          status: highStatus,
          description:
            'Buscamos Desarrollador SQL y Power BI Junior para trabajar en modalidad remota.',
        },
      },
    });
  });

  await page.goto('/ofertas');
  await expect(page.getByRole('heading', { name: 'Ofertas' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Sesión en LinkedIn e Indeed (opcional)' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Iniciar sesión en LinkedIn' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Iniciar sesión en Indeed' })).toBeVisible();

  // El listado llega ordenado por afinidad y muestra el error por portal + link manual.
  await expect(
    page.getByRole('link', { name: 'Desarrollador SQL y Power BI Junior' }),
  ).toBeVisible();
  await expect(page.getByText('80% afinidad')).toBeVisible();
  await expect(page.getByText(/LinkedIn bloqueó la consulta automática/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir búsqueda manual' }).first()).toBeVisible();

  // Ver descripción completa pide el detalle y lo muestra.
  await page.getByRole('button', { name: 'Ver descripción' }).first().click();
  await expect(
    page.getByText(
      'Buscamos Desarrollador SQL y Power BI Junior para trabajar en modalidad remota.',
    ),
  ).toBeVisible();

  // Filtrar la lista por portal con checkboxes (sin volver a buscar).
  const portalFilter = page.getByRole('group', { name: 'Filtrar lista por portal' });
  await portalFilter.getByRole('checkbox', { name: 'LinkedIn' }).uncheck();
  await expect(page.getByRole('link', { name: 'Programador PHP Semi senior' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Para revisar (1)' })).toBeVisible();
  await portalFilter.getByRole('checkbox', { name: 'LinkedIn' }).check();
  await expect(page.getByRole('link', { name: 'Programador PHP Semi senior' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Para revisar (2)' })).toBeVisible();

  // Descartar mueve la oferta a la pestaña de descartadas.
  await page.getByRole('button', { name: 'Descartar' }).first().click();
  await expect(page.getByRole('button', { name: 'Para revisar (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Descartadas (1)' }).click();
  await expect(
    page.getByRole('link', { name: 'Desarrollador SQL y Power BI Junior' }),
  ).toBeVisible();

  // Adaptar CV precarga la oferta en la pantalla de nueva postulación.
  await page.getByRole('link', { name: 'Adaptar CV' }).click();
  await expect(page).toHaveURL(/\/postulaciones\/nueva\?offerId=1/);
  await expect(page.getByRole('heading', { name: 'Adaptá tu CV a la oferta' })).toBeVisible();
  await expect(page.getByPlaceholder(/Pegá acá el texto completo de la oferta/)).toHaveValue(
    /Puesto: Desarrollador SQL y Power BI Junior/,
  );
  await expect(page.getByText('Oferta importada desde la lista:')).toBeVisible();
});

test('ofertas: filtrar por portal y agregar una oferta al tracker', async ({ page }) => {
  await page.context().addCookies([
    {
      name: 'cvtool_session',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
    },
  ]);

  await page.route('**/api/providers', (route) =>
    route.fulfill({
      json: {
        provider: { id: 'opencode', name: 'OpenCode', available: true, version: 'e2e' },
        models: [],
        current: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' },
      },
    }),
  );

  await page.route('**/api/offers/sessions', (route) =>
    route.fulfill({
      json: {
        sessions: [
          { portal: 'linkedin', loginOpen: false, lastLoginAt: null },
          { portal: 'indeed', loginOpen: false, lastLoginAt: null },
        ],
        profileMode: 'dedicated',
        personalChromeAvailable: true,
      },
    }),
  );

  const linkedinOffer = {
    ...lowOffer,
    id: 2,
    source: 'linkedin',
    sourceId: 'li-2',
    url: 'https://www.linkedin.com/jobs/view/222/',
    title: 'Desarrollador Full Stack',
    company: 'LinkedCo',
  };
  const indeedOffer = {
    ...highOffer,
    id: 3,
    source: 'indeed',
    sourceId: 'in-3',
    url: 'https://ar.indeed.com/viewjob?jk=333',
    title: 'Programador Java',
    company: 'IndeedCo',
  };
  const trackedApplication = {
    id: 10,
    company: 'LinkedCo',
    position: 'Desarrollador Full Stack',
    url: linkedinOffer.url,
    status: 'draft',
    sentAt: null,
    matchPct: 20,
    missingKeywords: [],
    cvPath: null,
    letterPath: null,
    notes: null,
    createdAt: '2026-12-22 10:00:00',
    updatedAt: '2026-12-22 10:00:00',
  };

  await page.route('**/api/offers?status=all', (route) =>
    route.fulfill({
      json: {
        offers: [highOffer, linkedinOffer, indeedOffer],
        criteria: baseCriteria,
        search: {
          running: false,
          startedAt: null,
          currentPortal: null,
          completedPortals: [],
          lastRun: null,
          profileReady: true,
        },
      },
    }),
  );

  await page.route('**/api/applications', (route) =>
    route.fulfill({ json: { applications: [trackedApplication] } }),
  );

  await page.route('**/api/offers/1/tracker', (route) =>
    route.fulfill({
      json: {
        application: {
          ...trackedApplication,
          id: 77,
          company: 'Datos SA',
          position: 'Desarrollador SQL y Power BI Junior',
          url: highOffer.url,
          matchPct: 80,
        },
        offer: { ...highOffer, status: 'saved' },
        alreadyTracked: false,
      },
    }),
  );

  await page.goto('/ofertas');
  await expect(page.getByRole('heading', { name: 'Ofertas' })).toBeVisible();

  // Si la oferta ya está en el tracker, muestra el link en vez del botón.
  const linkedinCard = page.locator('article').filter({ hasText: 'Desarrollador Full Stack' });
  await expect(linkedinCard.getByRole('link', { name: 'En el tracker' })).toBeVisible();
  await expect(linkedinCard.getByRole('button', { name: 'Agregar al tracker' })).toHaveCount(0);

  // Checkboxes: ocultar portales filtra la lista y actualiza los contadores.
  const portalFilter = page.getByRole('group', { name: 'Filtrar lista por portal' });
  await portalFilter.getByRole('checkbox', { name: 'Computrabajo' }).uncheck();
  await portalFilter.getByRole('checkbox', { name: 'Indeed' }).uncheck();
  await expect(page.getByRole('link', { name: 'Desarrollador SQL y Power BI Junior' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('link', { name: 'Desarrollador Full Stack' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Para revisar (1)' })).toBeVisible();

  await portalFilter.getByRole('checkbox', { name: 'LinkedIn' }).uncheck();
  await expect(page.getByText('Seleccioná al menos un portal para ver las ofertas.')).toBeVisible();

  await portalFilter.getByRole('checkbox', { name: 'Computrabajo' }).check();
  await expect(
    page.getByRole('link', { name: 'Desarrollador SQL y Power BI Junior' }),
  ).toBeVisible();

  // Agregar al tracker crea el borrador y mueve la oferta a Guardadas.
  const computrabajoCard = page
    .locator('article')
    .filter({ hasText: 'Desarrollador SQL y Power BI Junior' });
  await computrabajoCard.getByRole('button', { name: 'Agregar al tracker' }).click();
  await expect(
    page.getByText(
      'Oferta agregada al tracker (#77) como borrador. Podés marcarla enviada desde el tracker.',
    ),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Guardadas (1)' }).click();
  const savedCard = page
    .locator('article')
    .filter({ hasText: 'Desarrollador SQL y Power BI Junior' });
  await expect(savedCard.getByRole('link', { name: 'En el tracker' })).toBeVisible();
});
