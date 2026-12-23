import { analyzeOffer, normalizeForMatch } from './keywords.js';
import type { JobPortal, JobSearchCriteria, WorkModality } from './schemas.js';

export const JOB_PORTAL_LABELS: Record<JobPortal, string> = {
  computrabajo: 'Computrabajo',
  linkedin: 'LinkedIn',
  indeed: 'Indeed',
};

export const WORK_MODALITY_LABELS: Record<WorkModality, string> = {
  remote: 'Remoto',
  hybrid: 'Híbrido',
  onsite: 'Presencial',
};

/**
 * Grupos de equivalencias para las palabras clave configuradas. Se comparan
 * contra el texto normalizado (sin acentos, minúsculas, espacios simples).
 */
const KEYWORD_ALIAS_GROUPS: string[][] = [
  ['jr', 'junior'],
  ['ssr', 'semi senior', 'semisenior'],
  ['sr', 'senior'],
  ['programador', 'programadora', 'programadores', 'programadoras', 'programmer', 'programmers'],
  [
    'desarrollador',
    'desarrolladora',
    'desarrolladores',
    'desarrolladoras',
    'developer',
    'developers',
    'dev',
  ],
  ['analista', 'analistas'],
  ['full stack', 'fullstack'],
];

const KEYWORD_ALIASES = new Map<string, string[]>();

for (const group of KEYWORD_ALIAS_GROUPS) {
  const normalized = group.map((value) => normalizeForMatch(value));
  for (const value of normalized) {
    const current = KEYWORD_ALIASES.get(value) ?? [];
    KEYWORD_ALIASES.set(value, [...new Set([...current, ...normalized])]);
  }
}

/** Convierte el texto libre de la UI ("Programador, JR, Semi senior") en lista. */
export function parseKeywordsInput(input: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const piece of input.split(/[,;\n]+/)) {
    const value = piece.trim().replace(/\s+/g, ' ');
    if (value.length === 0) {
      continue;
    }

    const key = normalizeForMatch(value);
    if (key.length === 0 || seen.has(key)) {
      continue;
    }

    seen.add(key);
    result.push(value);

    if (result.length >= 30) {
      break;
    }
  }

  return result;
}

export function keywordsToInput(keywords: readonly string[]): string {
  return keywords.join(', ');
}

export function keywordVariants(keyword: string): string[] {
  const normalized = normalizeForMatch(keyword);
  if (normalized.length === 0) {
    return [];
  }

  return KEYWORD_ALIASES.get(normalized) ?? [normalized];
}

/** Coincidencia por token/frase completa, con alias para seniority y roles. */
export function matchesKeyword(text: string, keyword: string): boolean {
  const variants = keywordVariants(keyword);
  if (variants.length === 0) {
    return false;
  }

  const padded = ` ${normalizeForMatch(text)} `;

  return variants.some((variant) => padded.includes(` ${variant} `));
}

export function findMatchedKeywords(text: string, keywords: readonly string[]): string[] {
  return keywords.filter((keyword) => matchesKeyword(text, keyword));
}

export function detectModalities(text: string): WorkModality[] {
  const normalized = ` ${normalizeForMatch(text)} `;
  const modalities: WorkModality[] = [];

  if (
    / (remoto|remota|remotos|remotas|remote|home office|homeoffice|teletrabajo|a distancia|work from home) /.test(
      normalized,
    )
  ) {
    modalities.push('remote');
  }

  if (/ (hibrido|hibrida|hibridos|hibridas|hybrid|mixto|mixta) /.test(normalized)) {
    modalities.push('hybrid');
  }

  if (/ (presencial|presenciales|onsite|on site|asistencial) /.test(normalized)) {
    modalities.push('onsite');
  }

  return modalities;
}

/**
 * Si la oferta no declara modalidad, solo se acepta cuando la persona dejó
 * marcadas las tres (no está filtrando por modalidad).
 */
export function modalityMatches(
  offerModalities: readonly WorkModality[],
  selected: readonly WorkModality[],
): boolean {
  if (selected.length === 0) {
    return true;
  }

  if (offerModalities.length === 0) {
    return selected.length === 3;
  }

  return offerModalities.some((modality) => selected.includes(modality));
}

/**
 * Localidades de CABA y del conurbano (GBA) que los portales suelen devolver
 * sin la provincia ("Pilar", "San Miguel"). Normalizadas sin acentos.
 */
const CABA_GBA_LOCALITIES = [
  'almirante brown',
  'avellaneda',
  'berazategui',
  'campana',
  'canuelas',
  'escobar',
  'esteban echeverria',
  'ezeiza',
  'florencio varela',
  'general rodriguez',
  'general san martin',
  'hurlingham',
  'ituzaingo',
  'jose c paz',
  'la matanza',
  'lanus',
  'lomas de zamora',
  'lujan',
  'malvinas argentinas',
  'marcos paz',
  'mercedes',
  'merlo',
  'moreno',
  'moron',
  'pilar',
  'presidente peron',
  'quilmes',
  'san fernando',
  'san isidro',
  'san miguel',
  'san vicente',
  'tigre',
  'tres de febrero',
  'vicente lopez',
  'zarate',
  // Barrios de CABA frecuentes como ubicación en tarjetas.
  'agronomia',
  'almagro',
  'balvanera',
  'barracas',
  'belgrano',
  'boedo',
  'caballito',
  'chacarita',
  'colegiales',
  'constitucion',
  'flores',
  'floresta',
  'liniers',
  'mataderos',
  'microcentro',
  'monte castro',
  'montserrat',
  'nueva pompeya',
  'nunez',
  'palermo',
  'parque chacabuco',
  'parque patricios',
  'paternal',
  'puerto madero',
  'recoleta',
  'retiro',
  'saavedra',
  'san telmo',
  'versalles',
  'villa crespo',
  'villa del parque',
  'villa devoto',
  'villa lugano',
  'villa pueyrredon',
  'villa soldati',
  'villa urquiza',
  'velez sarsfield',
];

function isCabaGbaLocation(normalizedLocation: string): boolean {
  if (/(capital federal|caba|buenos aires|gba|gran buenos aires|amba)/.test(normalizedLocation)) {
    return true;
  }

  const padded = ` ${normalizedLocation} `;
  return CABA_GBA_LOCALITIES.some((locality) => padded.includes(` ${locality} `));
}

export function locationMatches(
  offerLocation: string,
  offerModalities: readonly WorkModality[],
  criteriaLocation: string,
): boolean {
  if (offerModalities.includes('remote')) {
    return true;
  }

  const normalizedLocation = normalizeForMatch(offerLocation);
  const normalizedCriteria = normalizeForMatch(criteriaLocation);

  if (normalizedLocation.length === 0) {
    return true;
  }

  const criteriaCabaGba = /(caba|capital federal|gba|gran buenos aires|amba|buenos aires)/.test(
    normalizedCriteria,
  );

  if (criteriaCabaGba) {
    return isCabaGbaLocation(normalizedLocation);
  }

  const tokens = normalizedCriteria
    .split(' ')
    .filter((token) => token.length >= 3 && token !== 'gran' && token !== 'ciudad');

  return tokens.length === 0 || tokens.some((token) => normalizedLocation.includes(token));
}

export interface OfferFilterInput {
  title: string;
  description: string;
  location: string;
  modalities: readonly WorkModality[];
}

export function offerMatchesCriteria(
  offer: OfferFilterInput,
  criteria: Pick<JobSearchCriteria, 'keywords' | 'modalities' | 'location'>,
): { listed: boolean; matchedKeywords: string[]; modalities: WorkModality[] } {
  const text = `${offer.title}\n${offer.description}`;
  const matchedKeywords = findMatchedKeywords(text, criteria.keywords);
  const detected = detectModalities(`${offer.title}\n${offer.description}`);
  const modalities = [...new Set([...offer.modalities, ...detected])];
  const modalityOk = modalityMatches(modalities, criteria.modalities);
  const locationOk = locationMatches(offer.location, modalities, criteria.location);

  return {
    listed: matchedKeywords.length > 0 && modalityOk && locationOk,
    matchedKeywords,
    modalities,
  };
}

export interface OfferScore {
  matchPct: number;
  matched: string[];
  missing: string[];
}

/** Afinidad determinística: keywords de la oferta presentes en el perfil. */
export function scoreOfferAgainstProfile(offerText: string, profileText: string): OfferScore {
  const match = analyzeOffer(offerText, profileText, { limit: 25 });

  return {
    matchPct: match.matchPct,
    matched: match.matched,
    missing: match.missing,
  };
}

const PORTAL_HOST_SUFFIXES: Record<JobPortal, string[]> = {
  computrabajo: ['computrabajo.com'],
  linkedin: ['linkedin.com'],
  indeed: ['indeed.com'],
};

/** Acepta solo http(s) de los dominios de los tres portales conocidos. */
export function isAllowedOfferUrl(source: JobPortal, rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);

    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return false;
    }

    const host = url.hostname.toLowerCase();
    return PORTAL_HOST_SUFFIXES[source].some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    );
  } catch {
    return false;
  }
}

export type PortalSearchLinks = Record<JobPortal, string[]>;

function slugify(value: string): string {
  return normalizeForMatch(value)
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isCabaAndGba(location: string): boolean {
  const normalized = normalizeForMatch(location);
  const hasCaba = /(^| )caba( |$)|capital federal/.test(normalized);
  const hasGba = /(^| )(gba|amba)( |$)|gran buenos aires/.test(normalized);

  return hasCaba && hasGba;
}

function onlyCapitalFederal(location: string): boolean {
  const normalized = normalizeForMatch(location);
  return /(^| )caba( |$)|capital federal/.test(normalized);
}

function onlyBuenosAires(location: string): boolean {
  const normalized = normalizeForMatch(location);
  return normalized.includes('buenos aires') && !normalized.includes('caba');
}

function linkedinLocation(location: string): string {
  if (
    isCabaAndGba(location) ||
    onlyBuenosAires(location) ||
    normalizeForMatch(location).includes('buenos aires')
  ) {
    return 'Buenos Aires, Argentina';
  }

  return location;
}

function indeedLocation(location: string): string {
  if (
    isCabaAndGba(location) ||
    onlyBuenosAires(location) ||
    normalizeForMatch(location).includes('buenos aires')
  ) {
    return 'Buenos Aires';
  }

  return location;
}

/**
 * Links públicos de búsqueda por portal. Se usan tanto para consultar como
 * respaldo manual cuando un portal bloquea el navegador automático.
 */
export function buildPortalSearchUrls(criteria: JobSearchCriteria): PortalSearchLinks {
  const querySlug = slugify(criteria.query) || 'programador';
  const location = criteria.location.trim();
  const computeLinks: string[] = [];

  if (isCabaAndGba(location)) {
    computeLinks.push(
      `https://ar.computrabajo.com/trabajo-de-${querySlug}-en-capital-federal`,
      `https://ar.computrabajo.com/trabajo-de-${querySlug}-en-buenos-aires`,
    );
  } else if (onlyCapitalFederal(location)) {
    computeLinks.push(`https://ar.computrabajo.com/trabajo-de-${querySlug}-en-capital-federal`);
  } else if (onlyBuenosAires(location)) {
    computeLinks.push(`https://ar.computrabajo.com/trabajo-de-${querySlug}-en-buenos-aires`);
  } else {
    computeLinks.push(
      `https://ar.computrabajo.com/trabajo-de-${querySlug}-en-${slugify(location) || 'argentina'}`,
    );
  }

  const linkedinParams = new URLSearchParams({
    keywords: criteria.query,
    location: linkedinLocation(location),
    f_TPR: `r${criteria.maxAgeHours * 3600}`,
  });
  const linkedinModalityCodes = criteria.modalities.map((modality) =>
    modality === 'onsite' ? '1' : modality === 'remote' ? '2' : '3',
  );
  if (linkedinModalityCodes.length > 0 && linkedinModalityCodes.length < 3) {
    linkedinParams.set('f_WT', linkedinModalityCodes.join(','));
  }

  const indeedDays = Math.min(30, Math.max(1, Math.ceil(criteria.maxAgeHours / 24)));
  const indeedParams = new URLSearchParams({
    q: criteria.query,
    l: indeedLocation(location),
    fromage: String(indeedDays),
  });

  return {
    computrabajo: computeLinks,
    linkedin: [`https://www.linkedin.com/jobs/search?${linkedinParams.toString()}`],
    indeed: [`https://ar.indeed.com/jobs?${indeedParams.toString()}`],
  };
}
