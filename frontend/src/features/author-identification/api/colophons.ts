// Where else in BDRC a Sanskrit name is in a text's colophon, with the words around it. Now and
// then one says who that is: "དཀོན་མཆོག་ཡོན་ཏན་འབྱུང་གནས་སམ། ལེགས་སྦྱར་སྐད་དུ་རཏྣ་གུ་ཎ་ཀ་རར་འབོད་པས". The
// words are shown to be read; the author BDRC gives for that text is not taken for the person.
import { toWylie } from 'jsewts';
import { msearch } from './bdrc';
import { agreement, looksSanskrit, SAME_NAME, soundOf } from '../sanskrit';
import { tibetanForms, translatedIn } from '../tibetanForms';
import { syllablesOf, withoutTitles, wylieToTibetan } from '../utils';
import type { ColophonLine } from '../types';

interface Source {
  prefLabel_bo_x_ewts?: string[];
  authorshipStatement_bo_x_ewts?: string[];
  comment_bo_x_ewts?: string[];
}

const FIELDS = ['authorshipStatement_bo_x_ewts', 'comment_bo_x_ewts'] as const;
// Shorter ones are single words, in the names of many.
const MIN_SOUND_HERE = 8;

// The same syllables as different records spell them; BDRC finds only the spelling asked for.
const SPELLINGS: string[][] = [
  ['badz+ra', 'badzra', 'ba dz+ra'],
  ['ar+tha', 'artha'],
  ['sid+d+ha', 'sid d+ha', 'sid+d+hi', 'sid d+hi'],
  ['d+harma', 'dharma'],
  ['dz+nyA na', 'dznyA na', 'dz+nya na'],
  ['shrI', 'shri'],
  ['rat+na', 'ratna'],
  ['kA ra', 'ka ra'],
  ['b+ha dra', 'bha dra', 'b+hadra'],
  ['ma Ni', 'ma ni'],
  ['pra b+ha', 'pra bha'],
  ['gu Na', 'gu na'],
  ['kIrti', 'kIr+ti', 'kirti'],
];
const MOST_SPELLINGS = 24;
const MOST_TEXTS = 100;

function spellingsOf(wylie: string): string[] {
  let all = [` ${wylie} `];
  for (const group of SPELLINGS) {
    const used = group.filter((s) => wylie === s || ` ${wylie} `.includes(` ${s} `)).sort((a, b) => b.length - a.length)[0];
    if (used) all = group.flatMap((s) => all.map((w) => w.replace(` ${used} `, ` ${s} `)));
  }
  return [...new Set(all.map((w) => w.trim()))].slice(0, MOST_SPELLINGS);
}

/** Where the name is among these syllables, whatever its spelling: from, to. */
function placeOf(sound: string, count: number, syllables: string[]): [number, number] | null {
  let best: { at: [number, number]; score: number } | null = null;
  for (let i = 0; i < syllables.length; i += 1) {
    for (let n = Math.max(1, count - 2); n <= count + 2 && i + n <= syllables.length; n += 1) {
      const score = agreement(soundOf(syllables.slice(i, i + n).join(' ')), sound);
      if (score >= SAME_NAME && score > (best?.score ?? 0)) best = { at: [i, i + n], score };
    }
  }
  return best?.at ?? null;
}

const BEFORE = 14;
const AFTER = 9;
const OTHER_NAME = /(མིང|མཚན)་གཞན/;
const IN_SANSKRIT = /ལེགས་སྦྱར|སཾ་སྐྲྀ|སོཾ་སྐྲྀ|རྒྱ་གར་སྐད/;
// "Or", after a name; "ནམ" is as often "when".
const OR = /^(གམ|ངམ|དམ|བམ|མམ|འམ|རམ|ལམ|སམ|ཏམ)$/;
const OR_BEFORE = /^(ནམ|.*འམ)$/;

/** Whether the words next to a name give another name of the same person: "… or", "other name …", "in Sanskrit …". */
function givesTwoNames(before: string[], after: string[], forms: string[]): boolean {
  const near = before.slice(-5).join('་');
  const last = before.at(-1) ?? '';
  // More Sanskrit right after it: only a part of someone's longer name.
  const next = after.slice(0, 3).join('་');
  if (!OTHER_NAME.test(next) && !OR.test(after[0] ?? '') && looksSanskrit(toWylie(next))) return false;
  if (OTHER_NAME.test(near) || OTHER_NAME.test(after.slice(0, 3).join('་')) || IN_SANSKRIT.test(near)) return true;
  if (OR.test(last) || OR_BEFORE.test(last)) return true;
  // "པདྨ་སམ་བྷ་ཝ" is one name.
  if (OR.test(after[0] ?? '') && !(after[1] ?? '').startsWith('བྷ')) return true;
  return translatedIn(forms, [before.join('་'), after.join('་')]) != null;
}

const MOST_LINES = 3;

/** The colophon lines that seem to say who has this Sanskrit name; none for a Tibetan name. */
export async function fetchColophonLines(name: string, signal?: AbortSignal): Promise<ColophonLine[]> {
  const core = withoutTitles(name);
  const wylie = toWylie(core).trim();
  const sound = soundOf(core);
  const count = syllablesOf(core).length;
  if (!looksSanskrit(wylie) || sound.length < MIN_SOUND_HERE) return [];
  const spellings = spellingsOf(wylie);
  // The last syllable may have a particle written onto it ("ཀ་རར"): looked for without it too.
  const shorter = count >= 4 ? spellings.map((w) => w.split(' ').slice(0, -1).join(' ')) : [];
  const phrase = (query: string, boost = 1) => ({ multi_match: { type: 'phrase', query, fields: FIELDS, boost } });
  const { hits } = await msearch<Source>(
    {
      size: MOST_TEXTS,
      _source: ['prefLabel_bo_x_ewts', ...FIELDS],
      query: {
        bool: {
          must_not: [{ term: { type: 'Person' } }],
          minimum_should_match: 1,
          should: [
            ...[...new Set([...spellings, ...shorter])].map((w) => phrase(w)),
            // First those with the words looked for below: a name can be in hundreds of texts.
            ...spellings.slice(0, 6).flatMap((w) => [`ming gzhan ${w}`, `mtshan gzhan ${w}`, `${w} ming gzhan`, `skad du ${w}`].map((q) => phrase(q, 20))),
          ],
        },
      },
    },
    signal,
  );
  const forms = tibetanForms(name);
  const seen = new Set<string>();
  const lines: ColophonLine[] = [];
  for (const { _id, _source } of hits) {
    for (const colophon of FIELDS.flatMap((field) => _source[field] ?? [])) {
      const words = colophon.replace(/\\u0f[0-9a-f]{2}/gi, '').split(/[\s/_]+/).filter(Boolean);
      const at = placeOf(sound, count, words);
      if (!at) continue;
      const tibetan = (from: number, to: number) => wylieToTibetan(words.slice(Math.max(0, from), to).join(' ')).replace(/[༸༈]/g, '').replace(/་{2,}/g, '་');
      const line = { before: tibetan(at[0] - BEFORE, at[0]), name: tibetan(at[0], at[1]), after: tibetan(at[1], at[1] + AFTER) };
      const before = syllablesOf(line.before);
      const after = syllablesOf(line.after);
      // The same colophon is on the records of several copies.
      const key = [...before.slice(-5), ...after.slice(0, 3)].join('་');
      if (seen.has(key) || !givesTwoNames(before, after, forms)) continue;
      seen.add(key);
      const title = _source.prefLabel_bo_x_ewts?.[0];
      lines.push({ ...line, textId: _id, title: title ? wylieToTibetan(title) : _id });
    }
  }
  return lines.slice(0, MOST_LINES);
}
