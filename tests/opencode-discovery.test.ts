import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverOpenCodeConfig } from '../src/server/providers/opencode.js';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'cvtool-opencode-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function writeServiceFile(relativePath: string, data: unknown): Promise<void> {
  const file = path.join(home, relativePath);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(data), 'utf8');
}

describe('descubrimiento de OpenCode', () => {
  it('lee el service.json de estado de OpenCode 2.6 con url y password', async () => {
    await writeServiceFile('.local/state/opencode/service.json', {
      id: 'servicio',
      version: '2.6.4',
      url: 'http://127.0.0.1:49374',
      pid: 123,
      password: 'pass-estado',
    });

    const config = await discoverOpenCodeConfig({ home, env: {} });

    expect(config).toEqual({
      url: 'http://127.0.0.1:49374',
      username: 'opencode',
      password: 'pass-estado',
    });
  });

  it('mantiene compatibilidad con el service.json anterior con port', async () => {
    await writeServiceFile('.config/opencode/service.json', {
      port: 4096,
      password: 'pass-legado',
    });

    const config = await discoverOpenCodeConfig({ home, env: {} });

    expect(config).toEqual({
      url: 'http://127.0.0.1:4096',
      username: 'opencode',
      password: 'pass-legado',
    });
  });

  it('prefiere el service.json de estado sobre el anterior si existen los dos', async () => {
    await writeServiceFile('.local/state/opencode/service.json', {
      url: 'http://127.0.0.1:49374',
      password: 'pass-nuevo',
    });
    await writeServiceFile('.config/opencode/service.json', {
      port: 4096,
      password: 'pass-viejo',
    });

    const config = await discoverOpenCodeConfig({ home, env: {} });

    expect(config.url).toBe('http://127.0.0.1:49374');
    expect(config.password).toBe('pass-nuevo');
  });

  it('ignora un service.json inválido y sigue con el siguiente candidato', async () => {
    await writeServiceFile('.local/state/opencode/service.json', {
      password: 'sin-url-ni-port',
    });
    await writeServiceFile('.config/opencode/service.json', {
      port: 4097,
      password: 'pass-legado',
    });

    const config = await discoverOpenCodeConfig({ home, env: {} });

    expect(config.url).toBe('http://127.0.0.1:4097');
    expect(config.password).toBe('pass-legado');
  });

  it('cae al puerto clásico si no hay service.json', async () => {
    const config = await discoverOpenCodeConfig({ home, env: {} });

    expect(config).toEqual({
      url: 'http://127.0.0.1:4096',
      username: 'opencode',
      password: '',
    });
  });

  it('respeta XDG_STATE_HOME y XDG_CONFIG_HOME', async () => {
    const customState = path.join(home, 'estado-custom');
    const serviceFile = path.join(customState, 'opencode', 'service.json');
    await mkdir(path.dirname(serviceFile), { recursive: true });
    await writeFile(
      serviceFile,
      JSON.stringify({ url: 'http://127.0.0.1:50000', password: 'pass-xdg' }),
      'utf8',
    );

    const config = await discoverOpenCodeConfig({
      home,
      env: { XDG_STATE_HOME: customState, XDG_CONFIG_HOME: path.join(home, 'config-custom') },
    });

    expect(config.url).toBe('http://127.0.0.1:50000');
    expect(config.password).toBe('pass-xdg');
  });

  it('prioriza CVTOOL_OPENCODE_URL y OPENCODE_SERVER_PASSWORD', async () => {
    await writeServiceFile('.local/state/opencode/service.json', {
      url: 'http://127.0.0.1:49374',
      password: 'pass-estado',
    });

    const config = await discoverOpenCodeConfig({
      home,
      env: {
        CVTOOL_OPENCODE_URL: 'http://127.0.0.1:4100/',
        OPENCODE_SERVER_PASSWORD: 'pass-env',
      },
    });

    expect(config).toEqual({
      url: 'http://127.0.0.1:4100',
      username: 'opencode',
      password: 'pass-env',
    });
  });
});
