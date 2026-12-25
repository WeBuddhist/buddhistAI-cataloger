import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import RequireAccess from '../access/RequireAccess';
import AuthorPanel, { type PanelStep } from '../components/AuthorPanel';
import GuidelinesLink from '../components/GuidelinesLink';
import SourceViewer, { type SourceTab } from '../components/SourceViewer';
import TextView from '../components/TextView';
import { usePrefetchTasks, useTask, useTasks, useTextActiveTime } from '../hooks';
import type { AuthorTask, SavedAnswer } from '../types';
import { cleanName, nameCandidates } from '../utils';
import { useT } from '../i18n';

const ROOT = '/author-identification';

/** Where a text is worked on from: the texts around it, its answer, and where to go back to. */
export interface WorkspaceContext {
  /** The texts Previous / Next go through, in order; this one among them. */
  ids: string[];
  /** The text's current answer, or null. */
  saved: SavedAnswer | null;
  hrefOf: (id: string) => string;
  /** Kept when going to the previous or next text (the list it was opened from). */
  navState?: unknown;
  back: { to: string; label: string };
  /** After the first answer on the text; without it, the text stays open with its answer. */
  onFirstSave?: () => void;
  /** Time on the text counts as the annotator's (not when an admin corrects it). */
  countTime: boolean;
  /** Shown above the text (an admin's view of the answers saved on it). */
  above?: ReactNode;
}

export default function Workspace() {
  return (
    <RequireAccess>
      <TextPage />
    </RequireAccess>
  );
}

function TextPage() {
  // A text is a BDRC batch item: /author-identification/<batch>/<item>.
  const t = useT();
  const navigate = useNavigate();
  const { batchId = '', itemId = '' } = useParams<{ batchId: string; itemId: string }>();
  const textId = `${batchId}/${itemId}`;
  const tasks = useTasks();
  const task = useTask(textId);
  // The others, so going on to the next one is at once.
  usePrefetchTasks(tasks.data);

  const error = tasks.error ?? task.error;
  if (error) {
    return (
      <div className="p-8 text-sm text-red-700">
        {t('workspace.loadFailed', { error: error.message })}{' '}
        <Link to={ROOT} className="underline">
          {t('workspace.backToList')}
        </Link>
      </div>
    );
  }
  if (!tasks.data || !task.data) return <LoadingSkeleton />;
  if (!tasks.data.some((x) => x.id === textId)) {
    return (
      <div className="p-8 text-sm text-gray-700">
        {t('workspace.notYours')}{' '}
        <Link to={ROOT} className="text-blue-600 underline">
          {t('workspace.backToList')}
        </Link>
      </div>
    );
  }

  const list = tasks.data;
  const index = list.findIndex((x) => x.id === textId);
  // On to the next text without an answer, from here and then from the top; the list when
  // that was the last one.
  const afterFirstAnswer = () => {
    const open = [...list.slice(index + 1), ...list.slice(0, index)].find((x) => !x.answer && !x.completed);
    void navigate(open ? `${ROOT}/${open.id}` : ROOT);
    toast.success(t(open ? 'workspace.saved' : 'workspace.savedLast'), {
      // Not at the bottom right, where it would cover Submit on the next text.
      position: 'top-center',
    });
  };

  // Keyed so another text starts from fresh state.
  return (
    <WorkspaceView
      key={task.data.id}
      task={task.data}
      context={{
        ids: list.map((x) => x.id),
        saved: list[index]?.answer ?? null,
        hrefOf: (id) => `${ROOT}/${id}`,
        back: { to: ROOT, label: t('common.myTexts') },
        onFirstSave: afterFirstAnswer,
        countTime: true,
      }}
    />
  );
}

export function WorkspaceView({ task, context }: Readonly<{ task: AuthorTask; context: WorkspaceContext }>) {
  const t = useT();
  const navigate = useNavigate();
  const { ids, saved } = context;
  const index = ids.indexOf(task.id);
  const candidates = useMemo(() => nameCandidates(task.extractedNames), [task.extractedNames]);
  const { commit: commitActiveTime } = useTextActiveTime(task.id, saved != null, context.countTime);

  const [tab, setTab] = useState<SourceTab>('text');
  // Focus mode of the versions: the BDRC page takes all the room on the left.
  const [focus, setFocus] = useState(false);
  const focused = focus && tab === 'versions';
  useEffect(() => {
    if (!focused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocus(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focused]);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [evidence, setEvidence] = useState(
    () => task.extractedNames.find((n) => n.versionId == null)?.evidence ?? null,
  );
  const [focusEvidence, setFocusEvidence] = useState(0);
  // The annotator's own search. The names found are looked up on their own, each with its people
  // under it in the author panel; nobody is picked for the annotator.
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  // A saved skip opens on step 2, where it was given; persons on the search, with their list.
  const [kind, setKind] = useState<PanelStep>(saved?.kind === 'skipped' ? 'skipped' : 'person');
  const [editing, setEditing] = useState(saved == null);

  const prevId = index > 0 ? ids[index - 1] : undefined;
  const nextId = index >= 0 ? ids[index + 1] : undefined;
  const goTo = (id: string) => navigate(context.hrefOf(id), { state: context.navState });

  const search = (name: string) => {
    const clean = cleanName(name);
    setQuery(clean);
    setSearched(clean);
    // A name can be searched from the text too, whatever the author panel is showing.
    setKind('person');
    setEditing(true);
  };
  const showVersion = (id: string) => {
    setVersionId(id);
    setTab('versions');
  };
  const showEvidence = (quote: string) => {
    setTab('text');
    setEvidence(quote);
    setFocusEvidence((n) => n + 1);
  };

  const afterFirstAnswer =
    context.onFirstSave ??
    (() => {
      setEditing(false);
      toast.success(t('panel.saved'), { position: 'top-center' });
    });

  return (
    // 65px: the navigation bar and its border.
    <div className="flex min-h-[calc(100dvh-65px)] flex-col bg-white text-base lg:h-[calc(100dvh-65px)]">
      <header className={focused ? 'hidden' : 'flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-gray-200 px-4 py-2'}>
        <Link to={context.back.to} className="inline-flex shrink-0 items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
          <ArrowLeft className="h-4 w-4" /> {context.back.label}
        </Link>
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
          <h1 className="truncate font-monlam text-base leading-loose text-gray-900" title={task.title}>
            {task.title}
          </h1>
          <span className="shrink-0 rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-600" title={t('workspace.bdrcId')}>
            {task.editionId}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* In sight at every step, and in one place only. */}
          <GuidelinesLink />
          <span className="mx-1 h-5 w-px bg-gray-200" aria-hidden />
          <span className="text-sm tabular-nums text-gray-500">
            {index >= 0 && t('workspace.position', { n: index + 1, total: ids.length })}
          </span>
          <Button variant="outline" size="icon-sm" aria-label={t('workspace.previous')} title={t('workspace.previous')} className="cursor-pointer bg-white" disabled={!prevId} onClick={() => prevId && goTo(prevId)}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label={t('workspace.next')} title={t('workspace.next')} className="cursor-pointer bg-white" disabled={!nextId} onClick={() => nextId && goTo(nextId)}>
            <ChevronRight />
          </Button>
        </div>
      </header>
      {!focused && context.above}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <main className="h-[75dvh] min-h-0 lg:h-auto">
          <SourceViewer
            tab={tab}
            onTabChange={setTab}
            focus={focus}
            onFocusChange={setFocus}
            task={task}
            versionId={versionId}
            onVersionChange={setVersionId}
            onSearchName={search}
          >
            <TextView
              content={task.content}
              evidence={evidence}
              focusEvidence={focusEvidence}
              onSearchName={search}
            />
          </SourceViewer>
        </main>
        <div className="min-h-0 border-t border-gray-200 lg:border-l lg:border-t-0">
          <AuthorPanel
            taskId={task.id}
            editionId={task.editionId}
            taskTitle={task.title}
            candidates={candidates}
            collectionAuthors={task.collectionAuthors}
            versions={task.versions}
            saved={saved}
            kind={kind}
            onKindChange={setKind}
            editing={editing}
            onEditingChange={setEditing}
            query={query}
            searched={searched}
            onQueryChange={setQuery}
            onSearch={search}
            onShowEvidence={showEvidence}
            onShowVersion={showVersion}
            onShowVersions={() => setTab('versions')}
            onAnswerSaved={commitActiveTime}
            onSaved={afterFirstAnswer}
            onNext={nextId ? () => goTo(nextId) : undefined}
          />
        </div>
      </div>
    </div>
  );
}

/** The page's shape while a text loads (a long text takes a few seconds the first time). */
export function LoadingSkeleton() {
  const t = useT();
  const bar = 'animate-pulse rounded bg-gray-200';
  return (
    <div role="status" aria-label={t('workspace.loading')} className="flex min-h-[calc(100dvh-65px)] flex-col bg-white lg:h-[calc(100dvh-65px)]">
      <div className="flex items-center gap-4 border-b border-gray-200 px-4 py-3">
        <div className={`${bar} h-4 w-20`} />
        <div className={`${bar} h-5 max-w-md flex-1`} />
        <div className={`${bar} ml-auto h-7 w-24`} />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-4 px-6 py-6">
          <div className={`${bar} h-8 w-48`} />
          {[92, 100, 96, 88, 100, 94, 70, 98, 90, 85].map((w, i) => (
            <div key={i} className={`${bar} mx-auto h-4 max-w-3xl`} style={{ width: `${w}%` }} />
          ))}
        </div>
        <div className="space-y-4 border-t border-gray-200 px-4 py-4 lg:border-l lg:border-t-0">
          <div className={`${bar} h-28 w-full`} />
          <div className={`${bar} h-9 w-full`} />
          <div className={`${bar} h-10 w-full`} />
          <div className={`${bar} h-24 w-full`} />
        </div>
      </div>
      <span className="sr-only">{t('workspace.loadingDots')}</span>
    </div>
  );
}
