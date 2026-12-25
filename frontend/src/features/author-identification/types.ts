import type { PersonRole, SkipReason } from './guidelines';

/** One copy of a text. `bdrcId` is null when the copy has no page of its own on BDRC. */
export interface TextVersion {
  id: string;
  bdrcId: string | null;
  /** Null when the copy is not in any BDRC collection (e.g. a local upload). */
  collection: { name: string; bdrcId: string } | null;
  /** Its title, as BDRC has it. */
  title: string | null;
  /** The author's name as written in this version, when one was found. */
  nameInVersion: string | null;
  /** Its scans on BDRC. */
  scansUrl: string | null;
  /** The BDRC image group of its scans (the `_001` id for NLM volumes); null when it has none. */
  scanGroup: string | null;
  /** Where its text is in BDRC's volumes, to find its pages among the scans. */
  inVolume: VersionInVolume;
  /** The version the text comes from. */
  base: boolean;
}

/** A version's text in BDRC's OCR volumes: the volume, and its characters there. */
export interface VersionInVolume {
  rep_id: string | null;
  volume_id: string | null;
  etext_source: string | null;
  cstart: number | null;
  cend: number | null;
}

/** What BDRC's records say about a version; null where they say nothing. */
export interface VersionDetails {
  /** Recorded for this version itself. */
  author: string | null;
  printed: string | null;
  date: string | null;
  publisher: string | null;
  size: string | null;
  script: string | null;
}

/** A name found in the text or in one of its versions. */
export interface ExtractedName {
  name: string;
  /** 0 to 1; BDRC gives none for now. */
  confidence: number | null;
  /** The version it was found in; null for the text itself. */
  versionId: string | null;
  /** Quoted from there. */
  evidence: string | null;
  /** Only in BDRC's record of the text: neither in the text itself nor in a version. */
  inBdrc?: boolean;
}

/** The same name, with everywhere it was found. */
export interface NameCandidate {
  name: string;
  confidence: number | null;
  found: Pick<ExtractedName, 'versionId' | 'evidence' | 'inBdrc'>[];
}

/** One deduplicated text to find the author of. `id` is its place in the batch. */
export interface AuthorTask {
  id: string;
  /** BDRC's id of the text (edition). */
  editionId: string;
  title: string;
  content: string;
  versions: TextVersion[];
  /** They can differ from one version to another. */
  extractedNames: ExtractedName[];
  /** Whom BDRC gives for the whole collection a version is in, not for this text. */
  collectionAuthors: CollectionAuthor[];
}

/** A BDRC collection a text is in. */
export interface InCollection {
  id: string;
  title: string;
}

/** An author of the whole collection, who may have nothing to do with the text. */
export interface CollectionAuthor {
  id: string;
  name: string;
  collections: InCollection[];
}

export interface BdrcPerson {
  id: string;
  nameBo: string;
  /** Another name of theirs, when that is what the search matched. */
  matchedName: string | null;
  dates: string | null;
  /** Found by the sound of a Sanskrit name: how BDRC's name differs from the one looked for. */
  reason?: 'spelling' | 'shorter' | 'longer';
  /** Closer to the name looked for than anyone else found. */
  suggested?: boolean;
  /** BDRC gives them as the author of this text elsewhere: where. */
  clue?: TitleClue;
  /** Their name, when it is the Tibetan form of the Sanskrit one looked for. */
  translated?: string;
  /** BDRC gives them as an author of these collections, which the text is in. */
  collections?: InCollection[];
}

/** A BDRC text that names an author: a version of the text, or one with the same or a similar title. */
export interface TitleClue {
  kind: 'version' | 'sameTitle' | 'similarTitle';
  textId: string;
  title: string;
}

/** A Sanskrit name in the colophon of another BDRC text, with the words around it. */
export interface ColophonLine {
  before: string;
  name: string;
  after: string;
  textId: string;
  title: string;
}

/** A person the title points to, with all their names, to compare with those found. */
export interface TitlePerson {
  person: BdrcPerson;
  names: string[];
  clue: TitleClue;
}

export interface PersonPage {
  total: number;
  persons: BdrcPerson[];
}

/** BDRC's persons for a name found, and the form of the name that found them. */
export interface NameLookup extends PersonPage {
  query: string;
  /** All forms searched together, when more than that one. */
  searched?: string[];
  /** Other shorter forms of the name that find someone too, when only a shorter form did. */
  alsoFound?: string[];
}

/** A shorter form of a name that does find someone. */
export interface NameSuggestion {
  name: string;
  total: number;
}

/** A person of the text, in a role: in BDRC, or named but not in BDRC. */
export type AnswerPerson = { role: PersonRole; roleOther?: string; confidence: number | null } & (
  | { inBdrc: true; personId: string; name: string }
  | { inBdrc: false; name: string }
);

/** A name found in the text that the annotator looked at and did not add, and why. */
export interface SkippedName {
  name: string;
  reason: SkipReason;
}

/** The persons of the text, each in a role and with how sure the annotator is of them (1 to 5),
 * at least one; or the text skipped. The note holds anything else about the authors. */
export type AuthorAnswer = { note: string; skippedNames: SkippedName[] } & (
  | { kind: 'persons'; persons: AnswerPerson[] }
  | { kind: 'skipped'; reason: SkipReason }
);

export type SavedAnswer = AuthorAnswer & { savedAt: string };

/** One of my texts, as listed. */
export interface TaskSummary {
  id: string;
  /** BDRC's id of the text (edition); empty if BDRC no longer lists it. */
  editionId: string;
  /** The author names BDRC found, as listed. */
  authorNames: string[];
  title: string;
  versionCount: number;
  extractedNames: ExtractedName[];
  /** Null while it is to do. */
  answer: SavedAnswer | null;
  /** Our backend has my answer on it. */
  completed: boolean;
}

export type DuplicateDecision = 'same' | 'different';

/** Two BDRC persons reported as one and the same. Nothing changes in BDRC by it. */
export interface DuplicateReport {
  id: string;
  persons: [BdrcPerson, BdrcPerson];
  reason: string;
  /** The text it was noticed on. */
  text: { id: string; title: string };
  reportedBy: string;
  reportedAt: string;
  /** Null while it is to be checked. */
  decision: { kind: DuplicateDecision; note: string; by: string; at: string } | null;
  /** Reported by me: I may take it back while it is not decided. */
  mine: boolean;
}

/** One value of a person's record: words, or another record, shown by its name. */
export type RecordValue = { text: string } | { id: string };

/** A line of a person's record, with BDRC's own Tibetan label. */
export interface RecordRow {
  label: string;
  /** Under a label of their own (when, where) for events. */
  values: { label?: string; value: RecordValue }[];
}

/** A person's record on BDRC, as BDRC has it. */
export interface PersonRecord {
  /** Names and events. */
  life: RecordRow[];
  /** Family, teachers, tradition and so on. */
  relations: RecordRow[];
  links: { label: string; href: string }[];
  wikidataId: string | null;
}

export interface PersonImage {
  src: string;
  /** Its page on Wikimedia Commons, with the licence and who made it. */
  page: string;
}

/** A work on BDRC: a book, or a text inside one. */
export interface BdrcWork {
  id: string;
  title: string;
  /** The BDRC id of the book or collection it is in. */
  collectionId: string | null;
}

export interface WorkPage {
  total: number;
  works: BdrcWork[];
}
