import { buildPortalSearchUrls, detectModalities } from '../../../shared/jobSearch.js';
import type { WorkModality } from '../../../shared/schemas.js';
import {
  collapseWhitespace,
  findJobPostingJsonLd,
  jsonLdLocationText,
  jsonLdOrganizationName,
  jsonLdString,
  stripHtml,
} from './parseHtml.js';
import {
  abortIfNeeded,
  PortalScrapeError,
  type PortalScraper,
  type RawJobOffer,
  type ScrapeContext,
} from './types.js';

const BASE_URL = 'https://ar.computrabajo.com';
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export interface ComputrabajoScraperOptions {
  fetchImpl?: typeof fetch;
}

export function createComputrabajoScraper(options: ComputrabajoScraperOptions = {}): PortalScraper {
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    id: 'computrabajo',
    async search(criteria, context) {
      const urls = buildPortalSearchUrls(criteria).computrabajo;
      const offers = new Map<string, RawJobOffer>();

      for (const url of urls) {
        abortIfNeeded(context?.signal);
        const html = await fetchText(fetchImpl, url, context);
        for (const offer of parseComputrabajoList(html)) {
          if (!offers.has(offer.url)) {
            offers.set(offer.url, offer);
          }
        }
      }

      return [...offers.values()];
    },
    async details(offer, context) {
      abortIfNeeded(context?.signal);
      const html = await fetchText(fetchImpl, offer.url, context);
      const posting = findJobPostingJsonLd(html);
      const descriptionFromLd = stripHtml(jsonLdString(posting?.description));
      const description =
        descriptionFromLd.length > 0 ? descriptionFromLd : parseComputrabajoDescription(html);
      const companyFromLd = jsonLdOrganizationName(posting?.hiringOrganization);
      const locationFromLd = jsonLdLocationText(posting?.jobLocation);
      const titleFromLd = jsonLdString(posting?.title);
      const datePosted = jsonLdString(posting?.datePosted);
      const modalities = collectModalities([
        ...offer.modalities,
        ...detectModalities(`${offer.title}\n${offer.location}\n${description}`),
      ]);

      return {
        title: titleFromLd.length > 0 ? titleFromLd : offer.title,
        company: offer.company.length > 0 ? offer.company : companyFromLd,
        location: offer.location.length > 0 ? offer.location : locationFromLd,
        description: description.length > 0 ? description : offer.description,
        postedText: offer.postedText ?? (datePosted.length > 0 ? datePosted : null),
        modalities,
      };
    },
  };
}

async function fetchText(
  fetchImpl: typeof fetch,
  url: string,
  context?: ScrapeContext,
): Promise<string> {
  const timeout = AbortSignal.timeout(20_000);
  const signal =
    context?.signal === undefined ? timeout : AbortSignal.any([context.signal, timeout]);

  let response: Response;

  try {
    response = await fetchImpl(url, {
      signal,
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8',
      },
    });
  } catch {
    if (context?.signal?.aborted === true) {
      throw new PortalScrapeError('Búsqueda cancelada.');
    }

    throw new PortalScrapeError(
      'No pude conectarme con Computrabajo. Revisá tu conexión o probá más tarde.',
    );
  }

  if (!response.ok) {
    if (response.status === 403 || response.status === 429) {
      throw new PortalScrapeError(
        `Computrabajo bloqueó la consulta automática (HTTP ${response.status}). Probá más tarde o usá el link de búsqueda manual.`,
        { blocked: true },
      );
    }

    throw new PortalScrapeError(`Computrabajo respondió con error HTTP ${response.status}.`);
  }

  return response.text();
}

export function parseComputrabajoList(html: string): RawJobOffer[] {
  const offers: RawJobOffer[] = [];
  const articles = html.match(/<article\b[\s\S]*?<\/article>/gi) ?? [];

  for (const article of articles) {
    const hrefMatch = article.match(/href="(\/ofertas-de-trabajo\/oferta-de-trabajo-[^"#?]+)/i);
    const titleMatch = article.match(/<h2[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);

    if (hrefMatch?.[1] === undefined || titleMatch?.[1] === undefined) {
      continue;
    }

    const title = collapseWhitespace(stripHtml(titleMatch[1]));
    const url = `${BASE_URL}${hrefMatch[1]}`;
    const idMatch = article.match(/data-id=['"]([^'"]+)['"]/i);
    const companyMatch =
      article.match(/<a[^>]*offer-grid-article-company-url[^>]*>([\s\S]*?)<\/a>/i) ??
      article.match(/<a[^>]*href="[^"]*\/empresas\/ofertas-de-trabajo[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    const locationMatch = article.match(/<span class="mr10">([\s\S]*?)<\/span>/i);
    const modalityMatch = article.match(/<div class="fs13 mt15">([\s\S]*?)<\/div>/i);
    const postedMatch = article.match(/<p class="fs13 fc_aux mt15">([\s\S]*?)<\/p>/i);
    const location = collapseWhitespace(stripHtml(locationMatch?.[1] ?? ''));
    const modalityText = collapseWhitespace(stripHtml(modalityMatch?.[1] ?? ''));

    offers.push({
      source: 'computrabajo',
      sourceId: idMatch?.[1] ?? null,
      url,
      title,
      company: collapseWhitespace(stripHtml(companyMatch?.[1] ?? '')),
      location,
      modalities: detectModalities(`${title}\n${location}\n${modalityText}`),
      description: '',
      postedText: collapseWhitespace(stripHtml(postedMatch?.[1] ?? '')) || null,
    });
  }

  return offers;
}

function parseComputrabajoDescription(html: string): string {
  const match = html.match(
    /<h2[^>]*>\s*Descripci[oó]n de la oferta\s*<\/h2>([\s\S]*?)(?:<h2\b|<section\b|<aside\b|<footer\b)/i,
  );

  return match?.[1] === undefined ? '' : stripHtml(match[1]);
}

function collectModalities(values: WorkModality[]): WorkModality[] {
  return [...new Set(values)];
}
