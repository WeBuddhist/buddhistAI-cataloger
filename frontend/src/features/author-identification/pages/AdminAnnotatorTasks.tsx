import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Loader2, Search } from 'lucide-react';
import AvatarWrapper from '@/components/AvatarWrapper';
import { Input } from '@/components/ui/input';
import type { AnnotatorTask, TaskStatus } from '../api/admin';
import { savedOf, tibetan, type ApiAnswer } from '../api/tasks';
import SkippedNames from '../components/SkippedNames';
import { roleLabel, skipLabel } from '../guidelines';
import { useAnnotatorTasks } from '../hooks';
import { useT } from '../i18n';
import { bdrcPage, FIELD } from '../utils';
import { adminTextPath, type FromList, spent, utc } from './adminFormat';
import { Segments } from './AdminAnnotators';

type Filter = 'all' | TaskStatus;
const FILTERS: Filter[] = ['all', 'in_progress', 'answered', 'skipped'];

const TH = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500';
const TD = 'px-4 py-3 align-top';

const STATUS_STYLE: Record<TaskStatus, string> = {
  in_progress: 'bg-amber-50 text-amber-800 ring-amber-200',
  answered: 'bg-green-50 text-green-800 ring-green-200',
  skipped: 'bg-gray-100 text-gray-700 ring-gray-200',
};

const when = (iso: string | null) =>
  iso ? utc(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';

const titleOf = (task: AnnotatorTask) =>
  tibetan(task.item?.edition?.title_bo) ?? task.edition_id ?? `${task.batch_id}/${task.item_id}`;

/** One person's texts, with their answers and time: what they did, text by text. Read-only. */
export default function AdminAnnotatorTasks() {
  const t = useT();
  const { userId = '' } = useParams<{ userId: string }>();
  const data = useAnnotatorTasks(userId);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const location = useLocation();

  const tasks = data.data?.tasks;
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, in_progress: 0, answered: 0, skipped: 0 };
    for (const task of tasks ?? []) {
      c.all += 1;
      c[task.status] += 1;
    }
    return c;
  }, [tasks]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (tasks ?? []).filter(
      (task) =>
        (filter === 'all' || task.status === filter) &&
        (!q || `${titleOf(task)} ${task.edition_id ?? ''} ${task.batch_id}/${task.item_id}`.toLowerCase().includes(q)),
    );
  }, [tasks, filter, search]);

  return (
    <div className="space-y-4 py-6">
      <Link to="/author-identification-admin/annotators" className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
        <ArrowLeft className="h-4 w-4" /> {t('tasks.back')}
      </Link>

      {data.isLoading && (
        <p className="flex items-center gap-2 py-8 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> {t('common.loading')}
        </p>
      )}
      {data.isError && (
        <p className="py-8 text-sm text-red-700">{t('tasks.loadFailed', { error: (data.error as Error).message })}</p>
      )}

      {data.data && (
        <>
          <div className="flex items-center gap-3">
            <div className="shrink-0">{data.data.picture && <AvatarWrapper src={data.data.picture} alt={data.data.name || data.data.email} />}</div>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold text-gray-900">{data.data.name || data.data.email}</h2>
              <p className="truncate text-sm text-gray-500">
                {t(`roles.${data.data.role}`)}
                {data.data.name && ` · ${data.data.email}`}
              </p>
            </div>
          </div>
          <p className="text-sm text-gray-600">{t('tasks.intro')} {t('tasks.clickText')}</p>
          {data.data.bdrc_error && (
            <p className="rounded-md bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{t('tasks.bdrcFailed', { error: data.data.bdrc_error })}</p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Segments
              label={t('annotators.status')}
              options={FILTERS}
              value={filter}
              onChange={setFilter}
              text={(f) => t('tasks.withCount', { label: t(`tasks.status.${f}`), n: counts[f] })}
            />
            <div className="relative min-w-48 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('tasks.search')}
                aria-label={t('tasks.search')}
                className={`h-9 pl-8 ${FIELD}`}
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className={TH}>{t('tasks.col.text')}</th>
                  <th className={TH}>{t('tasks.col.status')}</th>
                  <th className={TH}>{t('tasks.col.answer')}</th>
                  <th className={`${TH} text-right`}>{t('tasks.col.time')}</th>
                  <th className={TH}>{t('tasks.col.given')}</th>
                  <th className={TH}>{t('tasks.col.lastActivity')}</th>
                  <th className="w-10" aria-hidden />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                      {counts.all === 0 ? t('tasks.none') : t('tasks.noMatch')}
                    </td>
                  </tr>
                ) : (
                  rows.map((task) => (
                    <TaskRow
                      key={`${task.batch_id}/${task.item_id}`}
                      task={task}
                      // Previous / Next on the text go through this list, as filtered.
                      from={{
                        ids: rows.map((r) => `${r.batch_id}/${r.item_id}`),
                        back: { to: location.pathname, label: data.data.name || data.data.email },
                      }}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function TaskRow({ task, from }: Readonly<{ task: AnnotatorTask; from: FromList }>) {
  const t = useT();
  const navigate = useNavigate();
  const to = adminTextPath(`${task.batch_id}/${task.item_id}`);
  // The whole row opens the text, as in the Deduplicator; the title stays a link for the keyboard.
  return (
    <tr className="cursor-pointer hover:bg-gray-50" onClick={() => void navigate(to, { state: from })}>
      <td className={`${TD} max-w-sm`}>
        <Link
          to={to}
          state={from}
          onClick={(e) => e.stopPropagation()}
          title={t('tasks.open')}
          className="font-medium text-gray-900 hover:text-blue-700 hover:underline"
        >
          {titleOf(task)}
        </Link>
        <div className="mt-0.5 text-xs text-gray-500 tabular-nums">
          {t('tasks.batchItem', { batch: task.batch_id, item: task.item_id })}
          {task.edition_id && ` · ${task.edition_id}`}
        </div>
      </td>
      <td className={`${TD} whitespace-nowrap`}>
        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[task.status]}`}>
          {t(`tasks.status.${task.status}`)}
        </span>
        {task.replaced && <div className="mt-1 text-xs text-amber-700">{t('tasks.replaced')}</div>}
        {!task.assigned_at && <div className="mt-1 text-xs text-gray-500">{t('tasks.notGiven')}</div>}
      </td>
      <td className={TD}>
        {task.answer ? <AnswerSummary answer={task.answer} /> : <span className="text-gray-400">–</span>}
      </td>
      <td className={`${TD} whitespace-nowrap text-right tabular-nums text-gray-700`}>
        {task.seconds ? spent(Math.max(1, Math.round(task.seconds / 60))) : '–'}
      </td>
      <td className={`${TD} whitespace-nowrap text-gray-600`}>{when(task.assigned_at)}</td>
      <td className={`${TD} whitespace-nowrap text-gray-600`}>{when(task.last_activity)}</td>
      <td className={`${TD} pr-4`}>
        <ArrowRight className="h-4 w-4 text-blue-700" aria-label={t('tasks.open')} />
      </td>
    </tr>
  );
}

/** An answer as it was given: the persons in their roles, or why the text was skipped. */
export function AnswerSummary({ answer: given }: Readonly<{ answer: ApiAnswer }>) {
  const t = useT();
  const answer = savedOf(given);
  if (!answer) return <span className="text-gray-500">{t('tasks.unreadable')}</span>;
  return (
    <div className="space-y-1">
      {answer.kind === 'skipped' ? (
        <div className="text-gray-700">{skipLabel(answer.reason)}</div>
      ) : (
        <ul className="space-y-0.5">
          {answer.persons.map((p) => (
            <li key={`${p.inBdrc ? p.personId : p.name}|${p.role}|${p.roleOther ?? ''}`} className="text-gray-900">
              {p.inBdrc ? (
                <a href={bdrcPage(p.personId)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="font-monlam text-sm leading-relaxed hover:text-blue-700 hover:underline">
                  {p.name}
                </a>
              ) : (
                <span>
                  <span className="font-monlam text-sm leading-relaxed">{p.name}</span> <span className="text-xs font-normal text-gray-500">({t('tasks.notInBdrc')})</span>
                </span>
              )}
              <span className="text-xs text-gray-500">
                {' · '}
                {p.role === 'other' && p.roleOther ? p.roleOther : roleLabel(p.role)}
                {p.confidence != null && ` · ${t('tasks.sure', { n: p.confidence })}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <SkippedNames names={answer.skippedNames} />
      {/* A line per name found, as written; in the Tibetan font (not slanted), as the names are. */}
      {answer.note && <p className="font-monlam text-xs leading-relaxed break-words whitespace-pre-line text-gray-600">{answer.note}</p>}
    </div>
  );
}
