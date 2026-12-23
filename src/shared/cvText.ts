import type { CoverLetter, MasterProfile, TailoredCV } from './schemas.js';

export function buildCvTextForMatch(
  profile: MasterProfile,
  cv: TailoredCV,
  options: { includeAdjacent?: boolean } = {},
): string {
  const experiences = new Map(profile.experience.map((experience) => [experience.id, experience]));
  const parts: string[] = [cv.headline ?? '', cv.summary, ...cv.skills];

  if (options.includeAdjacent === true) {
    parts.push(...(cv.adjacentSkills ?? []).map((skill) => skill.name));
  }

  for (const tailoredExperience of cv.experience) {
    const source = experiences.get(tailoredExperience.experienceId);
    parts.push(tailoredExperience.role ?? source?.role ?? '');
    parts.push(...tailoredExperience.bullets.map((bullet) => bullet.text));
  }

  for (const education of profile.education) {
    parts.push(education.degree, education.institution);
  }

  for (const project of profile.projects) {
    parts.push(project.name, project.description, ...project.tech);
  }

  for (const certification of profile.certifications) {
    parts.push(certification.name);
  }

  for (const language of profile.languages) {
    parts.push(language.name, language.level ?? '');
  }

  return parts.filter((part) => part.length > 0).join('\n');
}

/**
 * Texto del perfil maestro para comparar contra una oferta sin generar un CV.
 * Mismo criterio que `buildCvTextForMatch`: incluye titular, resumen, skills,
 * experiencias, estudios, proyectos, certificaciones e idiomas.
 */
export function buildProfileTextForMatch(profile: MasterProfile): string {
  const parts: string[] = [
    profile.basics.headline ?? '',
    profile.summary ?? '',
    ...profile.skills.map((skill) => skill.name),
    ...profile.familiarSkills,
  ];

  for (const experience of profile.experience) {
    parts.push(experience.role);
    parts.push(...experience.bullets.map((bullet) => bullet.text));
  }

  for (const education of profile.education) {
    parts.push(education.degree, education.institution);
  }

  for (const project of profile.projects) {
    parts.push(project.name, project.description, ...project.tech);
  }

  for (const certification of profile.certifications) {
    parts.push(certification.name);
  }

  for (const language of profile.languages) {
    parts.push(language.name, language.level ?? '');
  }

  return parts.filter((part) => part.length > 0).join('\n');
}

/**
 * Carta en texto plano para copiar al portapapeles y pegar donde no
 * se pueda adjuntar el PDF. Mismo contenido que el PDF, sin formato.
 */
export function exportLetterText(letter: CoverLetter): string {
  return [letter.greeting, ...letter.paragraphs, letter.closing].join('\n\n');
}
