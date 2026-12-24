// Persons by the sound of a Sanskrit name. BDRC finds a name only as its record spells it, and
// Sanskrit is spelled in many ways: "ar+tha sid+d+ha badzra" in a text, "artha sid d+ha ba dz+ra"
// on the record. So BDRC's persons with a Sanskrit name (about 1,500) are asked for once, and
// compared here.
import { toWylie } from 'jsewts';
import { msearch, type Hit } from './bdrc';
import { hasTibetan, trimLabel } from '../utils';

export interface SanskritSource {
  prefLabel_bo_x_ewts?: string[];
  altLabel_bo_x_ewts?: string[];
  prefLabel_en?: string[];
  altLabel_en?: string[];
  prefLabel_iast?: string[];
  altLabel_iast?: string[];
  birthDate?: string;
  deathDate?: string;
  associatedCentury?: number[];
}

const NAMES = ['prefLabel_bo_x_ewts', 'altLabel_bo_x_ewts', 'prefLabel_en', 'altLabel_en', 'prefLabel_iast', 'altLabel_iast'] as const;

// Words Sanskrit names are made of, as BDRC spells them; a person with one is asked for.
const WORDS = [
  'ar+tha', 'artha', 'sid+d+ha', 'sid d+ha', 'sid+dhi', 'sid d+hi', 'siddhi', 'su ma ti', 'badz+ra', 'badzra', 'ba dz+ra',
  'd+harma', 'dharma', 'ma ti', 'ma Ni', 'dz+nyA na', 'shrI', 'sa man+ta', 'pad+ma badz+ra', 'a k+Sho', 'akSho', 'su b+hA',
  'bid+yA', 'many+dzu', 'rat+na', 'pradz+nyA', 'pra b+ha', 'gu Na', 'ku la', 'd+hwa dza', 'ke tu', 'shA sa na',
];
// More than there are, so that all come at once.
const ALL = 5000;

/**
 * A name as it sounds, whatever its spelling: "badzra", "ba dz+ra" and "Vajra" are all "vajra".
 * Sounds that Tibetan spelling mixes up (b and v, sh and s, long and short) are one.
 */
export function soundOf(name: string): string {
  const latin = hasTibetan(name) ? toWylie(name) : name;
  return latin
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/dz/g, 'j')
    .replace(/ts/g, 'c')
    .replace(/[bw]/g, 'v')
    .replace(/h/g, '')
    .replace(/jny/g, 'jn')
    .replace(/(.)\1+/g, '$1');
}

/** Whether a name, in Wylie, is Sanskrit. Of a record, only those are compared, not the person's Tibetan names. */
export const looksSanskrit = (name: string) => /\+|[a-z][AIUTDN]/.test(name) || WORDS.some((w) => name.includes(w));

interface KnownName {
  name: string;
  /** In Tibetan spelling (Wylie); else in Roman letters. */
  wylie: boolean;
  sound: string;
}

interface Known {
  hit: Hit<SanskritSource>;
  names: KnownName[];
}

let known: Promise<Known[]> | null = null;

async function fetchKnown(): Promise<Known[]> {
  const { hits } = await msearch<SanskritSource>({
    size: ALL,
    _source: [...NAMES, 'birthDate', 'deathDate', 'associatedCentury'],
    query: {
      bool: {
        filter: [{ term: { type: 'Person' } }],
        minimum_should_match: 1,
        should: [
          { exists: { field: 'prefLabel_iast' } },
          { exists: { field: 'altLabel_iast' } },
          ...WORDS.map((query) => ({ multi_match: { type: 'phrase', query, fields: NAMES } })),
        ],
      },
    },
  });
  return hits.map((hit) => ({
    hit,
    names: NAMES.flatMap((field) =>
      (hit._source[field] ?? [])
        .filter((name) => field.endsWith('iast') || looksSanskrit(name))
        .map((name) => ({ name: trimLabel(name), wylie: field.endsWith('ewts'), sound: soundOf(name) })),
    ),
  }));
}

/** Once a visit, whoever asks; asked again if it failed. */
function knownPersons(): Promise<Known[]> {
  known ??= fetchKnown().catch((error: unknown) => {
    known = null;
    throw error;
  });
  return known;
}

/** Whether two sounds differ by one letter: added, left out or changed (a slip of the scan). */
function oneLetterApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  return Math.max(a.length, b.length) - start - end <= 1;
}

// Shorter ones are single words ("dharma", "ratna"), in the names of many.
const MIN_SOUND = 5;
const MIN_PART = 8;
// From here up the whole names agree; below, one is a part of the other.
const SAME_NAME = 0.95;

/** How well two names agree, 0 to 1: the same, one letter apart, or one a good part of the other. */
function agreement(a: string, b: string): number {
  if (a === b) return a.length >= MIN_SOUND ? 1 : 0;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short.length < MIN_PART) return 0;
  if (oneLetterApart(a, b)) return SAME_NAME;
  const part = short.length / long.length;
  return part >= 0.5 && long.includes(short) ? part * 0.9 : 0;
}

export interface SoundMatch {
  hit: Hit<SanskritSource>;
  /** The person's name that agrees, as BDRC spells it. */
  name: string;
  wylie: boolean;
  /** How it differs from the name looked for: spelled another way, or a part of it, or longer. */
  reason: 'spelling' | 'shorter' | 'longer';
  /** Closer than every other person's. */
  closest: boolean;
}

const MOST = 10;

/** BDRC's persons whose Sanskrit name sounds like one of these forms of a name, the closest first. */
export async function personsBySound(forms: string[]): Promise<SoundMatch[]> {
  const sounds = [...new Set(forms.map(soundOf))].filter((s) => s.length >= MIN_SOUND);
  if (sounds.length === 0) return [];
  const persons = await knownPersons();
  const matches = persons
    .map(({ hit, names }) => {
      let best: Pick<SoundMatch, 'name' | 'wylie' | 'reason'> & { score: number } = { name: '', wylie: false, reason: 'spelling', score: 0 };
      for (const { name, wylie, sound } of names) {
        for (const s of sounds) {
          const score = agreement(s, sound);
          if (score <= best.score) continue;
          const whole = score >= SAME_NAME;
          const part = sound.length < s.length ? 'shorter' : 'longer';
          best = { name, wylie, score, reason: whole ? 'spelling' : part };
        }
      }
      return { hit, ...best };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST);
  return matches.map(({ hit, name, wylie, reason, score }, i) => ({
    hit,
    name,
    wylie,
    reason,
    // Several as close: none of them is likelier than the others.
    closest: i === 0 && score > (matches[1]?.score ?? 0),
  }));
}
