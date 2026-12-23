import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildProfileTextForMatch } from '../src/shared/cvText.js';
import {
  buildPortalSearchUrls,
  detectModalities,
  findMatchedKeywords,
  isAllowedOfferUrl,
  keywordsToInput,
  locationMatches,
  matchesKeyword,
  modalityMatches,
  offerMatchesCriteria,
  parseKeywordsInput,
  scoreOfferAgainstProfile,
} from '../src/shared/jobSearch.js';
import { DEFAULT_JOB_SEARCH_CRITERIA, MasterProfile } from '../src/shared/schemas.js';

const profile = MasterProfile.parse(JSON.parse(readFileSync('fixtures/profile.json', 'utf8')));

describe('búsqueda de ofertas: funciones puras', () => {
  it('parsea y deduplica palabras clave separadas por coma o salto de línea', () => {
    expect(parseKeywordsInput(' Programador, JR; semi senior\nprogramadora,jr ')).toEqual([
      'Programador',
      'JR',
      'semi senior',
      'programadora',
    ]);
    expect(parseKeywordsInput(' , , ')).toEqual([]);
    expect(keywordsToInput(['Programador', 'JR'])).toBe('Programador, JR');
  });

  it('hace match por token completo y con alias de seniority y rol', () => {
    expect(matchesKeyword('Buscamos Programadora Junior', 'Programador')).toBe(true);
    expect(matchesKeyword('Buscamos Programadora Junior', 'JR')).toBe(true);
    expect(matchesKeyword('Desarrollador Semi-senior', 'SSR')).toBe(true);
    expect(matchesKeyword('Full Stack Developer', 'Desarrollador')).toBe(true);
    expect(matchesKeyword('Desarrollador Backend', 'Developer')).toBe(true);
    expect(matchesKeyword('Programmer Analyst', 'Programador')).toBe(true);
    expect(matchesKeyword('Desarrollador JavaScript', 'Java')).toBe(false);
    expect(matchesKeyword('Desarrollador Java', 'Java')).toBe(true);
    expect(findMatchedKeywords('Programador semi senior', ['JR', 'Semi senior', 'PHP'])).toEqual([
      'Semi senior',
    ]);
  });

  it('acepta localidades de CABA y GBA aunque la tarjeta no diga “Buenos Aires”', () => {
    expect(locationMatches('Pilar', [], 'CABA y GBA')).toBe(true);
    expect(locationMatches('San Miguel (Hybrid)', ['hybrid'], 'CABA y GBA')).toBe(true);
    expect(locationMatches('Palermo', ['onsite'], 'CABA y GBA')).toBe(true);
    expect(locationMatches('Córdoba', ['onsite'], 'CABA y GBA')).toBe(false);
    expect(locationMatches('Córdoba', ['remote'], 'CABA y GBA')).toBe(true);
  });

  it('detecta modalidades declaradas en el texto', () => {
    expect(detectModalities('Presencial y remoto')).toEqual(['remote', 'onsite']);
    expect(detectModalities('Híbrido (2 días en oficina)')).toEqual(['hybrid']);
    expect(detectModalities('Sin datos de modalidad')).toEqual([]);
    expect(modalityMatches([], ['remote', 'hybrid', 'onsite'])).toBe(true);
    expect(modalityMatches([], ['remote'])).toBe(false);
    expect(modalityMatches(['hybrid'], ['remote', 'hybrid'])).toBe(true);
    expect(modalityMatches(['onsite'], ['remote'])).toBe(false);
  });

  it('filtra ofertas por al menos una palabra clave y modalidad', () => {
    const result = offerMatchesCriteria(
      {
        title: 'Programador PHP',
        description: 'Trabajo remoto con Laravel.',
        location: 'San Miguel, Buenos Aires-GBA',
        modalities: [],
      },
      {
        keywords: ['Programador', 'Semi senior'],
        modalities: ['remote'],
        location: 'CABA y GBA',
      },
    );

    expect(result.listed).toBe(true);
    expect(result.matchedKeywords).toEqual(['Programador']);
    expect(result.modalities).toEqual(['remote']);

    const excluded = offerMatchesCriteria(
      {
        title: 'Analista contable',
        description: 'Trabajo presencial.',
        location: 'Capital Federal',
        modalities: [],
      },
      {
        keywords: ['Programador'],
        modalities: ['remote', 'hybrid', 'onsite'],
        location: 'CABA y GBA',
      },
    );

    expect(excluded.listed).toBe(false);

    const otherProvince = offerMatchesCriteria(
      {
        title: 'Programador',
        description: 'Trabajo presencial.',
        location: 'Rosario, Santa Fe',
        modalities: ['onsite'],
      },
      {
        keywords: ['Programador'],
        modalities: ['remote', 'hybrid', 'onsite'],
        location: 'CABA y GBA',
      },
    );

    expect(otherProvince.listed).toBe(false);

    const remoteFromElsewhere = offerMatchesCriteria(
      {
        title: 'Programador',
        description: 'Trabajo 100% remoto.',
        location: 'Córdoba, Córdoba',
        modalities: ['remote'],
      },
      {
        keywords: ['Programador'],
        modalities: ['remote', 'hybrid', 'onsite'],
        location: 'CABA y GBA',
      },
    );

    expect(remoteFromElsewhere.listed).toBe(true);
  });

  it('calcula afinidad determinística contra el texto del perfil', () => {
    const profileText = buildProfileTextForMatch(profile);

    expect(profileText).toContain('SQL');
    expect(profileText).toContain('Power BI');

    const high = scoreOfferAgainstProfile(
      'Requisitos:\nSQL, Power BI, Excel y limpieza de datos para reporting.',
      profileText,
    );
    const low = scoreOfferAgainstProfile('Requisitos:\nPHP, Laravel, MySQL y Docker.', profileText);

    expect(high.matchPct).toBeGreaterThan(low.matchPct);
    expect(high.matchPct).toBeGreaterThan(50);
  });

  it('solo acepta URLs http(s) de los dominios de los portales', () => {
    expect(
      isAllowedOfferUrl('computrabajo', 'https://ar.computrabajo.com/ofertas-de-trabajo/x'),
    ).toBe(true);
    expect(isAllowedOfferUrl('linkedin', 'https://ar.linkedin.com/jobs/view/123')).toBe(true);
    expect(isAllowedOfferUrl('indeed', 'https://ar.indeed.com/viewjob?jk=abc')).toBe(true);
    expect(isAllowedOfferUrl('indeed', 'javascript:alert(1)')).toBe(false);
    expect(isAllowedOfferUrl('computrabajo', 'https://evil.example/oferta')).toBe(false);
    expect(isAllowedOfferUrl('linkedin', 'https://linkedin.com.evil.example/jobs/view/1')).toBe(
      false,
    );
  });

  it('arma links de búsqueda por portal con ubicación y modalidad', () => {
    const urls = buildPortalSearchUrls(DEFAULT_JOB_SEARCH_CRITERIA);

    expect(urls.computrabajo).toHaveLength(2);
    expect(urls.computrabajo[0]).toContain('/trabajo-de-programador-en-capital-federal');
    expect(urls.computrabajo[1]).toContain('/trabajo-de-programador-en-buenos-aires');
    expect(urls.linkedin[0]).toContain('keywords=Programador');
    expect(urls.linkedin[0]).toContain('location=Buenos+Aires%2C+Argentina');
    expect(urls.linkedin[0]).toContain('f_TPR=r604800');
    expect(urls.indeed[0]).toContain('q=Programador');
    expect(urls.indeed[0]).toContain('l=Buenos+Aires');
    expect(urls.indeed[0]).toContain('fromage=7');

    const remoteOnly = buildPortalSearchUrls({
      ...DEFAULT_JOB_SEARCH_CRITERIA,
      location: 'Rosario',
      modalities: ['remote'],
      maxAgeHours: 24,
    });

    expect(remoteOnly.computrabajo[0]).toContain('/trabajo-de-programador-en-rosario');
    expect(remoteOnly.linkedin[0]).toContain('f_WT=2');
    expect(remoteOnly.linkedin[0]).toContain('f_TPR=r86400');
    expect(remoteOnly.indeed[0]).toContain('l=Rosario');
    expect(remoteOnly.indeed[0]).toContain('fromage=1');
  });
});
