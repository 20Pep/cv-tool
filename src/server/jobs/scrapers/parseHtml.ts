const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  uuml: 'ü',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  Ntilde: 'Ñ',
  ordf: 'ª',
  ordm: 'º',
  laquo: '«',
  raquo: '»',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const isHex = entity[1] === 'x' || entity[1] === 'X';
      const code = Number.parseInt(isHex ? entity.slice(2) : entity.slice(1), isHex ? 16 : 10);

      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }

      return match;
    }

    return ENTITY_MAP[entity] ?? ENTITY_MAP[entity.toLowerCase()] ?? match;
  });
}

export function stripHtml(html: string): string {
  const withoutScripts = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ');
  const withBreaks = withoutScripts
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|li|h[1-6]|section|article|tr|ul|ol)>/gi, '\n');
  const text = decodeHtmlEntities(withBreaks.replace(/<[^>]+>/g, ' '));

  return text
    .replace(/\r/g, '')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

export interface JobPostingJsonLd {
  title?: unknown;
  description?: unknown;
  datePosted?: unknown;
  hiringOrganization?: unknown;
  jobLocation?: unknown;
  url?: unknown;
  identifier?: unknown;
}

export function findJobPostingJsonLd(html: string): JobPostingJsonLd | null {
  const scriptPattern =
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null = scriptPattern.exec(html);

  while (match !== null) {
    const raw = match[1];

    if (raw !== undefined) {
      try {
        const parsed: unknown = JSON.parse(raw);
        const posting = searchJobPosting(parsed, 0);
        if (posting !== null) {
          return posting;
        }
      } catch {
        // JSON-LD roto: se ignora y se sigue con el resto de la página.
      }
    }

    match = scriptPattern.exec(html);
  }

  return null;
}

function searchJobPosting(value: unknown, depth: number): JobPostingJsonLd | null {
  if (depth > 5 || value === null || typeof value !== 'object') {
    return null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = searchJobPosting(item, depth + 1);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }

  const record = value as Record<string, unknown>;
  const type = record['@type'];
  const types = Array.isArray(type) ? type : [type];

  if (types.some((item) => item === 'JobPosting')) {
    return record as JobPostingJsonLd;
  }

  for (const key of ['@graph', 'itemListElement', 'mainEntity']) {
    if (key in record) {
      const found = searchJobPosting(record[key], depth + 1);
      if (found !== null) {
        return found;
      }
    }
  }

  return null;
}

export function jsonLdString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function jsonLdOrganizationName(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return '';
  }

  const record = value as Record<string, unknown>;
  return jsonLdString(record.name);
}

export function jsonLdLocationText(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return '';
  }

  const locations = Array.isArray(value) ? value : [value];

  for (const location of locations) {
    if (location === null || typeof location !== 'object') {
      continue;
    }

    const address = (location as Record<string, unknown>).address;

    if (address !== null && typeof address === 'object') {
      const record = address as Record<string, unknown>;
      const locality = jsonLdString(record.addressLocality);
      const region = jsonLdString(record.addressRegion);

      if (locality.length > 0 && region.length > 0 && locality !== region) {
        return `${region}, ${locality}`;
      }

      if (locality.length > 0) {
        return locality;
      }

      if (region.length > 0) {
        return region;
      }
    }

    const name = jsonLdString((location as Record<string, unknown>).name);
    if (name.length > 0) {
      return name;
    }
  }

  return '';
}

export function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
