import type { FastifyInstance } from 'fastify';
import { buildProfileTextForMatch } from '../../shared/cvText.js';
import { scoreOfferAgainstProfile } from '../../shared/jobSearch.js';
import type { JobOfferDetail, JobOfferInfo } from '../../shared/schemas.js';
import {
  JobOfferStatus,
  JobPortal,
  StartJobSearchRequest,
  UpdatePortalSessionSettingsRequest,
} from '../../shared/schemas.js';
import { createApplication, listApplications } from '../applications.js';
import type { AppDatabase } from '../db.js';
import { detectOfferMeta } from '../generate/tailor.js';
import { getJobOffer, listJobOffers, updateJobOfferStatus } from '../jobs/repository.js';
import { PortalScrapeError } from '../jobs/scrapers/types.js';
import { type JobSearchService, JobSearchServiceError } from '../jobs/service.js';
import { getStoredProfile } from '../profile/repository.js';

export function registerOfferRoutes(
  app: FastifyInstance,
  db: AppDatabase,
  service: JobSearchService,
): void {
  app.get('/api/offers', async (request, reply) => {
    const query = request.query as { status?: string; source?: string };
    let status: JobOfferStatus | undefined;
    let source: JobPortal | undefined;

    if (query.status !== undefined && query.status.length > 0 && query.status !== 'all') {
      const parsed = JobOfferStatus.safeParse(query.status);

      if (!parsed.success) {
        return reply.code(400).send({ error: 'El estado del filtro no es válido.' });
      }

      status = parsed.data;
    }

    if (query.source !== undefined && query.source.length > 0) {
      const parsed = JobPortal.safeParse(query.source);

      if (!parsed.success) {
        return reply.code(400).send({ error: 'El portal del filtro no es válido.' });
      }

      source = parsed.data;
    }

    return {
      offers: listJobOffers(db, {
        ...(status === undefined ? {} : { status }),
        ...(source === undefined ? {} : { source }),
      }),
      criteria: service.getCriteria(),
      search: service.getState(),
    };
  });

  app.get('/api/offers/search/status', async () => ({
    criteria: service.getCriteria(),
    search: service.getState(),
  }));

  app.get('/api/offers/sessions', async () => ({
    sessions: service.getPortalSessions(),
    ...service.getBrowserProfileSettings(),
  }));

  app.put('/api/offers/sessions/settings', async (request, reply) => {
    const parsed = UpdatePortalSessionSettingsRequest.safeParse(request.body);

    if (!parsed.success) {
      return reply.code(400).send({ error: 'El modo de perfil de Chrome no es válido.' });
    }

    try {
      service.setBrowserProfileMode(parsed.data.profileMode);
      return {
        sessions: service.getPortalSessions(),
        ...service.getBrowserProfileSettings(),
      };
    } catch (error) {
      if (error instanceof JobSearchServiceError) {
        return reply.code(400).send({ error: error.message });
      }

      throw error;
    }
  });

  app.post('/api/offers/sessions/:portal/login', async (request, reply) => {
    const portal = (request.params as { portal?: string }).portal;

    if (portal !== 'linkedin' && portal !== 'indeed') {
      return reply.code(400).send({
        error:
          portal === 'computrabajo'
            ? 'Computrabajo se consulta sin iniciar sesión.'
            : 'El portal de la sesión no es válido.',
      });
    }

    try {
      await service.openPortalLogin(portal);
      return {
        sessions: service.getPortalSessions(),
        ...service.getBrowserProfileSettings(),
      };
    } catch (error) {
      if (error instanceof JobSearchServiceError) {
        return reply.code(400).send({ error: error.message });
      }

      if (error instanceof PortalScrapeError) {
        return reply.code(502).send({ error: error.message });
      }

      throw error;
    }
  });

  app.post('/api/offers/search', async (request, reply) => {
    const parsed = StartJobSearchRequest.safeParse(request.body);

    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return reply.code(400).send({
        error: `Los criterios de búsqueda no son válidos: ${issue?.message ?? 'revisalos.'}`,
      });
    }

    try {
      const result = await service.startSearch(parsed.data.criteria);
      return { started: result.started, search: service.getState() };
    } catch (error) {
      if (error instanceof JobSearchServiceError) {
        return reply.code(400).send({ error: error.message });
      }

      throw error;
    }
  });

  app.get('/api/offers/:id', async (request, reply) => {
    const id = parseId((request.params as { id?: string }).id);

    if (id === null) {
      return reply.code(400).send({ error: 'La oferta no es válida.' });
    }

    const offer = getJobOffer(db, id);

    if (offer === null) {
      return reply.code(404).send({ error: 'La oferta no existe.' });
    }

    return { offer };
  });

  app.patch('/api/offers/:id', async (request, reply) => {
    const id = parseId((request.params as { id?: string }).id);

    if (id === null) {
      return reply.code(400).send({ error: 'La oferta no es válida.' });
    }

    const parsed = request.body as { status?: unknown } | null;
    const status = JobOfferStatus.safeParse(parsed?.status);

    if (!status.success) {
      return reply.code(400).send({ error: 'El estado de la oferta no es válido.' });
    }

    const updated = updateJobOfferStatus(db, id, status.data);

    if (updated === null) {
      return reply.code(404).send({ error: 'La oferta no existe.' });
    }

    return { offer: withoutDescription(updated) };
  });

  app.post('/api/offers/:id/tracker', async (request, reply) => {
    const id = parseId((request.params as { id?: string }).id);

    if (id === null) {
      return reply.code(400).send({ error: 'La oferta no es válida.' });
    }

    const offer = getJobOffer(db, id);

    if (offer === null) {
      return reply.code(404).send({ error: 'La oferta no existe.' });
    }

    const tracked = listApplications(db).find(
      (application) => application.url !== null && application.url === offer.url,
    );
    const updatedOffer = updateJobOfferStatus(db, id, 'saved') ?? offer;

    if (tracked !== undefined) {
      return {
        application: tracked,
        offer: withoutDescription(updatedOffer),
        alreadyTracked: true,
      };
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
    const jobText = `${header}\n\n${offer.description}`.trim();
    const meta = detectOfferMeta(jobText);
    const company = offer.company.trim() || meta.suggestedCompany || 'Empresa no indicada';
    const position = offer.title.trim() || meta.suggestedPosition || 'Puesto no indicado';
    const stored = getStoredProfile(db);
    let matchPct = Math.round(offer.matchPct);
    let missingKeywords: string[] = [];

    if (stored !== null) {
      const score = scoreOfferAgainstProfile(
        [offer.title, offer.company, offer.location, offer.description]
          .filter((part) => part.length > 0)
          .join('\n'),
        buildProfileTextForMatch(stored.profile),
      );
      matchPct = score.matchPct;
      missingKeywords = score.missing;
    }

    const created = createApplication(db, {
      company,
      position,
      url: offer.url,
      jobText,
      matchPct,
      missingKeywords,
      cvPath: null,
      letterPath: null,
      tailoredJson: '',
    });
    const { jobText: _jobText, tailoredJson: _tailoredJson, ...application } = created;

    return reply.code(201).send({
      application,
      offer: withoutDescription(updatedOffer),
      alreadyTracked: false,
    });
  });
}

function parseId(raw: string | undefined): number | null {
  const id = Number(raw);

  return Number.isInteger(id) && id > 0 ? id : null;
}

function withoutDescription(offer: JobOfferDetail): JobOfferInfo {
  const {
    id,
    source,
    sourceId,
    url,
    title,
    company,
    location,
    modalities,
    descriptionPreview,
    postedText,
    matchPct,
    matchedKeywords,
    status,
    firstSeenAt,
    lastSeenAt,
  } = offer;

  return {
    id,
    source,
    sourceId,
    url,
    title,
    company,
    location,
    modalities,
    descriptionPreview,
    postedText,
    matchPct,
    matchedKeywords,
    status,
    firstSeenAt,
    lastSeenAt,
  };
}
