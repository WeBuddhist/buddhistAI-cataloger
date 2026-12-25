import { useT } from '../i18n';
import type { BdrcPerson } from '../types';
import { bdrcPage } from '../utils';

/** Why a person is listed, in a few words each, to see at a glance; in full in their details. */
export function ShortReasons({ person }: Readonly<{ person: BdrcPerson }>) {
  const t = useT();
  const { reason, clue, translated, collections } = person;
  const reasons = [clue?.kind, reason, translated && 'translated', collections?.length && 'collection'].filter(Boolean);
  if (reasons.length === 0) return null;
  return (
    <span className="my-1 flex flex-wrap gap-1">
      {reasons.map((r) => (
        <span key={r} className="rounded-[4px] bg-gray-200/80 px-1.5 text-xs leading-5 text-gray-700">
          {t(`why.short.${r}`)}
        </span>
      ))}
    </span>
  );
}

/** Why a person is listed, in full: how their name differs, and the BDRC texts and collections that name them, to check. */
export default function WhySuggested({ person }: Readonly<{ person: BdrcPerson }>) {
  const t = useT();
  const { reason, clue, translated, matchedName, nameBo, collections = [] } = person;
  if (!reason && !clue && !translated && collections.length === 0) return null;
  const link = (id: string, title: string) => (
    <a
      key={id}
      href={bdrcPage(id)}
      target="_blank"
      rel="noopener noreferrer"
      title={t('why.openText')}
      className="block break-words font-monlam text-base leading-relaxed text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline"
    >
      {title}
    </a>
  );
  const name = (text: string) => <span className="block break-words font-monlam text-base leading-relaxed text-gray-900">{text}</span>;
  return (
    <section className="mb-4 space-y-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-gray-700">
      <h3 className="font-semibold text-gray-900">{t('why.title')}</h3>
      {clue && (
        <div>
          {t(`why.${clue.kind}`)} {link(clue.textId, clue.title)}
        </div>
      )}
      {reason && (
        <div>
          {t(`why.${reason}`)} {name(matchedName ?? nameBo)}
        </div>
      )}
      {translated && (
        <div>
          {t('why.translated')} {name(translated)}
        </div>
      )}
      {collections.length > 0 && (
        <div>
          {t('why.collection')} {collections.map((c) => link(c.id, c.title))}
        </div>
      )}
    </section>
  );
}
