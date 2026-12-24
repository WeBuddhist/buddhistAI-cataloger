import { useT } from '../i18n';
import type { BdrcPerson } from '../types';

/** Why a person whose name is not spelled as the one looked for is listed, and whether they are the likeliest. */
export default function WhySuggested({ person }: Readonly<{ person: BdrcPerson }>) {
  const t = useT();
  if (!person.reason) return null;
  return (
    <span className="block text-xs text-gray-600">
      {person.suggested && <span className="font-semibold text-blue-700">{t('why.suggested')} · </span>}
      {t(`why.${person.reason}`)}
    </span>
  );
}
