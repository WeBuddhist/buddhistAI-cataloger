import { useT } from '../i18n';
import type { BdrcPerson } from '../types';
import { bdrcPage } from '../utils';

/**
 * Why a person is listed whose name is not spelled as the one looked for, or whom BDRC gives as
 * the author of this text elsewhere (with that text, to check); and whether they are the likeliest.
 */
export default function WhySuggested({ person }: Readonly<{ person: BdrcPerson }>) {
  const t = useT();
  const { reason, clue, suggested, translated } = person;
  if (!reason && !clue) return null;
  return (
    <span className="block text-xs text-gray-600">
      {suggested && <span className="font-semibold text-blue-700">{t('why.suggested')} · </span>}
      {reason && <span className={clue ? 'block' : ''}>{t(`why.${reason}`)}</span>}
      {translated && (
        <span>
          {t('why.translated')} <span className="font-monlam text-sm leading-relaxed text-gray-900">{translated}</span>
        </span>
      )}
      {clue && (
        <span className={translated ? 'block' : ''}>
          {t(`why.${clue.kind}`)}{' '}
          <a
            href={bdrcPage(clue.textId)}
            target="_blank"
            rel="noopener noreferrer"
            title={t('why.openText')}
            className="break-words font-monlam text-sm leading-relaxed text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline"
          >
            {clue.title}
          </a>
        </span>
      )}
    </span>
  );
}
