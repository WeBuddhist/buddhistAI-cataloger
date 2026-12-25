// Sanskrit names by their sound: they are spelled in many ways, in texts and in BDRC's records.
import { toWylie } from 'jsewts';
import { hasTibetan, syllablesOf, withoutTitles } from './utils';

// Words Sanskrit names are made of, as BDRC spells them; a person with one is asked for.
export const WORDS = [
  'ar+tha', 'artha', 'sid+d+ha', 'sid d+ha', 'sid+dhi', 'sid d+hi', 'siddhi', 'su ma ti', 'badz+ra', 'badzra', 'ba dz+ra',
  'd+harma', 'dharma', 'ma ti', 'ma Ni', 'dz+nyA na', 'shrI', 'sa man+ta', 'pad+ma badz+ra', 'a k+Sho', 'akSho', 'su b+hA',
  'bid+yA', 'many+dzu', 'rat+na', 'pradz+nyA', 'pra b+ha', 'gu Na', 'ku la', 'd+hwa dza', 'ke tu', 'shA sa na',
];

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

/** Whether a name, in Wylie, is Sanskrit. */
export const looksSanskrit = (name: string) => /\+|[a-z][AIUTDN]/.test(name) || WORDS.some((w) => name.includes(w));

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
export const MIN_SOUND = 5;
const MIN_PART = 8;
// From here up the whole names agree; below, one is a part of the other.
export const SAME_NAME = 0.95;

/** How well two names agree, 0 to 1: the same, one letter apart, or one a good part of the other. */
export function agreement(a: string, b: string): number {
  if (a === b) return a.length >= MIN_SOUND ? 1 : 0;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short.length < MIN_PART) return 0;
  if (oneLetterApart(a, b)) return SAME_NAME;
  const part = short.length / long.length;
  return part >= 0.5 && long.includes(short) ? part * 0.9 : 0;
}

/** Whether two names, in Tibetan, are one Sanskrit name spelled two ways, or with a slip of one letter. */
export function sameSanskrit(a: string, b: string): boolean {
  if (!looksSanskrit(toWylie(a)) || !looksSanskrit(toWylie(b))) return false;
  return agreement(soundOf(a), soundOf(b)) >= SAME_NAME;
}

// A Tibetan syllable mostly ends in one of these ("བཟང", "གྲགས"); a Sanskrit one in a vowel.
const CLOSED = /.[གངདནབམའརལས]$/;

// Sanskrit words that are at home in Tibetan names: they do not make a name Sanskrit.
const LOAN_WORDS = new Set(['པདྨ', 'པདྨའི', 'ཀརྨ', 'ཤཱཀྱ', 'ཤཱཀྱའི', 'པཎ', 'པཎྜི', 'ཙཱ', 'བནྡེ', 'སཱ', 'ཏཱ']);

// Endings only Tibetan names have ("རཏྣ་གླིང་པ").
const TIBETAN_ENDING = /(^|་)(གླིང་པ|པོ)$/;

/**
 * Whether a name is Sanskrit as a whole ("ཨརྠ་སིདྡྷ་བཛྲ"), not a Tibetan name with a Sanskrit
 * word in it ("ཀརྨ་ངེས་ལེགས་བསྟན་འཛིན").
 */
export function isSanskritName(name: string): boolean {
  const syllables = syllablesOf(withoutTitles(name)).filter((s) => !LOAN_WORDS.has(s));
  const rest = syllables.join('་');
  if (!hasTibetan(rest) || !looksSanskrit(toWylie(rest)) || TIBETAN_ENDING.test(rest)) return false;
  return syllables.filter((s) => CLOSED.test(s)).length <= syllables.length / 3;
}
