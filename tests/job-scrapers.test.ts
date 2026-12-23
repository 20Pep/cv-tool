import { describe, expect, it, vi } from 'vitest';
import { createComputrabajoScraper } from '../src/server/jobs/scrapers/computrabajo.js';
import { normalizeIndeedCard } from '../src/server/jobs/scrapers/indeed.js';
import { normalizeLinkedinCard } from '../src/server/jobs/scrapers/linkedin.js';
import {
  findJobPostingJsonLd,
  jsonLdOrganizationName,
  jsonLdString,
  stripHtml,
} from '../src/server/jobs/scrapers/parseHtml.js';
import { PortalScrapeError } from '../src/server/jobs/scrapers/types.js';
import { DEFAULT_JOB_SEARCH_CRITERIA } from '../src/shared/schemas.js';

const CT_LIST_HTML = `
<html><body>
<article class="box_offer sel" data-id='AAA111'>
  <h2 class="fs18 fwB prB">
    <a class="js-o-link" href="/ofertas-de-trabajo/oferta-de-trabajo-de-desarrollador-php-ssr-en-san-miguel-AAA111#lc=ListOffers-0">
      Analista Desarrollador PHP SSR
    </a>
  </h2>
  <p class="dFlex vm_fx fs16 fc_base mt5">
    <a class="fc_base t_ellipsis" href="https://ar.computrabajo.com/empresas/x" offer-grid-article-company-url>
      Viasano Salud
    </a>
  </p>
  <p class="fs16 fc_base mt5"><span class="mr10">San Miguel, Buenos Aires-GBA</span></p>
  <div class="fs13 mt15">
    <span class="dIB mr10"><span class="icon i_home_office"></span> Presencial y remoto</span>
  </div>
  <p class="fs13 fc_aux mt15">Hace 8 horas</p>
</article>
<article class="box_offer" data-id='BBB222'>
  <h2 class="fs18 fwB prB">
    <a class="js-o-link" href="/ofertas-de-trabajo/oferta-de-trabajo-de-programador-java-BBB222">Programador Java</a>
  </h2>
  <p class="dFlex vm_fx fs16 fc_base mt5">
    <a href="https://ar.computrabajo.com/empresas/y" offer-grid-article-company-url>Acme &amp; Co</a>
  </p>
  <p class="fs16 fc_base mt5"><span class="mr10">Capital Federal</span></p>
  <div class="fs13 mt15"><span class="dIB mr10">Híbrido</span></div>
  <p class="fs13 fc_aux mt15">Hace 1 día</p>
</article>
</body></html>`;

const CT_DETAIL_HTML = `
<html><head>
<script type="application/ld+json">
{
  "@context": "https://schema.org/",
  "@graph": [
    {
      "@type": "JobPosting",
      "title": "Analista Desarrollador PHP SSR",
      "description": "<p>Buscamos un <b>Desarrollador PHP SSR</b> con experiencia.</p><ul><li>PHP</li><li>MySQL</li></ul>",
      "datePosted": "2026-12-21",
      "hiringOrganization": { "@type": "Organization", "name": "Viasano Salud" },
      "jobLocation": {
        "@type": "Place",
        "address": { "addressLocality": "Buenos Aires-GBA", "addressRegion": "San Miguel" }
      }
    }
  ]
}
</script>
</head><body><h2>Descripción de la oferta</h2><p>Fallback</p></body></html>`;

describe('scrapers: parsers y Computrabajo', () => {
  it('limpia HTML, entidades y extrae JSON-LD de JobPosting', () => {
    expect(stripHtml('<p>Hola&nbsp;<b>mundo</b> &#xED; &amp; más</p><script>x()</script>')).toBe(
      'Hola mundo í & más',
    );

    const posting = findJobPostingJsonLd(CT_DETAIL_HTML);

    expect(posting).not.toBeNull();
    expect(jsonLdString(posting?.title)).toBe('Analista Desarrollador PHP SSR');
    expect(jsonLdOrganizationName(posting?.hiringOrganization)).toBe('Viasano Salud');
    expect(stripHtml(jsonLdString(posting?.description))).toContain('Desarrollador PHP SSR');
  });

  it('busca en Computrabajo, deduplica entre ubicaciones y trae el detalle', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);

      if (url.includes('/ofertas-de-trabajo/oferta-de-trabajo-')) {
        return new Response(CT_DETAIL_HTML, { status: 200 });
      }

      return new Response(CT_LIST_HTML, { status: 200 });
    });
    const scraper = createComputrabajoScraper({ fetchImpl: fetchImpl as typeof fetch });
    const offers = await scraper.search(DEFAULT_JOB_SEARCH_CRITERIA);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(offers).toHaveLength(2);
    expect(offers[0]?.title).toBe('Analista Desarrollador PHP SSR');
    expect(offers[0]?.company).toBe('Viasano Salud');
    expect(offers[0]?.location).toBe('San Miguel, Buenos Aires-GBA');
    expect(offers[0]?.modalities).toEqual(['remote', 'onsite']);
    expect(offers[0]?.url).toBe(
      'https://ar.computrabajo.com/ofertas-de-trabajo/oferta-de-trabajo-de-desarrollador-php-ssr-en-san-miguel-AAA111',
    );
    expect(offers[1]?.company).toBe('Acme & Co');
    expect(offers[1]?.modalities).toEqual(['hybrid']);

    const firstOffer = offers[0];
    if (firstOffer === undefined) {
      throw new Error('No se esperaba una lista vacía.');
    }
    const detail = await scraper.details?.(firstOffer);

    expect(detail?.description).toContain('- PHP');
    expect(detail?.description).toContain('Desarrollador PHP SSR');
    expect(detail?.postedText).toBe('Hace 8 horas');
  });

  it('marca el bloqueo de Computrabajo como error recuperable', async () => {
    const fetchImpl = vi.fn(async () => new Response('Forbidden', { status: 403 }));
    const scraper = createComputrabajoScraper({ fetchImpl: fetchImpl as typeof fetch });

    await expect(scraper.search(DEFAULT_JOB_SEARCH_CRITERIA)).rejects.toMatchObject({
      name: 'PortalScrapeError',
      blocked: true,
    });
  });

  it('normaliza tarjetas de LinkedIn e Indeed', () => {
    const linkedin = normalizeLinkedinCard({
      id: '4415704308',
      href: 'https://ar.linkedin.com/jobs/view/net-developer-4415704308',
      title: 'NET Developer',
      company: 'Perform',
      location: 'Buenos Aires, Provincia de Buenos Aires, Argentina',
      posted: '2026-12-21',
      cardText:
        'NET Developer\nNET Developer\nPerform\nBuenos Aires, Provincia de Buenos Aires, Argentina\nHace 11 horas',
    });

    expect(linkedin?.sourceId).toBe('4415704308');
    expect(linkedin?.title).toBe('NET Developer');
    expect(linkedin?.company).toBe('Perform');
    expect(linkedin?.postedText).toBe('Hace 11 horas');
    expect(linkedin?.url).toBe('https://ar.linkedin.com/jobs/view/net-developer-4415704308');

    // Tarjeta del DOM con sesión iniciada (2026): el título limpio viene del
    // último span, la modalidad está entre paréntesis y la fecha puede venir
    // en inglés.
    const loggedIn = normalizeLinkedinCard({
      id: '4505190729',
      href: 'https://www.linkedin.com/jobs/view/4505190729/',
      title: 'Analista Desarrollador PHP SSR',
      company: 'ViaSano Salud',
      location: 'San Miguel (Hybrid)',
      posted: 'Posted 9 hours ago',
      cardText:
        'Analista Desarrollador PHP SSR\nAnalista Desarrollador PHP SSR\n\nViaSano Salud\n\nSan Miguel (Hybrid)\n\nPosted 9 hours ago\n9 hours ago',
    });

    expect(loggedIn?.url).toBe('https://www.linkedin.com/jobs/view/4505190729/');
    expect(loggedIn?.title).toBe('Analista Desarrollador PHP SSR');
    expect(loggedIn?.company).toBe('ViaSano Salud');
    expect(loggedIn?.location).toBe('San Miguel');
    expect(loggedIn?.modalities).toEqual(['hybrid']);
    expect(loggedIn?.postedText).toBe('Posted 9 hours ago');

    const indeed = normalizeIndeedCard({
      jk: '7441e442dc93489c',
      href: 'https://ar.indeed.com/rc/clk?jk=7441e442dc93489c',
      title: 'Programador de PLC',
      company: 'ConfiaRH',
      location: 'Moreno, Buenos Aires',
      cardText:
        'Programador de PLC\nConfiaRH\nMoreno, Buenos Aires\n$2.500.000 - $4.000.000 por mes\nHace 2 días',
    });

    expect(indeed?.url).toBe('https://ar.indeed.com/viewjob?jk=7441e442dc93489c');
    expect(indeed?.sourceId).toBe('7441e442dc93489c');
    expect(indeed?.modalities).toEqual([]);
    expect(indeed?.postedText).toBe('Hace 2 días');
  });

  it('expone PortalScrapeError con el flag blocked', () => {
    const error = new PortalScrapeError('bloqueado', { blocked: true });
    expect(error.blocked).toBe(true);
    expect(error.message).toBe('bloqueado');
  });
});
