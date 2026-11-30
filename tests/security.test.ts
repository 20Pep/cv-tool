import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AppContext, buildApp } from '../src/server/app.js';
import { loadConfig, loadPairToken, parseAllowedOrigins } from '../src/server/config.js';
import { PACKAGE_ROOT } from '../src/server/paths.js';

const migrationsDir = path.join(PACKAGE_ROOT, 'migrations');
const host = '127.0.0.1:3000';
const devOrigin = 'http://127.0.0.1:5173';
const publicOrigin = 'https://cv-tool.example';
const pairToken = 'pair-token-de-prueba-con-32-caracteres';

let context: AppContext;
let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'cvtool-security-'));
  const config = loadConfig({
    isDev: true,
    port: 3000,
    vitePort: 5173,
    dataDir,
    dbPath: path.join(dataDir, 'cv.sqlite'),
    migrationsDir,
    webDistDir: path.join(dataDir, 'web'),
    sessionToken: 'session-test',
    launchToken: 'launch-test',
    allowedOrigins: [publicOrigin],
    pairToken,
  });

  context = await buildApp(config);
});

afterEach(async () => {
  await context.close();
  await rm(dataDir, { recursive: true, force: true });
});

describe('seguridad local', () => {
  it('rechaza /api sin cookie de sesión', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host },
    });

    expect(response.statusCode).toBe(401);
  });

  it('rechaza un Host ajeno', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host: 'evil.example' },
    });

    expect(response.statusCode).toBe(403);
  });

  it('rechaza un Origin ajeno', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host, origin: 'http://evil.example' },
    });

    expect(response.statusCode).toBe(403);
  });

  it('canjea el token de lanzamiento por una cookie y permite /api', async () => {
    const exchange = await context.app.inject({
      method: 'GET',
      url: '/?t=launch-test',
      headers: { host },
    });

    expect(exchange.statusCode).toBe(302);
    expect(exchange.headers.location).toBe('http://127.0.0.1:5173/');

    const setCookie = exchange.headers['set-cookie'];
    const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;

    expect(cookieHeader).toBeDefined();
    expect(cookieHeader).toContain('cvtool_session=session-test');
    expect(cookieHeader).toContain('HttpOnly');

    const cookie = cookieHeader?.split(';')[0] ?? '';
    const health = await context.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host, cookie, origin: devOrigin },
    });

    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({
      status: 'ok',
      database: 'ok',
    });
    expect(health.json()).toHaveProperty('version');
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('no permite reutilizar el token de lanzamiento', async () => {
    await context.app.inject({
      method: 'GET',
      url: '/?t=launch-test',
      headers: { host },
    });

    const reuse = await context.app.inject({
      method: 'GET',
      url: '/?t=launch-test',
      headers: { host },
    });

    expect(reuse.statusCode).toBe(401);
  });

  it('rechaza un token de lanzamiento inválido', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/?t=otro-token',
      headers: { host },
    });

    expect(response.statusCode).toBe(401);
    expect(response.body).toContain('No se pudo abrir la sesión');
  });
});

describe('frontend público', () => {
  it('responde el preflight del origen permitido con headers CORS y de red privada', async () => {
    const response = await context.app.inject({
      method: 'OPTIONS',
      url: '/api/health',
      headers: {
        host,
        origin: publicOrigin,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization,content-type',
        'access-control-request-private-network': 'true',
        'sec-fetch-site': 'cross-site',
      },
    });

    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe(publicOrigin);
    expect(response.headers['access-control-allow-methods']).toContain('POST');
    expect(response.headers['access-control-allow-headers']).toContain('authorization');
    expect(response.headers['access-control-allow-private-network']).toBe('true');
    expect(response.headers.vary).toBe('Origin');
  });

  it('rechaza el preflight de un origen no permitido', async () => {
    const response = await context.app.inject({
      method: 'OPTIONS',
      url: '/api/health',
      headers: {
        host,
        origin: 'https://malicioso.example',
        'access-control-request-method': 'GET',
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('acepta el bearer token desde el origen permitido', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: {
        host,
        origin: publicOrigin,
        authorization: `Bearer ${pairToken}`,
        'sec-fetch-site': 'cross-site',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe(publicOrigin);
    expect(response.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(response.json()).toMatchObject({ status: 'ok' });
  });

  it('rechaza un bearer token inválido', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: {
        host,
        origin: publicOrigin,
        authorization: 'Bearer token-equivocado',
      },
    });

    expect(response.statusCode).toBe(401);
  });

  it('no deja usar el bearer desde un origen desconocido', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: {
        host,
        origin: 'https://malicioso.example',
        authorization: `Bearer ${pairToken}`,
      },
    });

    expect(response.statusCode).toBe(403);
  });

  it('sirve el token de vinculación solo autenticado', async () => {
    const anonimo = await context.app.inject({
      method: 'GET',
      url: '/api/pairing',
      headers: { host },
    });
    const autenticado = await context.app.inject({
      method: 'GET',
      url: '/api/pairing',
      headers: { host, origin: publicOrigin, authorization: `Bearer ${pairToken}` },
    });

    expect(anonimo.statusCode).toBe(401);
    expect(autenticado.statusCode).toBe(200);
    expect(autenticado.json()).toEqual({
      token: pairToken,
      port: 3000,
      allowedOrigins: [publicOrigin],
    });
  });
});

describe('configuración de orígenes', () => {
  it('normaliza y deduplica orígenes', () => {
    expect(
      parseAllowedOrigins(
        ' https://app.vercel.app/ , https://app.vercel.app,http://localhost:5173 ',
        'CVTOOL_ALLOWED_ORIGINS',
      ),
    ).toEqual(['https://app.vercel.app', 'http://localhost:5173']);
  });

  it('rechaza orígenes con ruta o esquema inválido', () => {
    expect(() =>
      parseAllowedOrigins('https://app.vercel.app/app', 'CVTOOL_ALLOWED_ORIGINS'),
    ).toThrow(/solo el origen/);
    expect(() => parseAllowedOrigins('file:///tmp/app', 'CVTOOL_ALLOWED_ORIGINS')).toThrow(
      /http\(s\)/,
    );
    expect(() => parseAllowedOrigins('no-es-una-url', 'CVTOOL_ALLOWED_ORIGINS')).toThrow(
      /inválido/,
    );
  });

  it('mantiene el token de vinculación entre reinicios', () => {
    const first = loadPairToken(dataDir, undefined);
    const second = loadPairToken(dataDir, undefined);

    expect(first).toBe(second);
    expect(first).toHaveLength(43);
  });
});
