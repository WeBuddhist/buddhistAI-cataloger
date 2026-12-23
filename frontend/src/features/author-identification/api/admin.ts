// The admins' overview: how far each batch is (BDRC's counts and ours), and each person's work.
import { request, type ApiAnswer, type ApiItem } from './tasks';

export interface BatchProgress {
  batch_id: string;
  note: string | null;
  created_at: string | null;
  /** From BDRC: texts in the batch, and those answered there. */
  total: number;
  done: number;
  /** Texts this tool has handed out of it. */
  handed_out: number;
}

export interface PersonProgress {
  user_id: string;
  name: string | null;
  email: string;
  picture: string | null;
  role: string;
  given: number;
  in_progress: number;
  answered: number;
  skipped: number;
  minutes: number;
  last_activity: string | null;
}

export interface Overview {
  /** Oldest first; empty, with batch_error, when BDRC can't be reached. */
  batches: BatchProgress[];
  /** Current answers skipped: author_not_known, author_not_found, author_unknown (before the split), text_not_clean, text_not_cropped. */
  skipped_by_reason: Record<string, number>;
  /** Duplicate reports: to_check, same, different. */
  duplicates: { to_check: number; same: number; different: number };
  batch_error: string | null;
  totals: { handed_out: number; in_progress: number; answered: number; skipped: number; minutes: number };
  /** People with access or work, and those of them who have started. */
  people: number;
  working: number;
}

export const fetchOverview = () => request<Overview>('/admin/overview');

/** open: not handed out yet; in_progress: handed out, no answer; answered; skipped. */
export type AdminTaskStatus = 'open' | 'in_progress' | 'answered' | 'skipped';

/** One text of any batch, as the Tasks list shows it. */
export interface AdminTaskRow {
  batch_id: string;
  item_id: number;
  title: string | null;
  status: AdminTaskStatus;
  /** Its current answer saved here, and who gave it; null when none (or given at BDRC directly). */
  answer: ApiAnswer | null;
  answered_by: string | null;
  /** Who holds it, while in progress. */
  assigned_to: string | null;
}

/** The current answer's kind: persons in BDRC, not in BDRC, "I don't know", a rejected text, or no answer. */
export type AdminTaskAnswer = 'bdrc' | 'not_in_bdrc' | 'unknown' | 'rejected' | 'none';
export type AdminTaskSort = 'id' | 'id_desc' | 'latest';

export interface AdminTaskQuery {
  /** An item ID (321 or #321) or part of a title. */
  q?: string;
  batch?: string;
  status?: AdminTaskStatus;
  answer?: AdminTaskAnswer;
  /** A user id: gave the current answer, or holds the text. */
  person?: string;
  sort?: AdminTaskSort;
  offset: number;
  limit: number;
}

export interface AdminTaskList {
  total: number;
  rows: AdminTaskRow[];
  /** Every matching text in order ("batch/item"), not just this page. */
  ids: string[];
  /** For the filters: every batch, and everyone who gave a current answer or holds a text. */
  batches: string[];
  people: { user_id: string; name: string }[];
}

/** Every text of every batch, by item ID, searched, filtered and sorted: one page, and how many match. */
export function fetchAdminTasks({ offset, limit, ...rest }: AdminTaskQuery) {
  const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
  for (const [key, value] of Object.entries(rest)) if (value) params.set(key, value);
  return request<AdminTaskList>(`/admin/tasks?${params.toString()}`);
}

/** A period as ISO instants, `until` excluded; both unset = all time. */
export interface Period {
  since?: string;
  until?: string;
}

/** Each person's work, the busiest first; with a period, only the work done in it. */
export function fetchAnnotators(period: Period) {
  const q = new URLSearchParams();
  if (period.since) q.set('since', period.since);
  if (period.until) q.set('until', period.until);
  const query = q.toString();
  return request<PersonProgress[]>(`/admin/annotators${query ? `?${query}` : ''}`);
}

export type TaskStatus = 'in_progress' | 'answered' | 'skipped';

/** A text handed to a person or answered by them. */
export interface AnnotatorTask {
  batch_id: string;
  item_id: number;
  edition_id: string | null;
  status: TaskStatus;
  /** Null when it was never handed to them (an admin answering someone else's text). */
  assigned_at: string | null;
  completed_at: string | null;
  /** Their newest answer; null while in progress. */
  answer: ApiAnswer | null;
  /** Someone else answered the text after them. */
  replaced: boolean;
  seconds: number;
  last_activity: string | null;
  /** BDRC's item; null when BDRC no longer lists it or can't be reached. */
  item: ApiItem | null;
}

export interface AnnotatorTasks {
  user_id: string;
  name: string | null;
  email: string;
  picture: string | null;
  role: string;
  /** The most recent first. */
  tasks: AnnotatorTask[];
  /** Why the texts come without BDRC's items, when BDRC can't be reached. */
  bdrc_error: string | null;
}

/** One person's texts, with their answers and time. */
export const fetchAnnotatorTasks = (userId: string) =>
  request<AnnotatorTasks>(`/admin/annotators/${encodeURIComponent(userId)}/tasks`);

/** A saved answer with who gave it and how far it is on its way to BDRC. */
export interface AnswerBy extends ApiAnswer {
  id: string;
  user_id: string;
  user_name: string | null;
  user_email: string | null;
  /** pending / running / succeeded (BDRC has it) / failed (BDRC refused it) / superseded. */
  sync_state: string;
  last_error: string | null;
}

/** Every answer saved on a text ("1/5"), the newest (its current answer) first. */
export function fetchAnswerHistory(textId: string) {
  const [batchId, itemId] = textId.split('/');
  return request<AnswerBy[]>(`/batches/${encodeURIComponent(batchId)}/items/${itemId}/answers`);
}
