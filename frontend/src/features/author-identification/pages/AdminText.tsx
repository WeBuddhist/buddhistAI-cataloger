import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import RequireAccess from '../access/RequireAccess';
import { useAuthorIdMe } from '../access/hooks';
import { isAuthorIdAdmin } from '../access/utils';
import type { AnswerBy } from '../api/admin';
import { savedOf } from '../api/tasks';
import { useAnswerHistory, useTask } from '../hooks';
import { useT } from '../i18n';
import { adminTextPath, type FromList, utc } from './adminFormat';
import { AnswerSummary } from './AdminAnnotatorTasks';
import { LoadingSkeleton, WorkspaceView } from './Workspace';

const ANNOTATORS = '/author-identification-admin/annotators';

/** Any text, for an admin: every answer saved on it above the text, and the answer screen,
 * where the admin's answer replaces the current one (and is sent to BDRC like any other). */
export default function AdminText() {
  return (
    <RequireAccess>
      <AdminTextPage />
    </RequireAccess>
  );
}

function AdminTextPage() {
  const t = useT();
  const me = useAuthorIdMe();
  const { batchId = '', itemId = '' } = useParams<{ batchId: string; itemId: string }>();
  const textId = `${batchId}/${itemId}`;
  // Opened from a list (a person's texts, or Tasks): Previous / Next go through it. Opened by its address: alone.
  const from = useLocation().state as FromList | null;
  const admin = isAuthorIdAdmin(me.data);
  const task = useTask(textId);
  const history = useAnswerHistory(textId, admin);

  if (me.isLoading) return <LoadingSkeleton />;
  if (!admin) return <Navigate to="/author-identification" replace />;
  const back = from?.back ?? { to: ANNOTATORS, label: t('adminText.back') };
  const error = task.error ?? history.error;
  if (error) {
    return (
      <div className="p-8 text-sm text-red-700">
        {t('workspace.loadFailed', { error: error.message })}{' '}
        <Link to={back.to} className="underline">
          {back.label}
        </Link>
      </div>
    );
  }
  if (!task.data || !history.data) return <LoadingSkeleton />;

  return (
    <WorkspaceView
      // Keyed so another text starts from fresh state.
      key={task.data.id}
      task={task.data}
      context={{
        ids: from?.ids ?? [textId],
        saved: savedOf(history.data[0]),
        hrefOf: adminTextPath,
        navState: from,
        back,
        countTime: false,
        above: <History answers={history.data} />,
      }}
    />
  );
}

const SYNC_STYLE: Record<string, string> = {
  succeeded: 'text-green-700',
  failed: 'text-red-700',
  pending: 'text-amber-700',
  running: 'text-amber-700',
};

/** Every answer saved on the text, the current one first, with who gave it and when. */
function History({ answers }: Readonly<{ answers: AnswerBy[] }>) {
  const t = useT();
  return (
    <section aria-label={t('adminText.history')} className="border-b border-amber-200 bg-amber-50/60 px-4 py-2.5 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-medium text-gray-900">
          {t('adminText.history')} <span className="font-normal text-gray-500">({answers.length})</span>
        </h2>
        <p className="text-xs text-gray-600">{t('adminText.hint')}</p>
      </div>
      {answers.length === 0 ? (
        <p className="mt-1 text-gray-600">{t('adminText.none')}</p>
      ) : (
        // On wider screens one set of columns for every answer, each as wide as its words: who and
        // when, then the answer in the rest. On a phone each answer stacks.
        <ol className="mt-2 max-h-56 space-y-2 overflow-y-auto pr-2 sm:grid sm:grid-cols-[max-content_minmax(0,1fr)] sm:gap-x-8 sm:gap-y-2 sm:space-y-0 lg:gap-x-12">
          {answers.map((a, i) => (
            <li
              key={a.id}
              className={`flex flex-col gap-1.5 rounded-md px-3 py-2.5 sm:col-span-2 sm:px-4 sm:grid sm:grid-cols-subgrid ${i === 0 ? 'bg-white ring-1 ring-amber-200' : ''}`}
            >
              <div className="min-w-0 sm:max-w-sm">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-gray-900">{a.user_name || a.user_email || a.user_id}</span>
                  {i === 0 && (
                    <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-green-800 ring-1 ring-green-200 ring-inset">
                      {t('adminText.current')}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-gray-500">
                  <span className="whitespace-nowrap">
                    {utc(a.decided_at).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {' · '}
                  <span className={`whitespace-nowrap ${SYNC_STYLE[a.sync_state] ?? 'text-gray-500'}`} title={a.last_error ?? undefined}>
                    {t(`adminText.sync.${a.sync_state}`, { defaultValue: a.sync_state })}
                  </span>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <AnswerSummary answer={a} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
