import type { ZodType } from 'zod';
import { API_BASE, getPairToken, IS_REMOTE } from './connection';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** URL completa del backend local cuando la interfaz corre en otro origen. */
function requestUrl(path: string): string {
  return `${API_BASE}${path}`;
}

/** El backend local acepta cookie en mismo origen o bearer token entre orígenes. */
function authHeaders(): Record<string, string> {
  if (!IS_REMOTE) {
    return {};
  }

  const token = getPairToken();
  return token === null ? {} : { Authorization: `Bearer ${token}` };
}

export async function apiGet<T>(path: string, schema: ZodType<T>): Promise<T> {
  const response = await fetch(requestUrl(path), {
    headers: { Accept: 'application/json', ...authHeaders() },
    cache: 'no-store',
  });

  return parseResponse(response, schema);
}

export async function apiSend<T>(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body: unknown,
  schema: ZodType<T>,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(requestUrl(path), {
    method,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(body),
    ...(signal === undefined ? {} : { signal }),
  });

  return parseResponse(response, schema);
}

/** true cuando la request se cortó a propósito (botón Cancelar o desmontaje). */
export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

export async function apiUpload<T>(path: string, body: FormData, schema: ZodType<T>): Promise<T> {
  const response = await fetch(requestUrl(path), {
    method: 'POST',
    headers: authHeaders(),
    body,
  });

  return parseResponse(response, schema);
}

export async function apiDelete<T>(path: string, schema: ZodType<T>): Promise<T> {
  const response = await fetch(requestUrl(path), {
    method: 'DELETE',
    headers: { Accept: 'application/json', ...authHeaders() },
  });

  return parseResponse(response, schema);
}

/**
 * POST que devuelve un archivo para descargar. Lo usamos cuando el PDF se
 * genera al momento (sin guardar la postulación) y la descarga no puede ser
 * un simple link.
 */
export async function apiDownload(
  path: string,
  body: unknown,
  fallbackName: string,
  accept = 'application/pdf',
): Promise<string> {
  const response = await fetch(requestUrl(path), {
    method: 'POST',
    headers: {
      Accept: accept,
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(body),
  });

  if (response.status === 401) {
    throw new ApiError(sessionMessage(), 401);
  }

  if (!response.ok) {
    throw new ApiError(await readError(response), response.status);
  }

  return saveResponseFile(response, fallbackName);
}

/**
 * GET de un archivo con autenticación. En modo remoto un `<a href>` no lleva
 * el bearer token, así que la descarga se pide por fetch y se guarda como blob.
 */
export async function apiDownloadGet(path: string, fallbackName: string): Promise<string> {
  const response = await fetch(requestUrl(path), {
    headers: { Accept: '*/*', ...authHeaders() },
    cache: 'no-store',
  });

  if (response.status === 401) {
    throw new ApiError(sessionMessage(), 401);
  }

  if (!response.ok) {
    throw new ApiError(await readError(response), response.status);
  }

  return saveResponseFile(response, fallbackName);
}

async function saveResponseFile(response: Response, fallbackName: string): Promise<string> {
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);

  return filename;
}

async function parseResponse<T>(response: Response, schema: ZodType<T>): Promise<T> {
  if (response.status === 401) {
    throw new ApiError(sessionMessage(), 401);
  }

  if (!response.ok) {
    throw new ApiError(await readError(response), response.status);
  }

  const parsed = schema.safeParse(await response.json());

  if (!parsed.success) {
    throw new ApiError('El servidor devolvió una respuesta con un formato inesperado.', 500);
  }

  return parsed.data;
}

function sessionMessage(): string {
  return IS_REMOTE
    ? 'La conexión con cv-tool no es válida. Volvé a la pantalla de conexión y pegá el token otra vez.'
    : 'No hay una sesión válida. Volvé a ejecutar cv-tool y usá la URL que abre automáticamente.';
}

async function readError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();

    if (
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string'
    ) {
      return body.error;
    }
  } catch {
    // La respuesta de error no era JSON.
  }

  return `El servidor respondió con estado ${response.status}.`;
}
