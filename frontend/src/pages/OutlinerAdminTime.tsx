import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { getActiveTimeStats } from '@/api/outliner';
import { useOutlinerUsers } from '@/hooks';
import { UserFilter } from '@/components/admin/documents/UserFilter';
import DateRangeFilter from '@/components/admin/documents/DateRangeFilter';
import { getDefaultDateRange } from '@/components/admin/documents/utils';
import { Button } from '@/components/ui/button';
import { SkeletonLarger } from '@/components/ui/skeleton';
import { TimeSummary } from '@/components/admin/time/TimeSummary';
import { TimeCountingInfo } from '@/components/admin/time/TimeCountingInfo';
import { PeopleTime } from '@/components/admin/time/PeopleTime';
import { DocumentsTime } from '@/components/admin/time/DocumentsTime';

const day = (d: string) => new Date(d).toISOString().split('T')[0];

/** Time per task: how long outlining and reviewing take, for admins. */
function OutlinerAdminTime() {
  const [searchParams, setSearchParams] = useSearchParams();
  const defaultRange = useMemo(() => getDefaultDateRange(), []);
  const startDate = day(searchParams.get('startDate') || defaultRange.start);
  const endDate = day(searchParams.get('endDate') || defaultRange.end);
  const person = searchParams.get('person') || undefined;

  const [draft, setDraft] = useState({ userId: person ?? 'all', startDate, endDate });

  const { data, isLoading, isError } = useQuery({
    queryKey: ['outliner-active-time-stats', { person, startDate, endDate }],
    queryFn: () => getActiveTimeStats(person, `${startDate}T00:00:00`, `${endDate}T23:59:59`),
    staleTime: 60 * 1000,
  });

  const { users } = useOutlinerUsers();
  const personName = person ? (users.find((u) => u.id === person)?.name ?? 'this person') : undefined;

  const setPerson = (userId: string | undefined) => {
    setDraft((d) => ({ ...d, userId: userId ?? 'all' }));
    setSearchParams((params) => {
      if (userId) params.set('person', userId);
      else params.delete('person');
      return params;
    });
  };

  const applyFilters = () =>
    setSearchParams((params) => {
      params.set('startDate', draft.startDate);
      params.set('endDate', draft.endDate);
      if (draft.userId && draft.userId !== 'all') params.set('person', draft.userId);
      else params.delete('person');
      return params;
    });

  const unchanged =
    draft.startDate === startDate && draft.endDate === endDate && (draft.userId || 'all') === (person ?? 'all');

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 md:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">Time per task</h2>
            <TimeCountingInfo recordingSince={data?.recording_since} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            How long outlining and reviewing take, counting only the time people actively work.
          </p>
        </div>
        {/* One line: person, from – to, Apply. Moves below the title as a whole on narrow screens. */}
        <div className="flex shrink-0 items-center gap-2 rounded-xl border border-stone-200/80 bg-white p-2 shadow-sm">
          <div className="w-44">
            <UserFilter value={draft.userId} onChange={(userId) => setDraft((d) => ({ ...d, userId }))} />
          </div>
          <div className="flex items-center gap-2 [&_input]:w-36">
            <DateRangeFilter
              onUpdateStartDate={(sd) => setDraft((d) => ({ ...d, startDate: sd }))}
              onUpdateEndDate={(ed) => setDraft((d) => ({ ...d, endDate: ed }))}
            />
          </div>
          <Button disabled={unchanged} onClick={applyFilters}>
            Apply
          </Button>
        </div>
      </div>

      {person && (
        <div className="mb-4 flex">
          <span className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-900 ring-1 ring-inset ring-blue-200">
            Showing only {personName}&apos;s work
            <button
              type="button"
              onClick={() => setPerson(undefined)}
              className="rounded-full p-0.5 hover:bg-blue-100"
              aria-label="Show everyone"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        </div>
      )}

      {isLoading && <SkeletonLarger />}
      {isError && (
        <p className="rounded-xl border border-dashed border-stone-300 bg-white py-16 text-center text-sm text-muted-foreground">
          Could not load time figures. Please try again.
        </p>
      )}
      {data && (
        <div className="flex flex-col gap-6">
          <TimeSummary data={data} />
          <PeopleTime people={data.people} onSelectPerson={setPerson} />
          <DocumentsTime documents={data.documents} total={data.documents_total} />
        </div>
      )}
    </div>
  );
}

export default OutlinerAdminTime;
