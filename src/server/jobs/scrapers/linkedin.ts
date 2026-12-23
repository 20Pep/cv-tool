import type { BrowserContext } from 'playwright-core';
import { buildPortalSearchUrls, detectModalities } from '../../../shared/jobSearch.js';
import type { WorkModality } from '../../../shared/schemas.js';
import { withBrowser } from './browser.js';
import { collapseWhitespace, findJobPostingJsonLd, jsonLdString, stripHtml } from './parseHtml.js';
import { abortIfNeeded, PortalScrapeError, type PortalScraper, type RawJobOffer } from './types.js';

export interface LinkedinCard {
  id: string;
  href: string;
  title: string;
  company: string;
  location: string;
  posted: string;
  cardText: string;
}

export interface LinkedinScraperOptions {
  /**
   * Perfil persistente de Chrome (dedicado o personal) usado como respaldo si
   * la consulta de visitante se bloquea. Puede ser una función para cambiar
   * de perfil sin recrear el scraper.
   */
  profileDir?: string | (() => string | undefined);
}

export function createLinkedinScraper(options: LinkedinScraperOptions = {}): PortalScraper {
  const resolveProfileDir = (): string | undefined =>
    typeof options.profileDir === 'function' ? options.profileDir() : options.profileDir;

  /**
   * LinkedIn con sesión iniciada (2026) muestra una búsqueda semántica nueva
   * que ignora la ubicación y devuelve muy pocos resultados (p. ej. 6 en vez
   * de 277). Primero consultamos como visitante en un contexto limpio; solo si
   * el portal bloquea esa consulta reintentamos con el perfil con sesión.
   */
  const runBrowser = async <T>(
    signal: AbortSignal | undefined,
    run: (browserContext: BrowserContext) => Promise<T>,
  ): Promise<T> => {
    try {
      return await withBrowser(
        {
          headless: true,
          portalLabel: 'LinkedIn',
          ...(signal === undefined ? {} : { signal }),
        },
        run,
      );
    } catch (error) {
      const fallbackProfile = resolveProfileDir();

      if (
        fallbackProfile === undefined ||
        !(error instanceof PortalScrapeError) ||
        !error.blocked ||
        /cancelada/i.test(error.message)
      ) {
        throw error;
      }

      return withBrowser(
        {
          headless: false,
          fallbackHeadless: true,
          portalLabel: 'LinkedIn',
          profileDir: fallbackProfile,
          ...(signal === undefined ? {} : { signal }),
        },
        run,
      );
    }
  };

  return {
    id: 'linkedin',
    async search(criteria, context) {
      abortIfNeeded(context?.signal);
      const url = buildPortalSearchUrls(criteria).linkedin[0];

      if (url === undefined) {
        throw new PortalScrapeError('No pude armar la búsqueda de LinkedIn.');
      }

      return runBrowser(context?.signal, async (browserContext) => {
        const page = await browserContext.newPage();

        try {
          const response = await page.goto(url, {
            waitUntil: 'domcontentloaded',
            timeout: 45_000,
          });
          await page.waitForTimeout(1_500);
          await page
            .waitForSelector('a[href*="/jobs/view/"], [componentkey^="job-card-component-ref-"]', {
              timeout: 10_000,
            })
            .catch(() => undefined);
          await assertNotBlocked(page, response?.status() ?? 0);

          const cards = await page.evaluate(extractLinkedinCards);
          const offers: RawJobOffer[] = [];

          for (const card of cards) {
            const parsed = normalizeLinkedinCard(card);
            if (parsed !== null) {
              offers.push(parsed);
            }
          }

          return offers;
        } finally {
          await page.close().catch(() => undefined);
        }
      });
    },
    async details(offer, context) {
      abortIfNeeded(context?.signal);

      return runBrowser(context?.signal, async (browserContext) => {
        const page = await browserContext.newPage();

        try {
          const response = await page.goto(offer.url, {
            waitUntil: 'domcontentloaded',
            timeout: 45_000,
          });
          await page.waitForTimeout(1_500);
          await assertNotBlocked(page, response?.status() ?? 0);

          const html = await page.content();
          const posting = findJobPostingJsonLd(html);
          const descriptionFromLd = stripHtml(jsonLdString(posting?.description));
          let description = descriptionFromLd;

          if (description.length < 50) {
            description = await readExpandableDescription(page);
          }

          if (description.length < 50) {
            description =
              (await page
                .locator(
                  '.show-more-less-html__markup, .description__text, .jobs-description__content, .jobs-description-content__text, .jobs-box__html-content',
                )
                .first()
                // biome-ignore lint/performance/useDomNodeTextContent: innerText conserva los saltos de línea del contenido renderizado.
                .innerText()
                .catch(() => '')) || description;
          }

          const modalities = collectModalities([
            ...offer.modalities,
            ...detectModalities(`${offer.title}\n${offer.location}\n${description}`),
          ]);

          return {
            description: description.trim(),
            modalities,
          };
        } finally {
          await page.close().catch(() => undefined);
        }
      });
    },
  };
}

async function assertNotBlocked(page: import('playwright-core').Page, status: number) {
  const title = await page.title().catch(() => '');
  const body =
    (await page
      .locator('body')
      .textContent()
      .catch(() => '')) ?? '';
  const sample = body.slice(0, 1_500);
  const loginWall =
    /inicio de sesión o registro|iniciar sesión en linkedin|sign in to linkedin|authwall/i.test(
      title,
    ) || /authwall|inicia sesión para continuar/i.test(sample);
  const blocked =
    status === 429 ||
    status === 403 ||
    /security check|verificaci[oó]n de seguridad/i.test(title) ||
    /security check|verificaci[oó]n de seguridad/i.test(sample);

  if (status === 429 || status === 403 || blocked) {
    throw new PortalScrapeError(
      `LinkedIn bloqueó la consulta automática (HTTP ${status || 'sin respuesta'}). Probá más tarde o abrí el link de búsqueda manual.`,
      { blocked: true },
    );
  }

  if (loginWall) {
    throw new PortalScrapeError(
      'La sesión de LinkedIn no está iniciada o venció. Abrí Ofertas → “Iniciar sesión en LinkedIn”, volvé a iniciar sesión y probá de nuevo; si preferís, usá el link manual.',
      { blocked: true },
    );
  }
}

/**
 * La página de detalle con sesión iniciada (LinkedIn 2026) ya no trae JSON-LD
 * ni las clases CSS clásicas. La descripción vive en el primer
 * `[data-testid="expandable-text-box"]` y un botón “… more” la expande.
 */
async function readExpandableDescription(page: import('playwright-core').Page): Promise<string> {
  const box = page.locator('[data-testid="expandable-text-box"]').first();

  if ((await box.count()) === 0) {
    return '';
  }

  const more = box.locator('button').first();

  if ((await more.count()) > 0) {
    await more.click({ timeout: 2_000 }).catch(() => undefined);
    await page.waitForTimeout(200);
  }

  return (
    box
      // biome-ignore lint/performance/useDomNodeTextContent: innerText conserva los saltos de línea del contenido de la oferta.
      .innerText()
      .catch(() => '')
      .then((text) => text.trim())
  );
}

function extractLinkedinCards(): LinkedinCard[] {
  const collapse = (value: string | null | undefined): string =>
    (value ?? '').replace(/\s+/g, ' ').trim();
  const byId = new Map<string, LinkedinCard>();

  const register = (candidate: LinkedinCard): void => {
    const existing = byId.get(candidate.id);

    if (existing === undefined || candidate.cardText.length > existing.cardText.length) {
      byId.set(candidate.id, candidate);
    }
  };

  // DOM con sesión iniciada (LinkedIn 2026): las tarjetas ya no son enlaces a
  // /jobs/view, sino div[role=button] con
  // componentkey="job-card-component-ref-<id>". El título, la empresa, la
  // ubicación y la fecha salen de sus <p> (las clases CSS están ofuscadas).
  const componentKeys = new Set<string>();
  const componentCards = Array.from(
    document.querySelectorAll<HTMLElement>('[componentkey^="job-card-component-ref-"]'),
  );

  for (const node of componentCards) {
    const componentKey = node.getAttribute('componentkey') ?? '';

    if (componentKeys.has(componentKey)) {
      continue;
    }
    componentKeys.add(componentKey);

    const idMatch = componentKey.match(/^job-card-component-ref-(\d+)$/);
    const id = idMatch?.[1];

    if (id === undefined) {
      continue;
    }

    const paragraphs = Array.from(node.querySelectorAll<HTMLParagraphElement>('p'))
      .map((paragraph) => ({
        text: collapse(paragraph.textContent),
        spans: Array.from(paragraph.querySelectorAll('span'))
          .map((span) => collapse(span.textContent))
          .filter((text) => text.length > 0),
      }))
      .filter((paragraph) => paragraph.text.length > 0);

    const firstParagraph = paragraphs[0];
    let title = firstParagraph?.spans[firstParagraph.spans.length - 1] ?? '';

    if (title.length === 0 && firstParagraph !== undefined) {
      title = firstParagraph.text
        .replace(/^selected,\s*/i, '')
        .replace(/\s*\(verified job\)\s*/gi, ' ')
        .trim();
      const repeated = title.match(/^(.+?)\s+\1$/i);

      if (repeated?.[1] !== undefined) {
        title = repeated[1].trim();
      }
    }

    if (title.length === 0) {
      const dismissLabel =
        node
          .querySelector('[aria-label^="Dismiss "], [aria-label^="Descartar "]')
          ?.getAttribute('aria-label') ?? '';
      title = dismissLabel
        .replace(/^(dismiss|descartar)\s+/i, '')
        .replace(/\s+(job|empleo)$/i, '')
        .trim();
    }

    if (title.length === 0) {
      continue;
    }

    const company = paragraphs[1]?.text ?? '';
    const rawLocation = paragraphs[2]?.text ?? '';
    const location = rawLocation
      .replace(/\s*\((hybrid|on-site|remote|h[ií]brido|presencial|remoto)\)\s*$/i, '')
      .trim();
    let posted = '';

    for (const paragraph of paragraphs.slice(3)) {
      const fromSpan = paragraph.spans.find((span) => /^(posted|hace|publicado)\b/i.test(span));

      if (fromSpan !== undefined) {
        posted = fromSpan;
        break;
      }

      if (/^(posted|hace|publicado)\b/i.test(paragraph.text)) {
        posted = paragraph.text;
        break;
      }
    }

    // biome-ignore lint/performance/useDomNodeTextContent: innerText conserva la separación entre título, empresa, ubicación y fecha.
    const cardText = (node.innerText ?? '').replace(/\r/g, '').trim();

    register({
      id,
      href: `https://www.linkedin.com/jobs/view/${id}/`,
      title,
      company,
      location,
      posted,
      cardText,
    });
  }

  // DOM visitante (sin sesión): tarjetas clásicas con <a href="/jobs/view/...">.
  const anchors = Array.from(
    document.querySelectorAll<HTMLAnchorElement>('a[href*="/jobs/view/"]'),
  );

  for (const anchor of anchors) {
    const rawHref = anchor.href;
    const href = rawHref.split('?')[0] ?? '';
    const idMatch = href.match(/\/jobs\/view\/(?:.*-)?(\d+)\/?$/);

    if (!href.includes('/jobs/view/') || idMatch?.[1] === undefined) {
      continue;
    }

    const id = idMatch[1];
    // A veces el panel de detalle también enlaza la vacante; nos quedamos
    // solo con las tarjetas del listado (siempre dentro de un <li>).
    const listItem = anchor.closest<HTMLElement>('li');

    if (listItem === null) {
      continue;
    }

    if (
      anchor.closest(
        '.jobs-search__job-details, .scaffold-layout__detail, .job-view-layout, .jobs-details',
      ) !== null
    ) {
      continue;
    }

    const container =
      anchor.closest<HTMLElement>('.base-search-card, .job-search-card, .job-card-container') ??
      listItem;
    // biome-ignore lint/performance/useDomNodeTextContent: innerText separa título, empresa, ubicación y fecha en líneas.
    const cardText = (container.innerText ?? '').replace(/\r/g, '').trim();
    const lines = cardText
      .split(/\n+/)
      .map((line) => collapse(line))
      .filter((line) => line.length > 0);

    const pick = (selector: string): string => {
      const element = container.querySelector(selector);
      return collapse(element?.textContent);
    };

    const title =
      pick('.base-search-card__title, .job-search-card__title, .job-card-list__title') ||
      pick('.job-card-container__link') ||
      collapse(anchor.textContent) ||
      (lines[0] ?? '');
    const company = pick(
      '.base-search-card__subtitle, .job-search-card__subtitle, .job-card-container__primary-description, .artdeco-entity-lockup__subtitle',
    );
    const location = pick(
      '.job-search-card__location, .job-card-container__metadata-item, .artdeco-entity-lockup__caption',
    );
    const timeElement = container.querySelector('time');
    const posted = collapse(
      timeElement?.getAttribute('datetime') ?? timeElement?.textContent ?? '',
    );

    if (title.length === 0) {
      continue;
    }

    const candidate: LinkedinCard = {
      id,
      href,
      title,
      company,
      location,
      posted,
      cardText,
    };

    register(candidate);
  }

  return [...byId.values()];
}

export function normalizeLinkedinCard(card: LinkedinCard): RawJobOffer | null {
  const lines = card.cardText
    .split(/\n+/)
    .map((line) => collapseWhitespace(line))
    .filter((line) => line.length > 0);
  const withoutTitle = lines.filter(
    (line) => line.toLowerCase() !== card.title.toLowerCase() && line !== card.title,
  );
  const postedLine = lines.find((line) => /^(hace|posted|publicado)\b/i.test(line));
  const company = card.company.length > 0 ? card.company : (withoutTitle[0] ?? '');
  const cleanedLocation = card.location
    .replace(/\s*\((hybrid|on-site|remote|h[ií]brido|presencial|remoto)\)\s*$/i, '')
    .trim();
  const location =
    cleanedLocation.length > 0
      ? cleanedLocation
      : (withoutTitle.find(
          (line) =>
            line !== company &&
            line.toLowerCase() !== postedLine?.toLowerCase() &&
            /(argentina|buenos aires|caba|capital federal|remoto|hybrid|h[ií]brido|alrededores)/i.test(
              line,
            ),
        ) ??
        withoutTitle[1] ??
        '');

  if (card.title.length === 0 || card.href.length === 0) {
    return null;
  }

  return {
    source: 'linkedin',
    sourceId: card.id,
    url: card.href,
    title: card.title,
    company,
    location,
    modalities: detectModalities(`${card.title}\n${card.location}\n${card.cardText}`),
    description: '',
    postedText: postedLine ?? (card.posted.length > 0 ? card.posted : null),
  };
}

function collectModalities(values: WorkModality[]): WorkModality[] {
  return [...new Set(values)];
}
