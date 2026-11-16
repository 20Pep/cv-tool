import { normalizeText } from './text.js';

/**
 * Limpia un puesto detectado o generado: saca marcas de markdown, prefijos
 * ("Puesto:"), numeración de listas y puntuación final.
 */
export function cleanPosition(value: string): string {
  return value
    .replace(/\*\*/g, '')
    .replace(/\((?:ficticia|fictional)\)/gi, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
    .replace(/^\s*(?:puesto|cargo|position|role)\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s,;:.–—-]+$/g, '')
    .trim();
}

const GENERIC_START =
  /^(?:(?:un|una|el|la)\s+)?(?:persona|personas|candidat[oa]s?|postulante|colaborador(?:a)?|alguien|gente|busqueda|buscamos|se busca|postulacion)\b/;
const GENERIC_ENGLISH_START =
  /^(?:a\s+)?(?:person|people|candidate|applicant|someone)\b|^professional\b.*\bwith\b/;
const SENTENCE_LIKE =
  /^(?:you|we|they|he|she|i|it|vos|usted|nosotros|ellos|ellas|yo|el|ella)\b|\b(?:you are|we are|they are|i am|this is|that is|estamos buscando|se busca|sumate|unite)\b|\b(?:looking for|seeking|hiring|join our|join us)\b/;
const GENERIC_CONTENT =
  /\bcon\s+(?:conocimientos|experiencia)\b|\bwith\s+(?:knowledge|experience)\b/;
const SECTION_HEADER =
  /^(?:sobre nosotros|about us|requisitos|requirements|responsabilidades|responsibilities|beneficios|benefits|descripcion(?: del puesto)?|detalle(?:s)?(?: de la oferta| del puesto)?|job description|detalles|details|ubicacion|location|modalidad|acerca de|el puesto|the role)\b/;
const PLACEHOLDER = /^(?:puesto no indicado|empresa no indicada|n\/a|na|sin puesto|-+)$/;
const DANGLING_END = /(?:^|\s)(?:y|e|o|u|con|en|de|del|para|por|and|with|for|in|to|of)$/;

/**
 * true si el texto no sirve como puesto: es una frase genérica de una oferta
 * ("persona con conocimientos en…"), un título de sección o un placeholder.
 */
export function isGenericPosition(value: string): boolean {
  const normalized = normalizeText(cleanPosition(value));

  if (normalized.length < 3) {
    return true;
  }

  return (
    GENERIC_START.test(normalized) ||
    GENERIC_ENGLISH_START.test(normalized) ||
    SENTENCE_LIKE.test(normalized) ||
    GENERIC_CONTENT.test(normalized) ||
    SECTION_HEADER.test(normalized) ||
    PLACEHOLDER.test(normalized) ||
    DANGLING_END.test(normalized)
  );
}

export interface PositionSources {
  /** Puesto enviado explícitamente por la persona o el cliente. */
  explicit?: string;
  /** Titular del CV generado: lo que la persona ve en el documento. */
  headline?: string;
  /** Puesto detectado de la oferta por heurística. */
  suggested?: string;
}

/**
 * Elige el puesto en orden de confianza. Devuelve '' si ninguno sirve; el
 * llamador decide el texto de reemplazo para mostrar (nunca para el archivo).
 */
export function resolvePosition({ explicit, headline, suggested }: PositionSources): string {
  for (const value of [explicit, headline, suggested]) {
    const candidate = cleanPosition(value ?? '');

    if (candidate.length > 0 && !isGenericPosition(candidate)) {
      return candidate;
    }
  }

  return '';
}

export interface HeadlineSources {
  /** Titular exacto pedido por la persona. */
  requested?: string;
  /** Titular propuesto por la IA. */
  generated?: string;
  /** Puesto detectado de la oferta. */
  suggested?: string;
  /** Titular del perfil, último fallback. */
  profile?: string;
}

/**
 * Elige el titular del CV. El pedido explícito de la persona manda aunque sea
 * genérico; los demás candidatos se descartan si son frases de la oferta.
 */
export function resolveHeadline({
  requested,
  generated,
  suggested,
  profile,
}: HeadlineSources): string | undefined {
  const candidates = [requested, generated, suggested, profile].map((value) =>
    cleanPosition(value ?? ''),
  );

  return candidates.find(
    (candidate, index) => candidate.length > 0 && (index === 0 || !isGenericPosition(candidate)),
  );
}
