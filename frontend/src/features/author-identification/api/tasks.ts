// Texts are BDRC's (batch items and editions, read through our backend, which holds the
// BDRC password); my texts are those "Assign work" handed me. Answers are saved in our
// backend, which sends them on to BDRC.
import { API_URL } from '@/config/api';
import { fetchWithAccessToken } from '@/lib/fetchWithAccessToken';
import type { AnswerPerson, AuthorAnswer, AuthorTask, CollectionAuthor, ExtractedName, SavedAnswer, SkippedName, TaskSummary, TextVersion } from '../types';
import { isSkipReason, isUnknownAuthor, NAME_SKIP, roleForApi, roleOfCode, UNKNOWN_REASON, unknownReasonOf } from '../guidelines';
import { cleanName, findName, hasTibetan, sameName, wylieToTibetan } from '../utils';
import { tr } from '../i18n';
import { scanGroupOf } from '@/features/dedup/api/scans';

const BASE = `${API_URL}/author-identification`;

/** A name in the texts, as BDRC's editions API gives it, with the versions it is in. */
interface ApiPerson {
  name_bo: string | null;
  evidence?: { names?: { name: string; witnesses?: string[] }[] } | null;
}

export interface ApiItem {
  item_id: number;
  edition_id: string;
  edition: { title_bo: string | null; n_witnesses: number; persons?: ApiPerson[] } | null;
  author_names?: string[];
}

interface ApiVersion {
  mw_id: string;
  role: string;
  root_mw_id: string | null;
  title_bo: string | null;
  bdrc_title_bo: string | null;
  collection_title_bo: string | null;
  author_name_bo: string | null;
  /** The authors BDRC's records give: of the text's own record (work), or of the collection it is in (collected_works). */
  bdrc_authors?: { p_id: string; name_bo: string | null; via?: string[] }[] | null;
  image_url: string | null;
  volume_id?: string | null;
  rep_id?: string | null;
  etext_source?: string | null;
  cstart?: number | null;
  cend?: number | null;
}

interface ApiEdition {
  edition_id: string;
  title_bo: string | null;
  base_mw_id: string;
  text_bo: string | null;
  persons?: ApiPerson[];
  versions?: ApiVersion[];
}

/** A call to our backend's Author Identification API; its error message when it fails. */
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithAccessToken(`${BASE}${path}`, init);
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      if (typeof body?.detail === 'string') detail = body.detail;
    } catch {
      /* not JSON */
    }
    if (res.status === 404) detail = tr('errors.notFound');
    if (res.status === 410) detail = tr('errors.replaced');
    throw new Error(detail || `Request failed (${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** The names BDRC lists for a text that are not among those it places in a version. */
const unplaced = (listed: string[], found: ExtractedName[]) => listed.filter((name) => !found.some((f) => sameName(f.name, name)));

/** Each name found, once per version it is in; then those only listed for the text. */
function namesOf(persons: ApiPerson[] = [], listed: string[] = []): ExtractedName[] {
  const names: ExtractedName[] = [];
  for (const p of persons) {
    let found = p.evidence?.names ?? [];
    if (found.length === 0 && p.name_bo) found = [{ name: p.name_bo, witnesses: [] }];
    for (const { name, witnesses = [] } of found) {
      if (witnesses.length === 0) names.push({ name, confidence: null, versionId: null, evidence: null });
      for (const w of witnesses) names.push({ name, confidence: null, versionId: w, evidence: null });
    }
  }
  return [...names, ...unplaced(listed, names).map((name) => ({ name, confidence: null, versionId: null, evidence: null }))];
}

/** The authors of the collections the versions are in, but not of the text's own record; those with fewest others first. */
function collectionAuthorsOf(versions: ApiVersion[]): CollectionAuthor[] {
  const authors = new Map<string, CollectionAuthor & { ofText: boolean; among: number }>();
  for (const v of versions) {
    const given = v.bdrc_authors ?? [];
    for (const { p_id: id, name_bo, via = [] } of given) {
      const author = authors.get(id) ?? { id, name: cleanName(name_bo ?? id), collections: [], ofText: false, among: given.length };
      if (via.includes('work')) author.ofText = true;
      const root = v.root_mw_id;
      if (root && !author.collections.some((c) => c.id === root)) author.collections.push({ id: root, title: v.collection_title_bo ?? root });
      author.among = Math.min(author.among, given.length);
      authors.set(id, author);
    }
  }
  return [...authors.values()]
    .filter((a) => !a.ofText)
    .sort((a, b) => a.among - b.among)
    .map(({ id, name, collections }) => ({ id, name, collections }));
}

/**
 * The names BDRC lists for a text without saying where they are: each with the versions it is
 * in, else as BDRC's own. The authors of the whole collection are left out: they are listed apart.
 */
function placeNames(names: string[], versions: TextVersion[], content: string, ofCollection: CollectionAuthor[]): ExtractedName[] {
  return names.flatMap((name): ExtractedName[] => {
    const at = versions.filter((v) => v.nameInVersion && sameName(v.nameInVersion, name));
    if (at.length > 0) return at.map((v) => ({ name, confidence: null, versionId: v.id, evidence: null }));
    // Where it is in the text is added for every name found there.
    if (findName(content, name) || ofCollection.some((a) => sameName(a.name, name))) return [];
    return [{ name, confidence: null, versionId: null, evidence: null, inBdrc: true }];
  });
}

/** Some titles come in Wylie; BDRC's site shows them in Tibetan script, and so do we. */
export function tibetan(text: string | null | undefined): string | null {
  if (!text) return null;
  return hasTibetan(text) ? text : wylieToTibetan(text);
}

// Versions cut out of a volume by the Outliner have a code after their collection's id
// ("MW8517_5d918883-…") and no BDRC page of their own; their collection has one.
const ownBdrcId = (mwId: string) => (mwId.includes('-') ? null : mwId);

function versionOf(v: ApiVersion): TextVersion {
  return {
    id: v.mw_id,
    bdrcId: ownBdrcId(v.mw_id),
    collection: v.root_mw_id ? { name: v.collection_title_bo ?? v.root_mw_id, bdrcId: v.root_mw_id } : null,
    title: tibetan(v.bdrc_title_bo ?? v.title_bo),
    nameInVersion: v.author_name_bo,
    scansUrl: v.image_url,
    scanGroup: scanGroupOf({ image_url: v.image_url, volume_id: v.volume_id ?? null }),
    inVolume: {
      rep_id: v.rep_id ?? null,
      volume_id: v.volume_id ?? null,
      etext_source: v.etext_source ?? null,
      cstart: v.cstart ?? null,
      cend: v.cend ?? null,
    },
    base: v.role === 'base',
  };
}

/** One of my texts, as our backend lists it, with BDRC's item. */
interface ApiMyText {
  batch_id: string;
  item_id: number;
  assigned_at: string;
  completed_at: string | null;
  item: ApiItem | null;
  answer: ApiAnswer | null;
}

/** A text's id here: its BDRC batch and item ("1/5"), as in its address. */
const textIdOf = (batchId: string, itemId: number | string) => `${batchId}/${itemId}`;

/** My texts (handed to me by "Assign work"), in the order they were given. */
export async function fetchTasks(): Promise<TaskSummary[]> {
  const mine = await request<ApiMyText[]>('/my-texts');
  return mine.map(({ batch_id, item_id, completed_at, item, answer }) => {
    const id = textIdOf(batch_id, item_id);
    return {
      id,
      editionId: item?.edition_id ?? '',
      authorNames: item?.author_names ?? [],
      title: tibetan(item?.edition?.title_bo) ?? item?.edition_id ?? id,
      versionCount: item?.edition?.n_witnesses ?? 0,
      extractedNames: namesOf(item?.edition?.persons, item?.author_names),
      answer: savedOf(answer),
      completed: completed_at != null,
    };
  });
}

/** Give me my next texts (5); none while I still have texts to finish. */
export async function claimTexts(): Promise<{ claimed: number }> {
  return request<{ claimed: number }>('/claim', { method: 'POST' });
}

/** One text of the batch, with its whole text and its versions. */
export async function fetchTask(id: string, known?: Pick<TaskSummary, 'editionId' | 'title' | 'authorNames'>): Promise<AuthorTask> {
  const [, batchId, itemId] = /^([A-Za-z0-9._-]{1,80})\/(\d+)$/.exec(id) ?? [];
  if (!batchId) throw new Error(tr('errors.notFound'));
  // From "My texts" the text's BDRC id is known: one request (of about 4 s) less.
  const item: Pick<ApiItem, 'edition_id' | 'author_names'> & { title?: string | null } = known
    ? { edition_id: known.editionId, author_names: known.authorNames, title: known.title }
    : await request<ApiItem>(`/batches/${encodeURIComponent(batchId)}/items/${itemId}`).then((i) => ({ ...i, title: i.edition?.title_bo }));
  const edition = await request<ApiEdition>(`/editions/${encodeURIComponent(item.edition_id)}`);
  const content = edition.text_bo ?? '';
  const versions = (edition.versions ?? []).map(versionOf);
  const collectionAuthors = collectionAuthorsOf(edition.versions ?? []);
  const found = namesOf(edition.persons);
  const listed = item.author_names ?? [];
  const names = [...found, ...placeNames(unplaced(listed, found), versions, content, collectionAuthors)];
  // A name that is also in the text itself can be shown there, as it is written there.
  const inText = [...new Set([...found.map((n) => n.name), ...listed].map(cleanName))].flatMap((name): ExtractedName[] => {
    const written = findName(content, name);
    return written ? [{ name, confidence: null, versionId: null, evidence: written }] : [];
  });
  return {
    id,
    editionId: edition.edition_id,
    title: tibetan(edition.title_bo ?? item.title) ?? edition.edition_id,
    content,
    versions,
    extractedNames: [...inText, ...names],
    collectionAuthors,
  };
}

// --- answers: saved in our backend, which sends them on to BDRC ----------------------

/** A person of an answer, as our backend keeps it (BDRC's form, plus the name to show). */
interface ApiAnswerPerson {
  person_answer: 'bdrc' | 'not_in_bdrc';
  p_id?: string;
  name_bo?: string;
  role: string;
  role_other?: string;
  confidence?: number;
  person_name?: string;
}

/** An answer as our backend saved it. */
export interface ApiAnswer {
  person_answer: 'bdrc' | 'not_in_bdrc' | 'unknown' | null;
  persons: ApiAnswerPerson[];
  confidence: number | null;
  note: string | null;
  text_rejected: boolean;
  reject_reason: string | null;
  data?: Record<string, unknown> | null;
  decided_at: string;
}

const personOf = (p: ApiAnswerPerson, fallback: number | null): AnswerPerson => {
  const role = roleOfCode(p.role, p.role_other);
  const roled = { role, roleOther: role === 'other' ? p.role_other : undefined, confidence: p.confidence ?? fallback };
  return p.person_answer === 'bdrc' && p.p_id
    ? { ...roled, inBdrc: true, personId: p.p_id, name: p.person_name ?? p.p_id }
    : { ...roled, inBdrc: false, name: p.name_bo ?? '' };
};

const skippedNamesOf = (value: unknown): SkippedName[] =>
  Array.isArray(value)
    ? value.flatMap((s) => (typeof s?.name === 'string' && s.reason === UNKNOWN_REASON[NAME_SKIP] ? [{ name: s.name, reason: NAME_SKIP }] : []))
    : [];

/** Back to the form's shape; null for an answer this tool does not know how to show. */
export function savedOf(a: ApiAnswer | null | undefined): SavedAnswer | null {
  if (!a) return null;
  const base = {
    note: a.note ?? '',
    skippedNames: skippedNamesOf(a.data?.skipped_names),
    savedAt: a.decided_at.endsWith('Z') ? a.decided_at : `${a.decided_at}Z`,
  };
  if (a.text_rejected) return isSkipReason(a.reject_reason) ? { ...base, kind: 'skipped', reason: a.reject_reason } : null;
  if (a.person_answer === 'unknown') return { ...base, kind: 'skipped', reason: unknownReasonOf(a.data?.unknown_reason) };
  if (a.persons?.length) return { ...base, kind: 'persons', persons: a.persons.map((p) => personOf(p, a.confidence)) };
  return null;
}

/** A person as our backend takes it: BDRC's form, with the name kept to show here. */
const apiPerson = (p: AnswerPerson): ApiAnswerPerson => ({
  ...(p.inBdrc ? { person_answer: 'bdrc', p_id: p.personId, person_name: p.name } : { person_answer: 'not_in_bdrc', name_bo: p.name }),
  ...roleForApi(p.role, p.roleOther),
  ...(p.confidence == null ? {} : { confidence: p.confidence }),
});

/** The answer as our backend takes it (it adds who answered and sends it to BDRC). */
function bodyOf(answer: AuthorAnswer, editionId: string) {
  const note = answer.note.trim() || null;
  // BDRC gets these too, in the same place as the reason the whole text is skipped.
  const data = answer.skippedNames.length > 0 ? { skipped_names: answer.skippedNames.map((s) => ({ name: s.name, reason: UNKNOWN_REASON[s.reason] })) } : {};
  if (answer.kind === 'skipped') {
    if (!isUnknownAuthor(answer.reason)) {
      return { edition_id: editionId, text_rejected: true, reject_reason: answer.reason, note, data };
    }
    const unknownReason = UNKNOWN_REASON[answer.reason];
    return { edition_id: editionId, person_answer: 'unknown', note, data: { ...data, ...(unknownReason ? { unknown_reason: unknownReason } : {}) } };
  }
  return { edition_id: editionId, persons: answer.persons.map(apiPerson), note, data };
}

/** Add one visit's active time on a text ("1/5") to mine. `keepalive` lets the request
 * finish while the page is closing. */
export async function addActiveTime(taskId: string, seconds: number, keepalive = false) {
  const [batchId, itemId] = taskId.split('/');
  await fetchWithAccessToken(`${BASE}/batches/${encodeURIComponent(batchId)}/items/${itemId}/active-time`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ seconds }),
    keepalive,
  });
}

/** Save my answer on a text ("1/5"). Our backend keeps it and sends it to BDRC. */
export async function saveAnswer(taskId: string, editionId: string, answer: AuthorAnswer): Promise<SavedAnswer> {
  const [batchId, itemId] = taskId.split('/');
  const saved = await request<ApiAnswer>(`/batches/${encodeURIComponent(batchId)}/items/${itemId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyOf(answer, editionId)),
  });
  return savedOf(saved) ?? { ...answer, savedAt: new Date().toISOString() };
}
