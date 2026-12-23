import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import envPaths from 'env-paths';
import { PACKAGE_ROOT, readPackageVersion } from './paths.js';

export interface AppConfig {
  host: '127.0.0.1';
  port: number;
  vitePort: number;
  isDev: boolean;
  dataDir: string;
  dbPath: string;
  uploadsDir: string;
  outputsDir: string;
  /** Perfiles de Chrome dedicados por portal (sesión opcional iniciada a mano). */
  browserProfilesDir: string;
  migrationsDir: string;
  webDistDir: string;
  webUrl: string;
  version: string;
  sessionToken: string;
  launchToken: string;
  /**
   * Orígenes del frontend público (por ejemplo `https://cv-tool.vercel.app`)
   * que pueden llamar a esta instancia local. Se configura con
   * `CVTOOL_ALLOWED_ORIGINS`, separados por coma. Vacío = solo local.
   */
  allowedOrigins: string[];
  /**
   * Token de vinculación para el frontend público. Se acepta como
   * `Authorization: Bearer ...` y sobrevive a los reinicios: se guarda en
   * `data/pair-token`. Nunca viaja al frontend salvo que la persona lo pida.
   */
  pairToken: string;
  /** Ejecuta la búsqueda de ofertas al iniciar si pasaron más de 24 h. */
  autoSearch: boolean;
}

export type ConfigOverrides = Partial<AppConfig>;

export function loadConfig(overrides: ConfigOverrides = {}): AppConfig {
  const isDev = overrides.isDev ?? process.env.NODE_ENV === 'development';
  const port = overrides.port ?? parsePort(process.env.CVTOOL_PORT, 3000, 'CVTOOL_PORT');
  const vitePort =
    overrides.vitePort ?? parsePort(process.env.CVTOOL_VITE_PORT, 5173, 'CVTOOL_VITE_PORT');

  const defaultDataDir = isDev
    ? path.join(PACKAGE_ROOT, 'data')
    : envPaths('cv-tool', { suffix: '' }).data;
  const dataDir = path.resolve(overrides.dataDir ?? process.env.CVTOOL_DATA_DIR ?? defaultDataDir);
  const allowedOrigins =
    overrides.allowedOrigins ??
    parseAllowedOrigins(process.env.CVTOOL_ALLOWED_ORIGINS, 'CVTOOL_ALLOWED_ORIGINS');

  return {
    host: '127.0.0.1',
    port,
    vitePort,
    isDev,
    dataDir,
    dbPath: overrides.dbPath ?? path.join(dataDir, 'cv.sqlite'),
    uploadsDir: overrides.uploadsDir ?? path.join(dataDir, 'uploads'),
    outputsDir: overrides.outputsDir ?? path.join(dataDir, 'outputs'),
    browserProfilesDir: overrides.browserProfilesDir ?? path.join(dataDir, 'browser-profiles'),
    migrationsDir: overrides.migrationsDir ?? path.join(PACKAGE_ROOT, 'migrations'),
    webDistDir: overrides.webDistDir ?? path.join(PACKAGE_ROOT, 'dist', 'web'),
    webUrl: overrides.webUrl ?? (isDev ? `http://127.0.0.1:${vitePort}/` : '/'),
    version: overrides.version ?? readPackageVersion(),
    sessionToken:
      overrides.sessionToken ??
      process.env.CVTOOL_SESSION_TOKEN ??
      randomBytes(32).toString('base64url'),
    launchToken:
      overrides.launchToken ??
      process.env.CVTOOL_LAUNCH_TOKEN ??
      randomBytes(32).toString('base64url'),
    allowedOrigins,
    pairToken: overrides.pairToken ?? loadPairToken(dataDir, process.env.CVTOOL_PAIR_TOKEN),
    autoSearch: overrides.autoSearch ?? process.env.CVTOOL_NO_AUTO_SEARCH !== '1',
  };
}

/**
 * Convierte `CVTOOL_ALLOWED_ORIGINS` en una lista de orígenes normalizados.
 * Solo se acepta el origen (esquema + host + puerto): nada de rutas, query ni
 * comodines. Un valor inválido corta el arranque en vez de habilitar de más.
 */
export function parseAllowedOrigins(raw: string | undefined, name: string): string[] {
  if (raw === undefined || raw.trim().length === 0) {
    return [];
  }

  const origins: string[] = [];

  for (const candidate of raw.split(',')) {
    const value = candidate.trim();
    if (value.length === 0) {
      continue;
    }

    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`${name} tiene un origen inválido: "${value}".`);
    }

    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error(`${name} solo acepta orígenes http(s): "${value}".`);
    }

    if (url.pathname !== '/' || url.search.length > 0 || url.hash.length > 0) {
      throw new Error(
        `${name} debe contener solo el origen, sin ruta ni query: "${value}". Usá "${url.origin}".`,
      );
    }

    if (!origins.includes(url.origin)) {
      origins.push(url.origin);
    }
  }

  return origins;
}

const PAIR_TOKEN_FILE = 'pair-token';

/**
 * Token estable entre reinicios para que la persona vincule el frontend
 * público una sola vez. Si no se puede escribir en disco se usa uno efímero:
 * la conexión sigue funcionando hasta cerrar la app.
 */
export function loadPairToken(dataDir: string, override: string | undefined): string {
  if (override !== undefined && override.length > 0) {
    if (override.length < 32) {
      throw new Error('CVTOOL_PAIR_TOKEN debe tener al menos 32 caracteres.');
    }

    return override;
  }

  const file = path.join(dataDir, PAIR_TOKEN_FILE);

  try {
    const existing = readFileSync(file, 'utf8').trim();
    if (existing.length >= 32) {
      return existing;
    }
  } catch {
    // Todavía no existe: se genera abajo.
  }

  const token = randomBytes(32).toString('base64url');

  try {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    writeFileSync(file, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Sin permiso de escritura: token efímero, la persona vuelve a vincular.
  }

  return token;
}

function parsePort(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.length === 0) {
    return fallback;
  }

  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`${name} debe ser un puerto entre 1 y 65535.`);
  }

  return value;
}
