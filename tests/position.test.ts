import { describe, expect, it } from 'vitest';
import {
  cleanPosition,
  extractHeadlineFromInstructions,
  isGenericPosition,
  resolveHeadline,
  resolvePosition,
} from '../src/shared/position.js';

describe('puesto de la postulación', () => {
  it('rechaza frases genéricas de la oferta', () => {
    expect(isGenericPosition('persona con conocimientos en C# y')).toBe(true);
    expect(isGenericPosition('Búsqueda de una persona con conocimientos en C# y .NET')).toBe(true);
    expect(isGenericPosition('profesional con experiencia en datos')).toBe(true);
    expect(isGenericPosition('We are looking for a person with experience in backend')).toBe(true);
    expect(isGenericPosition('You are the person they are looking for')).toBe(true);
    expect(isGenericPosition('You are the person we need')).toBe(true);
    expect(isGenericPosition('Requisitos')).toBe(true);
    expect(isGenericPosition('Sobre nosotros')).toBe(true);
    expect(isGenericPosition('Detalle')).toBe(true);
    expect(isGenericPosition('Detalle de la oferta')).toBe(true);
    expect(isGenericPosition('Puesto no indicado')).toBe(true);
  });

  it('acepta puestos reales', () => {
    expect(isGenericPosition('Desarrollador .NET Junior')).toBe(false);
    expect(isGenericPosition('Analista de Datos con orientación a IA')).toBe(false);
    expect(isGenericPosition('Backend Engineer')).toBe(false);
  });

  it('limpia markdown y prefijos', () => {
    expect(cleanPosition('**Puesto:** Desarrollador .NET Junior')).toBe(
      'Desarrollador .NET Junior',
    );
    expect(cleanPosition('- Analista de Datos.')).toBe('Analista de Datos');
  });

  it('prioriza el titular del CV sobre la heurística de la oferta', () => {
    expect(
      resolvePosition({
        explicit: 'persona con conocimientos en C# y',
        headline: 'Desarrollador .NET Junior',
        suggested: 'persona con conocimientos en C# y',
      }),
    ).toBe('Desarrollador .NET Junior');
  });

  it('usa el puesto explícito si es válido y cae a la sugerencia si no hay titular', () => {
    expect(
      resolvePosition({
        explicit: 'Analista de Datos',
        headline: 'Otro puesto',
        suggested: 'Backend Engineer',
      }),
    ).toBe('Analista de Datos');

    expect(resolvePosition({ suggested: 'Backend Engineer' })).toBe('Backend Engineer');
  });

  it('devuelve vacío si ninguna fuente sirve', () => {
    expect(
      resolvePosition({
        headline: 'persona con conocimientos en',
        suggested: 'Puesto no indicado',
      }),
    ).toBe('');
  });

  it('extrae un título pedido explícitamente en las indicaciones', () => {
    expect(extractHeadlineFromInstructions('Usá el título "Desarrollador .NET Junior"')).toBe(
      'Desarrollador .NET Junior',
    );
    expect(extractHeadlineFromInstructions('Poné como título: Backend Engineer')).toBe(
      'Backend Engineer',
    );
    expect(extractHeadlineFromInstructions('Agregá Docker si está en mi perfil')).toBeUndefined();
    expect(extractHeadlineFromInstructions('Poné un título llamativo')).toBeUndefined();
  });

  it('el titular pedido por la persona gana sobre todo', () => {
    expect(
      resolveHeadline({
        requested: 'Desarrollador .NET Junior',
        generated: 'You are the person they are looking for',
        suggested: 'Detalle',
        profile: 'Analista de datos',
      }),
    ).toBe('Desarrollador .NET Junior');
  });

  it('descarta un titular que es una frase y usa el puesto o el perfil', () => {
    expect(
      resolveHeadline({
        generated: 'You are the person they are looking for',
        suggested: 'Backend Engineer',
        profile: 'Analista de datos',
      }),
    ).toBe('Backend Engineer');

    expect(
      resolveHeadline({
        generated: 'You are the person they are looking for',
        suggested: 'Detalle de la oferta',
        profile: 'Analista de datos',
      }),
    ).toBe('Analista de datos');

    expect(
      resolveHeadline({
        generated: 'You are the person they are looking for',
        suggested: 'Detalle',
        profile: 'Puesto no indicado',
      }),
    ).toBeUndefined();
  });
});
