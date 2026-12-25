import { toWylie } from 'jsewts';
import { looksSanskrit } from './sanskrit';
import { cleanName, sameName, syllablesOf, within, withoutTitles } from './utils';
import { tibetanForms, translatedIn } from './tibetanForms';
import type { BdrcPerson, NameLookup, TitlePerson } from './types';

/** The people of one name found, with those the text's title also points to first. */
export interface NamePeople {
  /** From the title, and with this name: to list first. */
  first: BdrcPerson[];
  /** From the title only: their name is not the one found, which BDRC has for nobody, or not surely. */
  titleOnly: BdrcPerson[];
}

export interface CombinedClues {
  /** For each name found, in their order. */
  names: NamePeople[];
  /** From the title only, when there is no name they would go under. */
  apart: BdrcPerson[];
}

// More than a few is a title many texts share: it says nothing.
const MOST_TITLE_ONLY = 3;

/**
 * BDRC has the name, as it is written, for someone: not only a shorter form of it, nor one that
 * only sounds like it. A Sanskrit name never settles it: several people translated theirs alike.
 */
function hasName(name: string, lookup: NameLookup): boolean {
  if (lookup.total === 0 || looksSanskrit(toWylie(name))) return false;
  if (!sameName(lookup.query, name) && !sameName(lookup.query, withoutTitles(name))) return false;
  return !lookup.persons[0].reason;
}

/**
 * Sets the persons the title points to against the names found. One with the name found too is
 * the likeliest. (A lookup is undefined while on its way, null when it failed.) One without it is shown only where BDRC does not have the name: elsewhere the
 * name in the text is right more often than the title.
 */
export function combineClues(names: string[], lookups: (NameLookup | null | undefined)[], fromTitle: TitlePerson[] = []): CombinedClues {
  const combined: CombinedClues = { names: names.map(() => ({ first: [], titleOnly: [] })), apart: [] };
  if (fromTitle.length === 0 || lookups.includes(undefined)) return combined;
  const known = lookups.map((l, i) => l != null && hasName(names[i], l));
  const forms = names.map(tibetanForms);
  let titleOnly: BdrcPerson[] = [];
  for (const { person, names: own, clue } of fromTitle) {
    const core = (name: string) => syllablesOf(withoutTitles(cleanName(name)));
    const at = names.findIndex(
      (name, i) => lookups[i]?.persons.some((p) => p.id === person.id) || own.some((n) => within(core(name), syllablesOf(n))),
    );
    if (at >= 0) {
      const found = lookups[at]?.persons.find((p) => p.id === person.id);
      combined.names[at].first.push({ ...person, ...found, clue, suggested: false });
    } else {
      titleOnly.push({ ...person, clue, translated: forms.map((f) => translatedIn(f, own)).find(Boolean) });
    }
  }
  combined.names.forEach(({ first }, i) => {
    // Several with the name and the title: none is likelier than the others. And where several
    // names are found, the title may well point to a teacher or commentator: it says why, no more.
    if (first.length === 1 && names.length === 1) first[0].suggested = known[i] || first[0].reason != null;
  });
  // Title and name agree, the name in Tibetan: that settles which of them. Else a similar
  // title counts only for want of the same one.
  const agreeing = titleOnly.filter((p) => p.translated);
  const surer = agreeing.length > 0 ? agreeing : titleOnly.filter((p) => p.clue?.kind !== 'similarTitle');
  if (surer.length > 0) titleOnly = surer;
  if (agreeing.length === 1 && names.length === 1) agreeing[0].suggested = true;
  const open = known.flatMap((k, i) => (k ? [] : [i]));
  const wanted = names.length === 0 || (open.length > 0 && combined.names.every(({ first }) => first.length === 0));
  if (wanted && titleOnly.length <= MOST_TITLE_ONLY) {
    if (open.length === 1) combined.names[open[0]].titleOnly = titleOnly;
    else combined.apart = titleOnly;
  }
  return combined;
}
