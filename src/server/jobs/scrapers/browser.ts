import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { Browser, BrowserContext } from 'playwright-core';
import { chromium } from 'playwright-core';
import { abortIfNeeded, PortalScrapeError } from './types.js';

export interface WithBrowserOptions {
  headless: boolean;
  portalLabel: string;
  signal?: AbortSignal;
  /** Si no hay entorno gráfico, reintenta en headless antes de fallar. */
  fallbackHeadless?: boolean;
  /**
   * Perfil de Chrome persistente y dedicado (por ejemplo para usar una sesión
   * iniciada manualmente). Si falta, se usa un contexto limpio sin sesión.
   */
  profileDir?: string;
}

export type LoginPortal = 'linkedin' | 'indeed';

export interface LoginWindow {
  waitForClose(): Promise<void>;
  close(): Promise<void>;
}

export interface LoginWindowOptions {
  /** Para tests: no abre un Chrome real. */
  opener?: (portal: LoginPortal, profileDir: string) => Promise<LoginWindow>;
}

const COMMON_ARGS = ['--no-first-run', '--no-default-browser-check'];
const HEADED_ARGS = [...COMMON_ARGS, '--window-position=-2400,-2400', '--start-minimized'];
const LOGIN_ARGS = [...COMMON_ARGS, '--window-size=1200,850'];

const LINUX_CHROME_PATHS = [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
];

const CONTEXT_OPTIONS = {
  locale: 'es-AR',
  timezoneId: 'America/Argentina/Buenos_Aires',
  viewport: { width: 1366, height: 900 },
  extraHTTPHeaders: {
    'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8',
  },
};

const INIT_SCRIPT = {
  content: 'globalThis.__name = globalThis.__name || ((fn) => fn);',
};

const LOGIN_URLS: Record<LoginPortal, string> = {
  linkedin: 'https://www.linkedin.com/login',
  indeed: 'https://ar.indeed.com/',
};

function launchCandidates(): Array<{ channel?: string; executablePath?: string }> {
  const envChannel = process.env.CVTOOL_BROWSER_CHANNEL?.trim();
  const envPath = process.env.CVTOOL_BROWSER_PATH?.trim();

  if (envPath !== undefined && envPath.length > 0) {
    return [{ executablePath: envPath }];
  }

  if (envChannel !== undefined && envChannel.length > 0) {
    return [{ channel: envChannel }];
  }

  const candidates: Array<{ channel?: string; executablePath?: string }> = [
    { channel: 'chrome' },
    { channel: 'msedge' },
  ];

  for (const executablePath of LINUX_CHROME_PATHS) {
    if (existsSync(executablePath)) {
      candidates.push({ executablePath });
    }
  }

  candidates.push({});
  return candidates;
}

export function personalChromeProfileDir(): string | undefined {
  const override = process.env.CVTOOL_CHROME_PROFILE_DIR?.trim();

  if (override !== undefined && override.length > 0) {
    return existsSync(override) ? override : undefined;
  }

  const home = homedir();
  const candidates =
    process.platform === 'darwin'
      ? [path.join(home, 'Library', 'Application Support', 'Google', 'Chrome')]
      : process.platform === 'win32'
        ? [
            path.join(
              process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'),
              'Google',
              'Chrome',
              'User Data',
            ),
          ]
        : [
            path.join(process.env.XDG_CONFIG_HOME ?? path.join(home, '.config'), 'google-chrome'),
            path.join(process.env.XDG_CONFIG_HOME ?? path.join(home, '.config'), 'chromium'),
          ];

  return candidates.find((candidate) => existsSync(candidate));
}

/**
 * Crea el directorio del perfil dedicado con permisos privados. No se usa
 * para el perfil personal de Chrome (no hay que tocar sus permisos).
 */
export function ensurePrivateProfileDir(directory: string): void {
  mkdirSync(directory, { recursive: true, mode: 0o700 });

  try {
    chmodSync(directory, 0o700);
  } catch {
    // En Windows chmod no aplica de la misma forma; se mantiene el perfil local.
  }
}

function attachAbort(target: Browser | BrowserContext, signal?: AbortSignal): void {
  if (signal === undefined) {
    return;
  }

  const closeOnAbort = () => {
    void target.close().catch(() => undefined);
  };

  if (signal.aborted) {
    closeOnAbort();
    throw new PortalScrapeError('Búsqueda cancelada.');
  }

  signal.addEventListener('abort', closeOnAbort, { once: true });
  const remove = () => signal.removeEventListener('abort', closeOnAbort);
  if ('browserType' in target) {
    target.once('disconnected', remove);
  } else {
    target.once('close', remove);
  }
}

async function launchBrowser(headless: boolean, signal?: AbortSignal): Promise<Browser> {
  abortIfNeeded(signal);
  const args = headless ? COMMON_ARGS : HEADED_ARGS;
  let lastError: unknown;

  for (const candidate of launchCandidates()) {
    try {
      const browser = await chromium.launch({
        headless,
        args,
        ...(candidate.channel === undefined ? {} : { channel: candidate.channel }),
        ...(candidate.executablePath === undefined
          ? {}
          : { executablePath: candidate.executablePath }),
      });

      attachAbort(browser, signal);
      return browser;
    } catch (error) {
      lastError = error;
      if (error instanceof PortalScrapeError) {
        throw error;
      }
    }
  }

  throw browserLaunchError(lastError);
}

async function launchPersistentBrowser(
  profileDir: string,
  headless: boolean,
  signal?: AbortSignal,
  args: string[] = headless ? COMMON_ARGS : HEADED_ARGS,
): Promise<BrowserContext> {
  abortIfNeeded(signal);
  let lastError: unknown;

  for (const candidate of launchCandidates()) {
    try {
      const context = await chromium.launchPersistentContext(profileDir, {
        headless,
        args,
        ...CONTEXT_OPTIONS,
        ...(candidate.channel === undefined ? {} : { channel: candidate.channel }),
        ...(candidate.executablePath === undefined
          ? {}
          : { executablePath: candidate.executablePath }),
      });

      attachAbort(context, signal);
      return context;
    } catch (error) {
      lastError = error;
      if (error instanceof PortalScrapeError) {
        throw error;
      }
    }
  }

  throw browserLaunchError(lastError);
}

function browserLaunchError(error: unknown): PortalScrapeError {
  const detail = error instanceof Error ? error.message : '';
  const looksLikeDisplayError = /x server|display|wayland|headed browser|ozone/i.test(detail);
  const looksLikeProfileLock =
    /processsingleton|singletonlock|profile.*in use|user data directory is already in use/i.test(
      detail,
    );

  if (looksLikeProfileLock) {
    return new PortalScrapeError(
      'El perfil de Chrome ya está abierto en otra ventana. Si usás tu Chrome personal, cerralo por completo y volvé a intentar.',
    );
  }

  if (looksLikeDisplayError) {
    return new PortalScrapeError(
      'La búsqueda automática necesita una sesión gráfica para abrir Chrome. Probá desde el escritorio o usá el link de búsqueda manual.',
    );
  }

  return new PortalScrapeError(
    'No pude abrir Chrome/Chromium. Instalá Google Chrome o configurá CVTOOL_BROWSER_CHANNEL (por ejemplo "chrome" o "msedge").',
  );
}

async function configureContext(context: BrowserContext): Promise<void> {
  // tsx/esbuild agrega `__name(...)` al compilar funciones con nombre; al
  // serializarlas para page.evaluate ese helper no existe en la página.
  await context.addInitScript(INIT_SCRIPT);
  context.setDefaultTimeout(15_000);
  context.setDefaultNavigationTimeout(45_000);
}

export async function withBrowser<T>(
  options: WithBrowserOptions,
  run: (context: BrowserContext) => Promise<T>,
): Promise<T> {
  abortIfNeeded(options.signal);

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;

  const launch = async (headless: boolean): Promise<void> => {
    if (options.profileDir !== undefined) {
      context = await launchPersistentBrowser(
        options.profileDir,
        headless,
        options.signal,
        headless ? COMMON_ARGS : HEADED_ARGS,
      );
      return;
    }

    browser = await launchBrowser(headless, options.signal);
    context = await browser.newContext(CONTEXT_OPTIONS);
  };

  try {
    try {
      await launch(options.headless);
    } catch (error) {
      if (
        options.fallbackHeadless === true &&
        !options.headless &&
        error instanceof PortalScrapeError &&
        /sesión gráfica/.test(error.message)
      ) {
        await launch(true);
      } else {
        throw error;
      }
    }

    if (context === null) {
      throw new PortalScrapeError('No pude iniciar el navegador automático.');
    }

    await configureContext(context as BrowserContext);
    return await run(context as BrowserContext);
  } catch (error) {
    if (error instanceof PortalScrapeError) {
      throw error;
    }

    if (options.signal?.aborted === true) {
      throw new PortalScrapeError('Búsqueda cancelada.');
    }

    const message = error instanceof Error ? (error.message.split('\n')[0]?.trim() ?? '') : '';
    const detail = message.length > 0 && message.length <= 220 ? ` (${message})` : '';
    throw new PortalScrapeError(
      `No pude consultar ${options.portalLabel} con el navegador automático.${detail} Probá de nuevo o usá el link manual.`,
    );
  } finally {
    if (context !== null) {
      await (context as BrowserContext).close().catch(() => undefined);
    }

    if (browser !== null) {
      await (browser as Browser).close().catch(() => undefined);
    }
  }
}

export async function openPortalLoginWindow(
  portal: LoginPortal,
  profileDir: string,
  options: LoginWindowOptions = {},
): Promise<LoginWindow> {
  if (options.opener !== undefined) {
    return options.opener(portal, profileDir);
  }

  let context: BrowserContext;

  try {
    context = await launchPersistentBrowser(profileDir, false, undefined, LOGIN_ARGS);
  } catch (error) {
    throw error instanceof PortalScrapeError ? error : browserLaunchError(error);
  }

  try {
    await configureContext(context);
    const page = context.pages()[0] ?? (await context.newPage());
    // La ventana queda abierta para que la persona inicie sesión manualmente.
    // Si el portal tarda o bloquea la carga, igual puede navegar en la ventana.
    await page
      .goto(LOGIN_URLS[portal], { waitUntil: 'domcontentloaded', timeout: 45_000 })
      .catch(() => undefined);
    const closed = new Promise<void>((resolve) => {
      context.once('close', () => resolve());
    });

    return {
      waitForClose: () => closed,
      close: async () => {
        await context.close().catch(() => undefined);
      },
    };
  } catch (error) {
    await context.close().catch(() => undefined);
    throw error instanceof PortalScrapeError ? error : browserLaunchError(error);
  }
}
