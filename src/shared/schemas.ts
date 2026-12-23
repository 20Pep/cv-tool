import { z } from 'zod';

export const LinkSchema = z.object({
  label: z.string(),
  url: z.string(),
});

export const MasterProfile = z.object({
  basics: z.object({
    fullName: z.string(),
    headline: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    location: z.string().optional(),
    links: z.array(LinkSchema).default([]),
  }),
  summary: z.string().optional(),
  letterOutline: z.string().optional(),
  experience: z.array(
    z.object({
      id: z.string(),
      company: z.string(),
      role: z.string(),
      start: z.string(),
      end: z.string().nullable(),
      location: z.string().optional(),
      bullets: z.array(
        z.object({
          id: z.string(),
          text: z.string(),
        }),
      ),
    }),
  ),
  education: z
    .array(
      z.object({
        institution: z.string(),
        degree: z.string(),
        start: z.string().optional(),
        end: z.string().optional(),
      }),
    )
    .default([]),
  skills: z.array(
    z.object({
      name: z.string(),
      category: z.string().optional(),
    }),
  ),
  /**
   * Tecnologías que la persona tocó pero no domina. Sirven solo como base
   * declarada para una skill afín; nunca se presentan como skills propias.
   */
  familiarSkills: z.array(z.string()).default([]),
  projects: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string(),
        url: z.string().optional(),
        tech: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  certifications: z
    .array(
      z.object({
        name: z.string(),
        issuer: z.string().optional(),
        year: z.string().optional(),
      }),
    )
    .default([]),
  languages: z
    .array(
      z.object({
        name: z.string(),
        level: z.string().optional(),
      }),
    )
    .default([]),
});

export type MasterProfile = z.infer<typeof MasterProfile>;

/**
 * Ajuste declarado por la IA: el único tipo de mejora que puede ir más allá de
 * una reescritura fiel. El código verifica el rango de las cifras; el verbo
 * queda a la vista para que la persona lo confirme.
 */
export const StretchKind = z.enum(['verb', 'number']);

export type StretchKind = z.infer<typeof StretchKind>;

export const BulletStretch = z
  .object({
    kind: StretchKind,
    note: z.string().min(1).max(200),
  })
  .strict();

export type BulletStretch = z.infer<typeof BulletStretch>;

export const AdjacentSkill = z
  .object({
    name: z.string().min(1),
    basedOn: z.string().min(1),
    why: z.string().min(1).max(200),
  })
  .strict();

export type AdjacentSkill = z.infer<typeof AdjacentSkill>;

export const TailoredCV = z
  .object({
    summary: z.string(),
    headline: z.string().optional(),
    experience: z.array(
      z.object({
        experienceId: z.string(),
        role: z.string().optional(),
        bullets: z.array(
          z.object({
            text: z.string(),
            sourceBulletId: z.string(),
            stretch: BulletStretch.optional(),
          }),
        ),
      }),
    ),
    skills: z.array(z.string()),
    adjacentSkills: z.array(AdjacentSkill).optional(),
    keywordsUsed: z.array(z.string()),
    keywordsMissing: z.array(z.string()),
  })
  .strict();

export type TailoredCV = z.infer<typeof TailoredCV>;

export const CoverLetter = z
  .object({
    greeting: z.string(),
    paragraphs: z.array(z.string()).min(2).max(5),
    closing: z.string(),
  })
  .strict();

export type CoverLetter = z.infer<typeof CoverLetter>;

export const HealthResponse = z.object({
  status: z.literal('ok'),
  version: z.string(),
  database: z.literal('ok'),
  uptimeSeconds: z.number().int().nonnegative(),
});

export type HealthResponse = z.infer<typeof HealthResponse>;

export const Fidelity = z.enum(['strict', 'enhanced']);

export type Fidelity = z.infer<typeof Fidelity>;

export const LLMSettings = z
  .object({
    provider: z.string().min(1),
    model: z.string().min(1),
    variant: z.string().min(1).optional(),
    /** `enhanced` permite ajustes marcados; `strict` exige fidelidad total. */
    fidelity: Fidelity.optional(),
  })
  .strict();

export type LLMSettings = z.infer<typeof LLMSettings>;

export const DEFAULT_LLM_SETTINGS: LLMSettings = {
  provider: 'opencode-go',
  model: 'deepseek-v4.1-flash',
  variant: 'low',
  fidelity: 'enhanced',
};

export const LLMModelInfo = z.object({
  provider: z.string(),
  model: z.string(),
  name: z.string().optional(),
  variants: z.array(z.string()).default([]),
  isFree: z.boolean().optional(),
});

export type LLMModelInfo = z.infer<typeof LLMModelInfo>;

export const ProviderInfo = z.object({
  id: z.string(),
  name: z.string(),
  available: z.boolean(),
  version: z.string().optional(),
  error: z.string().optional(),
});

export type ProviderInfo = z.infer<typeof ProviderInfo>;

export const ProvidersResponse = z.object({
  provider: ProviderInfo,
  models: z.array(LLMModelInfo),
  current: LLMSettings,
});

export type ProvidersResponse = z.infer<typeof ProvidersResponse>;

export const SettingsResponse = z.object({
  llm: LLMSettings,
});

export type SettingsResponse = z.infer<typeof SettingsResponse>;

export const SettingsUpdate = z
  .object({
    llm: LLMSettings,
  })
  .strict();

export type SettingsUpdate = z.infer<typeof SettingsUpdate>;

export const TestConnectionRequest = z
  .object({
    provider: z.string().min(1),
    model: z.string().min(1),
    variant: z.string().min(1).optional(),
  })
  .strict();

export type TestConnectionRequest = z.infer<typeof TestConnectionRequest>;

export const TestConnectionResponse = z.union([
  z.object({
    ok: z.literal(true),
    text: z.string(),
    latencyMs: z.number().int().nonnegative(),
    version: z.string().optional(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.string(),
    kind: z.string().optional(),
  }),
]);

export type TestConnectionResponse = z.infer<typeof TestConnectionResponse>;

export const DocumentKind = z.enum(['cv', 'portfolio', 'presentation', 'certificate', 'other']);

export type DocumentKind = z.infer<typeof DocumentKind>;

export const DocumentInfo = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  kind: DocumentKind,
  createdAt: z.string(),
});

export type DocumentInfo = z.infer<typeof DocumentInfo>;

export const DocumentsResponse = z.object({
  documents: z.array(DocumentInfo),
});

export type DocumentsResponse = z.infer<typeof DocumentsResponse>;

export const UploadDocumentResponse = z.object({
  document: DocumentInfo,
});

export type UploadDocumentResponse = z.infer<typeof UploadDocumentResponse>;

export const DeleteResponse = z.object({
  ok: z.literal(true),
});

export type DeleteResponse = z.infer<typeof DeleteResponse>;

export const ProfileResponse = z.object({
  profile: MasterProfile.nullable(),
  version: z.number().int().nonnegative().nullable(),
  updatedAt: z.string().nullable(),
});

export type ProfileResponse = z.infer<typeof ProfileResponse>;

export const ProfileSaveRequest = z
  .object({
    profile: MasterProfile,
  })
  .strict();

export type ProfileSaveRequest = z.infer<typeof ProfileSaveRequest>;

export const GenerateProfileResponse = z.object({
  profile: MasterProfile,
});

export type GenerateProfileResponse = z.infer<typeof GenerateProfileResponse>;

export const KeywordMatch = z.object({
  keywords: z.array(z.string()),
  matched: z.array(z.string()),
  missing: z.array(z.string()),
  matchPct: z.number().min(0).max(100),
  /** Match contando también las skills afines declaradas (más honesto que mezclarlas). */
  matchPctWithAdjacent: z.number().min(0).max(100).optional(),
});

export type KeywordMatch = z.infer<typeof KeywordMatch>;

export const PreviewApplicationRequest = z
  .object({
    offerText: z.string().min(50, 'La oferta es demasiado corta.'),
    draftText: z.string().optional(),
    url: z.string().optional(),
    /** Si es false, se genera solo el CV (sin carta). */
    includeCoverLetter: z.boolean().optional(),
    /** Indicaciones libres para la IA (título, tecnologías, énfasis, etc.). */
    instructions: z.string().max(500).optional(),
  })
  .strict();

export type PreviewApplicationRequest = z.infer<typeof PreviewApplicationRequest>;

export const PreviewApplicationResponse = z.object({
  tailoredCv: TailoredCV,
  coverLetter: CoverLetter.optional(),
  keywords: KeywordMatch,
  suggestedCompany: z.string(),
  suggestedPosition: z.string(),
});

export type PreviewApplicationResponse = z.infer<typeof PreviewApplicationResponse>;

export const ApplicationStatus = z.enum([
  'draft',
  'sent',
  'in_process',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn',
]);

export type ApplicationStatus = z.infer<typeof ApplicationStatus>;

export const CreateApplicationRequest = z
  .object({
    company: z.string().optional(),
    position: z.string().optional(),
    url: z.string().optional(),
    jobText: z.string().min(50, 'La oferta es demasiado corta.'),
    tailoredCv: TailoredCV,
    coverLetter: CoverLetter.optional(),
  })
  .strict();

export type CreateApplicationRequest = z.infer<typeof CreateApplicationRequest>;

export const RenderPdfRequest = CreateApplicationRequest.extend({
  kind: z.enum(['cv', 'letter']),
});

export type RenderPdfRequest = z.infer<typeof RenderPdfRequest>;

export const ExportApplicationsRequest = z
  .object({
    ids: z.array(z.number().int().positive()).max(5000).optional(),
  })
  .strict();

export type ExportApplicationsRequest = z.infer<typeof ExportApplicationsRequest>;

export const SystemInfoResponse = z.object({
  dataDir: z.string(),
  dbPath: z.string(),
  version: z.string(),
  isDev: z.boolean(),
});

export type SystemInfoResponse = z.infer<typeof SystemInfoResponse>;

/**
 * Datos para vincular el frontend público con esta instancia local. Solo se
 * sirve autenticado (cookie local o bearer token).
 */
export const PairingResponse = z.object({
  token: z.string(),
  port: z.number().int().positive(),
  allowedOrigins: z.array(z.string()),
});

export type PairingResponse = z.infer<typeof PairingResponse>;

export const ApplicationInfo = z.object({
  id: z.number().int().positive(),
  company: z.string(),
  position: z.string(),
  url: z.string().nullable(),
  status: ApplicationStatus,
  sentAt: z.string().nullable(),
  matchPct: z.number().nullable(),
  missingKeywords: z.array(z.string()),
  cvPath: z.string().nullable(),
  letterPath: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ApplicationInfo = z.infer<typeof ApplicationInfo>;

export const ApplicationResponse = z.object({
  application: ApplicationInfo,
});

export type ApplicationResponse = z.infer<typeof ApplicationResponse>;

export const ApplicationsResponse = z.object({
  applications: z.array(ApplicationInfo),
});

export type ApplicationsResponse = z.infer<typeof ApplicationsResponse>;

export const StatusHistoryEntry = z.object({
  id: z.number().int().positive(),
  status: ApplicationStatus,
  changedAt: z.string(),
  note: z.string().nullable(),
});

export type StatusHistoryEntry = z.infer<typeof StatusHistoryEntry>;

export const ApplicationDetail = ApplicationInfo.extend({
  jobText: z.string(),
});

export type ApplicationDetail = z.infer<typeof ApplicationDetail>;

export const ApplicationDetailResponse = z.object({
  application: ApplicationDetail,
  history: z.array(StatusHistoryEntry),
});

export type ApplicationDetailResponse = z.infer<typeof ApplicationDetailResponse>;

export const UpdateApplicationRequest = z
  .object({
    status: ApplicationStatus.optional(),
    notes: z.string().optional(),
    url: z.string().optional(),
    company: z.string().min(1).optional(),
    position: z.string().min(1).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'No hay cambios para guardar.',
  });

export type UpdateApplicationRequest = z.infer<typeof UpdateApplicationRequest>;

// ---------------------------------------------------------------------------
// Búsqueda de ofertas laborales
// ---------------------------------------------------------------------------

export const JobPortal = z.enum(['computrabajo', 'linkedin', 'indeed']);

export type JobPortal = z.infer<typeof JobPortal>;

export const WorkModality = z.enum(['remote', 'hybrid', 'onsite']);

export type WorkModality = z.infer<typeof WorkModality>;

export const JobOfferStatus = z.enum(['new', 'saved', 'discarded']);

export type JobOfferStatus = z.infer<typeof JobOfferStatus>;

export const JobSearchCriteria = z
  .object({
    /** Texto que se envía como consulta a los portales (ej.: "Programador"). */
    query: z.string().trim().min(2, 'La búsqueda debe tener al menos 2 caracteres.').max(80),
    /** Las ofertas se listan si contienen al menos una de estas palabras clave. */
    keywords: z
      .array(z.string().trim().min(1).max(60))
      .min(1, 'Agregá al menos una palabra clave.')
      .max(30),
    location: z.string().trim().min(2, 'Indicá una ubicación.').max(100),
    modalities: z.array(WorkModality).min(1, 'Elegí al menos una modalidad.'),
    portals: z.array(JobPortal).min(1, 'Elegí al menos un portal.'),
    /** Antigüedad máxima de las ofertas, en horas (1 a 720 = 30 días). */
    maxAgeHours: z.number().int().min(1).max(720),
  })
  .strict();

export type JobSearchCriteria = z.infer<typeof JobSearchCriteria>;

export const DEFAULT_JOB_SEARCH_CRITERIA: JobSearchCriteria = {
  query: 'Programador',
  keywords: ['Programador', 'Desarrollador', 'JR', 'Junior', 'Semi senior', 'SSR'],
  location: 'CABA y GBA',
  modalities: ['remote', 'hybrid', 'onsite'],
  portals: ['computrabajo', 'linkedin', 'indeed'],
  maxAgeHours: 168,
};

export const PortalSearchResult = z.object({
  portal: JobPortal,
  searchUrls: z.array(z.string()),
  found: z.number().int().nonnegative(),
  listed: z.number().int().nonnegative(),
  added: z.number().int().nonnegative(),
  updated: z.number().int().nonnegative(),
  error: z.string().nullable(),
  detailWarning: z.string().nullable().optional(),
  durationMs: z.number().int().nonnegative(),
});

export type PortalSearchResult = z.infer<typeof PortalSearchResult>;

export const JobSearchRun = z.object({
  startedAt: z.string(),
  finishedAt: z.string(),
  status: z.enum(['ok', 'partial', 'error']),
  criteria: JobSearchCriteria,
  portals: z.array(PortalSearchResult),
});

export type JobSearchRun = z.infer<typeof JobSearchRun>;

export const JobSearchState = z.object({
  running: z.boolean(),
  startedAt: z.string().nullable(),
  currentPortal: JobPortal.nullable(),
  completedPortals: z.array(PortalSearchResult),
  lastRun: JobSearchRun.nullable(),
  profileReady: z.boolean(),
});

export type JobSearchState = z.infer<typeof JobSearchState>;

export const JobOfferInfo = z.object({
  id: z.number().int().positive(),
  source: JobPortal,
  sourceId: z.string().nullable(),
  url: z.string(),
  title: z.string(),
  company: z.string(),
  location: z.string(),
  modalities: z.array(WorkModality),
  descriptionPreview: z.string(),
  postedText: z.string().nullable(),
  matchPct: z.number().min(0).max(100),
  matchedKeywords: z.array(z.string()),
  status: JobOfferStatus,
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
});

export type JobOfferInfo = z.infer<typeof JobOfferInfo>;

export const JobOfferDetail = JobOfferInfo.extend({
  description: z.string(),
});

export type JobOfferDetail = z.infer<typeof JobOfferDetail>;

export const JobOffersResponse = z.object({
  offers: z.array(JobOfferInfo),
  criteria: JobSearchCriteria,
  search: JobSearchState,
});

export type JobOffersResponse = z.infer<typeof JobOffersResponse>;

export const JobSearchStatusResponse = z.object({
  criteria: JobSearchCriteria,
  search: JobSearchState,
});

export type JobSearchStatusResponse = z.infer<typeof JobSearchStatusResponse>;

export const JobOfferResponse = z.object({
  offer: JobOfferDetail,
});

export type JobOfferResponse = z.infer<typeof JobOfferResponse>;

/** Agrega una oferta al tracker como borrador, sin generar CV ni carta. */
export const TrackOfferResponse = z.object({
  application: ApplicationInfo,
  offer: JobOfferInfo,
  alreadyTracked: z.boolean(),
});

export type TrackOfferResponse = z.infer<typeof TrackOfferResponse>;

export const StartJobSearchRequest = z
  .object({
    criteria: JobSearchCriteria,
  })
  .strict();

export type StartJobSearchRequest = z.infer<typeof StartJobSearchRequest>;

export const StartJobSearchResponse = z.object({
  started: z.boolean(),
  search: JobSearchState,
});

export type StartJobSearchResponse = z.infer<typeof StartJobSearchResponse>;

export const UpdateJobOfferRequest = z
  .object({
    status: JobOfferStatus,
  })
  .strict();

export type UpdateJobOfferRequest = z.infer<typeof UpdateJobOfferRequest>;

export const UpdateJobOfferResponse = z.object({
  offer: JobOfferInfo,
});

export type UpdateJobOfferResponse = z.infer<typeof UpdateJobOfferResponse>;

export const PortalSessionStatus = z.object({
  portal: JobPortal,
  loginOpen: z.boolean(),
  lastLoginAt: z.string().nullable(),
});

export type PortalSessionStatus = z.infer<typeof PortalSessionStatus>;

export const BrowserProfileMode = z.enum(['dedicated', 'personal']);

export type BrowserProfileMode = z.infer<typeof BrowserProfileMode>;

export const PortalSessionsResponse = z.object({
  sessions: z.array(PortalSessionStatus),
  profileMode: BrowserProfileMode,
  personalChromeAvailable: z.boolean(),
});

export type PortalSessionsResponse = z.infer<typeof PortalSessionsResponse>;

export const UpdatePortalSessionSettingsRequest = z
  .object({
    profileMode: BrowserProfileMode,
  })
  .strict();

export type UpdatePortalSessionSettingsRequest = z.infer<typeof UpdatePortalSessionSettingsRequest>;
