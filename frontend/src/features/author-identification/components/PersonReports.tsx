import { X } from 'lucide-react';
import { toast } from 'sonner';
import { useDuplicates, useRemoveDuplicate } from '../hooks';
import { useT } from '../i18n';
import type { DuplicateReport } from '../types';
import { reportsOf } from '../utils';

/** A person's duplicate reports, each a badge; mine, while no admin has decided it, with a ✕ to take it back. */
export default function PersonReports({ personId }: Readonly<{ personId: string }>) {
  const t = useT();
  const duplicates = useDuplicates();
  const removeReport = useRemoveDuplicate();
  // Taken back: the text's answer is sent again without the other id, if it went with it.
  const takeBack = (r: DuplicateReport) =>
    removeReport.mutate(r.id, {
      onSuccess: () => toast.success(t('person.reportRemoved'), { position: 'top-center' }),
      onError: (e) => toast.error(e instanceof Error && e.message ? e.message : t('person.removeFailed'), { position: 'top-center' }),
    });
  return reportsOf(personId, duplicates.data).map((report) => {
    const other = report.persons.find((p) => p.id !== personId);
    if (!other) return null;
    return (
      <span
        key={report.id}
        title={report.decision ? t('person.sameAsTitle', { id: other.id }) : t('person.reportedTitle', { id: other.id })}
        className={`inline-flex items-center gap-1 rounded-full py-0.5 pl-2 text-xs font-medium ${report.mine && !report.decision ? 'pr-1' : 'pr-2'} ${
          report.decision ? 'bg-gray-200 text-gray-700' : 'bg-amber-100 text-amber-900'
        }`}
      >
        {report.decision ? t('person.sameAs', { id: other.id }) : t('person.reportedWith', { id: other.id })}
        {report.mine && !report.decision && (
          <button
            type="button"
            onClick={() => takeBack(report)}
            aria-label={t('person.removeReport')}
            title={t('person.removeReport')}
            className="cursor-pointer rounded-full p-0.5 text-amber-800 hover:bg-amber-200 hover:text-red-700"
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        )}
      </span>
    );
  });
}
