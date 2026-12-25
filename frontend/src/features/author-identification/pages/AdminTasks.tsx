import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDownUp, ArrowRight, Loader2, Search, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SimplePagination } from '@/components/ui/simple-pagination';
import type { AdminTaskAnswer, AdminTaskRow, AdminTaskSort, AdminTaskStatus } from '../api/admin';
import { tibetan } from '../api/tasks';
import { useAdminTasks } from '../hooks';
import { useT } from '../i18n';
import { FIELD } from '../utils';
import { AnswerSummary } from './AdminAnnotatorTasks';
import { adminTextPath, type FromList } from './adminFormat';

const PAGE = 50;
const TH = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500';
const TD = 'px-4 py-3 align-top';
// The dropdowns can't hold an empty value, so "Any" stands for no filter.
const ANY = '__any';
// Search waits this long after the last key before it runs.
const SEARCH_DELAY = 350;

const STATUSES: AdminTaskStatus[] = ['open', 'in_progress', 'answered', 'skipped'];
const ANSWERS: AdminTaskAnswer[] = ['bdrc', 'not_in_bdrc', 'unknown', 'rejected', 'none'];
const SORTS: AdminTaskSort[] = ['id', 'id_desc', 'latest'];
// URL keys of the filters behind the Filters button (search and sort sit outside it).
const FILTER_KEYS = ['batch', 'status', 'answer', 'person'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

const STATUS_STYLE: Record<AdminTaskStatus, string> = {
  open: 'bg-white text-gray-600 ring-gray-200',
  in_progress: 'bg-amber-50 text-amber-800 ring-amber-200',
  answered: 'bg-green-50 text-green-800 ring-green-200',
  skipped: 'bg-gray-100 text-gray-700 ring-gray-200',
};

const idOf = (row: AdminTaskRow) => `${row.batch_id}/${row.item_id}`;

/** Every text of every batch: searched by item ID or title, filtered, sorted. All of it lives in
 * the address, so Back from a text returns to the same view; a row opens the text, and Previous /
 * Next there go through every text that matches, in this order, not only this page's. */
export default function AdminTasks() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key) ?? '';
  const page = Math.max(0, Number(get('page')) || 0);
  const sort = (get('sort') || 'id') as AdminTaskSort;
  const list = useAdminTasks({
    q: get('q') || undefined,
    batch: get('batch') || undefined,
    status: (get('status') || undefined) as AdminTaskStatus | undefined,
    answer: (get('answer') || undefined) as AdminTaskAnswer | undefined,
    person: get('person') || undefined,
    sort,
    offset: page * PAGE,
    limit: PAGE,
  });

  const q = get('q');
  const active = FILTER_KEYS.filter((k) => params.get(k));
  const [showFilters, setShowFilters] = useState(active.length > 0);

  // Any change other than the page starts again from the first page.
  const set = useCallback(
    (key: string, value: string) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          if (key !== 'page') next.delete('page');
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  // Search as you type, a moment after the last key; Enter searches at once.
  const [search, setSearch] = useState(q);
  useEffect(() => setSearch((s) => (s.trim() === q ? s : q)), [q]);
  useEffect(() => {
    const text = search.trim();
    if (text === q) return;
    const timer = setTimeout(() => set('q', text), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [search, q, set]);
  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    set('q', search.trim());
  };
  const clearAll = () => setParams(get('sort') ? new URLSearchParams({ sort: get('sort') }) : new URLSearchParams(), { replace: true });

  const people = list.data?.people ?? [];
  const valueLabel = (key: FilterKey, v: string): string => {
    if (key === 'status') return t(`adminTasks.status.${v}`);
    if (key === 'answer') return t(`adminTasks.answer.${v}`);
    if (key === 'person') return people.find((p) => p.user_id === v)?.name ?? v;
    return v;
  };

  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const from: FromList = {
    // The whole filtered list, so Previous / Next on a text go past the end of this page.
    ids: list.data?.ids ?? rows.map(idOf),
    back: { to: location.pathname + location.search, label: t('admin.nav.tasks') },
  };
  const open = (row: AdminTaskRow) => void navigate(adminTextPath(idOf(row)), { state: from });

  return (
    <div className="space-y-3 py-6">
      <p className="text-sm text-gray-600">{t('adminTasks.intro')}</p>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <form onSubmit={onSearch} role="search" className="relative min-w-[14rem] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('adminTasks.search')}
            aria-label={t('adminTasks.search')}
            className={`h-9 pr-9 pl-9 ${FIELD}`}
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                set('q', '');
              }}
              aria-label={t('adminTasks.remove')}
              className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2">
          {list.data && (
            <span className="mr-1 text-sm text-gray-500 tabular-nums">{t('adminTasks.count', { count: total })}</span>
          )}
          <Button
            variant="outline"
            className={`h-9 cursor-pointer ${showFilters || active.length ? 'border-gray-400 bg-gray-50' : 'bg-white'}`}
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
          >
            <SlidersHorizontal className="h-4 w-4" /> {t('adminTasks.filters')}
            {active.length > 0 && (
              <span className="ml-0.5 rounded-full bg-gray-900 px-1.5 text-[11px] font-medium leading-5 text-white">{active.length}</span>
            )}
          </Button>
          <Select value={sort} onValueChange={(v) => set('sort', v === 'id' ? '' : v)}>
            <SelectTrigger className="h-9 cursor-pointer bg-white" aria-label={t('adminTasks.sort')}>
              <ArrowDownUp className="h-4 w-4 text-gray-400" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {SORTS.map((s) => (
                <SelectItem key={s} value={s} className="cursor-pointer">
                  {t(`adminTasks.sorts.${s}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {showFilters && (
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <FilterSelect
            label={t('adminTasks.filter.batch')}
            value={get('batch')}
            onChange={(v) => set('batch', v)}
            any={t('adminTasks.any')}
            options={(list.data?.batches ?? []).map((b) => ({ value: b, label: b }))}
          />
          <FilterSelect
            label={t('adminTasks.filter.status')}
            value={get('status')}
            onChange={(v) => set('status', v)}
            any={t('adminTasks.any')}
            options={STATUSES.map((s) => ({ value: s, label: t(`adminTasks.status.${s}`) }))}
          />
          <FilterSelect
            label={t('adminTasks.filter.answer')}
            value={get('answer')}
            onChange={(v) => set('answer', v)}
            any={t('adminTasks.any')}
            options={ANSWERS.map((a) => ({ value: a, label: t(`adminTasks.answer.${a}`) }))}
          />
          <FilterSelect
            label={t('adminTasks.filter.person')}
            value={get('person')}
            onChange={(v) => set('person', v)}
            any={t('adminTasks.any')}
            options={people.map((p) => ({ value: p.user_id, label: p.name }))}
          />
        </div>
      )}

      {(active.length > 0 || get('q')) && (
        <div className="flex flex-wrap items-center gap-2">
          {get('q') && (
            <Chip label={`${t('adminTasks.searchChip')}: ${get('q')}`} onRemove={() => set('q', '')} removeLabel={t('adminTasks.remove')} />
          )}
          {active.map((k) => (
            <Chip
              key={k}
              label={`${t('adminTasks.filter.' + k)}: ${valueLabel(k, get(k))}`}
              onRemove={() => set(k, '')}
              removeLabel={t('adminTasks.remove')}
            />
          ))}
          <button
            type="button"
            onClick={clearAll}
            className="cursor-pointer text-xs font-medium text-gray-600 underline-offset-2 hover:text-gray-900 hover:underline"
          >
            {t('adminTasks.clear')}
          </button>
        </div>
      )}

      {list.isError && (
        <p className="text-sm text-red-700">{t('adminTasks.loadFailed', { error: (list.error as Error).message })}</p>
      )}

      <div className={`relative overflow-x-auto rounded-lg border border-gray-200 bg-white ${list.isFetching && list.data ? 'opacity-70' : ''}`}>
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className={TH}>{t('adminTasks.col.text')}</th>
              <th className={TH}>{t('adminTasks.col.status')}</th>
              <th className={TH}>{t('adminTasks.col.answer')}</th>
              <th className={TH}>{t('adminTasks.col.by')}</th>
              <th className="w-10">
                <span className="sr-only">{t('tasks.open')}</span>
              </th>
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
                  {get('q') || active.length ? t('adminTasks.noMatch') : t('adminTasks.none')}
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
          onPrev={() => set('page', String(page - 1 || ''))}
          onNext={() => set('page', String(page + 1))}
          label={t('adminTasks.range', { from: page * PAGE + 1, to: Math.min(total, (page + 1) * PAGE), total })}
          labelPosition="left"
          isDisabled={list.isFetching}
        />
      )}
    </div>
  );
}

interface FilterSelectProps {
  label: string;
  /** '' = no filter. */
  value: string;
  onChange: (value: string) => void;
  any: string;
  options: { value: string; label: ReactNode }[];
}

function FilterSelect({ label, value, onChange, any, options }: Readonly<FilterSelectProps>) {
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-gray-600">{label}</span>
      <Select value={value || ANY} onValueChange={(v) => onChange(v === ANY ? '' : v)}>
        <SelectTrigger className="h-9 w-full cursor-pointer bg-white" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY} className="cursor-pointer text-gray-500">
            {any}
          </SelectItem>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value} className="cursor-pointer">
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Chip({ label, onRemove, removeLabel }: Readonly<{ label: string; onRemove: () => void; removeLabel: string }>) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-gray-300 bg-white py-0.5 pl-2.5 pr-1 text-xs text-gray-700">
      <span className="truncate">{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${removeLabel}: ${label}`}
        className="cursor-pointer rounded-full p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}
