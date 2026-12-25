import { fromWylie } from 'jsewts';
import { getBdrclink } from '@/lib/bdrclink';
import { tr } from './i18n';
import type { AnswerPerson, DuplicateReport, ExtractedName, NameCandidate, TextVersion } from './types';

const TIBETAN = /[ༀ-࿿]/;

export const hasTibetan = (text: string) => TIBETAN.test(text);

/** It has a BDRC page to open: its own, or its collection's. */
export const isOnBdrc = (version: TextVersion) => Boolean(version.bdrcId || version.collection);

/** The version shown on BDRC: the one chosen, or (null) the first one there. */
export const shownVersion = (versions: TextVersion[], versionId: string | null) =>
  versions.find((v) => v.id === versionId && isOnBdrc(v)) ?? versions.find(isOnBdrc);

/** BDRC writes names in Wylie, often with a closing "/". */
export const trimLabel = (label: string) => label.replace(/[\s/]+$/, '');

export function wylieToTibetan(wylie: string): string {
  const text = trimLabel(wylie);
  try {
    return fromWylie(text).replace(/[་\s]+$/, '');
  } catch {
    return text;
  }
}

/** A name as typed or selected, without line breaks and closing punctuation. */
export const cleanName = (name: string) =>
  name.replace(/\s+/g, ' ').trim().replace(/[་།༎༔\s]+$/, '').replace(/^[་།༎༔\s]+/, '');

const BREAK = /[་།\s]+/;

/** Its syllables (Tibetan) or words, without tsheg, shad and spaces. */
export const syllablesOf = (text: string) => text.split(BREAK).filter(Boolean);

/** The same name, however its syllables are broken across lines. */
export const sameName = (a: string, b: string) => syllablesOf(a).join('་') === syllablesOf(b).join('་');

/** Where a name is in a text, as written there: its syllables may be broken across lines. */
export function findName(text: string, name: string): string | null {
  const syllables = syllablesOf(name);
  if (syllables.length === 0) return null;
  const escaped = syllables.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(escaped.join('[་།\\s]+')).exec(text)?.[0] ?? null;
}

// Enough to get past a title in front or an ending behind, without a long wait: each part
// is a search of its own.
const MAX_PARTS = 12;
const MAX_PART_SYLLABLES = 8;

/**
 * Shorter forms of a name, longest first: its ending (a title in front dropped) and its
 * beginning (an added ending dropped). BDRC only matches the whole phrase, so a name with a
 * title in front can find nobody. None goes across a shad: what is before it is a role or
 * another name ("ཕྱོགས་སྒྲིག་པ། བློ་བཟང་ལྷུན་གྲུབ་རྡོ་རྗེ").
 */
export function nameParts(name: string): string[] {
  const tibetan = hasTibetan(name);
  const pieces = name
    .split(/[།༎༔]+/)
    .map((piece) => piece.split(tibetan ? /[་\s]+/ : /\s+/).filter(Boolean))
    .filter((syllables) => syllables.length > 0);
  const joiner = tibetan ? '་' : ' ';
  const parts = new Set<string>();
  // The name itself was searched already; one piece of several was not.
  if (pieces.length > 1) {
    pieces.sort((a, b) => b.length - a.length);
    for (const syllables of pieces) if (syllables.length >= 2) parts.add(syllables.join(joiner));
  }
  const longest = Math.max(0, ...pieces.map((syllables) => syllables.length));
  for (let n = Math.min(longest - 1, MAX_PART_SYLLABLES); n >= 2; n -= 1) {
    for (const syllables of pieces) {
      if (syllables.length <= n) continue;
      parts.add(syllables.slice(-n).join(joiner));
      parts.add(syllables.slice(0, n).join(joiner));
    }
  }
  return [...parts].slice(0, pieces.length > 1 ? 2 * MAX_PARTS : MAX_PARTS);
}

// Titles written before a name ("the Buddhist monk …"), as syllables. BDRC has the name
// without them, so a name with one finds nobody.
const TITLES = [
  'ཤཱཀྱའི་དགེ་སློང', 'ཤཀྱཱའི་དགེ་སློང', 'ཤཱཀྱའི་དགེ་སྦྱོང', 'ཤཱཀྱའི་བཙུན་པ', 'ཤཱཀྱའི',
  'དགེ་སློང', 'དགེ་སྦྱོང', 'དགེ་བཤེས', 'བཙུན་པ', 'བཙུན་གཟུགས', 'བན་དྷེ', 'སློབ་དཔོན',
  'མཁན་ཆེན', 'མཁན་པོ', 'བླ་མ', 'རྗེ་བཙུན', 'སློབ་འབངས', 'ཧོ་ཐོག་ཐུ',
].map((title) => title.split('་'));
// Words after a name in a colophon: "… wrote it", "… by".
const ENDINGS = new Set(['བརྩམས', 'སྦྱར', 'མཛད', 'བྲིས', 'སྡེ', 'གིས', 'ཀྱིས', 'གྱིས', 'ཡིས', 'འིས', 'པའོ', 'བའོ']);

// A prefix letter and its root, with no vowel sign: "དགའ", which needs its "འ" to be read.
const PREFIXED = /^[གདབམའ][ཀ-ཧ]$/;

/** A syllable without the "of" written onto it: "མཚོའི" → "མཚོ", "དགའི" → "དགའ". */
function withoutOf(syllable: string): string {
  if (syllable.length <= 2 || !syllable.endsWith('འི')) return syllable;
  const stem = syllable.slice(0, -2);
  return PREFIXED.test(stem) ? `${stem}འ` : stem;
}

/**
 * The name without a title in front or colophon words behind, as BDRC would have it:
 * "ཤཱཀྱའི་དགེ་སློང་བློ་བཟང་ཐུབ་བསྟན་འཇིགས་མེད་རྒྱ་མཚོའི་སྡེ" → "བློ་བཟང་ཐུབ་བསྟན་འཇིགས་མེད་རྒྱ་མཚོ".
 * Left as it is when that would leave less than two syllables.
 */
export function withoutTitles(name: string): string {
  const syllables = syllablesOf(cleanName(name));
  let start = 0;
  for (let i = 0; i < syllables.length; i += 1) {
    for (const title of TITLES) {
      const end = i + title.length;
      if (end < syllables.length && title.every((s, k) => syllables[i + k] === s) && end > start) start = end;
    }
  }
  let rest = syllables.slice(start);
  while (rest.length > 2 && ENDINGS.has(rest.at(-1) ?? '')) rest = rest.slice(0, -1);
  // "རྒྱ་མཚོའི" → "རྒྱ་མཚོ": the ending of "his", written onto the name.
  if (rest.length >= 2) rest = [...rest.slice(0, -1), withoutOf(rest.at(-1) ?? '')];
  return rest.length >= 2 ? rest.join('་') : syllables.join('་');
}

const TITLE_SYLLABLES = new Set(TITLES.flat());

/**
 * The name itself, where a colophon says "named …" (མིང་ཅན): "སུ་དྷིའི་མིང་ཅན" → "སུ་དྷི",
 * "མཁན་ཆེན་མིང་ཅན་དགེ་འདུན་རྒྱ་མཚོ" → "དགེ་འདུན་རྒྱ་མཚོ". Null for any other name.
 */
export function namedAs(name: string): string | null {
  const syllables = syllablesOf(cleanName(name));
  const at = syllables.findIndex((s, i) => s === 'མིང' && syllables[i + 1] === 'ཅན');
  if (at < 0) return null;
  const after = syllables.slice(at + 2);
  const own = after.length >= 2 && after.some((s) => !TITLE_SYLLABLES.has(s)) ? after : syllables.slice(0, at);
  if (own.length === 0) return null;
  return withoutTitles([...own.slice(0, -1), withoutOf(own.at(-1) ?? '')].join('་'));
}

/** Whether a person with these names has this one in any of them, "of" written onto it or not. */
export function hasNameIn(name: string, names: string[]): boolean {
  const bare = (text: string) => syllablesOf(text).map(withoutOf);
  return names.some((n) => within(bare(name), bare(n)));
}

// Endings that close a word ("དཔལ་བཟང་པོ"), so that a name can be cut after them.
const SUFFIXES = new Set(['པ', 'པོ', 'བ', 'བོ', 'མ', 'མོ']);
// Names of one syllable that others are put after.
const ALONE = new Set(['ཀརྨ', 'པདྨ', 'ཤཱཀྱ', 'རྗེ']);
const LONG = 7;
// "Of" and "by" as syllables of their own: a name does not end in one ("ཆོས་ཀྱི").
const PARTICLES = new Set(['ཀྱི', 'གྱི', 'གི', 'ཡི', 'ཀྱིས', 'གྱིས', 'གིས', 'ཡིས']);

/**
 * Shorter forms of a Tibetan name worth a search of their own. Such names are mostly made of
 * words of two syllables, and are not cut inside one: with an odd number of syllables, only
 * where it is clear where a word ends ("ཀརྨ་བློ་བཟང་རྒྱ་མཚོ" → "བློ་བཟང་རྒྱ་མཚོ").
 */
export function shorterForms(name: string): string[] {
  const syllables = syllablesOf(namedAs(name) ?? withoutTitles(name));
  const count = syllables.length;
  if (count < 4 || !hasTibetan(name) || syllables.some((s) => s === 'དང' || /[༠-༩]/.test(s))) return [];
  const size = count > 4 ? 4 : 2;
  const first = [...syllables.slice(0, size - 1), withoutOf(syllables[size - 1])];
  const start = first.join('་');
  const end = syllables.slice(-size).join('་');
  if (count % 2 === 0) return PARTICLES.has(first[size - 1]) ? [end] : [end, start];
  if (SUFFIXES.has(syllables[count - 1])) return count >= LONG && !first.some((s) => SUFFIXES.has(s)) ? [start] : [];
  const before = syllables[count - size - 1];
  return count >= LONG || SUFFIXES.has(before) || ALONE.has(before) ? [end] : [];
}

/** Whether `part`'s syllables come, in order and together, in `whole`'s. */
export const within = (part: string[], whole: string[]) =>
  part.length > 0 && whole.some((_, i) => part.every((s, k) => whole[i + k] === s));

/**
 * The words of the names that tell one person from another of the same name: not the name
 * itself, not a title, not a colophon word. "དེ་མོ་ཧོ་ཐོག་ཐུ་བློ་བཟང་…" → ["དེ", "མོ"]: a place, a
 * family, a seat.
 */
export function telling(names: string[]): string[] {
  const words = new Set<string>();
  for (const name of names) {
    const core = new Set(syllablesOf(withoutTitles(name)));
    for (const s of syllablesOf(cleanName(name))) {
      // "མཚོའི" is "མཚོ", the name's own syllable with "of" written on.
      const own = core.has(s) || core.has(withoutOf(s));
      if (!own && !TITLE_SYLLABLES.has(s) && !ENDINGS.has(s)) words.add(s);
    }
  }
  return [...words];
}

/** BDRC's persons with the most telling words in their name first; otherwise in BDRC's order. */
export function rankByTelling<P extends { nameBo: string }>(persons: P[], words: string[]): P[] {
  if (words.length === 0) return persons;
  const score = (p: P) => {
    const own = new Set(syllablesOf(p.nameBo));
    return words.filter((w) => own.has(w)).length;
  };
  return persons.map((p, i) => ({ p, i, s: score(p) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.p);
}

/** A person of an answer: name and BDRC id, or the name and "not in BDRC". */
export const personLabel = (p: AnswerPerson): string =>
  p.inBdrc ? tr('answer.personLabel', { name: p.name, id: p.personId }) : tr('answer.notInBdrcLabel', { name: p.name });

export const dateOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** A person's reports, leaving out those found to be two different people. */
export const reportsOf = (personId: string, reports: DuplicateReport[] = []) =>
  reports.filter((r) => r.decision?.kind !== 'different' && r.persons.some((p) => p.id === personId));

/** The report of these two persons, whatever was decided. */
export const reportOfPair = (a: string, b: string, reports: DuplicateReport[] = []) =>
  reports.find((r) => r.persons.every((p) => p.id === a || p.id === b)) ?? null;

/** For this tool's fields. The theme's own focus and selection color is red, which here means a problem. */
export const FIELD =
  'bg-white selection:bg-blue-200 selection:text-gray-900 focus-visible:border-blue-500 focus-visible:ring-blue-500/30';

const BO_DIGITS = '༠༡༢༣༤༥༦༧༨༩';

/** With Tibetan numerals. */
export const boDigits = (text: string | number) => String(text).replace(/[0-9]/g, (d) => BO_DIGITS[Number(d)]);

/** A label of BDRC in Tibetan script, with its closing shad as BDRC shows it. */
export function boLabel(wylie: string): string {
  if (hasTibetan(wylie)) return wylie;
  try {
    return fromWylie(wylie.trim()).replace(/\s+།/g, '།').trim();
  } catch {
    return wylie;
  }
}

/** A date as the Tibetan version of BDRC's page shows it: "18XX" as "དུས་རབས་༡༩", "1778/1780" as "༡༧༧༨~༡༧༨༠". */
export function boDate(date: string): string {
  const [, value, doubt] = /^(.*?)(\??)$/.exec(date) ?? [];
  const centuries = /^(\d\d)XX(?:\/(\d\d)XX)?$/.exec(value);
  let label = boDigits(value.replace('/', '~'));
  if (centuries) {
    const [first, last] = centuries.slice(1).map((c) => c && boDigits(Number(c) + 1));
    label = last ? `དུས་རབས་${first} ནས་${last} བར` : `དུས་རབས་${first}`;
  }
  return doubt ? `${label} ?` : label;
}

/** A record's page on library.bdrc.io, in Tibetan. */
export const bdrcPage = (id: string) => `${getBdrclink(id)}?uilang=bo`;

/** The different names found, each once: those of the text itself first, then the most found. */
export function nameCandidates(names: ExtractedName[]): NameCandidate[] {
  const candidates = new Map<string, NameCandidate>();
  for (const { name, confidence, versionId, evidence, inBdrc } of names) {
    const key = cleanName(name);
    const known = candidates.get(key) ?? { name: key, confidence: null, found: [] };
    known.found.push({ versionId, evidence, inBdrc });
    if (confidence != null) known.confidence = Math.max(confidence, known.confidence ?? 0);
    candidates.set(key, known);
  }
  const inText = (c: NameCandidate) => (c.found.some((f) => f.versionId == null && !f.inBdrc) ? 0 : 1);
  return [...candidates.values()].sort((a, b) => inText(a) - inText(b) || b.found.length - a.found.length);
}
