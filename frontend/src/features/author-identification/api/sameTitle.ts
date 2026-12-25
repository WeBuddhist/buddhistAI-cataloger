// Persons BDRC gives as the author of the same text: of one of its versions, or of a text with
// the same or a similar title in another collection. A clue, not an answer: some titles are
// shared by different texts, so what it says is weighed against the names found (../clues).
import { msearch } from './bdrc';
import { fetchPersonsByIds } from './persons';
import { syllablesOf, within, wylieToTibetan } from '../utils';
import type { TitleClue, TitlePerson } from '../types';

interface Source {
  prefLabel_bo_x_ewts?: string[];
  altLabel_bo_x_ewts?: string[];
  author?: string[];
}

// Words that close a title, not part of it: "… zhes bya ba bzhugs so".
const CLOSING = [['ཞེས', 'བྱ', 'བ'], ['ཅེས', 'བྱ', 'བ'], ['ཤེས', 'བྱ', 'བ'], ['བཞུགས', 'སོ'], ['བཞུགས']];

function titleSyllables(title: string): string[] {
  let syllables = syllablesOf(title.replace(/[༄༅༆༔༑༎]+/g, ' '));
  let closing;
  do {
    closing = CLOSING.find((end) => syllables.length > end.length && end.every((s, i) => syllables.at(i - end.length) === s));
    if (closing) syllables = syllables.slice(0, -closing.length);
  } while (closing);
  return syllables;
}

// A shorter title is the name of many texts ("གསོལ་འདེབས").
const MIN_TITLE = 6;
// Titles are often worded differently at the start only: "similar" is the same ending, and
// most of the words. The ending alone is shared by many texts ("… བློ་གསལ་དགྱེས་པའི་དགའ་སྟོན").
const ENDING = 6;
const MIN_FOR_ENDING = 8;
const ALIKE = 0.6;
// The same title may still have a few words more on one record than on the other.
const MORE_WORDS = 3;
const MOST_TEXTS = 50;

/** How much two titles have in common, 0 to 1, by their syllables. */
function likeness(a: string[], b: string[]): number {
  const left = [...b];
  const shared = a.filter((s) => {
    const at = left.indexOf(s);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  }).length;
  return (2 * shared) / (a.length + b.length || 1);
}

const ORDER = ['version', 'sameTitle', 'similarTitle'] as const;

/** Those persons, the surest clue first, each with the BDRC text that names them. */
export async function fetchTitlePersons(title: string, versionIds: string[], signal?: AbortSignal): Promise<TitlePerson[]> {
  const whole = titleSyllables(title);
  const ending = whole.length >= MIN_FOR_ENDING ? whole.slice(-ENDING) : [];
  const phrase = (syllables: string[], boost: number) => ({
    multi_match: { type: 'phrase', query: syllables.join('་'), fields: ['prefLabel_bo_x_ewts', 'altLabel_bo_x_ewts'], boost },
  });
  const should = [
    ...(versionIds.length > 0 ? [{ constant_score: { filter: { terms: { _id: versionIds } }, boost: 10_000 } }] : []),
    ...(whole.length >= MIN_TITLE ? [phrase(whole, 100)] : []),
    ...(ending.length > 0 ? [phrase(ending, 1)] : []),
  ];
  if (should.length === 0) return [];
  const { hits } = await msearch<Source>(
    {
      size: MOST_TEXTS,
      _source: ['prefLabel_bo_x_ewts', 'altLabel_bo_x_ewts', 'author'],
      query: { bool: { filter: [{ exists: { field: 'author' } }], must_not: [{ term: { type: 'Person' } }], minimum_should_match: 1, should } },
    },
    signal,
  );
  const clues = new Map<string, TitleClue>();
  for (const { _id, _source } of hits) {
    const titles = [...(_source.prefLabel_bo_x_ewts ?? []), ...(_source.altLabel_bo_x_ewts ?? [])].map(wylieToTibetan);
    const same = titles.find((t) => {
      const syllables = titleSyllables(t);
      return whole.length >= MIN_TITLE && syllables.length <= whole.length + MORE_WORDS && within(whole, syllables);
    });
    const similar = titles.find((t) => likeness(whole, titleSyllables(t)) >= ALIKE);
    let kind: TitleClue['kind'] = same ? 'sameTitle' : 'similarTitle';
    if (versionIds.includes(_id)) kind = 'version';
    else if (!same && !similar) continue;
    const clue = { kind, textId: _id, title: same ?? similar ?? titles[0] ?? _id };
    for (const id of _source.author ?? []) {
      const known = clues.get(id);
      if (!known || ORDER.indexOf(kind) < ORDER.indexOf(known.kind)) clues.set(id, clue);
    }
  }
  if (clues.size === 0) return [];
  const persons = await fetchPersonsByIds([...clues.keys()], signal);
  return persons
    .flatMap(({ person, names }) => {
      const clue = clues.get(person.id);
      return clue ? [{ person, names, clue }] : [];
    })
    .sort((a, b) => ORDER.indexOf(a.clue.kind) - ORDER.indexOf(b.clue.kind));
}
