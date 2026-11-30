const BASE_KEY = 'cvtool_api_base';
const TOKEN_KEY = 'cvtool_pair_token';

/**
 * Puerto por defecto del servidor local. La persona lo puede cambiar desde la
 * pantalla de conexión si arrancó cv-tool con `CVTOOL_PORT`.
 */
export const DEFAULT_REMOTE_BASE = 'http://127.0.0.1:3000';

const envBaseRaw: unknown = import.meta.env.VITE_API_BASE;
const envBase = typeof envBaseRaw === 'string' ? normalizeBase(envBaseRaw) : '';

export function normalizeBase(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Modo privado o almacenamiento lleno: la conexión dura esta sesión.
  }
}

function removeStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nada que limpiar.
  }
}

function isLoopbackPage(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  const host = window.location.hostname;
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

/**
 * URL del backend local.
 *
 * - La app servida por cv-tool (loopback) usa el mismo origen: `''`.
 * - Un frontend desplegado (Vercel/Netlify) apunta al cv-tool de la persona.
 * - Un valor guardado en `localStorage` manda sobre todo lo anterior.
 */
export function resolveApiBase(): string {
  const stored = readStorage(BASE_KEY);

  if (stored !== null) {
    return normalizeBase(stored);
  }

  if (!isLoopbackPage()) {
    return envBase.length > 0 ? envBase : DEFAULT_REMOTE_BASE;
  }

  return '';
}

export const API_BASE = resolveApiBase();

/** true cuando la interfaz corre en un origen distinto al backend local. */
export const IS_REMOTE = API_BASE.length > 0;

export function getPairToken(): string | null {
  const token = readStorage(TOKEN_KEY);
  return token === null || token.length === 0 ? null : token;
}

export function setPairToken(token: string): void {
  writeStorage(TOKEN_KEY, token);
}

export function clearPairToken(): void {
  removeStorage(TOKEN_KEY);
}

export function hasStoredBase(): boolean {
  return readStorage(BASE_KEY) !== null;
}

export function setApiBase(base: string): void {
  const clean = normalizeBase(base);

  if (clean.length === 0) {
    removeStorage(BASE_KEY);
    return;
  }

  writeStorage(BASE_KEY, clean);
}

/** Servidor que conviene mostrar en el formulario de conexión. */
export function suggestedBase(): string {
  const stored = readStorage(BASE_KEY);
  if (stored !== null && stored.length > 0) {
    return normalizeBase(stored);
  }

  return envBase.length > 0 ? envBase : DEFAULT_REMOTE_BASE;
}

export function resetConnection(): void {
  removeStorage(BASE_KEY);
  removeStorage(TOKEN_KEY);
}
