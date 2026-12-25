import { useEffect, useId, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CONFIDENCE, confidenceHint, PERSON_ROLES, roleLabel, type PersonRole } from '../guidelines';
import type { AnswerPerson } from '../types';
import { useT } from '../i18n';
import { useToolScope } from '../tibetan';
import { FIELD } from '../utils';

export type PersonChange = Partial<Pick<AnswerPerson, 'role' | 'roleOther' | 'confidence'>>;

/**
 * What is asked about a person added: their role, and how sure the annotator is. The same under
 * the answer and in the box at Submit. Just added, it comes into sight: it is what to do next.
 */
export default function RoleAndSure({ person, onChange }: Readonly<{ person: AnswerPerson; onChange: (change: PersonChange) => void }>) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [justAdded] = useState(person.confidence == null);
  useEffect(() => {
    if (justAdded) box.current?.scrollIntoView({ block: 'nearest' });
  }, [justAdded]);
  return (
    <div
      ref={box}
      className="mt-1 grid grid-cols-1 items-center gap-x-3 gap-y-1 min-[400px]:grid-cols-[max-content_minmax(0,1fr)] min-[400px]:gap-y-2"
    >
      <RolePicker
        id={`${id}-role`}
        value={person.role}
        onChange={(role) => onChange({ role })}
        other={person.roleOther ?? ''}
        onOtherChange={(roleOther) => onChange({ roleOther })}
      />
      <ConfidencePicker id={`${id}-sure`} value={person.confidence} onChange={(confidence) => onChange({ confidence })} />
    </div>
  );
}

const SEGMENT = 'cursor-pointer border-l border-gray-300 text-xs font-semibold transition-colors first:border-l-0';
const segment = (on: boolean) => `${SEGMENT} ${on ? 'bg-blue-600 text-white' : 'bg-white text-gray-700 hover:bg-blue-50 hover:text-blue-700'}`;

/**
 * The role the person had in the text, from a dropdown (main author at first), each role
 * with what it means. "Other" asks which role, in a box of its own. Cells of the panel's
 * two-column grid.
 */
function RolePicker({
  id,
  value,
  onChange,
  other,
  onOtherChange,
}: Readonly<{ id: string; value: PersonRole; onChange: (role: PersonRole) => void; other: string; onOtherChange: (other: string) => void }>) {
  const t = useT();
  const scope = useToolScope();
  return (
    <>
      <span id={`${id}-label`} className="text-sm font-medium text-gray-700">
        {t('panel.role')}
      </span>
      {/* A dropdown: seven roles are too many to show at once. Each with what it means. */}
      <Select value={value} onValueChange={(r) => onChange(r as PersonRole)}>
        <SelectTrigger aria-labelledby={`${id}-label`} size="sm" className={`h-8 w-full bg-white text-sm ${FIELD}`}>
          <SelectValue>{roleLabel(value)}</SelectValue>
        </SelectTrigger>
        <SelectContent className={`${scope} bg-white`}>
          {/* A role no longer offered (commentator) stays listed for an answer that has it. */}
          {(PERSON_ROLES.includes(value) ? PERSON_ROLES : [...PERSON_ROLES, value]).map((r) => (
            <SelectItem key={r} value={r} className="cursor-pointer py-1.5">
              <span className="flex flex-col items-start">
                <span className="text-sm text-gray-900">{roleLabel(r)}</span>
                <span className="text-xs text-gray-500">{t(`roleHint.${r}`)}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {/* A row of the form like the others: its label in the label column, the box full width. */}
      {value === 'other' && (
        <>
          <label htmlFor={`${id}-other`} className="text-sm font-medium text-gray-700">
            {t('panel.whichRole')}
          </label>
          <Input
            id={`${id}-other`}
            value={other}
            onChange={(e) => onOtherChange(e.target.value)}
            placeholder={t('panel.whichRolePlaceholder')}
            autoFocus
            className={`h-8 w-full ${FIELD}`}
          />
        </>
      )}
    </>
  );
}

/** How sure the annotator is, 1 to 5 (BDRC's scale); required with an author. Cells of the panel's grid. */
function ConfidencePicker({ id, value, onChange }: Readonly<{ id: string; value: number | null; onChange: (value: number) => void }>) {
  const t = useT();
  const hint = value == null ? '' : confidenceHint(value);
  return (
    <>
      <span id={`${id}-label`} className="text-sm font-medium text-gray-700">
        {t('panel.howSure')}
      </span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div role="radiogroup" aria-labelledby={`${id}-label`} className="inline-flex overflow-hidden rounded-md border border-gray-300">
          {CONFIDENCE.map((level) => (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={value === level}
              title={confidenceHint(level) || undefined}
              onClick={() => onChange(level)}
              className={`h-7 w-8 tabular-nums ${segment(value === level)}`}
            >
              {level}
            </button>
          ))}
        </div>
        <span className="min-w-0 text-xs text-gray-500">{value == null ? t('panel.scaleHint') : hint || t('panel.levelOf', { n: value })}</span>
      </div>
    </>
  );
}
