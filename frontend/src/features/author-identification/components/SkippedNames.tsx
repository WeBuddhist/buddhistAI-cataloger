import { skipLabel } from '../guidelines';
import type { SkippedName } from '../types';
import { useT } from '../i18n';

/** On a saved answer: the names found that were looked at and not added, each with why. */
export default function SkippedNames({ names }: Readonly<{ names: SkippedName[] }>) {
  const t = useT();
  if (names.length === 0) return null;
  return (
    <div className="text-xs text-gray-600">
      <span className="font-medium text-gray-700">{t('who.skippedNames')}</span>
      <ul>
        {names.map((s) => (
          <li key={s.name} className="break-words">
            <span className="font-monlam text-sm leading-relaxed text-gray-900">{s.name}</span> · {skipLabel(s.reason)}
          </li>
        ))}
      </ul>
    </div>
  );
}
