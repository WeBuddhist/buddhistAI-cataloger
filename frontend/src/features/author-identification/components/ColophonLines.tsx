import { ChevronRight } from 'lucide-react';
import { useColophonLines } from '../hooks';
import { useT } from '../i18n';
import { bdrcPage } from '../utils';

/** What colophons of other BDRC texts say about who has a Sanskrit name, to open and read; nothing when none does. */
export default function ColophonLines({ name }: Readonly<{ name: string }>) {
  const t = useT();
  const lines = useColophonLines(name).data ?? [];
  if (lines.length === 0) return null;
  return (
    <details className="group mt-3 border-t border-gray-200 pt-2">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-gray-700 hover:text-blue-700 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
        {t('names.colophons', { n: lines.length })}
      </summary>
      <ul className="mt-1.5 space-y-1.5">
        {lines.map((line) => (
          <li key={`${line.textId}-${line.before}`}>
            <p className="break-words font-monlam text-sm leading-loose text-gray-800">
              {line.before && `…${line.before}་`}
              <mark className="rounded bg-amber-200 px-0.5 text-gray-900">{line.name}</mark>
              {line.after && `་${line.after}…`}
            </p>
            <a
              href={bdrcPage(line.textId)}
              target="_blank"
              rel="noopener noreferrer"
              title={t('why.openText')}
              className="block truncate font-monlam text-xs leading-relaxed text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline"
            >
              {line.title}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
