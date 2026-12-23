import { buildPortalSearchUrls, detectModalities } from '../../../shared/jobSearch.js';
import type { WorkModality } from '../../../shared/schemas.js';
import { withBrowser } from './browser.js';
import { collapseWhitespace, findJobPostingJsonLd, jsonLdString, stripHtml } from './parseHtml.js';
import { abortIfNeeded, PortalScrapeError, type PortalScraper, type RawJobOffer } from './types.js';

export interface IndeedCard {
  jk: string;
  href: string;
  title: string;
  company: string;
  location: string;
  cardText: string;
}

export interface IndeedScraperOptions {
  /** Perfil persistente de Chrome (dedicado o personal). */
  profileDir?: string | (() => string | undefined);
}

export function createIndeedScraper(options: IndeedScraperOptions = {}): PortalScraper {
  return {
    id: 'indeed',
    async search(criteria, context) {
      abortIfNeeded(context?.signal);
      const profileDir =
        typeof options.profileDir === 'function' ? options.profileDir() : options.profileDir;
      const url = buildPortalSearchUrls(criteria).indeed[0];

      if (url === undefined) {
        throw new PortalScrapeError('No pude armar la búsqueda de Indeed.');
      }

      return withBrowser(
        {
          headless: false,
          fallbackHeadless: true,
          portalLabel: 'Indeed',
          ...(profileDir === undefined ? {} : { profileDir }),
          ...(context?.signal === undefined ? {} : { signal: context.signal }),
        },
        async (browserContext) => {
          const page = await browserContext.newPage();

          try {
            const response = await page.goto(url, {
              waitUntil: 'domcontentloaded',
              timeout: 45_000,
            });
            await page.waitForTimeout(3_000);
            await page
              .waitForSelector(
                'div.job_seen_beacon, [data-testid="slider_container"], td.resultContent',
                {
                  timeout: 7_000,
                },
              )
              .catch(() => undefined);
            await assertNotBlocked(page, response?.status() ?? 0);

            const cards = await page.evaluate(extractIndeedCards);
            const offers: RawJobOffer[] = [];

            for (const card of cards) {
              const parsed = normalizeIndeedCard(card);
              if (parsed !== null) {
                offers.push(parsed);
              }
            }

            return offers;
          } finally {
            await page.close().catch(() => undefined);
          }
        },
      );
    },
    async details(offer, context) {
      abortIfNeeded(context?.signal);
      const profileDir =
        typeof options.profileDir === 'function' ? options.profileDir() : options.profileDir;

      return withBrowser(
        {
          headless: false,
          fallbackHeadless: true,
          portalLabel: 'Indeed',
          ...(profileDir === undefined ? {} : { profileDir }),
          ...(context?.signal === undefined ? {} : { signal: context.signal }),
        },
        async (browserContext) => {
          const page = await browserContext.newPage();

          try {
            const response = await page.goto(offer.url, {
              waitUntil: 'domcontentloaded',
              timeout: 45_000,
            });
            await page.waitForTimeout(2_000);
            await assertNotBlocked(page, response?.status() ?? 0);

            const html = await page.content();
            const posting = findJobPostingJsonLd(html);
            const descriptionFromLd = stripHtml(jsonLdString(posting?.description));
            let description = descriptionFromLd;

            if (description.length < 50) {
              description =
                (await page
                  .locator(
                    '#jobDescriptionText, .jobsearch-JobComponent-description, .jobsearch-jobDescriptionText',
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
        },
      );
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
  const sample = `${title}\n${body.slice(0, 3_000)}`;
  const blocked =
    status === 403 ||
    status === 429 ||
    /security check|blocked\s*-\s*indeed|solicitud bloqueada|te bloquearon|verify you are human|challenge/i.test(
      sample,
    );
  const loginWall =
    /iniciar sesión|sign in|account\/login|secure\.indeed\.com\/auth/i.test(page.url()) ||
    /inicia sesión para continuar|sign in to continue/i.test(sample);

  if (blocked) {
    throw new PortalScrapeError(
      `Indeed bloqueó la consulta automática (HTTP ${status || 'sin respuesta'}). Probá más tarde o abrí el link de búsqueda manual.`,
      { blocked: true },
    );
  }

  if (loginWall) {
    throw new PortalScrapeError(
      'La sesión de Indeed no está iniciada o venció. Abrí Ofertas → “Iniciar sesión en Indeed”, volvé a iniciar sesión y probá de nuevo; si preferís, usá el link manual.',
      { blocked: true },
    );
  }
}

function extractIndeedCards(): IndeedCard[] {
  const collapse = (value: string | null | undefined): string =>
    (value ?? '').replace(/\s+/g, ' ').trim();
  const cards = Array.from(
    document.querySelectorAll<HTMLElement>(
      'div.job_seen_beacon, [data-testid="slider_container"], td.resultContent',
    ),
  );
  const byJk = new Map<string, IndeedCard>();

  for (const card of cards) {
    const anchor =
      card.querySelector<HTMLAnchorElement>('a.jcs-JobTitle') ??
      card.querySelector<HTMLAnchorElement>('a[data-jk]') ??
      card.querySelector<HTMLAnchorElement>('a[href*="jk="]') ??
      card.querySelector<HTMLAnchorElement>('h2 a');
    const rawHref = anchor?.href ?? '';
    const dataJk = anchor?.dataset.jk ?? card.dataset.jk ?? '';
    const jkMatch = dataJk.length > 0 ? [dataJk, dataJk] : rawHref.match(/[?&]jk=([a-zA-Z0-9]+)/);
    const jk = jkMatch?.[1] ?? '';

    if (jk.length === 0 && rawHref.length === 0) {
      continue;
    }

    const pick = (selector: string): string => collapse(card.querySelector(selector)?.textContent);
    const title =
      pick('[data-testid="jobTitle"]') ||
      pick('a.jcs-JobTitle') ||
      pick('h2 a') ||
      pick('h2') ||
      collapse(anchor?.textContent);
    const company = pick('[data-testid="company-name"]') || pick('.companyName');
    const location = pick('[data-testid="text-location"]') || pick('.companyLocation');
    // biome-ignore lint/performance/useDomNodeTextContent: innerText separa título, empresa, ubicación y aviso en líneas.
    const cardText = (card.innerText ?? '').replace(/\r/g, '').trim();

    if (title.length === 0) {
      continue;
    }

    const existing = byJk.get(jk || rawHref);
    const candidate: IndeedCard = {
      jk,
      href: rawHref,
      title,
      company,
      location,
      cardText,
    };

    if (existing === undefined || candidate.cardText.length > existing.cardText.length) {
      byJk.set(jk || rawHref, candidate);
    }
  }

  return [...byJk.values()];
}

export function normalizeIndeedCard(card: IndeedCard): RawJobOffer | null {
  const url =
    card.jk.length > 0
      ? `https://ar.indeed.com/viewjob?jk=${encodeURIComponent(card.jk)}`
      : (card.href.split('?')[0] ?? '');

  if (url.length === 0 || card.title.length === 0) {
    return null;
  }

  const lines = card.cardText
    .split(/\n+/)
    .map((line) => collapseWhitespace(line))
    .filter((line) => line.length > 0);
  const postedLine = lines.find((line) =>
    /(publicado\s+)?hace\s+\d+\s+(hora|d[ií]a|semana|mes)/i.test(line),
  );
  const description = lines
    .filter(
      (line) =>
        line.toLowerCase() !== card.title.toLowerCase() &&
        line.toLowerCase() !== card.company.toLowerCase() &&
        line.toLowerCase() !== card.location.toLowerCase(),
    )
    .join('\n');

  return {
    source: 'indeed',
    sourceId: card.jk.length > 0 ? card.jk : null,
    url,
    title: card.title,
    company: card.company,
    location: card.location,
    modalities: detectModalities(`${card.title}\n${card.location}\n${card.cardText}`),
    description,
    postedText: postedLine ?? null,
  };
}

function collectModalities(values: WorkModality[]): WorkModality[] {
  return [...new Set(values)];
}
