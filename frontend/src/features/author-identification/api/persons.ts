// Person search by name. BDRC matches the whole phrase only: asking it for "any of the words"
// or fuzzy spelling changes nothing, hence suggestNames below.
// To move to our backend later: keep the exported functions and change what they call.
import { msearch, type Hit as BdrcHit } from './bdrc';
import { personsBySound, type SoundMatch } from './sanskritNames';
import { boDate, boDigits, cleanName, hasNameIn, hasTibetan, namedAs, nameParts, trimLabel, withoutTitles, wylieToTibetan } from '../utils';
import type { BdrcPerson, NameLookup, NameSuggestion, PersonPage } from '../types';

export const PAGE_SIZE = 10;

interface Source {
  prefLabel_bo_x_ewts?: string[];
  altLabel_bo_x_ewts?: string[];
  prefLabel_en?: string[];
  birthDate?: string;
  deathDate?: string;
  associatedCentury?: number[];
}

type Hit = BdrcHit<Source>;

function personQuery(name: string, from: number, size: number) {
  return {
    from,
    size,
    highlight: {
      fields: { prefLabel_bo_x_ewts: {}, altLabel_bo_x_ewts: { fragment_size: 500 } },
    },
    query: {
      function_score: {
        script_score: { script: { id: 'bdrc-score' } },
        query: {
          bool: {
            filter: [{ term: { type: 'Person' } }],
            must: [
              {
                multi_match: {
                  type: 'phrase',
                  query: name,
                  fields: ['prefLabel_bo_x_ewts^1', 'prefLabel_en^1', 'altLabel_bo_x_ewts^0.6', 'altLabel_en^0.6'],
                },
              },
            ],
          },
        },
      },
    },
  };
}

/** As the Tibetan version of their BDRC page has it. A date BDRC leaves out is left out. */
function datesOf({ birthDate, deathDate, associatedCentury }: Hit['_source']): string | null {
  if (birthDate && deathDate) return `${boDate(birthDate)} – ${boDate(deathDate)}`;
  if (birthDate) return `${/XX/.test(birthDate) ? 'འཁྲུངས་དུས།' : 'འཁྲུངས་ལོ།'} ${boDate(birthDate)}`;
  if (deathDate) return `འདས་དུས། ${boDate(deathDate)}`;
  if (associatedCentury?.length) return associatedCentury.map((c) => `དུས་རབས་${boDigits(c)}`).join(' ');
  return null;
}

function toPerson(hit: Hit): BdrcPerson {
  const wylie = trimLabel(hit._source.prefLabel_bo_x_ewts?.[0] ?? '');
  const other = hit._source.prefLabel_en?.[0] ?? hit._id;
  const alias = hit.highlight?.altLabel_bo_x_ewts?.[0]?.replace(/<\/?em>/g, '');
  const nameMatched = Boolean(hit.highlight?.prefLabel_bo_x_ewts?.length);
  return {
    id: hit._id,
    nameBo: wylie ? wylieToTibetan(wylie) : other,
    matchedName: alias && !nameMatched ? wylieToTibetan(alias) : null,
    dates: datesOf(hit._source),
  };
}

/** All their Tibetan names. */
const tibetanNames = ({ _source }: Hit) => [...(_source.prefLabel_bo_x_ewts ?? []), ...(_source.altLabel_bo_x_ewts ?? [])].map(wylieToTibetan);

/** These persons, each with all their Tibetan names. */
export async function fetchPersonsByIds(ids: string[], signal?: AbortSignal): Promise<{ person: BdrcPerson; names: string[] }[]> {
  const { hits } = await msearch<Source>(
    { size: ids.length, query: { bool: { filter: [{ term: { type: 'Person' } }, { terms: { _id: ids } }] } } },
    signal,
  );
  return hits.map((hit) => ({ person: toPerson(hit), names: tibetanNames(hit) }));
}

/** A person found by the sound of their Sanskrit name, with that name when it is not their main one. */
function soundMatchToPerson({ hit, name, wylie, reason, closest }: SoundMatch): BdrcPerson {
  const person = toPerson(hit);
  const matched = wylie ? wylieToTibetan(name) : name;
  return { ...person, matchedName: matched === person.nameBo ? null : matched, reason, suggested: closest };
}

/** BDRC's persons with this name, as it is spelled. */
async function searchSpelling(name: string, from: number, signal?: AbortSignal): Promise<PersonPage> {
  const hits = await msearch<Source>(personQuery(name, from, PAGE_SIZE), signal);
  return { total: hits.total.value, persons: hits.hits.map(toPerson) };
}

/** BDRC's persons with this Sanskrit name spelled another way, with or without a title in front; all at once. */
async function searchSound(name: string): Promise<PersonPage> {
  const matches = await personsBySound(hasTibetan(name) ? [name, withoutTitles(name)] : [name]);
  return { total: matches.length, persons: matches.map(soundMatchToPerson) };
}

/** BDRC's persons with this name; if none has it, those with a Sanskrit name that sounds the same. */
export async function searchPersons(name: string, from: number, signal?: AbortSignal): Promise<PersonPage> {
  const page = await searchSpelling(cleanName(name), from, signal);
  return page.total > 0 ? page : searchSound(cleanName(name));
}

// Few at a time, to go easy on BDRC.
const PARTS_AT_ONCE = 4;

/** For a name that found nobody: shorter forms of it that do, longest first. */
export async function suggestNames(name: string, signal?: AbortSignal): Promise<NameSuggestion[]> {
  const parts = nameParts(cleanName(name));
  for (let i = 0; i < parts.length; i += PARTS_AT_ONCE) {
    const found = await Promise.all(
      parts.slice(i, i + PARTS_AT_ONCE).map(async (part) => ({
        name: part,
        total: (await msearch<Source>(personQuery(part, 0, 1), signal)).total.value,
      })),
    );
    const some = found.filter((s) => s.total > 0);
    if (some.length > 0) return some;
  }
  return [];
}

/**
 * For "named …" (མིང་ཅན): the whole and the name itself, searched together, as each finds people
 * the other would hide. Those with the whole come first. BDRC also answers the whole with people
 * who only have "named" in their name: they are left out.
 */
async function searchNamed(asFound: string, own: string, signal?: AbortSignal): Promise<NameLookup | null> {
  const [whole, page] = await Promise.all([
    msearch<Source>(personQuery(asFound, 0, PAGE_SIZE), signal),
    searchSpelling(own, 0, signal),
  ]);
  const first = whole.hits.filter((hit) => hasNameIn(own, tibetanNames(hit))).map(toPerson);
  const persons = [...first, ...page.persons.filter((p) => !first.some((f) => f.id === p.id))];
  if (persons.length === 0) return null;
  return { query: page.total > 0 ? own : asFound, searched: [asFound, own], total: Math.max(page.total, persons.length), persons };
}

/**
 * BDRC's persons for a name found in the text, without the annotator typing it: the name as
 * found, else without its title and colophon words, else a Sanskrit name spelled another way,
 * else the longest shorter form that finds someone. Says which of them found the persons.
 */
export async function lookupName(name: string, signal?: AbortSignal): Promise<NameLookup> {
  const asFound = cleanName(name);
  const own = namedAs(asFound);
  const core = own ?? withoutTitles(asFound);
  if (own) {
    const named = await searchNamed(asFound, own, signal);
    if (named) return named;
  } else {
    for (const query of new Set([asFound, core])) {
      if (!query) continue;
      const page = await searchSpelling(query, 0, signal);
      if (page.total > 0) return { query, ...page };
    }
  }
  const bySound = await searchSound(own ?? asFound);
  if (bySound.total > 0) return { query: own ?? asFound, ...bySound };
  // With a shad inside, as found: without it, a form would go across from one name into the next.
  const [shorter, ...others] = await suggestNames(asFound.includes('།') ? asFound : core, signal);
  if (shorter) return { query: shorter.name, ...(await searchSpelling(shorter.name, 0, signal)), alsoFound: others.map((o) => o.name) };
  return { query: core, total: 0, persons: [] };
}
