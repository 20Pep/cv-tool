import { type ChangeEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  buildPortalSearchUrls,
  JOB_PORTAL_LABELS,
  keywordsToInput,
  parseKeywordsInput,
  WORK_MODALITY_LABELS,
} from '../../shared/jobSearch';
import {
  ApplicationsResponse as ApplicationsResponseSchema,
  type BrowserProfileMode,
  DEFAULT_JOB_SEARCH_CRITERIA,
  type JobOfferInfo,
  JobOfferResponse as JobOfferResponseSchema,
  type JobOfferStatus,
  JobOffersResponse as JobOffersResponseSchema,
  type JobPortal,
  type JobSearchCriteria,
  JobSearchCriteria as JobSearchCriteriaSchema,
  type JobSearchState,
  JobSearchStatusResponse as JobSearchStatusResponseSchema,
  type PortalSessionStatus,
  PortalSessionsResponse as PortalSessionsResponseSchema,
  StartJobSearchResponse as StartJobSearchResponseSchema,
  TrackOfferResponse as TrackOfferResponseSchema,
  UpdateJobOfferResponse as UpdateJobOfferResponseSchema,
  type WorkModality,
} from '../../shared/schemas';
import { apiGet, apiSend } from '../lib/api';

const MODALITY_OPTIONS: WorkModality[] = ['remote', 'hybrid', 'onsite'];
const PORTAL_OPTIONS: JobPortal[] = ['computrabajo', 'linkedin', 'indeed'];
const AGE_OPTIONS = [
  { hours: 24, label: 'Últimas 24 horas' },
  { hours: 72, label: 'Últimos 3 días' },
  { hours: 168, label: 'Últimos 7 días' },
  { hours: 336, label: 'Últimos 14 días' },
  { hours: 720, label: 'Últimos 30 días' },
];
const TAB_LABELS: Record<JobOfferStatus, string> = {
  new: 'Para revisar',
  saved: 'Guardadas',
  discarded: 'Descartadas',
};

export function OffersPage() {
  const [offers, setOffers] = useState<JobOfferInfo[]>([]);
  const [sessions, setSessions] = useState<PortalSessionStatus[]>([]);
  const [profileMode, setProfileMode] = useState<BrowserProfileMode>('dedicated');
  const [personalChromeAvailable, setPersonalChromeAvailable] = useState(false);
  const [changingProfileMode, setChangingProfileMode] = useState(false);
  const [openingLogin, setOpeningLogin] = useState<'linkedin' | 'indeed' | null>(null);
  const [criteria, setCriteria] = useState<JobSearchCriteria>({
    ...DEFAULT_JOB_SEARCH_CRITERIA,
    keywords: [...DEFAULT_JOB_SEARCH_CRITERIA.keywords],
    modalities: [...DEFAULT_JOB_SEARCH_CRITERIA.modalities],
    portals: [...DEFAULT_JOB_SEARCH_CRITERIA.portals],
  });
  const [search, setSearch] = useState<JobSearchState | null>(null);
  const [query, setQuery] = useState(DEFAULT_JOB_SEARCH_CRITERIA.query);
  const [keywordsInput, setKeywordsInput] = useState(
    keywordsToInput(DEFAULT_JOB_SEARCH_CRITERIA.keywords),
  );
  const [location, setLocation] = useState(DEFAULT_JOB_SEARCH_CRITERIA.location);
  const [modalities, setModalities] = useState<WorkModality[]>(
    DEFAULT_JOB_SEARCH_CRITERIA.modalities,
  );
  const [portals, setPortals] = useState<JobPortal[]>(DEFAULT_JOB_SEARCH_CRITERIA.portals);
  const [visiblePortals, setVisiblePortals] = useState<JobPortal[]>([...PORTAL_OPTIONS]);
  const [maxAgeHours, setMaxAgeHours] = useState(DEFAULT_JOB_SEARCH_CRITERIA.maxAgeHours);
  const [tab, setTab] = useState<JobOfferStatus>('new');
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [addingTrackerId, setAddingTrackerId] = useState<number | null>(null);
  const [trackedByUrl, setTrackedByUrl] = useState<Record<string, number>>({});
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const applyCriteria = useCallback((next: JobSearchCriteria) => {
    setCriteria(next);
    setQuery(next.query);
    setKeywordsInput(keywordsToInput(next.keywords));
    setLocation(next.location);
    setModalities(next.modalities);
    setPortals(next.portals);
    setMaxAgeHours(next.maxAgeHours);
  }, []);

  const refreshOffers = useCallback(async () => {
    const response = await apiGet('/api/offers?status=all', JobOffersResponseSchema);
    setOffers(response.offers);
    setSearch(response.search);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const [response, sessionsResponse, applicationsResponse] = await Promise.all([
        apiGet('/api/offers?status=all', JobOffersResponseSchema),
        apiGet('/api/offers/sessions', PortalSessionsResponseSchema),
        apiGet('/api/applications', ApplicationsResponseSchema),
      ]);
      setOffers(response.offers);
      setSearch(response.search);
      setSessions(sessionsResponse.sessions);
      setProfileMode(sessionsResponse.profileMode);
      setPersonalChromeAvailable(sessionsResponse.personalChromeAvailable);
      applyCriteria(response.criteria);

      const trackedApplications: Record<string, number> = {};
      for (const application of applicationsResponse.applications) {
        if (application.url !== null && application.url.length > 0) {
          trackedApplications[application.url] = application.id;
        }
      }
      setTrackedByUrl(trackedApplications);
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setLoading(false);
    }
  }, [applyCriteria]);

  useEffect(() => {
    void load();
  }, [load]);

  // Mientras corre una búsqueda, consultamos el estado y recargamos al terminar.
  useEffect(() => {
    if (search?.running !== true) {
      return;
    }

    const timer = window.setInterval(() => {
      void apiGet('/api/offers/search/status', JobSearchStatusResponseSchema)
        .then(async (response) => {
          setSearch(response.search);
          if (!response.search.running) {
            await refreshOffers();
            setMessage('Búsqueda terminada. Revisá las ofertas nuevas.');
          }
        })
        .catch((caught) => {
          setError(messageFor(caught));
        });
    }, 1_500);

    return () => window.clearInterval(timer);
  }, [search?.running, refreshOffers]);

  // Mientras hay una ventana de login abierta, consultamos si la persona la cerró.
  useEffect(() => {
    if (!sessions.some((session) => session.loginOpen)) {
      return;
    }

    const timer = window.setInterval(() => {
      void apiGet('/api/offers/sessions', PortalSessionsResponseSchema)
        .then((response) => {
          const stillOpen = response.sessions.some((session) => session.loginOpen);
          setSessions(response.sessions);
          setProfileMode(response.profileMode);
          setPersonalChromeAvailable(response.personalChromeAvailable);
          if (!stillOpen) {
            setMessage(
              'Ventana de inicio de sesión cerrada. Si iniciaste sesión, quedó guardada para las próximas búsquedas.',
            );
          }
        })
        .catch((caught) => {
          setError(messageFor(caught));
        });
    }, 1_500);

    return () => window.clearInterval(timer);
  }, [sessions]);

  const openPortalLogin = async (portal: 'linkedin' | 'indeed') => {
    setOpeningLogin(portal);
    setError(null);
    setMessage(null);

    try {
      const response = await apiSend(
        `/api/offers/sessions/${portal}/login`,
        'POST',
        {},
        PortalSessionsResponseSchema,
      );
      setSessions(response.sessions);
      setProfileMode(response.profileMode);
      setPersonalChromeAvailable(response.personalChromeAvailable);
      setMessage(
        `Se abrió una ventana de Chrome para ${JOB_PORTAL_LABELS[portal]}. Iniciá sesión ahí y cerrala cuando termines.`,
      );
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setOpeningLogin(null);
    }
  };

  const changeProfileMode = async (mode: BrowserProfileMode) => {
    setChangingProfileMode(true);
    setError(null);
    setMessage(null);

    try {
      const response = await apiSend(
        '/api/offers/sessions/settings',
        'PUT',
        { profileMode: mode },
        PortalSessionsResponseSchema,
      );
      setSessions(response.sessions);
      setProfileMode(response.profileMode);
      setPersonalChromeAvailable(response.personalChromeAvailable);
      setMessage(
        mode === 'personal'
          ? 'Ahora cv-tool usa tu perfil de Chrome personal. Cerrá Chrome por completo antes de iniciar sesión o buscar.'
          : 'Ahora cv-tool usa su perfil de Chrome dedicado.',
      );
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setChangingProfileMode(false);
    }
  };

  const startSearch = async () => {
    const keywords = parseKeywordsInput(keywordsInput);
    const candidate: JobSearchCriteria = {
      query: query.trim(),
      keywords,
      location: location.trim(),
      modalities,
      portals,
      maxAgeHours,
    };
    const parsed = JobSearchCriteriaSchema.safeParse(candidate);

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Revisá los criterios de búsqueda.');
      return;
    }

    setStarting(true);
    setError(null);
    setMessage(null);

    try {
      const response = await apiSend(
        '/api/offers/search',
        'POST',
        { criteria: parsed.data },
        StartJobSearchResponseSchema,
      );
      setCriteria(parsed.data);
      setSearch(response.search);
      setMessage(
        response.started
          ? 'Búsqueda iniciada. Estoy consultando los portales; puede tardar un minuto.'
          : 'Ya hay una búsqueda en curso. Esperá a que termine.',
      );
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setStarting(false);
    }
  };

  const changeStatus = async (id: number, status: JobOfferStatus) => {
    setUpdatingId(id);
    setError(null);

    try {
      const response = await apiSend(
        `/api/offers/${id}`,
        'PATCH',
        { status },
        UpdateJobOfferResponseSchema,
      );
      setOffers((current) => current.map((offer) => (offer.id === id ? response.offer : offer)));
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setUpdatingId(null);
    }
  };

  const toggleDetails = async (offer: JobOfferInfo) => {
    if (expandedId === offer.id) {
      setExpandedId(null);
      return;
    }

    setExpandedId(offer.id);

    if (details[offer.id] !== undefined) {
      return;
    }

    setLoadingDetailId(offer.id);

    try {
      const response = await apiGet(`/api/offers/${offer.id}`, JobOfferResponseSchema);
      setDetails((current) => ({ ...current, [offer.id]: response.offer.description }));
    } catch (caught) {
      setError(messageFor(caught));
      setExpandedId(null);
    } finally {
      setLoadingDetailId(null);
    }
  };

  const toggleModality = (modality: WorkModality) => {
    setModalities((current) =>
      current.includes(modality)
        ? current.filter((item) => item !== modality)
        : [...current, modality],
    );
  };

  const togglePortal = (portal: JobPortal) => {
    setPortals((current) =>
      current.includes(portal) ? current.filter((item) => item !== portal) : [...current, portal],
    );
  };

  const toggleVisiblePortal = (portal: JobPortal) => {
    setVisiblePortals((current) =>
      current.includes(portal) ? current.filter((item) => item !== portal) : [...current, portal],
    );
  };

  const addToTracker = async (offer: JobOfferInfo) => {
    setAddingTrackerId(offer.id);
    setError(null);
    setMessage(null);

    try {
      const response = await apiSend(
        `/api/offers/${offer.id}/tracker`,
        'POST',
        {},
        TrackOfferResponseSchema,
      );
      setTrackedByUrl((current) => ({ ...current, [offer.url]: response.application.id }));
      setOffers((current) => current.map((item) => (item.id === offer.id ? response.offer : item)));
      setMessage(
        response.alreadyTracked
          ? `La oferta ya estaba en el tracker (#${response.application.id}).`
          : `Oferta agregada al tracker (#${response.application.id}) como borrador. Podés marcarla enviada desde el tracker.`,
      );
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setAddingTrackerId(null);
    }
  };

  const portalFilteredOffers = useMemo(
    () => offers.filter((offer) => visiblePortals.includes(offer.source)),
    [offers, visiblePortals],
  );
  const counts = useMemo(
    () => ({
      new: portalFilteredOffers.filter((offer) => offer.status === 'new').length,
      saved: portalFilteredOffers.filter((offer) => offer.status === 'saved').length,
      discarded: portalFilteredOffers.filter((offer) => offer.status === 'discarded').length,
    }),
    [portalFilteredOffers],
  );
  const visibleOffers = useMemo(
    () => portalFilteredOffers.filter((offer) => offer.status === tab),
    [portalFilteredOffers, tab],
  );
  const lastRun = search?.lastRun ?? null;
  const runCriteria = lastRun?.criteria ?? criteria;
  const manualLinks = buildPortalSearchUrls(runCriteria);
  const running = search?.running === true;

  return (
    <div>
      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">
          Búsqueda local de ofertas
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Ofertas</h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">
          Elegí qué buscar y cv-tool consulta Computrabajo, LinkedIn e Indeed desde un navegador
          local. Filtra por palabras clave, calcula la afinidad con tu perfil sin IA y ordena de
          mayor a menor. No inicia sesión ni postula por vos.
        </p>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Criterios de búsqueda</h2>
          {lastRun === null ? null : (
            <span className="text-xs text-slate-500">
              Última búsqueda: {formatDate(lastRun.finishedAt)}
            </span>
          )}
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Buscar en los portales</span>
            <input
              type="text"
              value={query}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
              disabled={running}
              placeholder="Programador"
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200 disabled:bg-slate-100"
            />
            <span className="mt-1 block text-xs text-slate-500">
              Es el texto que se envía a cada portal.
            </span>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-slate-700">Ubicación</span>
            <input
              type="text"
              value={location}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setLocation(event.target.value)}
              disabled={running}
              placeholder="CABA y GBA"
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200 disabled:bg-slate-100"
            />
            <span className="mt-1 block text-xs text-slate-500">
              Por defecto CABA y GBA. Cambiala si querés buscar en otra zona.
            </span>
          </label>

          <label className="block sm:col-span-2">
            <span className="text-sm font-medium text-slate-700">
              Palabras clave que debe cumplir (separadas por coma)
            </span>
            <input
              type="text"
              value={keywordsInput}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                setKeywordsInput(event.target.value)
              }
              disabled={running}
              placeholder="Programador, Desarrollador, JR, Junior, Semi senior, SSR"
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200 disabled:bg-slate-100"
            />
            <span className="mt-1 block text-xs leading-5 text-slate-500">
              Se lista la oferta si contiene al menos una. Se comparan sin acentos y con alias (JR =
              Junior, SSR = Semi senior).
            </span>
          </label>
        </div>

        <div className="mt-5 grid gap-5 sm:grid-cols-3">
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Modalidad</legend>
            <div className="mt-2 space-y-2">
              {MODALITY_OPTIONS.map((modality) => (
                <label key={modality} className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={modalities.includes(modality)}
                    disabled={running}
                    onChange={() => toggleModality(modality)}
                    className="h-4 w-4 rounded border-slate-300 accent-emerald-600"
                  />
                  {WORK_MODALITY_LABELS[modality]}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Portales</legend>
            <div className="mt-2 space-y-2">
              {PORTAL_OPTIONS.map((portal) => (
                <label key={portal} className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={portals.includes(portal)}
                    disabled={running}
                    onChange={() => togglePortal(portal)}
                    className="h-4 w-4 rounded border-slate-300 accent-emerald-600"
                  />
                  {JOB_PORTAL_LABELS[portal]}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className="text-sm font-medium text-slate-700">Antigüedad</span>
            <select
              value={maxAgeHours}
              disabled={running}
              onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                setMaxAgeHours(Number(event.target.value))
              }
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200 disabled:bg-slate-100"
            >
              {AGE_OPTIONS.map((option) => (
                <option key={option.hours} value={option.hours}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {search !== null && !search.profileReady ? (
          <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Primero cargá tu perfil maestro para poder calcular la afinidad y ordenar las ofertas.{' '}
            <Link to="/perfil" className="font-medium underline">
              Ir a Perfil
            </Link>
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void startSearch()}
            disabled={
              running ||
              starting ||
              search?.profileReady === false ||
              sessions.some((session) => session.loginOpen)
            }
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {running ? (
              <span className="inline-flex items-center gap-2">
                <IconSpinner className="h-4 w-4" />
                Buscando ofertas…
              </span>
            ) : (
              'Buscar ofertas ahora'
            )}
          </button>
          <span className="text-xs text-slate-500">
            Se ejecuta sola al iniciar la app si pasaron más de 24 horas desde la última búsqueda.
          </span>
        </div>

        {running ? (
          <div className="mt-4">
            <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200">
              <div className="cv-progress-bar h-full w-1/3 rounded-full bg-emerald-600" />
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Consultando{' '}
              {search?.currentPortal === null || search?.currentPortal === undefined
                ? 'los portales'
                : JOB_PORTAL_LABELS[search.currentPortal]}
              …
            </p>
          </div>
        ) : null}

        <p className="mt-4 text-xs leading-5 text-slate-500">
          La búsqueda automática abre un Chrome local y consulta páginas públicas sin iniciar
          sesión. Algunos portales pueden bloquearla temporalmente; si eso pasa, vas a ver el error
          y el link de búsqueda manual.
        </p>
      </section>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold">Sesión en LinkedIn e Indeed (opcional)</h2>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          En Indeed, si hay sesión iniciada, la búsqueda la usa. En LinkedIn cv-tool consulta
          primero como visitante porque con sesión LinkedIn muestra muchos menos resultados; la
          sesión queda como respaldo si el portal bloquea la consulta de visitante. Abrí una ventana
          de Chrome, iniciá sesión a mano y cerrala al terminar.
        </p>

        <fieldset className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Perfil de Chrome que usa cv-tool
          </legend>
          <div className="mt-1 space-y-2">
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="radio"
                name="browser-profile-mode"
                checked={profileMode === 'dedicated'}
                disabled={running || changingProfileMode || sessions.some((s) => s.loginOpen)}
                onChange={() => void changeProfileMode('dedicated')}
                className="mt-1 h-4 w-4 accent-emerald-600"
              />
              <span>
                <span className="font-medium text-slate-900">Perfil dedicado de cv-tool</span>
                <span className="block text-xs text-slate-500">
                  Separado de tu Chrome personal, dentro de la carpeta de datos. Recomendado para no
                  mezclar tu sesión principal.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="radio"
                name="browser-profile-mode"
                checked={profileMode === 'personal'}
                disabled={
                  running ||
                  changingProfileMode ||
                  sessions.some((s) => s.loginOpen) ||
                  !personalChromeAvailable
                }
                onChange={() => void changeProfileMode('personal')}
                className="mt-1 h-4 w-4 accent-emerald-600"
              />
              <span>
                <span className="font-medium text-slate-900">
                  Mi Chrome personal
                  {personalChromeAvailable ? '' : ' (no encontrado)'}
                </span>
                <span className="block text-xs text-slate-500">
                  Usa tu perfil real de Chrome. Cerrá todas las ventanas de Chrome antes de iniciar
                  sesión o buscar; si Chrome está abierto, cv-tool no puede usarlo.
                </span>
              </span>
            </label>
          </div>
          {profileMode === 'personal' ? (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs leading-5 text-amber-900">
              Modo Chrome personal activo: la automatización usa tu perfil y tus cookies. Es más
              riesgoso para tu cuenta principal y para tu privacidad; usalo con una cuenta
              secundaria o volvé al perfil dedicado.
            </p>
          ) : null}
        </fieldset>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {(['linkedin', 'indeed'] as const).map((portal) => {
            const session = sessions.find((candidate) => candidate.portal === portal);
            const loginOpen = session?.loginOpen === true;
            const personalUnavailable = profileMode === 'personal' && !personalChromeAvailable;

            return (
              <div key={portal} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {JOB_PORTAL_LABELS[portal]}
                  </h3>
                  <span className="text-xs text-slate-500">
                    {loginOpen
                      ? 'Ventana abierta'
                      : session?.lastLoginAt
                        ? `Último login: ${formatDate(session.lastLoginAt)}`
                        : 'Sin sesión guardada (se consulta como visitante)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void openPortalLogin(portal)}
                  disabled={loginOpen || openingLogin !== null || running || personalUnavailable}
                  className="mt-3 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {personalUnavailable
                    ? 'Chrome personal no encontrado'
                    : loginOpen
                      ? 'Iniciá sesión en la ventana abierta…'
                      : openingLogin === portal
                        ? 'Abriendo Chrome…'
                        : `Iniciar sesión en ${JOB_PORTAL_LABELS[portal]}`}
                </button>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">
          {profileMode === 'personal'
            ? 'Con tu Chrome personal, cerrá todas las ventanas de Chrome antes de abrir el login o buscar. cv-tool no ve ni guarda tu contraseña, pero sí usará las cookies de tu perfil.'
            : 'cv-tool no ve ni guarda tu contraseña. La sesión vive en un perfil de Chrome dedicado y privado dentro de la carpeta de datos. Cerrá la ventana cuando termines de iniciar sesión.'}
        </p>
      </section>

      {error === null ? null : (
        <p className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          {error}
        </p>
      )}
      {message === null ? null : (
        <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          {message}
        </p>
      )}

      {lastRun === null ? null : (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Resultado de la última búsqueda</h2>
            <span className="text-xs text-slate-500">
              {formatDate(lastRun.finishedAt)} · {runStatusLabel(lastRun.status)}
            </span>
          </div>
          <ul className="mt-4 space-y-2">
            {lastRun.portals.map((portalResult) => (
              <li key={portalResult.portal} className="text-sm text-slate-600">
                <span className="font-medium text-slate-900">
                  {JOB_PORTAL_LABELS[portalResult.portal]}:
                </span>{' '}
                {portalResult.error === null ? (
                  <>
                    {portalResult.found} encontradas, {portalResult.listed} listadas,{' '}
                    {portalResult.added} nuevas, {portalResult.updated} ya conocidas.
                  </>
                ) : (
                  <span className="text-rose-800">{portalResult.error}</span>
                )}
                {portalResult.detailWarning ? (
                  <span className="mt-1 block text-xs text-amber-800">
                    Algunas descripciones no se pudieron leer: {portalResult.detailWarning}
                  </span>
                ) : null}
                <span className="ml-2 inline-flex flex-wrap gap-2">
                  {portalResult.searchUrls.map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-950"
                    >
                      Abrir búsqueda manual
                    </a>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <details className="mt-4">
            <summary className="cursor-pointer text-xs font-medium text-slate-600">
              Links manuales con los criterios usados
            </summary>
            <ul className="mt-2 space-y-1 text-xs">
              {PORTAL_OPTIONS.filter((portal) => runCriteria.portals.includes(portal)).map(
                (portal) => (
                  <li key={portal}>
                    <span className="font-medium text-slate-700">{JOB_PORTAL_LABELS[portal]}:</span>{' '}
                    {manualLinks[portal].map((url, index) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mr-2 text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-950"
                      >
                        {manualLinks[portal].length > 1 ? `búsqueda ${index + 1}` : 'abrir'}
                      </a>
                    ))}
                  </li>
                ),
              )}
            </ul>
          </details>
        </section>
      )}

      <section className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
            {(Object.keys(TAB_LABELS) as JobOfferStatus[]).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setTab(status)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === status
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {TAB_LABELS[status]} ({counts[status]})
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">
            Ordenadas de mayor a menor afinidad con tu perfil.
          </span>
        </div>

        <fieldset className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-sm">
          <legend className="sr-only">Filtrar lista por portal</legend>
          <span className="font-medium text-slate-600">Filtrar lista por portal:</span>
          {PORTAL_OPTIONS.map((portal) => (
            <label key={portal} className="inline-flex items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={visiblePortals.includes(portal)}
                onChange={() => toggleVisiblePortal(portal)}
                className="h-4 w-4 rounded border-slate-300 accent-emerald-600"
              />
              {JOB_PORTAL_LABELS[portal]}
            </label>
          ))}
          <span className="text-slate-500">
            {visibleOffers.length}{' '}
            {visibleOffers.length === 1 ? 'oferta visible' : 'ofertas visibles'}
          </span>
        </fieldset>

        {loading ? (
          <p className="mt-4 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
            Cargando ofertas…
          </p>
        ) : visibleOffers.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
            {visiblePortals.length === 0
              ? 'Seleccioná al menos un portal para ver las ofertas.'
              : tab === 'new'
                ? 'Todavía no hay ofertas para revisar. Usá “Buscar ofertas ahora” o esperá la búsqueda diaria.'
                : tab === 'saved'
                  ? 'Todavía no guardaste ninguna oferta desde esta lista.'
                  : 'No hay ofertas descartadas.'}
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {visibleOffers.map((offer) => (
              <li key={offer.id}>
                <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded-full bg-sky-100 px-2 py-0.5 font-medium text-sky-700">
                          {JOB_PORTAL_LABELS[offer.source]}
                        </span>
                        {offer.modalities.map((modality) => (
                          <span
                            key={modality}
                            className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600"
                          >
                            {WORK_MODALITY_LABELS[modality]}
                          </span>
                        ))}
                        {offer.postedText === null ? null : (
                          <span className="text-slate-500">{offer.postedText}</span>
                        )}
                      </div>

                      <h3 className="mt-2 text-lg font-semibold leading-snug">
                        <a
                          href={offer.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:underline"
                        >
                          {offer.title}
                        </a>
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        {[offer.company, offer.location]
                          .filter((part) => part.length > 0)
                          .join(' · ') || 'Empresa no indicada'}
                      </p>

                      {offer.descriptionPreview.length > 0 ? (
                        <p className="mt-2 text-xs leading-5 text-slate-500">
                          {offer.descriptionPreview}
                        </p>
                      ) : null}

                      {offer.matchedKeywords.length > 0 ? (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-slate-500">Coincide con:</span>
                          {offer.matchedKeywords.map((keyword) => (
                            <span
                              key={keyword}
                              className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800"
                            >
                              {keyword}
                            </span>
                          ))}
                        </div>
                      ) : null}

                      {expandedId === offer.id ? (
                        <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-700">
                          {loadingDetailId === offer.id ? (
                            'Cargando descripción…'
                          ) : (
                            <p className="whitespace-pre-wrap">{details[offer.id] ?? ''}</p>
                          )}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end">
                      <span className="self-start rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white sm:self-end">
                        {offer.matchPct}% afinidad
                      </span>
                      <div className="flex flex-wrap gap-2 sm:justify-end">
                        <Link
                          to={`/postulaciones/nueva?offerId=${offer.id}`}
                          className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-900"
                        >
                          Adaptar CV
                        </Link>
                        {trackedByUrl[offer.url] === undefined ? (
                          <button
                            type="button"
                            onClick={() => void addToTracker(offer)}
                            disabled={addingTrackerId === offer.id}
                            title="Agrega esta oferta al tracker como borrador, sin generar un CV."
                            className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {addingTrackerId === offer.id ? 'Agregando…' : 'Agregar al tracker'}
                          </button>
                        ) : (
                          <Link
                            to="/tracker"
                            title={`Ya está en el tracker (#${trackedByUrl[offer.url]}).`}
                            className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 transition hover:bg-emerald-100"
                          >
                            En el tracker
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => void toggleDetails(offer)}
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                        >
                          {expandedId === offer.id ? 'Ocultar descripción' : 'Ver descripción'}
                        </button>
                        {offer.status === 'discarded' ? (
                          <button
                            type="button"
                            onClick={() => void changeStatus(offer.id, 'new')}
                            disabled={updatingId === offer.id}
                            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                          >
                            Restaurar
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void changeStatus(offer.id, 'discarded')}
                            disabled={updatingId === offer.id}
                            className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                          >
                            Descartar
                          </button>
                        )}
                        <a
                          href={offer.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                        >
                          Abrir oferta
                        </a>
                      </div>
                    </div>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : 'Ocurrió un error inesperado.';
}

function formatDate(value: string): string {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('es-AR');
}

function runStatusLabel(status: 'ok' | 'partial' | 'error'): string {
  if (status === 'ok') {
    return 'completa';
  }

  if (status === 'partial') {
    return 'parcial (algún portal falló)';
  }

  return 'con errores';
}

function IconSpinner({ className = '' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path
        d="M22 12a10 10 0 0 0-10-10"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
