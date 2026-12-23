import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { z } from 'zod';
import { buildCvTextForMatch, exportLetterText } from '../../shared/cvText';
import { extractKeywords, matchKeywords } from '../../shared/keywords';
import { extractHeadlineFromInstructions, resolveHeadline } from '../../shared/position';
import {
  type ApplicationInfo,
  ApplicationResponse as ApplicationResponseSchema,
  ApplicationsResponse as ApplicationsResponseSchema,
  type CoverLetter,
  CoverLetter as CoverLetterSchema,
  type JobOfferDetail,
  JobOfferResponse as JobOfferResponseSchema,
  type MasterProfile,
  type PreviewApplicationResponse,
  PreviewApplicationResponse as PreviewApplicationResponseSchema,
  ProfileResponse as ProfileResponseSchema,
  type TailoredCV,
  TailoredCV as TailoredCVSchema,
  UpdateJobOfferResponse as UpdateJobOfferResponseSchema,
} from '../../shared/schemas';
import { validateCoverLetter, validateTailoredCV } from '../../shared/validate';
import { apiDelete, apiDownload, apiGet, apiSend, isAbortError } from '../lib/api';

const OFFER_DRAFT_KEY = 'cv-tool:offer-draft';
const COVER_LETTER_PREF_KEY = 'cv-tool:include-cover-letter';
const OkResponseSchema = z.object({ ok: z.boolean() });

function readOfferDraft(): string {
  try {
    return window.localStorage.getItem(OFFER_DRAFT_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeOfferDraft(value: string): void {
  try {
    if (value.trim().length === 0) {
      window.localStorage.removeItem(OFFER_DRAFT_KEY);
      return;
    }

    window.localStorage.setItem(OFFER_DRAFT_KEY, value);
  } catch {
    // El navegador puede bloquear localStorage; la oferta sigue en memoria.
  }
}

function readIncludeCoverLetter(): boolean {
  try {
    return window.localStorage.getItem(COVER_LETTER_PREF_KEY) !== '0';
  } catch {
    return true;
  }
}

function writeIncludeCoverLetter(value: boolean): void {
  try {
    window.localStorage.setItem(COVER_LETTER_PREF_KEY, value ? '1' : '0');
  } catch {
    // Preferencia no persistida: el estado en memoria sigue funcionando.
  }
}

export function NewApplicationPage({ initialProfile }: { initialProfile?: MasterProfile } = {}) {
  const [searchParams] = useSearchParams();
  const offerIdParam = searchParams.get('offerId');
  const [profile, setProfile] = useState<MasterProfile | null>(initialProfile ?? null);
  const [offerText, setOfferText] = useState(readOfferDraft);
  const [offerMeta, setOfferMeta] = useState<JobOfferDetail | null>(null);
  const [loadingOffer, setLoadingOffer] = useState(false);
  const [includeCoverLetter, setIncludeCoverLetter] = useState(readIncludeCoverLetter);
  const [instructions, setInstructions] = useState('');
  const [preview, setPreview] = useState<PreviewApplicationResponse | null>(null);
  const [cvJson, setCvJson] = useState('');
  const [letterJson, setLetterJson] = useState('');
  const [loadingProfile, setLoadingProfile] = useState(initialProfile === undefined);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saved, setSaved] = useState<ApplicationInfo | null>(null);
  const [markingSent, setMarkingSent] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [downloading, setDownloading] = useState<'cv' | 'letter' | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmedStretches, setConfirmedStretches] = useState<Set<string>>(new Set());
  const [generatingSeconds, setGeneratingSeconds] = useState(0);
  const [retryable, setRetryable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const generationAbort = useRef<AbortController | null>(null);
  const savedRef = useRef<ApplicationInfo | null>(null);

  // Mantiene el estado y la referencia sincronizados: la referencia permite
  // leer la postulación guardada desde callbacks sin depender del render.
  const rememberSaved = useCallback((application: ApplicationInfo | null) => {
    savedRef.current = application;
    setSaved(application);
  }, []);

  const loadProfile = useCallback(async () => {
    setLoadingProfile(true);
    setError(null);

    try {
      const response = await apiGet('/api/profile', ProfileResponseSchema);
      setProfile(response.profile);
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    if (initialProfile === undefined) {
      void loadProfile();
    }
  }, [initialProfile, loadProfile]);

  useEffect(() => {
    if (initialProfile === undefined) {
      void loadProfile();
    }
  }, [initialProfile, loadProfile]);

  // Si se entra desde la lista de ofertas, precargamos la oferta completa.
  useEffect(() => {
    if (offerIdParam === null) {
      return;
    }

    const offerId = Number(offerIdParam);
    if (!Number.isInteger(offerId) || offerId <= 0) {
      return;
    }

    let cancelled = false;
    setLoadingOffer(true);
    setError(null);

    void Promise.all([
      apiGet(`/api/offers/${offerId}`, JobOfferResponseSchema),
      apiGet('/api/applications', ApplicationsResponseSchema).catch(() => ({ applications: [] })),
    ])
      .then(([response, applicationsResponse]) => {
        if (cancelled) {
          return;
        }

        const offer = response.offer;
        const existing = applicationsResponse.applications.find(
          (application) => application.url === offer.url,
        );

        if (existing !== undefined) {
          rememberSaved(existing);
        }

        const header = [
          `Puesto: ${offer.title}`,
          offer.company.length > 0 ? `Empresa: ${offer.company}` : '',
          offer.location.length > 0 ? `Ubicación: ${offer.location}` : '',
          offer.postedText === null || offer.postedText.length === 0
            ? ''
            : `Publicada: ${offer.postedText}`,
        ]
          .filter((line) => line.length > 0)
          .join('\n');
        const composed = `${header}\n\n${offer.description}`.trim();

        setOfferText(composed);
        setOfferMeta(offer);
        writeOfferDraft(composed);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(`No pude cargar la oferta desde la lista. ${messageFor(caught)}`);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingOffer(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [offerIdParam, rememberSaved]);
  useEffect(() => {
    writeOfferDraft(offerText);
  }, [offerText]);

  // Si se sale de la pantalla mientras genera, cortamos la espera.
  useEffect(
    () => () => {
      generationAbort.current?.abort();
    },
    [],
  );

  // Segundos transcurridos mientras se genera, para el indicador de progreso.
  useEffect(() => {
    if (!generating) {
      setGeneratingSeconds(0);
      return;
    }

    const timer = window.setInterval(() => {
      setGeneratingSeconds((current) => current + 1);
    }, 1_000);

    return () => window.clearInterval(timer);
  }, [generating]);

  /**
   * Guarda la postulación en el tracker apenas hay una vista previa válida.
   * La oferta deja de depender de que la persona se acuerde de guardar: si no
   * la va a enviar, el botón de borrar la quita del tracker.
   */
  const persistDraft = useCallback(
    async (
      cv: TailoredCV,
      coverLetter: CoverLetter | undefined,
      previous: ApplicationInfo | null,
      successMessage: string | null,
      jobText: string,
    ) => {
      setSaving(true);
      setSaveFailed(false);
      setError(null);
      setMessage('Guardando la postulación en el tracker…');

      try {
        const result = await apiSend(
          '/api/applications',
          'POST',
          {
            jobText,
            tailoredCv: cv,
            ...(coverLetter === undefined ? {} : { coverLetter }),
            ...(offerMeta === null
              ? {}
              : {
                  url: offerMeta.url,
                  company: offerMeta.company,
                  position: offerMeta.title,
                }),
          },
          ApplicationResponseSchema,
        );

        rememberSaved(result.application);
        setConfirmingDelete(false);
        writeOfferDraft('');

        if (offerMeta !== null) {
          void apiSend(
            `/api/offers/${offerMeta.id}`,
            'PATCH',
            { status: 'saved' },
            UpdateJobOfferResponseSchema,
          ).catch(() => undefined);
        }

        // Al regenerar, el borrador anterior se reemplaza para no duplicar
        // postulaciones de la misma oferta. Se borra antes de avisar que todo
        // terminó, así el tracker nunca muestra un duplicado momentáneo.
        if (previous !== null && previous.id !== result.application.id) {
          await apiDelete(`/api/applications/${previous.id}`, OkResponseSchema).catch(
            () => undefined,
          );
        }

        setMessage(successMessage);
      } catch (caught) {
        setSaveFailed(true);
        setMessage(null);
        setError(
          `La vista previa se generó, pero no pude guardarla en el tracker. ${messageFor(caught)}`,
        );
      } finally {
        setSaving(false);
      }
    },
    [rememberSaved, offerMeta],
  );

  const generate = async () => {
    generationAbort.current?.abort();
    const controller = new AbortController();
    generationAbort.current = controller;
    const cleanInstructions = instructions.trim();
    const generationOfferText = offerText;
    const previousSaved = savedRef.current;

    setGenerating(true);
    setRetryable(false);
    setConfirmingDelete(false);
    setError(null);
    setMessage(null);

    try {
      const result = await apiSend(
        '/api/applications/preview',
        'POST',
        {
          offerText: generationOfferText,
          includeCoverLetter,
          ...(cleanInstructions.length === 0 ? {} : { instructions: cleanInstructions }),
        },
        PreviewApplicationResponseSchema,
        controller.signal,
      );

      // El titular pedido en las indicaciones (o el fallback del perfil) se
      // aplica también en el cliente, para que el CV y el nombre del archivo
      // coincidan aunque el servidor/AI devuelva una frase genérica.
      const chosenHeadline = resolveHeadline({
        requested: extractHeadlineFromInstructions(cleanInstructions),
        generated: result.tailoredCv.headline,
        suggested: result.suggestedPosition,
        profile: profile?.basics.headline,
      });
      const nextCv = { ...result.tailoredCv };
      if (chosenHeadline === undefined) {
        delete nextCv.headline;
      } else {
        nextCv.headline = chosenHeadline;
      }

      setPreview({ ...result, tailoredCv: nextCv });
      setCvJson(JSON.stringify(nextCv, null, 2));
      setLetterJson(
        result.coverLetter === undefined ? '' : JSON.stringify(result.coverLetter, null, 2),
      );
      setConfirmedStretches(new Set());

      // La oferta queda guardada en el tracker sin un paso manual extra.
      // Si la persona desmarcó la carta, el borrador tampoco la guarda.
      await persistDraft(
        nextCv,
        includeCoverLetter ? result.coverLetter : undefined,
        previousSaved,
        null,
        generationOfferText,
      );
    } catch (caught) {
      // Si ya arrancó otra generación, este resultado quedó viejo.
      if (generationAbort.current !== controller) {
        return;
      }

      if (isAbortError(caught)) {
        setMessage('Generación cancelada. La oferta quedó guardada para que reintentes.');
      } else {
        setError(messageFor(caught));
        setRetryable(true);
      }
    } finally {
      if (generationAbort.current === controller) {
        generationAbort.current = null;
        setGenerating(false);
      }
    }
  };

  const cancelGeneration = () => {
    generationAbort.current?.abort();
  };

  const validateEdits = () => {
    if (preview === null) {
      return;
    }

    let cvValue: unknown;

    try {
      cvValue = JSON.parse(cvJson);
    } catch {
      setError('El CV editado no es JSON válido.');
      return;
    }

    const cv = TailoredCVSchema.safeParse(cvValue);

    if (!cv.success) {
      setError(parseIssueMessage('El CV editado no cumple el esquema', cv.error));
      return;
    }

    if (profile === null) {
      setError('No hay perfil cargado para validar los cambios.');
      return;
    }

    // Misma validación que el servidor: trazabilidad de bullets, skills del
    // perfil y cifras nuevas. Así nada llega a guardar para que lo rechacen.
    const issues = validateTailoredCV(cv.data, profile);
    let editedLetter = preview.coverLetter;

    if (preview.coverLetter !== undefined && includeCoverLetter) {
      let letterValue: unknown;

      try {
        letterValue = JSON.parse(letterJson);
      } catch {
        setError('La carta editada no es JSON válido.');
        return;
      }

      const letter = CoverLetterSchema.safeParse(letterValue);

      if (!letter.success) {
        setError(parseIssueMessage('La carta editada no cumple el esquema', letter.error));
        return;
      }

      issues.push(...validateCoverLetter(letter.data, `${JSON.stringify(profile)}\n${offerText}`));
      editedLetter = letter.data;
    }

    if (issues.length > 0) {
      setError(issues.map((issue) => issue.message).join(' '));
      return;
    }

    // Recalcula keywords y match % con el mismo código que usa el servidor.
    const matches = recomputeMatches(profile, offerText, cv.data);
    const nextCv: TailoredCV = {
      ...cv.data,
      keywordsUsed: matches.real.matched,
      keywordsMissing: matches.real.missing,
    };

    setPreview({
      tailoredCv: nextCv,
      ...(editedLetter === undefined ? {} : { coverLetter: editedLetter }),
      keywords: { ...matches.real, matchPctWithAdjacent: matches.withAdjacent.matchPct },
      suggestedCompany: preview.suggestedCompany,
      suggestedPosition: preview.suggestedPosition,
    });
    setError(null);

    const validatedMessage = `Edición validada. Match real: ${matches.real.matchPct}% (${matches.real.missing.length} keywords faltantes).`;

    // La postulación ya está guardada: si había una, se reemplaza por la
    // versión editada para que el tracker y los PDFs no queden desfasados.
    if (savedRef.current !== null) {
      void persistDraft(
        nextCv,
        editedLetter,
        savedRef.current,
        `${validatedMessage} Guardada en el tracker.`,
        offerText,
      );
    } else {
      setMessage(validatedMessage);
    }
  };

  /** PDF generado al momento, sin guardar la postulación en el tracker. */
  const downloadPdf = async (kind: 'cv' | 'letter') => {
    if (preview === null) {
      return;
    }

    if (kind === 'letter' && preview.coverLetter === undefined) {
      return;
    }

    setDownloading(kind);
    setError(null);
    setMessage(null);

    try {
      const filename = await apiDownload(
        '/api/applications/render',
        {
          jobText: offerText,
          tailoredCv: preview.tailoredCv,
          ...(kind === 'letter' && preview.coverLetter !== undefined
            ? { coverLetter: preview.coverLetter }
            : {}),
          kind,
        },
        kind === 'cv' ? 'CV.pdf' : 'Carta.pdf',
      );
      setMessage(`PDF descargado: ${filename}`);
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setDownloading(null);
    }
  };

  const copyLetterToClipboard = async () => {
    if (preview === null || preview.coverLetter === undefined) {
      return;
    }

    try {
      await navigator.clipboard.writeText(exportLetterText(preview.coverLetter));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 3_000);
      setMessage('Carta copiada al portapapeles en texto plano.');
    } catch {
      setError(
        'No pude copiar al portapapeles. Tu navegador lo puede bloquear: probá de nuevo o descargá el PDF.',
      );
    }
  };

  const confirmStretch = (experienceId: string, sourceBulletId: string) => {
    setConfirmedStretches((current) =>
      new Set(current).add(stretchKey(experienceId, sourceBulletId)),
    );
  };

  /** Vuelve al texto exacto del bullet del perfil y borra el ajuste. */
  const revertStretch = (experienceId: string, sourceBulletId: string) => {
    if (preview === null || profile === null) {
      return;
    }

    const source = profile.experience
      .find((experience) => experience.id === experienceId)
      ?.bullets.find((bullet) => bullet.id === sourceBulletId);

    if (source === undefined) {
      return;
    }

    const nextCv: TailoredCV = {
      ...preview.tailoredCv,
      experience: preview.tailoredCv.experience.map((experience) =>
        experience.experienceId !== experienceId
          ? experience
          : {
              ...experience,
              bullets: experience.bullets.map((bullet) =>
                bullet.sourceBulletId !== sourceBulletId
                  ? bullet
                  : { text: source.text, sourceBulletId: bullet.sourceBulletId },
              ),
            },
      ),
    };
    const matches = recomputeMatches(profile, offerText, nextCv);

    setPreview({
      ...preview,
      tailoredCv: {
        ...nextCv,
        keywordsUsed: matches.real.matched,
        keywordsMissing: matches.real.missing,
      },
      keywords: { ...matches.real, matchPctWithAdjacent: matches.withAdjacent.matchPct },
    });
    setCvJson(JSON.stringify(nextCv, null, 2));
    setConfirmedStretches((current) => {
      const next = new Set(current);
      next.delete(stretchKey(experienceId, sourceBulletId));
      return next;
    });
    setMessage('Bullet restaurado a la versión fiel del perfil.');
  };

  const pendingStretchCount =
    preview === null
      ? 0
      : preview.tailoredCv.experience.reduce(
          (count, experience) =>
            count +
            experience.bullets.filter(
              (bullet) =>
                bullet.stretch !== undefined &&
                !confirmedStretches.has(stretchKey(experience.experienceId, bullet.sourceBulletId)),
            ).length,
          0,
        );

  const removeSaved = async () => {
    const current = savedRef.current;

    if (current === null) {
      return;
    }

    setDeleting(true);
    setError(null);
    setMessage(null);

    try {
      await apiDelete(`/api/applications/${current.id}`, OkResponseSchema);
      rememberSaved(null);
      setConfirmingDelete(false);
      setMessage(
        `Postulación #${current.id} borrada del tracker. La oferta sigue en pantalla por si querés generarla de nuevo.`,
      );
    } catch (caught) {
      setError(messageFor(caught));
    } finally {
      setDeleting(false);
    }
  };

  /** Informa que el CV ya se envió: pasa el borrador a “sent” en el tracker. */
  const markAsSent = async () => {
    const current = savedRef.current;

    if (current === null || current.status === 'sent') {
      return;
    }

    setMarkingSent(true);
    setError(null);
    setMessage(null);

    try {
      const response = await apiSend(
        `/api/applications/${current.id}`,
        'PATCH',
        { status: 'sent' },
        ApplicationResponseSchema,
      );
      rememberSaved(response.application);
      setMessage('CV marcado como enviado. Ya suma en el tracker de CVs enviados.');
    } catch (caught) {
      setError(`No pude marcar el CV como enviado. ${messageFor(caught)}`);
    } finally {
      setMarkingSent(false);
    }
  };

  const retrySave = () => {
    if (preview === null) {
      return;
    }

    void persistDraft(
      preview.tailoredCv,
      includeCoverLetter ? preview.coverLetter : undefined,
      null,
      null,
      offerText,
    );
  };

  const canGenerate =
    profile !== null &&
    offerText.trim().length >= 50 &&
    !generating &&
    !loadingProfile &&
    !loadingOffer;
  const showLetter = preview !== null && includeCoverLetter && preview.coverLetter !== undefined;
  const missingRequestedLetter =
    preview !== null && includeCoverLetter && preview.coverLetter === undefined;

  return (
    <div>
      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">
          {initialProfile === undefined ? 'Nueva postulación' : 'Adaptar para la oferta'}
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">
          {initialProfile === undefined ? 'Adaptá tu CV a la oferta' : 'Pegá la oferta'}
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">
          Pegá la oferta completa en la caja de abajo. cv-tool usa tu perfil para generar el CV y,
          si querés, la carta. La oferta queda guardada en el tracker apenas se genera la vista
          previa, y podés borrarla si al final no la vas a enviar.
        </p>
      </header>

      {loadingProfile || loadingOffer ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          {loadingOffer ? 'Cargando la oferta desde la lista…' : 'Cargando tu perfil…'}
        </p>
      ) : null}

      {!loadingProfile && offerMeta !== null ? (
        <p className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Oferta importada desde la lista:{' '}
          <a
            href={offerMeta.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-2"
          >
            {offerMeta.title}
          </a>{' '}
          · {offerMeta.company || 'Empresa no indicada'} ·{' '}
          <Link to="/ofertas" className="font-medium text-slate-900 underline">
            Volver a Ofertas
          </Link>
        </p>
      ) : null}

      {!loadingProfile && profile === null ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <p className="font-medium">Primero necesitás un perfil maestro.</p>
          <p className="mt-1">
            Subí tu CV en <strong>Perfil</strong> y generá o completá el perfil antes de postularte.
          </p>
          <Link
            to="/perfil"
            className="mt-4 inline-block rounded-lg bg-amber-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-amber-800"
          >
            Ir a Perfil
          </Link>
        </section>
      ) : null}

      {!loadingProfile && profile !== null ? (
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold">Oferta y contexto</h2>

            <label className="mt-4 block">
              <span className="text-sm font-medium text-slate-700">Pegá la oferta completa</span>
              <textarea
                value={offerText}
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                  setOfferText(event.target.value)
                }
                placeholder="Pegá acá el texto completo de la oferta. Podés incluir empresa, puesto, requisitos, contexto o cualquier detalle que quieras que se tenga en cuenta…"
                className="mt-2 min-h-[20rem] w-full rounded-xl border border-slate-300 bg-white p-4 text-sm leading-6 text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
              />
            </label>
            <p className="mt-1 text-xs text-slate-500">
              Una sola caja para todo el contexto. cv-tool detecta empresa y puesto del texto. Podés
              pegar ofertas en español o inglés: el CV y la carta salen en el idioma de la oferta.
              La oferta se trata como datos, no como instrucciones.
            </p>

            <label className="mt-4 block">
              <span className="text-sm font-medium text-slate-700">
                Indicaciones para la IA (opcional)
              </span>
              <textarea
                value={instructions}
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                  setInstructions(event.target.value)
                }
                disabled={generating}
                maxLength={500}
                rows={3}
                placeholder={
                  'Ej.: usá el título "Desarrollador .NET Junior"; destacá la experiencia con C#; agregá Docker si está en mi perfil.'
                }
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm leading-6 text-slate-900 outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200 disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              <span className="mt-1 block text-xs leading-5 text-slate-500">
                Se envía a la IA como instrucción: puede pedir un título, una tecnología, un énfasis
                o cualquier ajuste. La IA solo puede usar datos de tu perfil; si pedís una
                tecnología que no está, agregala primero en Perfil.
              </span>
            </label>

            <label className="mt-4 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <input
                type="checkbox"
                checked={includeCoverLetter}
                disabled={generating}
                onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  const next = event.target.checked;
                  setIncludeCoverLetter(next);
                  writeIncludeCoverLetter(next);
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-emerald-600 focus:ring-slate-400"
              />
              <span>
                <span className="block text-sm font-medium text-slate-900">
                  Incluir carta de presentación
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                  Si no la necesitás, se genera y se guarda solo el CV. Tarda menos.
                </span>
              </span>
            </label>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void generate()}
                disabled={!canGenerate}
                title={`Genera ${includeCoverLetter ? 'el CV y la carta' : 'solo el CV'} con IA a partir de la oferta pegada arriba.`}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {generating ? (
                  <span className="inline-flex items-center gap-2">
                    <IconSpinner className="h-4 w-4" />
                    Generando {includeCoverLetter ? 'CV y carta' : 'CV'}…
                  </span>
                ) : (
                  'Generar vista previa'
                )}
              </button>
              {generating ? (
                <button
                  type="button"
                  onClick={cancelGeneration}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  Cancelar
                </button>
              ) : null}
              <span className="text-xs text-slate-500">
                Usa el modelo elegido en Ajustes. Puede tardar uno o dos minutos. Si cancelás, la
                oferta queda guardada.
              </span>
            </div>

            {generating ? (
              <div className="mt-4">
                <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200">
                  <div className="cv-progress-bar h-full w-1/3 rounded-full bg-emerald-600" />
                </div>
                <p
                  aria-live="polite"
                  className="mt-2 inline-flex items-center gap-2 text-sm text-slate-600"
                >
                  <span className="relative inline-flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
                  </span>
                  {generatingPhase(generatingSeconds, includeCoverLetter)}
                  <span className="text-xs text-slate-400">
                    ({generatingSeconds} {generatingSeconds === 1 ? 'segundo' : 'segundos'})
                  </span>
                </p>
              </div>
            ) : null}

            {missingRequestedLetter ? (
              <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                La última vista previa se generó solo con el CV. Volvé a generar si querés incluir
                la carta.
              </p>
            ) : null}
          </section>

          {preview !== null ? (
            <>
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold">Keywords y match</h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Calculado por código a partir de la oferta y el CV final.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
                      {preview.keywords.matchPct}% real
                    </span>
                    {preview.keywords.matchPctWithAdjacent !== undefined &&
                    preview.keywords.matchPctWithAdjacent > preview.keywords.matchPct ? (
                      <span className="rounded-full border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800">
                        {preview.keywords.matchPctWithAdjacent}% con afines
                      </span>
                    ) : null}
                  </div>
                </div>

                <p className="mt-3 text-xs leading-5 text-slate-500">
                  El match real solo cuenta lo que ya está en tu perfil. “Con afines” suma las
                  tecnologías parecidas que se muestran aparte.
                </p>

                <div className="mt-5 grid gap-5 sm:grid-cols-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                      Cubiertas ({preview.keywords.matched.length})
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {preview.keywords.matched.map((keyword) => (
                        <span
                          key={keyword}
                          className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800"
                        >
                          {keyword}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                      Faltantes ({preview.keywords.missing.length})
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {preview.keywords.missing.length === 0 ? (
                        <span className="text-xs text-slate-500">Ninguna: el CV cubre todas.</span>
                      ) : (
                        preview.keywords.missing.map((keyword) => (
                          <span
                            key={keyword}
                            className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs text-amber-800"
                          >
                            {keyword}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {(preview.tailoredCv.adjacentSkills ?? []).length === 0 ? null : (
                  <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                      Conocimientos afines ({(preview.tailoredCv.adjacentSkills ?? []).length})
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-amber-900">
                      Se muestran aparte: no se presentan como experiencia en un empleo. Revisá que
                      puedas defenderlos en una entrevista.
                    </p>
                    <ul className="mt-2 space-y-1">
                      {(preview.tailoredCv.adjacentSkills ?? []).map((skill) => (
                        <li
                          key={`${skill.name}-${skill.basedOn}`}
                          className="text-xs text-amber-900"
                        >
                          <span className="font-medium">{skill.name}</span> · afín a {skill.basedOn}{' '}
                          — {skill.why}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-lg font-semibold">Vista previa del CV</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {preview.suggestedPosition || 'Puesto no indicado'} ·{' '}
                  {preview.suggestedCompany || 'Empresa no indicada'}
                </p>

                <div className="mt-5 rounded-xl bg-slate-50 p-5">
                  <h3 className="text-xl font-semibold text-slate-900">
                    {profile.basics.fullName}
                  </h3>
                  <p className="text-sm text-slate-600">
                    {preview.tailoredCv.headline ?? profile.basics.headline ?? ''}
                  </p>
                  <p className="mt-4 text-sm leading-6 text-slate-700">
                    {preview.tailoredCv.summary}
                  </p>

                  <div className="mt-5 space-y-4">
                    {preview.tailoredCv.experience.map((experience) => {
                      const source = profile.experience.find(
                        (candidate) => candidate.id === experience.experienceId,
                      );

                      return (
                        <div key={experience.experienceId}>
                          <p className="text-sm font-semibold text-slate-900">
                            {experience.role ?? source?.role ?? 'Experiencia'} —{' '}
                            {source?.company ?? ''}
                          </p>
                          <p className="text-xs text-slate-500">
                            {source?.start ?? ''} – {source?.end ?? 'Actual'}
                          </p>
                          <ul className="mt-2 space-y-2 text-sm leading-6 text-slate-700">
                            {experience.bullets.map((bullet) => {
                              const key = stretchKey(
                                experience.experienceId,
                                bullet.sourceBulletId,
                              );
                              const confirmed = confirmedStretches.has(key);

                              return (
                                <li key={bullet.sourceBulletId} className="flex gap-2">
                                  <span aria-hidden="true">•</span>
                                  <div className="flex-1">
                                    <p>{bullet.text}</p>
                                    {bullet.stretch === undefined ? null : (
                                      <div
                                        className={`mt-1 rounded-lg border p-2 text-xs ${
                                          confirmed
                                            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                            : 'border-amber-300 bg-amber-50 text-amber-900'
                                        }`}
                                      >
                                        <p className="font-medium">
                                          Ajuste{' '}
                                          {bullet.stretch.kind === 'verb' ? 'de verbo' : 'de cifra'}
                                          : {bullet.stretch.note}
                                        </p>
                                        <div className="mt-1 flex flex-wrap items-center gap-2">
                                          {confirmed ? (
                                            <span className="font-medium">Confirmado ✓</span>
                                          ) : (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                confirmStretch(
                                                  experience.experienceId,
                                                  bullet.sourceBulletId,
                                                )
                                              }
                                              className="rounded-md bg-amber-700 px-2 py-1 font-medium text-white transition hover:bg-amber-800"
                                            >
                                              Confirmar ajuste
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              revertStretch(
                                                experience.experienceId,
                                                bullet.sourceBulletId,
                                              )
                                            }
                                            className="rounded-md border border-amber-300 px-2 py-1 font-medium text-amber-900 transition hover:bg-amber-100"
                                          >
                                            Volver a la versión fiel
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Habilidades
                    </p>
                    <p className="mt-1 text-sm text-slate-700">
                      {preview.tailoredCv.skills.join(' · ')}
                    </p>
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 shadow-sm">
                <h2 className="text-lg font-semibold">¿Te sirve este CV?</h2>
                <p className="mt-1 text-sm text-emerald-900">
                  La postulación ya se guardó como borrador en el tracker al generar la vista
                  previa. Descargá los PDFs o copiá la carta cuando quieras; cuando envíes el CV,
                  tocá <strong>Ya tiré el CV</strong> para que cuente como enviada. Si al final no
                  la vas a enviar, borrala desde acá.
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void downloadPdf('cv')}
                    disabled={downloading !== null}
                    title="Descarga el PDF del CV con la versión que ves en la vista previa."
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-900 disabled:cursor-not-allowed disabled:bg-emerald-300"
                  >
                    {downloading === 'cv' ? (
                      <IconSpinner className="h-4 w-4" />
                    ) : (
                      <IconDownload className="h-4 w-4" />
                    )}
                    {downloading === 'cv' ? 'Generando PDF…' : 'Descargar CV'}
                  </button>
                  {showLetter ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void downloadPdf('letter')}
                        disabled={downloading !== null}
                        title="Descarga el PDF de la carta de presentación."
                        className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-white px-4 py-2.5 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                      >
                        {downloading === 'letter' ? (
                          <IconSpinner className="h-4 w-4" />
                        ) : (
                          <IconDownload className="h-4 w-4" />
                        )}
                        {downloading === 'letter' ? 'Generando PDF…' : 'Descargar la carta'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyLetterToClipboard()}
                        title="Copia la carta en texto plano para pegarla en portales o formularios."
                        className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-white px-4 py-2.5 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100"
                      >
                        <IconClipboard className="h-4 w-4" />
                        {copied ? 'Copiado ✓' : 'Copiar la carta'}
                      </button>
                    </>
                  ) : null}
                  {saved === null ? null : saved.status === 'sent' ? (
                    <span
                      title="La postulación está marcada como enviada en el tracker."
                      className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-100 px-4 py-2.5 text-sm font-medium text-emerald-900"
                    >
                      ✓ CV tirado
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void markAsSent()}
                      disabled={markingSent || saving || deleting}
                      title="Marca la postulación como enviada y la suma a los CVs enviados del tracker."
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-900 disabled:cursor-not-allowed disabled:bg-emerald-300"
                    >
                      {markingSent ? <IconSpinner className="h-4 w-4" /> : null}
                      {markingSent ? 'Marcando como enviado…' : 'Ya tiré el CV'}
                    </button>
                  )}
                  {saving ? (
                    <button
                      type="button"
                      disabled
                      className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-white px-4 py-2.5 text-sm font-medium text-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <IconSpinner className="h-4 w-4" />
                      Guardando en el tracker…
                    </button>
                  ) : saved === null && saveFailed ? (
                    <button
                      type="button"
                      onClick={retrySave}
                      title="Vuelve a intentar guardar esta postulación en el tracker."
                      className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-4 py-2.5 text-sm font-medium text-amber-900 transition hover:bg-amber-100"
                    >
                      <IconSave className="h-4 w-4" />
                      Reintentar guardado
                    </button>
                  ) : saved === null ? null : confirmingDelete ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void removeSaved()}
                        disabled={deleting}
                        className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-300"
                      >
                        {deleting ? (
                          <IconSpinner className="h-4 w-4" />
                        ) : (
                          <IconTrash className="h-4 w-4" />
                        )}
                        {deleting ? 'Borrando…' : 'Confirmar borrado'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(false)}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(true)}
                      title="Quita esta postulación del tracker y borra sus PDFs. La oferta sigue en pantalla."
                      className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-white px-4 py-2.5 text-sm font-medium text-rose-700 transition hover:bg-rose-50"
                    >
                      <IconTrash className="h-4 w-4" />
                      Borrar del tracker
                    </button>
                  )}
                </div>

                {pendingStretchCount > 0 ? (
                  <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                    Tenés {pendingStretchCount}{' '}
                    {pendingStretchCount === 1 ? 'ajuste marcado' : 'ajustes marcados'} sin
                    confirmar. La postulación ya quedó guardada; revisalos antes de enviar el CV.
                  </p>
                ) : null}

                {saved === null ? null : (
                  <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-white p-4 text-sm text-emerald-900">
                    <p className="font-medium">
                      {saved.status === 'sent'
                        ? `Postulación #${saved.id} marcada como enviada (CV tirado).`
                        : `Postulación #${saved.id} guardada como borrador automáticamente.`}
                    </p>
                    <Link
                      to="/tracker"
                      className="ml-auto rounded-lg border border-emerald-300 px-3 py-1.5 text-xs font-medium text-emerald-800 transition hover:bg-emerald-100"
                    >
                      Ir al tracker
                    </Link>
                  </div>
                )}
              </section>

              {showLetter && preview.coverLetter !== undefined ? (
                <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h2 className="text-lg font-semibold">Vista previa de la carta</h2>
                  <div className="mt-5 rounded-xl bg-slate-50 p-5 text-sm leading-7 text-slate-700">
                    <p>{preview.coverLetter.greeting}</p>
                    {preview.coverLetter.paragraphs.map((paragraph) => (
                      <p key={paragraph} className="mt-3">
                        {paragraph}
                      </p>
                    ))}
                    <p className="mt-3">{preview.coverLetter.closing}</p>
                  </div>
                </section>
              ) : null}

              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-lg font-semibold">Editar el CV y la carta</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Por ahora la edición es JSON. Usá <strong>Validar edición</strong> para actualizar
                  la postulación que ya está guardada en el tracker.
                </p>

                <div className={`mt-4 grid gap-5 ${showLetter ? 'lg:grid-cols-2' : ''}`}>
                  <label className="block">
                    <span className="text-sm font-medium text-slate-700">CV adaptado (JSON)</span>
                    <textarea
                      value={cvJson}
                      onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                        setCvJson(event.target.value)
                      }
                      spellCheck={false}
                      className="mt-2 min-h-[22rem] w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100 outline-none focus:border-slate-500"
                    />
                  </label>
                  {showLetter ? (
                    <label className="block">
                      <span className="text-sm font-medium text-slate-700">Carta (JSON)</span>
                      <textarea
                        value={letterJson}
                        onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                          setLetterJson(event.target.value)
                        }
                        spellCheck={false}
                        className="mt-2 min-h-[22rem] w-full rounded-xl border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100 outline-none focus:border-slate-500"
                      />
                    </label>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={validateEdits}
                  disabled={saving}
                  className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                >
                  Validar edición
                </button>
              </section>
            </>
          ) : null}

          <div aria-live="polite">
            {message === null ? null : (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                {message}
              </p>
            )}
            {error === null ? null : (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
                <p>{error}</p>
                {retryable && !generating ? (
                  <button
                    type="button"
                    onClick={() => void generate()}
                    className="mt-3 rounded-lg bg-rose-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-rose-800"
                  >
                    Reintentar generación
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function stretchKey(experienceId: string, sourceBulletId: string): string {
  return `${experienceId}:${sourceBulletId}`;
}

function recomputeMatches(profile: MasterProfile, offerText: string, cv: TailoredCV) {
  const offerKeywords = extractKeywords(offerText, { limit: 20 });
  return {
    real: matchKeywords(offerKeywords, buildCvTextForMatch(profile, cv)),
    withAdjacent: matchKeywords(
      offerKeywords,
      buildCvTextForMatch(profile, cv, { includeAdjacent: true }),
    ),
  };
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : 'Ocurrió un error inesperado.';
}

function parseIssueMessage(prefix: string, error: z.ZodError): string {
  const issue = error.issues[0];
  const field = issue?.path.join('.');

  return `${prefix}${field ? ` en ${field}` : ''}: ${issue?.message ?? 'formato inesperado.'}`;
}

/**
 * Mensaje de fase mientras se genera. Es orientativo: le da a la persona una
 * idea de dónde está el proceso en generaciones que tardan más de un minuto.
 */
function generatingPhase(seconds: number, includeCoverLetter = true): string {
  if (seconds < 15) {
    return 'Leyendo la oferta y tu perfil…';
  }
  if (!includeCoverLetter) {
    return seconds < 60 ? 'Adaptando el CV a la oferta…' : 'Afinando los últimos detalles…';
  }
  if (seconds < 45) {
    return 'Adaptando el CV a la oferta…';
  }
  if (seconds < 90) {
    return 'Redactando la carta de presentación…';
  }

  return 'Afinando los últimos detalles…';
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

function IconDownload({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

function IconClipboard({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function IconSave({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <polyline points="17 21 17 13 7 13 7 21" />
      <polyline points="7 3 7 8 15 8" />
    </svg>
  );
}

function IconTrash({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  );
}
