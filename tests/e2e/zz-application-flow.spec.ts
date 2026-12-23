import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { buildCvTextForMatch } from '../../src/shared/cvText';
import { extractKeywords, matchKeywords } from '../../src/shared/keywords';
import type { CoverLetter, PreviewApplicationResponse, TailoredCV } from '../../src/shared/schemas';

const profile = JSON.parse(readFileSync('fixtures/profile.json', 'utf8'));
const offer = readFileSync('fixtures/offers/analista-ia-es.md', 'utf8');

/**
 * El dashboard exige que OpenCode esté disponible. El E2E no depende de un
 * servicio real: la generación ya está mockeada y acá simulamos el proveedor.
 */
const mockProviders = {
  provider: { id: 'opencode', name: 'OpenCode', available: true, version: 'e2e' },
  models: [
    {
      provider: 'opencode-go',
      model: 'deepseek-v4.1-flash-free',
      name: 'DeepSeek V4.1 Flash Free',
      variants: [],
    },
  ],
  current: {
    provider: 'opencode-go',
    model: 'deepseek-v4.1-flash-free',
    fidelity: 'enhanced',
  },
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/providers', (route) => route.fulfill({ json: mockProviders }));
});

/**
 * Reproduce el flujo completo de una postulación. La IA se simula interceptando
 * `/api/applications/preview`: el resto (validación, PDFs, tracker, descargas)
 * corre de verdad contra el servidor, que no necesita IA para eso.
 */
test('flujo de postulación: previsualizar, editar, validar y descargar', async ({ page }) => {
  // El launch token es de un solo uso; acá la sesión se arma con la cookie
  // conocida del entorno de pruebas.
  await page.context().addCookies([
    {
      name: 'cvtool_session',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
    },
  ]);

  await page.goto('/');

  // Permite leer el portapapeles para verificar el botón "Copiar la carta".
  const origin = new URL(page.url()).origin;
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });

  const savedProfile = await page.request.put('/api/profile', { data: { profile } });
  expect(savedProfile.ok()).toBe(true);

  const preview = buildMockPreview();
  await page.route('**/api/applications/preview', (route) => route.fulfill({ json: preview }));

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Pegá la oferta' })).toBeVisible();

  await page.getByPlaceholder(/Pegá acá el texto completo de la oferta/).fill(offer);
  await page.getByRole('button', { name: 'Generar vista previa' }).click();

  await expect(page.getByRole('heading', { name: 'Vista previa del CV' })).toBeVisible();
  await expect(page.getByText('Analista de Datos con orientación a IA ·')).toBeVisible();

  // La oferta se guarda sola en el tracker y el botón de guardar pasa a borrar.
  await expect(
    page.getByText(/Postulación #\d+ guardada como borrador automáticamente\./),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Borrar del tracker' })).toBeVisible();

  // El ajuste amarillo aparece marcado; confirmarlo sigue siendo la revisión humana.
  await expect(page.getByText(/Ajuste de cifra:/)).toBeVisible();
  await expect(page.getByText(/con afines/)).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar ajuste' }).first().click();
  await expect(page.getByText('Confirmado ✓')).toBeVisible();

  // Edición con una skill que no existe en el perfil: la UI debe rechazarla con
  // el mensaje específico antes de que el guardado falle en el servidor.
  const invalidCv: TailoredCV = {
    ...preview.tailoredCv,
    skills: ['SQL', 'Power BI', 'Excel', 'Docker'],
  };
  await fillEditor(page, 'CV adaptado (JSON)', JSON.stringify(invalidCv, null, 2));
  await page.getByRole('button', { name: 'Validar edición' }).click();
  await expect(page.getByText(/La skill "Docker" no existe en el perfil\./)).toBeVisible();

  // Edición válida: la UI acepta los cambios y recalcula el match con el mismo
  // código que usa el servidor.
  await fillEditor(page, 'CV adaptado (JSON)', JSON.stringify(preview.tailoredCv, null, 2));
  await page.getByRole('button', { name: 'Validar edición' }).click();
  await expect(page.getByText(/Edición validada\. Match real: \d+%/)).toBeVisible();

  // Descarga el CV: se genera al momento con la versión de la vista previa.
  const earlyDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar CV', exact: true }).click();
  expect((await earlyDownload).suggestedFilename()).toBe(
    'Ana_Perez_Analista_de_datos_con_foco_en_IA_CV.pdf',
  );

  const earlyLetterDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar la carta', exact: true }).click();
  expect((await earlyLetterDownload).suggestedFilename()).toBe(
    'Ana_Perez_Analista_de_datos_con_foco_en_IA_Carta.pdf',
  );

  // Copia la carta al portapapeles y verifica el contenido.
  await page.getByRole('button', { name: 'Copiar la carta' }).click();
  await expect(page.getByText('Carta copiada al portapapeles en texto plano.')).toBeVisible();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain('Les escribo porque la búsqueda de Analista de Datos');
  expect(clipboard).toContain('Saludos, Ana Pérez');

  // El borrador ya existe y el acceso al tracker está a mano.
  await expect(page.getByRole('link', { name: 'Ir al tracker' })).toBeVisible();

  await page.getByRole('link', { name: 'Ir al tracker' }).click();
  await expect(page.getByRole('heading', { name: 'Tracker', level: 1 })).toBeVisible();
  await expect(page.getByText(/1 postulación en la lista/)).toBeVisible();
  await expect(page.getByText('Analista de datos con foco en IA')).toBeVisible();

  // El export respeta los filtros activos (en este caso, 1 postulación).
  const exportDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: /Exportar Excel \(1\)/ }).click();
  expect((await exportDownload).suggestedFilename()).toBe('cv-tool-postulaciones.xlsx');
  await expect(page.getByText(/Excel exportado/)).toBeVisible();

  // Rango personalizado: una fecha futura deja la lista vacía.
  await page.getByLabel('Fecha de alta').selectOption('custom');
  await page.getByLabel('Desde').fill('2030-01-01');
  await expect(page.getByText(/0 postulaciones en la lista/)).toBeVisible();
  await page.getByLabel('Fecha de alta').selectOption('month');
  await expect(page.getByText(/1 postulación en la lista/)).toBeVisible();
});

test('generación: cancelar conserva la oferta para reintentar', async ({ page }) => {
  await page.context().addCookies([
    {
      name: 'cvtool_session',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
    },
  ]);

  await page.goto('/');
  const savedProfile = await page.request.put('/api/profile', { data: { profile } });
  expect(savedProfile.ok()).toBe(true);
  await page.reload();

  await expect(page.getByRole('heading', { name: 'Pegá la oferta' })).toBeVisible();
  const offerText = offer.slice(0, 200);
  await page.getByPlaceholder(/Pegá acá el texto completo de la oferta/).fill(offerText);

  // La respuesta de la IA queda retenida hasta que el test la libera.
  let release: (() => void) | undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const preview = buildMockPreview();
  await page.route('**/api/applications/preview', async (route) => {
    await released;
    await route.fulfill({ json: preview }).catch(() => undefined);
  });

  await page.getByRole('button', { name: 'Generar vista previa' }).click();
  await expect(page.getByRole('button', { name: 'Cancelar' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByText(/Generación cancelada/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar' })).toHaveCount(0);

  release?.();
  await page.waitForTimeout(100);
  await page.unroute('**/api/applications/preview');

  // La oferta quedó guardada en el navegador: recargar no la pierde.
  await page.reload();
  await expect(page.getByPlaceholder(/Pegá acá el texto completo de la oferta/)).toHaveValue(
    offerText,
  );
});

test('generación: guarda la oferta sola y el botón la borra del tracker', async ({ page }) => {
  await page.context().addCookies([
    {
      name: 'cvtool_session',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
    },
  ]);

  await page.goto('/');
  const savedProfile = await page.request.put('/api/profile', { data: { profile } });
  expect(savedProfile.ok()).toBe(true);

  const preview = buildMockPreview();
  await page.route('**/api/applications/preview', (route) => route.fulfill({ json: preview }));

  await page.reload();
  await page.getByPlaceholder(/Pegá acá el texto completo de la oferta/).fill(offer);
  await page.getByRole('button', { name: 'Generar vista previa' }).click();

  // Sin un paso manual: la postulación queda como borrador en el tracker.
  await expect(
    page.getByText(/Postulación #\d+ guardada como borrador automáticamente\./),
  ).toBeVisible();

  const before = await page.request.get('/api/applications');
  expect(before.ok()).toBe(true);
  const beforeCount = ((await before.json()) as { applications: unknown[] }).applications.length;
  expect(beforeCount).toBeGreaterThan(0);

  // Si no la va a enviar, el botón la quita del tracker y borra sus PDFs.
  await page.getByRole('button', { name: 'Borrar del tracker' }).click();
  await page.getByRole('button', { name: 'Confirmar borrado' }).click();
  await expect(page.getByText(/borrada del tracker/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Borrar del tracker' })).toHaveCount(0);

  const after = await page.request.get('/api/applications');
  expect(after.ok()).toBe(true);
  const afterCount = ((await after.json()) as { applications: unknown[] }).applications.length;
  expect(afterCount).toBe(beforeCount - 1);
});

test('solo CV: la carta se puede omitir en la vista previa y en el tracker', async ({ page }) => {
  await page.context().addCookies([
    {
      name: 'cvtool_session',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
    },
  ]);

  await page.goto('/');
  const savedProfile = await page.request.put('/api/profile', { data: { profile } });
  expect(savedProfile.ok()).toBe(true);

  const preview = buildMockPreview();
  await page.route('**/api/applications/preview', (route) => route.fulfill({ json: preview }));

  await page.reload();
  await page.getByPlaceholder(/Pegá acá el texto completo de la oferta/).fill(offer);

  const checkbox = page.getByRole('checkbox', { name: /Incluir carta/ });
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();

  // Las indicaciones pueden pedir un título; se extrae para que la IA no lo ignore.
  await page.getByPlaceholder(/usá el título/i).fill('Usá el título "Desarrollador .NET Junior"');

  await page.getByRole('button', { name: 'Generar vista previa' }).click();
  await expect(page.getByRole('heading', { name: 'Vista previa del CV' })).toBeVisible();
  await expect(page.getByText('Desarrollador .NET Junior', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vista previa de la carta' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Descargar la carta' })).toHaveCount(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar CV', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('Ana_Perez_Desarrollador_NET_Junior_CV.pdf');

  await page.getByRole('button', { name: 'Confirmar ajuste' }).first().click();
  await expect(
    page.getByText(/Postulación #\d+ guardada como borrador automáticamente\./),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Ir al tracker' }).click();
  const firstRow = page.locator('tbody tr').first();
  await expect(firstRow.getByText('Desarrollador .NET Junior')).toBeVisible();
  await expect(firstRow.getByRole('button', { name: 'CV', exact: true })).toBeVisible();
  await expect(firstRow.getByRole('button', { name: 'Carta', exact: true })).toHaveCount(0);

  const trackerDownload = page.waitForEvent('download');
  await firstRow.getByRole('button', { name: 'CV', exact: true }).click();
  expect((await trackerDownload).suggestedFilename()).toBe(
    'Ana_Perez_Desarrollador_NET_Junior_CV.pdf',
  );

  const response = await page.request.get('/api/applications');
  expect(response.ok()).toBe(true);
  const applications = (await response.json()) as {
    applications: { letterPath: string | null; position: string }[];
  };
  expect(applications.applications[0]?.letterPath).toBeNull();
  expect(applications.applications[0]?.position).toBe('Desarrollador .NET Junior');
});

test('tracker: elimina una postulación con confirmación', async ({ page }) => {
  await page.context().addCookies([
    {
      name: 'cvtool_session',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
    },
  ]);

  await page.goto('/tracker');
  await page.getByRole('heading', { name: 'Tracker', level: 1 }).waitFor();

  const rows = page.locator('tbody tr');
  const initialCount = await rows.count();

  if (initialCount === 0) {
    test.skip(true, 'No hay postulaciones para eliminar en esta corrida.');
    return;
  }

  await rows.first().getByRole('button', { name: 'Eliminar' }).click();
  await rows.first().getByRole('button', { name: 'Confirmar' }).click();

  await expect(page.getByText(/eliminada del tracker\./)).toBeVisible();
  await expect(rows).toHaveCount(initialCount - 1);
});

test('botón Ya tiré el CV: marca como enviada y suma al tracker', async ({ page }) => {
  await page.context().addCookies([
    {
      name: 'cvtool_session',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
    },
  ]);

  await page.goto('/');
  const savedProfile = await page.request.put('/api/profile', { data: { profile } });
  expect(savedProfile.ok()).toBe(true);

  const beforeResponse = await page.request.get('/api/applications');
  expect(beforeResponse.ok()).toBe(true);
  const beforeApps = (
    (await beforeResponse.json()) as {
      applications: { sentAt: string | null }[];
    }
  ).applications;
  const sentBefore = beforeApps.filter((application) => application.sentAt !== null).length;

  const preview = buildMockPreview();
  await page.route('**/api/applications/preview', (route) => route.fulfill({ json: preview }));

  await page.reload();
  await page.getByPlaceholder(/Pegá acá el texto completo de la oferta/).fill(offer);
  await page.getByRole('button', { name: 'Generar vista previa' }).click();

  // La postulación se guardó como borrador automáticamente.
  const summary = page.getByText(/Postulación #\d+ guardada como borrador automáticamente\./);
  await expect(summary).toBeVisible();
  const summaryText = (await summary.textContent()) ?? '';
  const applicationId = Number(/Postulación #(\d+)/.exec(summaryText)?.[1]);
  expect(applicationId).toBeGreaterThan(0);

  // El botón informa que se tiró el CV y la pasa a “enviada”.
  await page.getByRole('button', { name: 'Ya tiré el CV' }).click();
  await expect(
    page.getByText('CV marcado como enviado. Ya suma en el tracker de CVs enviados.'),
  ).toBeVisible();
  await expect(page.getByText('✓ CV tirado')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ya tiré el CV' })).toHaveCount(0);
  await expect(
    page.getByText(`Postulación #${applicationId} marcada como enviada (CV tirado).`),
  ).toBeVisible();

  const afterResponse = await page.request.get('/api/applications');
  const afterApps = (
    (await afterResponse.json()) as {
      applications: { id: number; status: string; sentAt: string | null }[];
    }
  ).applications;
  const updated = afterApps.find((application) => application.id === applicationId);
  expect(updated?.status).toBe('sent');
  expect(updated?.sentAt).not.toBeNull();
  expect(afterApps.filter((application) => application.sentAt !== null).length).toBe(
    sentBefore + 1,
  );

  // En el tracker aparece como Enviada y suma al contador de CVs enviados.
  await page.getByRole('link', { name: 'Ir al tracker' }).click();
  await expect(page.getByRole('heading', { name: 'Tracker', level: 1 })).toBeVisible();
  const firstRow = page.locator('tbody tr').first();
  await expect(firstRow.getByRole('combobox')).toHaveValue('sent');
  await expect(page.getByText(`${sentBefore + 1} CVs enviados`)).toBeVisible();
});

function buildMockPreview(): PreviewApplicationResponse {
  const nova = profile.experience.find(
    (experience: { id: string }) => experience.id === 'exp-nova',
  );

  if (nova === undefined) {
    throw new Error('El fixture de perfil no tiene la experiencia exp-nova.');
  }

  const tailoredCv: TailoredCV = {
    summary: profile.summary,
    headline: 'Analista de datos con foco en IA',
    experience: [
      {
        experienceId: 'exp-nova',
        bullets: nova.bullets.map((bullet: { id: string; text: string }, index: number) => ({
          text: index === 0 ? bullet.text.replace('30%', '33%') : bullet.text,
          sourceBulletId: bullet.id,
          ...(index === 0
            ? { stretch: { kind: 'number' as const, note: 'redondeo de 30 a 33' } }
            : {}),
        })),
      },
    ],
    skills: ['SQL', 'Power BI', 'Excel'],
    adjacentSkills: [
      {
        name: 'Looker',
        basedOn: 'Power BI',
        why: 'Ambas son herramientas de visualización y BI.',
      },
    ],
    keywordsUsed: [],
    keywordsMissing: [],
  };

  const keywords = matchKeywords(
    extractKeywords(offer, { limit: 20 }),
    buildCvTextForMatch(profile, tailoredCv),
  );
  const keywordsWithAdjacent = matchKeywords(
    extractKeywords(offer, { limit: 20 }),
    buildCvTextForMatch(profile, tailoredCv, { includeAdjacent: true }),
  );

  const coverLetter: CoverLetter = {
    greeting: 'Hola,',
    paragraphs: [
      'Les escribo porque la búsqueda de Analista de Datos con foco en IA se alinea con mi experiencia en análisis y automatización de reportes.',
      'En Nova Retail construí tableros y automatizaciones que siguen usando los equipos, y me interesa llevar ese trabajo hacia soluciones con IA.',
    ],
    closing: 'Saludos, Ana Pérez',
  };

  return {
    tailoredCv: {
      ...tailoredCv,
      keywordsUsed: keywords.matched,
      keywordsMissing: keywords.missing,
    },
    coverLetter,
    keywords: { ...keywords, matchPctWithAdjacent: keywordsWithAdjacent.matchPct },
    suggestedCompany: 'Talento & Datos',
    suggestedPosition: 'Analista de Datos con orientación a IA',
  };
}

async function fillEditor(page: Page, label: string, value: string): Promise<void> {
  const labelLocator = page.getByText(label, { exact: true });
  const editor = labelLocator.locator('xpath=following-sibling::textarea');
  await editor.fill(value);
}
