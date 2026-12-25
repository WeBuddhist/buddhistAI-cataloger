// Persons by the sound of a Sanskrit name. BDRC finds a name only as its record spells it, and
// Sanskrit is spelled in many ways: "ar+tha sid+d+ha badzra" in a text, "artha sid d+ha ba dz+ra"
// on the record. So BDRC's persons with a Sanskrit name (about 1,500) are asked for once, and
// compared here.
import { msearch, type Hit } from './bdrc';
import { agreement, looksSanskrit, MIN_SOUND, SAME_NAME, soundOf, WORDS } from '../sanskrit';
import { trimLabel } from '../utils';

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

// More than there are, so that all come at once.
const ALL = 5000;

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
