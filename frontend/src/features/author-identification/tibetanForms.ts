// The Tibetan forms of a Sanskrit name: "བཛྲ་ཀེ་ཏུ" is "རྡོ་རྗེ་རྒྱལ་མཚན". A Tibetan author's Sanskrit
// name is his Tibetan name translated word by word, so it can be translated back, not always
// into the same words: a help to search and to check a person, never proof by itself.
import { toWylie } from 'jsewts';
import { looksSanskrit, soundOf } from './sanskrit';
import { cleanName, syllablesOf, within, withoutTitles } from './utils';

/** Words of Sanskrit names, with how they are said in Tibetan names, the usual one first. */
const DICTIONARY: Record<string, string[]> = {
  abhaya: ['འཇིགས་མེད'],
  acala: ['མི་གཡོ'],
  akshobhya: ['མི་བསྐྱོད'],
  akshaya: ['མི་ཟད'],
  aloka: ['སྣང་བ'],
  amogha: ['དོན་ཡོད'],
  amrita: ['བདུད་རྩི'],
  ananda: ['ཀུན་དགའ'],
  artha: ['དོན'],
  ayus: ['ཚེ'],
  bala: ['སྟོབས'],
  bhadra: ['བཟང་པོ'],
  bodhi: ['བྱང་ཆུབ'],
  buddha: ['སངས་རྒྱས'],
  buddhi: ['བློ', 'བློ་གྲོས'],
  candra: ['ཟླ་བ'],
  dana: ['སྦྱིན་པ'],
  deva: ['ལྷ'],
  dhara: ['འཛིན'],
  dharma: ['ཆོས', 'ཆོས་ཀྱི'],
  dhvaja: ['རྒྱལ་མཚན'],
  dhyana: ['བསམ་གཏན'],
  garbha: ['སྙིང་པོ'],
  ghosha: ['དབྱངས'],
  guna: ['ཡོན་ཏན'],
  indra: ['དབང་པོ'],
  ishvara: ['དབང་ཕྱུག'],
  jaya: ['རྒྱལ་བ'],
  jina: ['རྒྱལ་བ'],
  jnana: ['ཡེ་ཤེས'],
  kalyana: ['དགེ་བ'],
  kara: ['འབྱུང་གནས'],
  akara: ['འབྱུང་གནས'],
  karma: ['ཀརྨ', 'ཕྲིན་ལས', 'འཕྲིན་ལས'],
  karuna: ['སྙིང་རྗེ'],
  ketu: ['རྒྱལ་མཚན', 'ཏོག'],
  kirti: ['གྲགས་པ'],
  kumara: ['གཞོན་ནུ'],
  loka: ['འཇིག་རྟེན'],
  maitri: ['བྱམས་པ'],
  mangala: ['བཀྲ་ཤིས'],
  mani: ['ནོར་བུ'],
  manjughosha: ['འཇམ་དབྱངས'],
  manjushri: ['འཇམ་དཔལ'],
  mati: ['བློ་གྲོས'],
  mitra: ['བཤེས་གཉེན'],
  muni: ['ཐུབ་པ'],
  nirmala: ['དྲི་མེད'],
  oddiyana: ['ཨོ་རྒྱན'],
  padma: ['པདྨ', 'པད་མ'],
  pala: ['སྐྱོང'],
  prabha: ['འོད', 'འོད་ཟེར'],
  prajna: ['ཤེས་རབ'],
  punya: ['བསོད་ནམས'],
  raja: ['རྒྱལ་པོ'],
  rakshita: ['འཚོ'],
  rashmi: ['འོད་ཟེར'],
  ratna: ['རིན་ཆེན', 'དཀོན་མཆོག'],
  sagara: ['རྒྱ་མཚོ'],
  samantabhadra: ['ཀུན་ཏུ་བཟང་པོ', 'ཀུན་བཟང'],
  samanta: ['ཀུན་བཟང', 'ཀུན་ཏུ་བཟང་པོའི'],
  samudra: ['རྒྱ་མཚོ'],
  sangha: ['དགེ་འདུན'],
  shakya: ['ཤཱཀྱ', 'ཤཱ་ཀྱ'],
  shanti: ['ཞི་བ'],
  shasana: ['བསྟན་པ', 'བསྟན་པའི'],
  shasanadhara: ['བསྟན་འཛིན'],
  shila: ['ཚུལ་ཁྲིམས'],
  shri: ['དཔལ'],
  shura: ['དཔའ་བོ'],
  siddha: ['གྲུབ་པ'],
  siddhi: ['དངོས་གྲུབ', 'གྲུབ་པ'],
  simha: ['སེང་གེ'],
  singha: ['སེང་གེ'],
  subhashita: ['ལེགས་བཤད'],
  sukha: ['བདེ་བ'],
  sumati: ['བློ་བཟང'],
  suresha: ['ལྷ་དབང'],
  surendra: ['ལྷ་དབང'],
  surya: ['ཉི་མ'],
  tejas: ['གཟི་བརྗིད'],
  vagindra: ['ངག་དབང'],
  vajra: ['རྡོ་རྗེ'],
  vidya: ['རིག་པ'],
  vidyadhara: ['རིག་འཛིན'],
  vijaya: ['རྣམ་རྒྱལ', 'རྣམ་པར་རྒྱལ་བ'],
  vimala: ['དྲི་མེད'],
  vira: ['དཔའ་བོ'],
  virya: ['བརྩོན་འགྲུས'],
};
const WORDS = Object.entries(DICTIONARY).map(([word, forms]) => ({ sound: soundOf(word), forms }));

/** The words a name is made of, in as few as possible; null when some part of it is no word known. */
function wordsOf(sound: string): string[][] | null {
  if (sound === '') return [];
  let best: string[][] | null = null;
  for (const word of WORDS) {
    if (!sound.startsWith(word.sound)) continue;
    const after = sound.slice(word.sound.length);
    // "ratna" and "artha" run together: "ratnartha".
    const rests = word.sound.endsWith('a') && after ? [after, `a${after}`] : [after];
    for (const rest of rests.map(wordsOf)) {
      if (rest && (!best || rest.length + 1 < best.length)) best = [word.forms, ...rest];
    }
  }
  return best;
}

// "བཟང་པོ" is "བཟང" before another word, and "ཆོས་ཀྱི" only comes there.
const LAST_PART = /་(པ|པོ|བ|བོ)$/;
const LINKING = /་ཀྱི$|འི$/;
const inside = (form: string) => form.replace(LAST_PART, '');

const MOST_FORMS = 12;
// Sanskrit titles before a name.
const HONORIFICS = new Set(['bhikshu', 'acarya', 'pandita', 'guru'].map(soundOf));

/**
 * The Tibetan forms of a Sanskrit name, the likeliest first. Words before it that are not
 * Sanskrit (a title, a place: "ཉག་རེ་གུ་ན་པྲ་བྷ") are left out. None when it is a single word, the
 * name of many, or not all of it is known.
 */
export function tibetanForms(name: string): string[] {
  const syllables = syllablesOf(withoutTitles(cleanName(name)));
  for (let start = 0; start < syllables.length; start += 1) {
    const before = syllables.slice(0, start).join('་');
    // A Sanskrit word there that is not known is part of the name: without it, it is another name.
    if (looksSanskrit(toWylie(before)) && !HONORIFICS.has(soundOf(before))) return [];
    const part = syllables.slice(start).join('་');
    const words = looksSanskrit(toWylie(part)) ? wordsOf(soundOf(part)) : null;
    if (!words || words.length < 2) continue;
    let forms = [''];
    words.forEach((options, i) => {
      const last = i === words.length - 1;
      const fitting = last ? options.filter((o) => !LINKING.test(o)) : options.map(inside);
      forms = fitting.flatMap((o) => forms.map((f) => (f ? `${f}་${o}` : o))).slice(0, MOST_FORMS);
    });
    return forms;
  }
  return [];
}

/** The Tibetan form of a name found that is among a person's names, if any. */
export const translatedIn = (forms: string[], names: string[]): string | undefined =>
  forms.find((f) => names.some((n) => within(syllablesOf(inside(f)), syllablesOf(n))));
