import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Loader2, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { SimplePagination } from '@/components/ui/simple-pagination';
import type { AdminTaskRow, AdminTaskStatus } from '../api/admin';
import { tibetan } from '../api/tasks';
import { useAdminTasks } from '../hooks';
import { useT } from '../i18n';
import { FIELD } from '../utils';
import { AnswerSummary } from './AdminAnnotatorTasks';
import { adminTextPath, type FromList } from './adminFormat';

const PAGE = 50;
const TH = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500';
const TD = 'px-4 py-3 align-top';

const STATUS_STYLE: Record<AdminTaskStatus, string> = {
  open: 'bg-white text-gray-600 ring-gray-200',
  in_progress: 'bg-amber-50 text-amber-800 ring-amber-200',
  answered: 'bg-green-50 text-green-800 ring-green-200',
  skipped: 'bg-gray-100 text-gray-700 ring-gray-200',
};

const idOf = (row: AdminTaskRow) => `${row.batch_id}/${row.item_id}`;

/** Every text of every batch, searchable by item ID or title. Search and page live in the
 * address, so Back from a text returns to the same view; a row opens the text, and Previous /
 * Next there go through this page's texts. */
export default function AdminTasks() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(0, Number(params.get('page') ?? 0) || 0);
  const list = useAdminTasks({ q: q || undefined, offset: page * PAGE, limit: PAGE });

  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams(params);
    const text = search.trim();
    if (text) next.set('q', text);
    else next.delete('q');
    next.delete('page');
    setParams(next, { replace: true });
  };
  const goTo = (n: number) => {
    const next = new URLSearchParams(params);
    if (n) next.set('page', String(n));
    else next.delete('page');
    setParams(next, { replace: true });
  };

  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const from: FromList = {
    ids: rows.map(idOf),
    back: { to: location.pathname + location.search, label: t('admin.nav.tasks') },
  };
  const open = (row: AdminTaskRow) => void navigate(adminTextPath(idOf(row)), { state: from });

  return (
    <div className="space-y-4 py-6">
      <p className="text-sm text-gray-600">{t('adminTasks.intro')}</p>

      <form onSubmit={onSearch} className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('adminTasks.search')}
          aria-label={t('adminTasks.search')}
          className={`h-9 pl-8 ${FIELD}`}
        />
      </form>

      {list.isError && (
        <p className="text-sm text-red-700">{t('adminTasks.loadFailed', { error: (list.error as Error).message })}</p>
      )}

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className={TH}>{t('adminTasks.col.text')}</th>
              <th className={TH}>{t('adminTasks.col.status')}</th>
              <th className={TH}>{t('adminTasks.col.answer')}</th>
              <th className={TH}>{t('adminTasks.col.by')}</th>
              <th className="w-10" aria-hidden />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {list.isLoading && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                  <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                  {t('common.loading')}
                </td>
              </tr>
            )}
            {list.data && rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                  {q ? t('adminTasks.noMatch', { q }) : t('adminTasks.none')}
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={idOf(row)} className="cursor-pointer hover:bg-gray-50" onClick={() => open(row)}>
                <td className={`${TD} max-w-sm`}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      open(row);
                    }}
                    title={t('tasks.open')}
                    className="cursor-pointer text-left font-medium text-gray-900 hover:text-blue-700 hover:underline"
                  >
                    {tibetan(row.title) ?? idOf(row)}
                  </button>
                  <div className="mt-0.5 text-xs text-gray-500 tabular-nums">
                    {t('tasks.batchItem', { batch: row.batch_id, item: row.item_id })}
                  </div>
                </td>
                <td className={`${TD} whitespace-nowrap`}>
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[row.status]}`}>
                    {t(`adminTasks.status.${row.status}`)}
                  </span>
                </td>
                <td className={TD}>
                  {row.answer ? <AnswerSummary answer={row.answer} /> : <span className="text-gray-400">–</span>}
                </td>
                <td className={`${TD} text-gray-700`}>
                  {row.answered_by ??
                    (row.assigned_to ? (
                      <span className="text-gray-500">{t('adminTasks.holds', { name: row.assigned_to })}</span>
                    ) : (
                      <span className="text-gray-400">–</span>
                    ))}
                </td>
                <td className={`${TD} pr-4`}>
                  <ArrowRight className="h-4 w-4 text-blue-700" aria-hidden />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {total > PAGE && (
        <SimplePagination
          canGoPrev={page > 0}
          canGoNext={(page + 1) * PAGE < total}
          onPrev={() => goTo(page - 1)}
          onNext={() => goTo(page + 1)}
          label={t('adminTasks.range', { from: page * PAGE + 1, to: Math.min(total, (page + 1) * PAGE), total })}
          labelPosition="left"
          isDisabled={list.isFetching}
        />
      )}
      {total > 0 && total <= PAGE && <p className="text-sm text-gray-500">{t('adminTasks.count', { count: total })}</p>}
    </div>
  );
}
