// The Seaside Schools: sections, classes and arms, and how a CSV row maps onto them.
// Shared by the browser (import preview) and the server (the real import).

export const SECTIONS = ['Nursery Section', 'Grade School', 'Secondary School'] as const;
export type Section = (typeof SECTIONS)[number];

export const SECONDARY_ARMS = ['Alpha', 'Beta'] as const;

/** Every class the school runs, in teaching order. */
export const SCHOOL_CLASSES: { section: Section; base: string; arms: string[] }[] = [
  ...['Preschool', 'Transition', 'Nursery 1', 'Nursery 2'].map((base) => ({ section: 'Nursery Section' as Section, base, arms: [] as string[] })),
  ...[1, 2, 3, 4, 5].map((n) => ({ section: 'Grade School' as Section, base: `Grade ${n}`, arms: [] as string[] })),
  ...[7, 8, 9, 10, 11, 12].map((n) => ({ section: 'Secondary School' as Section, base: `Year ${n}`, arms: [...SECONDARY_ARMS] as string[] }))
];

/** Class names as they appear in the app, e.g. "Year 7 Alpha", "Grade 3", "Nursery 2". */
export const allClassNames = (): { name: string; section: Section; base: string; arm?: string }[] =>
  SCHOOL_CLASSES.flatMap((c) => (c.arms.length ? c.arms.map((arm) => ({ name: `${c.base} ${arm}`, section: c.section, base: c.base, arm })) : [{ name: c.base, section: c.section, base: c.base }]));

/** The section a class belongs to. Classes made by hand may lack one, so the name decides then. */
export const sectionOfClass = (c: { name: string; section?: string; yearGroup?: string }): string | undefined => {
  if (c.section) return c.section;
  const known = parseSchoolClass(c.name);
  if (known && 'section' in known) return known.section;
  const year = `${c.yearGroup || ''}`.match(/^year\s*(\d{1,2})$/i);
  if (year) return +year[1] >= 7 ? 'Secondary School' : 'Grade School';
  return sectionFromText(c.yearGroup) || sectionFromText(c.name);
};

/** Year groups in teaching order; any the school list does not know come last. */
export const sortYearGroups = (groups: string[]): string[] => {
  const order = (g: string) => { const i = SCHOOL_CLASSES.findIndex((c) => c.base === g); return i < 0 ? SCHOOL_CLASSES.length : i; };
  return [...new Set(groups.filter(Boolean))].sort((a, b) => order(a) - order(b) || a.localeCompare(b, undefined, { numeric: true }));
};

const squash = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ');

export const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])([a-z\u00c0-\u024f])/g, (_m, p, c) => p + c.toUpperCase());
/** Leave mixed-case names (McDonald, O'Neil) alone; fix ALL CAPS or all lower case. */
export const tidyName = (s: unknown) => {
  const t = squash(s);
  return t && (t === t.toUpperCase() || t === t.toLowerCase()) ? titleCase(t) : t;
};

export const sectionFromText = (raw: unknown): Section | undefined => {
  const t = squash(raw).toLowerCase();
  if (!t) return undefined;
  if (/nurs|pre-?school|early|transition|kinder/.test(t)) return 'Nursery Section';
  if (/grade|primary|elementary/.test(t)) return 'Grade School';
  if (/second|high|junior|senior|year/.test(t)) return 'Secondary School';
  return undefined;
};

const baseFromText = (raw: string, section?: Section): { base: string; section: Section } | null => {
  const t = raw.toLowerCase().replace(/[._-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^pre ?school$/.test(t)) return { base: 'Preschool', section: 'Nursery Section' };
  if (/^transition$/.test(t)) return { base: 'Transition', section: 'Nursery Section' };
  let m = t.match(/^(?:nursery|nur)\s*([12])$/);
  if (m) return { base: `Nursery ${m[1]}`, section: 'Nursery Section' };
  m = t.match(/^(?:grade|gr|g)\s*([1-5])$/);
  if (m) return { base: `Grade ${m[1]}`, section: 'Grade School' };
  m = t.match(/^(?:year|yr|y)\s*(\d{1,2})$/);
  if (m && +m[1] >= 7 && +m[1] <= 12) return { base: `Year ${+m[1]}`, section: 'Secondary School' };
  m = t.match(/^(jss?|sss?)\s*([1-3])$/); // JSS 1 is Year 7, SS 1 is Year 10
  if (m) return { base: `Year ${+m[2] + (m[1][0] === 'j' ? 6 : 9)}`, section: 'Secondary School' };
  m = t.match(/^(\d{1,2})$/); // a bare number, decided by the section column
  if (m && section === 'Secondary School' && +m[1] >= 7 && +m[1] <= 12) return { base: `Year ${+m[1]}`, section };
  if (m && section === 'Grade School' && +m[1] >= 1 && +m[1] <= 5) return { base: `Grade ${m[1]}`, section };
  if (m && section === 'Nursery Section' && (m[1] === '1' || m[1] === '2')) return { base: `Nursery ${m[1]}`, section };
  return null;
};

export type ParsedClass = { name: string; base: string; section: Section; arm?: string };

/** Turns the Class / Arm / Section columns into one class, or says what is wrong. Returns null when
 *  the text is not a Seaside class at all (so the caller can fall back to an existing custom class). */
export const parseSchoolClass = (rawClass: unknown, rawArm?: unknown, rawSection?: unknown): ParsedClass | { error: string } | null => {
  let cls = squash(rawClass);
  let arm = squash(rawArm);
  const hint = sectionFromText(rawSection);
  if (!arm) {
    const m = cls.match(/^(.*?)[\s-]*(alpha|beta)$/i) || cls.match(/^(.*?\d)[\s-]+([ab])$/i); // "Year 7 Alpha", "Year 7Alpha" or "Yr 8 B" in one cell
    if (m && m[1]) { cls = m[1].trim(); arm = m[2]; }
  }
  const hit = baseFromText(cls, hint);
  if (!hit) return null;
  if (hint && hint !== hit.section) return { error: `${hit.base} belongs to the ${hit.section}, not the ${hint}.` };
  if (hit.section === 'Secondary School') {
    const a = arm.toLowerCase() === 'a' ? 'Alpha' : arm.toLowerCase() === 'b' ? 'Beta' : titleCase(arm);
    if (!a) return { error: `${hit.base} needs an arm (Alpha or Beta).` };
    if (!SECONDARY_ARMS.includes(a as (typeof SECONDARY_ARMS)[number])) return { error: `“${arm}” is not an arm of ${hit.base}. Use Alpha or Beta.` };
    return { name: `${hit.base} ${a}`, base: hit.base, section: hit.section, arm: a };
  }
  if (arm) return { name: `${hit.base} ${titleCase(arm)}`, base: hit.base, section: hit.section, arm: titleCase(arm) };
  return { name: hit.base, base: hit.base, section: hit.section };
};

export const fullName = (r: { firstName?: unknown; otherNames?: unknown; surname?: unknown; name?: unknown }): string => {
  const parts = [tidyName(r.firstName), tidyName(r.otherNames), tidyName(r.surname)].filter(Boolean);
  return parts.length ? parts.join(' ') : tidyName(r.name);
};

/** The family is named after the surname: "Okoro" gives "The Okoro Family". */
export const familyTitleFromSurname = (surname: unknown): string => {
  const s = tidyName(surname);
  return s ? `The ${s} Family` : '';
};
