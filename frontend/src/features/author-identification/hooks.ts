import { useCallback, useEffect } from 'react';
import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  keepPreviousData,
} from '@tanstack/react-query';
import { fetchAdminTasks, fetchAnnotatorTasks, fetchAnnotators, fetchAnswerHistory, fetchOverview, type AdminTaskQuery, type Period } from './api/admin';
import { decideDuplicate, fetchDuplicates, removeDuplicate, reportDuplicate } from './api/duplicates';
import { fetchNames, fetchPersonImage, fetchPersonRecord, fetchTerms, isTerm, termFallback } from './api/personRecord';
import { fetchPersonWorks } from './api/personWorks';
import { fetchPersonsByIds, lookupName, searchPersons, suggestNames } from './api/persons';
import { fetchColophonLines } from './api/colophons';
import { fetchTitlePersons } from './api/sameTitle';
import { useActiveTimer } from '@/hooks/useActiveTimer';
import { addActiveTime, claimTexts, fetchTask, fetchTasks, saveAnswer } from './api/tasks';
import { fetchVersionDetails } from './api/versions';
import type { AuthorAnswer, AuthorTask, TaskSummary } from './types';

const root = ['author-identification'] as const;

const keys = {
  tasks: [...root, 'tasks'] as const,
  duplicates: [...root, 'duplicates'] as const,
  overview: [...root, 'admin', 'overview'] as const,
  annotators: (period: Period) => [...root, 'admin', 'annotators', period] as const,
  annotatorTasks: (userId: string) => [...root, 'admin', 'annotator-tasks', userId] as const,
  allTasks: (query: AdminTaskQuery) => [...root, 'admin', 'all-tasks', query] as const,
  answerHistory: (id: string) => [...root, 'admin', 'answer-history', id] as const,
  admin: [...root, 'admin'] as const,
  task: (id: string) => [...root, 'task', id] as const,
  versionDetails: (id: string) => [...root, 'version-details', id] as const,
  person: (id: string) => [...root, 'person', id] as const,
  names: (ids: string[]) => [...root, 'names', ids] as const,
  terms: (ids: string[]) => [...root, 'terms', ids] as const,
  personWorks: (id: string) => [...root, 'person-works', id] as const,
  personImage: (wikidataId: string) => [...root, 'person-image', wikidataId] as const,
  persons: (name: string) => [...root, 'persons', name] as const,
  suggestions: (name: string) => [...root, 'suggestions', name] as const,
  titlePersons: (title: string, versionIds: string[]) => [...root, 'title-persons', title, versionIds] as const,
  personsByIds: (ids: string[]) => [...root, 'persons-by-ids', ids] as const,
  colophons: (name: string) => [...root, 'colophons', name] as const,
  lookup: (name: string) => [...root, 'lookup', name] as const,
};

/** My texts with their answers. */
export const useTasks = () => useQuery({ queryKey: keys.tasks, queryFn: fetchTasks });

// A text is big (up to 1 MB) and hardly changes while it is being worked on.
const TASK_STALE_MS = 30 * 60 * 1000;

const taskOptions = (id: string, known?: TaskSummary) =>
  queryOptions({
    queryKey: keys.task(id),
    queryFn: () => fetchTask(id, known?.editionId ? known : undefined),
    staleTime: TASK_STALE_MS,
    retry: false,
  });

/** One text; with what "My texts" knows of it, one request less. */
export function useTask(id: string) {
  const client = useQueryClient();
  const known = client.getQueryData<TaskSummary[]>(keys.tasks)?.find((t) => t.id === id);
  return useQuery(taskOptions(id, known));
}

/** Loads my texts still to do in the background, so opening one is at once. */
export function usePrefetchTasks(tasks: TaskSummary[] | undefined) {
  const client = useQueryClient();
  useEffect(() => {
    for (const t of tasks ?? []) {
      if (!t.answer && !t.completed && t.editionId) void client.prefetchQuery(taskOptions(t.id, t));
    }
  }, [client, tasks]);
}

/** BDRC's details of a text's versions, by version id. */
export const useVersionDetails = (task: Pick<AuthorTask, 'id' | 'versions'>) =>
  useQuery({
    queryKey: keys.versionDetails(task.id),
    queryFn: ({ signal }) => fetchVersionDetails(task.versions, signal),
  });

export function useSaveAnswer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, editionId, answer }: { taskId: string; editionId: string; answer: AuthorAnswer }) =>
      saveAnswer(taskId, editionId, answer),
    // Awaited, so the next page opens on the list as it is now; the admin pages (a text's
    // answers, a person's texts) show the new answer too.
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: keys.tasks }), client.invalidateQueries({ queryKey: keys.admin })]),
  });
}

// Time per text, as in the Deduplicator (see the shared hook for what counts). A text that
// was already answered when the visit began only gets the visit's time if the visit ends
// with a changed answer (`commit`); rereading it and leaving adds nothing.
const IDLE_AFTER_MS = 2.5 * 60 * 1000;

export function useTextActiveTime(taskId: string, alreadyAnswered: boolean, enabled = true) {
  return useActiveTimer({
    visitKey: taskId,
    enabled,
    idleAfterMs: IDLE_AFTER_MS,
    holdUntilCommit: alreadyAnswered,
    send: addActiveTime,
  });
}

/** "Assign work": my next texts. */
export function useClaimTexts() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: claimTexts,
    onSuccess: () => client.invalidateQueries({ queryKey: keys.tasks }),
  });
}

// BDRC's search sometimes answers 500 for a moment (often when several searches go at once);
// asked again a little later it answers. Annotators would read an error as "not in BDRC", so
// every search of BDRC's persons tries again on its own, 2, 4 and 8 seconds later.
const BDRC_RETRY = { retry: 3, retryDelay: (attempt: number) => 1000 * 2 ** attempt } as const;

/** BDRC persons with this name; nothing is asked while it is empty. */
export const usePersonSearch = (name: string) =>
  useInfiniteQuery({
    queryKey: keys.persons(name),
    queryFn: ({ pageParam, signal }) => searchPersons(name, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.persons.length, 0);
      return last.persons.length > 0 && loaded < last.total ? loaded : undefined;
    },
    enabled: name.length > 0,
    ...BDRC_RETRY,
  });

const lookupOptions = (name: string, enabled: boolean) =>
  queryOptions({
    queryKey: keys.lookup(name),
    queryFn: ({ signal }) => lookupName(name, signal),
    enabled: enabled && name.length > 0,
    staleTime: 30 * 60_000,
    ...BDRC_RETRY,
  });

/** BDRC's persons for a name found in the text, looked up on their own; kept while the text is open. */
export const useNameLookup = (name: string, enabled: boolean) => useQuery(lookupOptions(name, enabled));

/** The same, for several names at once (one shared cache with useNameLookup). */
export const useNameLookups = (names: string[], enabled: boolean) =>
  useQueries({ queries: names.map((name) => lookupOptions(name, enabled)) });

/** The persons BDRC gives as the author of this text elsewhere; kept while the text is open. */
export const useTitlePersons = (title: string, versionIds: string[], enabled: boolean) =>
  useQuery({
    queryKey: keys.titlePersons(title, versionIds),
    queryFn: ({ signal }) => fetchTitlePersons(title, versionIds, signal),
    enabled,
    staleTime: 30 * 60_000,
    ...BDRC_RETRY,
  });

/** These BDRC persons, by their ids; kept while the text is open. */
export const usePersonsByIds = (ids: string[]) =>
  useQuery({
    queryKey: keys.personsByIds(ids),
    queryFn: ({ signal }) => fetchPersonsByIds(ids, signal),
    enabled: ids.length > 0,
    staleTime: 30 * 60_000,
    ...BDRC_RETRY,
  });

/** Colophons elsewhere in BDRC that seem to say who has this Sanskrit name. */
export const useColophonLines = (name: string) =>
  useQuery({
    queryKey: keys.colophons(name),
    queryFn: ({ signal }) => fetchColophonLines(name, signal),
    staleTime: 30 * 60_000,
    ...BDRC_RETRY,
  });

export const useNameSuggestions = (name: string, enabled: boolean) =>
  useQuery({
    queryKey: keys.suggestions(name),
    queryFn: ({ signal }) => suggestNames(name, signal),
    enabled,
    ...BDRC_RETRY,
  });

/** Every report of a person who has two BDRC ids. */
/** The admins' overview; refreshed every minute while open. */
export const useOverview = () => useQuery({ queryKey: keys.overview, queryFn: fetchOverview, refetchInterval: 60_000 });

/** Each person's work in the period; refreshed every minute while open. */
export const useAnnotators = (period: Period) =>
  useQuery({ queryKey: keys.annotators(period), queryFn: () => fetchAnnotators(period), refetchInterval: 60_000, placeholderData: keepPreviousData });

/** One page of every text of every batch; the last page stays shown while the next loads. */
export const useAdminTasks = (query: AdminTaskQuery) =>
  useQuery({ queryKey: keys.allTasks(query), queryFn: () => fetchAdminTasks(query), placeholderData: keepPreviousData });

/** One person's texts; refreshed every minute while open. */
export const useAnnotatorTasks = (userId: string) =>
  useQuery({ queryKey: keys.annotatorTasks(userId), queryFn: () => fetchAnnotatorTasks(userId), refetchInterval: 60_000, enabled: !!userId });

/** Every answer saved on a text, with who gave it (admins). */
export const useAnswerHistory = (textId: string, enabled = true) =>
  useQuery({ queryKey: keys.answerHistory(textId), queryFn: () => fetchAnswerHistory(textId), enabled });

export const useDuplicates = () => useQuery({ queryKey: keys.duplicates, queryFn: fetchDuplicates });

export function useReportDuplicate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: reportDuplicate,
    onSuccess: () => client.invalidateQueries({ queryKey: keys.duplicates }),
  });
}

export function useRemoveDuplicate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: removeDuplicate,
    onSuccess: () => client.invalidateQueries({ queryKey: keys.duplicates }),
  });
}

export function useDecideDuplicate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: Parameters<typeof decideDuplicate>[1] }) => decideDuplicate(id, decision),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.duplicates }),
  });
}

/** Records hardly change, so going back and forth between results asks for each once. */
const RECORD_STALE_MS = 60 * 60 * 1000;

const personRecordOptions = (id: string) =>
  queryOptions({
    queryKey: keys.person(id),
    queryFn: ({ signal }) => fetchPersonRecord(id, signal),
    staleTime: RECORD_STALE_MS,
    retry: 1,
  });

const personWorksOptions = (id: string) =>
  infiniteQueryOptions({
    queryKey: keys.personWorks(id),
    queryFn: ({ pageParam, signal }) => fetchPersonWorks(id, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.works.length, 0);
      return last.works.length > 0 && loaded < last.total ? loaded : undefined;
    },
    staleTime: RECORD_STALE_MS,
    retry: 1,
  });

export const usePersonRecord = (id: string) => useQuery(personRecordOptions(id));

export const usePersonWorks = (id: string) => useInfiniteQuery(personWorksOptions(id));

/** Loads a person before they are opened, as their record takes a while to come. */
export function usePrefetchPerson() {
  const client = useQueryClient();
  return useCallback(
    (id: string) => {
      void client.prefetchQuery(personRecordOptions(id));
      void client.prefetchInfiniteQuery(personWorksOptions(id));
    },
    [client],
  );
}

/** Names of BDRC records by id, once they are there. */
export function useNames(ids: string[]) {
  const terms = ids.filter(isTerm);
  const records = ids.filter((id) => !isTerm(id));
  const recordNames = useQuery({
    queryKey: keys.names(records),
    queryFn: ({ signal }) => fetchNames(records, signal),
    enabled: records.length > 0,
    staleTime: RECORD_STALE_MS,
    retry: 1,
  });
  // Apart, so that the slow ones do not hold up the others.
  const termNames = useQuery({
    queryKey: keys.terms(terms),
    queryFn: ({ signal }) => fetchTerms(terms, signal),
    enabled: terms.length > 0,
    staleTime: RECORD_STALE_MS,
    retry: 1,
  });
  return {
    /** Undefined while it is loading; the id itself when BDRC has no name for it. */
    nameOf: (id: string): string | undefined => {
      const { data, isLoading } = isTerm(id) ? termNames : recordNames;
      if (isLoading) return undefined;
      return data?.[id] ?? (isTerm(id) ? termFallback(id) : id);
    },
  };
}

export const usePersonImage = (wikidataId: string | null) =>
  useQuery({
    queryKey: keys.personImage(wikidataId ?? ''),
    queryFn: ({ signal }) => fetchPersonImage(wikidataId ?? '', signal),
    enabled: wikidataId != null,
    staleTime: RECORD_STALE_MS,
    retry: false,
  });
