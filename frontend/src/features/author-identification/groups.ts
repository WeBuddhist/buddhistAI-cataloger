import { sameSanskrit } from './sanskrit';
import { syllablesOf, within, withoutTitles } from './utils';

/**
 * The names found, put together when they are one person written differently: one's name
 * (titles left out) is part of the other's ("ནམ་མཁའ་དཔལ" and "ཤཱཀྱའི་དགེ་སློང་ནམ་མཁའ་དཔལ").
 * Or when they are one Sanskrit name spelled differently ("རྟ་ཛྙཱ་ན་ཤྲཱི" and "རྟ་ཛྙ་ན་ཤྲི").
 * Each group keeps the order of the names; groups come in the order of their first name.
 */
export function groupNames(names: string[]): string[][] {
  const cores = names.map((n) => syllablesOf(withoutTitles(n)));
  const group = names.map((_, i) => i);
  const root = (i: number): number => {
    let r = i;
    while (group[r] !== r) r = group[r];
    return r;
  };
  names.forEach((_, i) => {
    for (let j = 0; j < i; j += 1) {
      if (within(cores[i], cores[j]) || within(cores[j], cores[i]) || sameSanskrit(cores[i].join('་'), cores[j].join('་'))) group[root(i)] = root(j);
    }
  });
  const groups = new Map<number, string[]>();
  names.forEach((n, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), n]));
  return [...groups.values()];
}

/** Whether two names are one person written differently, as groupNames puts them. */
export const samePerson = (a: string, b: string) => groupNames([a, b]).length === 1;
