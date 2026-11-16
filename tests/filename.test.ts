import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildPdfFilename,
  sanitizeFilenamePart,
  uniqueFilename,
} from '../src/server/render/filename.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.map((directory) => rm(directory, { recursive: true, force: true })));
  tempDirs.length = 0;
});

describe('filename', () => {
  it('normaliza acentos y caracteres especiales', () => {
    expect(sanitizeFilenamePart('Ana Pérez / Data & Analytics')).toBe('Ana_Perez_Data_Analytics');
  });

  it('quita marcadores de género con barra sin partir palabras', () => {
    expect(sanitizeFilenamePart('Desarrollador/a Backend con orientación a IA')).toBe(
      'Desarrollador_Backend_con',
    );
    expect(sanitizeFilenamePart('Desarrollador/a Backend con orientación a IA', 60)).toBe(
      'Desarrollador_Backend_con_orientacion_a_IA',
    );
  });

  it('mantiene slashes técnicas como CI/CD', () => {
    expect(sanitizeFilenamePart('Ingeniero/a CI/CD')).toBe('Ingeniero_CI_CD');
  });

  it('corta por palabra completa, no a mitad de palabra', () => {
    expect(sanitizeFilenamePart('Analista de Datos y Business Intelligence', 25)).toBe(
      'Analista_de_Datos_y',
    );
  });

  it('mantiene los apellidos compuestos del nombre completo', () => {
    const input = {
      fullName: 'Pedro Espejo Pariani',
      position: 'Desarrollador Backend',
    };

    expect(buildPdfFilename(input, 'cv')).toBe('Pedro_Espejo_Pariani_Desarrollador_Backend_CV.pdf');
  });

  it('usa nombre y rol, sin empresa, con sufijo del tipo', () => {
    const input = {
      fullName: 'Ana Pérez',
      position: 'Analista de Datos',
    };

    expect(buildPdfFilename(input, 'cv')).toBe('Ana_Perez_Analista_de_Datos_CV.pdf');
    expect(buildPdfFilename(input, 'letter')).toBe('Ana_Perez_Analista_de_Datos_Carta.pdf');
  });

  it('omite un puesto genérico en vez de arrastrar una frase de la oferta', () => {
    expect(
      buildPdfFilename(
        { fullName: 'Pedro Espejo Pariani', position: 'persona con conocimientos en C# y' },
        'cv',
      ),
    ).toBe('Pedro_Espejo_Pariani_CV.pdf');

    expect(
      buildPdfFilename(
        {
          fullName: 'Pedro Espejo Pariani',
          position: 'You are the person they are looking for',
        },
        'cv',
      ),
    ).toBe('Pedro_Espejo_Pariani_CV.pdf');
  });

  it('conserva el titular completo del CV', () => {
    expect(
      buildPdfFilename(
        { fullName: 'Pedro Espejo Pariani', position: 'Desarrollador .NET Junior' },
        'cv',
      ),
    ).toBe('Pedro_Espejo_Pariani_Desarrollador_NET_Junior_CV.pdf');

    expect(
      buildPdfFilename(
        { fullName: 'Ana Pérez', position: 'Analista de Datos con orientación a IA' },
        'cv',
      ),
    ).toBe('Ana_Perez_Analista_de_Datos_con_orientacion_a_IA_CV.pdf');
  });

  it('evita nombres reservados de Windows', () => {
    expect(buildPdfFilename({ fullName: 'CON', position: '' }, 'cv')).toBe('CV_CON_CV.pdf');
  });

  it('limita el largo del nombre', () => {
    const filename = buildPdfFilename(
      {
        fullName: 'Ana Pérez',
        position: 'Analista de Datos con un puesto extremadamente largo y detallado',
      },
      'letter',
    );

    expect(filename.length).toBeLessThanOrEqual(100);
    expect(filename.endsWith('.pdf')).toBe(true);
  });

  it('resuelve colisiones con sufijo', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'cvtool-filenames-'));
    tempDirs.push(directory);

    await writeFile(path.join(directory, 'cv.pdf'), 'x');

    expect(uniqueFilename(directory, 'cv.pdf')).toBe('cv_2.pdf');
    await writeFile(path.join(directory, 'cv_2.pdf'), 'x');
    expect(uniqueFilename(directory, 'cv.pdf')).toBe('cv_3.pdf');
  });
});
