import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { HealthResponse } from '../../shared/schemas';
import { ApiError, apiGet } from '../lib/api';
import {
  clearPairToken,
  getPairToken,
  IS_REMOTE,
  normalizeBase,
  setApiBase,
  setPairToken,
  suggestedBase,
} from '../lib/connection';

type Status = 'checking' | 'connected' | 'unauthorized' | 'offline';

class GateError extends Error {}

/**
 * Cuando la interfaz se sirve desde un origen público (Vercel, Netlify), el
 * backend sigue siendo el cv-tool local. Antes de mostrar la app verificamos
 * que responda y que el token de vinculación sea válido.
 */
export function ConnectionGate({ children }: { children: ReactNode }) {
  if (!IS_REMOTE) {
    return <>{children}</>;
  }

  return <RemoteGate>{children}</RemoteGate>;
}

function RemoteGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('checking');
  const [baseUrl, setBaseUrl] = useState(suggestedBase);
  const [token, setToken] = useState(() => getPairToken() ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ping = useCallback(async () => {
    if (getPairToken() === null) {
      setStatus('unauthorized');
      return;
    }

    setStatus('checking');

    try {
      await apiGet('/api/health', HealthResponse);
      setStatus('connected');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setStatus('unauthorized');
      } else {
        setStatus('offline');
      }
    }
  }, []);

  useEffect(() => {
    void ping();
  }, [ping]);

  if (status === 'connected') {
    return <>{children}</>;
  }

  const connect = async () => {
    const cleanBase = normalizeBase(baseUrl);
    const cleanToken = token.trim();
    setError(null);

    if (!/^https?:\/\/[^/]+$/i.test(cleanBase)) {
      setError('El servidor tiene que ser una URL como http://127.0.0.1:3000.');
      return;
    }

    if (cleanToken.length === 0) {
      setError('Pegá el token de conexión que muestra la terminal de cv-tool.');
      return;
    }

    setBusy(true);

    try {
      const response = await fetch(`${cleanBase}/api/health`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${cleanToken}` },
      });

      if (response.status === 401) {
        throw new GateError(
          'El token no es válido. Copiá de nuevo el token que muestra la terminal de cv-tool.',
        );
      }

      if (!response.ok) {
        throw new GateError(`cv-tool respondió con estado ${response.status}.`);
      }

      setApiBase(cleanBase);
      setPairToken(cleanToken);
      window.location.reload();
    } catch (caught) {
      if (caught instanceof GateError) {
        setError(caught.message);
      } else {
        setError(offlineHelp(cleanBase));
      }
    } finally {
      setBusy(false);
    }
  };

  const forget = () => {
    clearPairToken();
    setToken('');
    setStatus('unauthorized');
    setError(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 px-6 py-14 text-slate-900">
      <div className="mx-auto max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">cv-tool</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Conectar con tu cv-tool</h1>
        <p className="mt-3 text-base leading-7 text-slate-600">
          Esta web es solo la interfaz. Tus datos, tus PDFs y tu cuenta de IA siguen en tu
          computadora: la página se conecta con el cv-tool que corrés en local.
        </p>

        {status === 'checking' ? (
          <p className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
            Buscando el servidor local…
          </p>
        ) : null}

        {status === 'unauthorized' ? (
          <p className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            {getPairToken() === null
              ? 'Este navegador todavía no está vinculado con tu cv-tool local.'
              : 'El token guardado ya no sirve. Vinculá este navegador otra vez.'}
          </p>
        ) : null}

        {status === 'offline' ? (
          <div className="mt-8 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            <p className="font-medium">No pude conectar con el servidor local.</p>
            <p className="mt-1">{offlineHelp(baseUrl)}</p>
            <button
              type="button"
              onClick={() => void ping()}
              className="mt-3 rounded-lg bg-rose-700 px-3 py-2 text-xs font-medium text-white transition hover:bg-rose-800"
            >
              Volver a probar
            </button>
          </div>
        ) : null}

        {status !== 'checking' ? (
          <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold">Cómo vincular este navegador</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-slate-700">
              <li>
                Iniciá cv-tool en tu computadora permitiendo este sitio. En macOS o Linux:
                <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-100">
                  {`CVTOOL_ALLOWED_ORIGINS=${window.location.origin} npm start`}
                </pre>
                En Windows (PowerShell):
                <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-100">
                  {`$env:CVTOOL_ALLOWED_ORIGINS="${window.location.origin}"; npm start`}
                </pre>
              </li>
              <li>
                Copiá el <strong>token de conexión</strong> que imprime la terminal al iniciar.
              </li>
              <li>Pegalo acá abajo y probá la conexión.</li>
            </ol>

            <div className="mt-5 grid gap-4">
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Servidor local</span>
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                  className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
                />
                <span className="mt-1 block text-xs text-slate-500">
                  Si cambiaste <code className="font-mono">CVTOOL_PORT</code>, usá ese puerto.
                </span>
              </label>

              <label className="block">
                <span className="text-sm font-medium text-slate-700">Token de conexión</span>
                <input
                  type="password"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                  className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
                />
              </label>
            </div>

            {error === null ? null : (
              <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
                {error}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void connect()}
                disabled={busy}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {busy ? 'Conectando…' : 'Conectar'}
              </button>
              {getPairToken() === null ? null : (
                <button
                  type="button"
                  onClick={forget}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  Olvidar token
                </button>
              )}
            </div>
          </section>
        ) : null}

        <p className="mt-8 text-xs leading-5 text-slate-500">
          El servidor local escucha solo en <code className="font-mono">127.0.0.1</code>. Este sitio
          no recibe tus datos: solo le pide a tu cv-tool que los procese. Sin el token, nadie más
          puede usar tu instancia.
        </p>
      </div>
    </div>
  );
}

function offlineHelp(baseUrl: string): string {
  return `Verificá que cv-tool esté corriendo en ${normalizeBase(baseUrl) || 'localhost'} y que este sitio (${window.location.origin}) esté en CVTOOL_ALLOWED_ORIGINS.`;
}
