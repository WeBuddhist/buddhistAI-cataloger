import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronRight, Circle, Loader2, NotebookPen, Plus, ScrollText, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CONFIDENCE, confidenceHint, PERSON_ROLES, roleLabel, skipHint, skipLabel, SKIP_REASONS, type PersonRole, type SkipReason } from '../guidelines';
import { useNameLookup, useNameLookups, usePersonSearch, usePrefetchPerson, useSaveAnswer, useTitlePersons } from '../hooks';
import type { AnswerPerson, AuthorAnswer, BdrcPerson, NameCandidate, SavedAnswer, TextVersion } from '../types';
import { combineClues, type CombinedClues, type NamePeople } from '../clues';
import { BO } from '../labels';
import { cleanName, FIELD, personLabel, rankByTelling, sameName, telling } from '../utils';
import { groupNames, samePerson } from '../groups';
import { isSanskritName } from '../sanskrit';
import { tibetanForms } from '../tibetanForms';
import ColophonLines from './ColophonLines';
import DuplicateDialog from './DuplicateDialog';
import PersonDialog from './PersonDialog';
import PersonReports from './PersonReports';
import PersonSearch from './PersonSearch';
import WhySuggested from './WhySuggested';
import { Trans } from 'react-i18next';
import { useT } from '../i18n';
import { useToolScope } from '../tibetan';

/**
 * Where the annotator is. Step 1 is the search in BDRC ('person'). Only from there, once
 * they can't find someone, comes step 2: 'other' until "not in BDRC" or "skip" is chosen.
 */
export type PanelStep = 'person' | 'other' | 'not_in_bdrc' | 'skipped';

const OTHER_KINDS = [
  { kind: 'not_in_bdrc', label: 'answer.notInBdrc', hint: 'panel.notInBdrcHint' },
  { kind: 'skipped', label: 'panel.skipText', hint: 'panel.skipHint' },
] as const;

const LINK = 'cursor-pointer font-medium text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline';

/** Who, in which role: the same person may not be twice in one role. */
const keyOf = (p: AnswerPerson) => `${p.inBdrc ? p.personId : p.name}|${p.role}`;

/** The names found for one person (spellings of one person together), and what tells them apart in BDRC. */
interface NameGroup {
  /** Its first name: what is looked up, and what the note says. */
  key: string;
  names: string[];
  candidates: NameCandidate[];
  words: string[];
}

/** The answers to "Who is this?" that are written into the note (the fourth, another person, is added instead). */
type NameMark = 'same' | 'mentioned' | 'unsure';

/** What the annotator did about a person found: added them, answered in the note, or nothing yet. */
type NameStatus = { kind: 'added' } | { kind: 'noted'; line: string; mark: NameMark } | { kind: 'open' };

/** A line of the note about a name found starts with the name, so it can be found and taken back. */
const notePrefix = (name: string) => `${cleanName(name)} — `;
// The languages a "Who is this?" line in the note may be in (any other falls back to English).
const NOTE_LANGUAGES = ['en', 'bo'];
const NOTE_WRITTEN_IN = 'bo';
const noteLineOf =(note: string, name: string) => note.split('\n').find((l) => l.startsWith(notePrefix(name)));

export default function AuthorPanel({
  taskId,
  editionId,
  taskTitle,
  candidates,
  versions,
  saved,
  kind,
  onKindChange,
  editing,
  onEditingChange,
  query,
  searched,
  onQueryChange,
  onSearch,
  onShowEvidence,
  onShowVersion,
  onShowVersions,
  onAnswerSaved,
  onSaved,
  onNext,
}: Readonly<{
  taskId: string;
  /** BDRC's id of the text, kept with the answer. */
  editionId: string;
  taskTitle: string;
  /** The names found in the text and its versions. */
  candidates: NameCandidate[];
  versions: TextVersion[];
  saved: SavedAnswer | null;
  kind: PanelStep;
  onKindChange: (kind: PanelStep) => void;
  /** Off: the saved answer is shown instead of the form. */
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  query: string;
  searched: string;
  onQueryChange: (query: string) => void;
  onSearch: (name: string) => void;
  onShowEvidence: (evidence: string) => void;
  onShowVersion: (versionId: string) => void;
  onShowVersions: () => void;
  /** After every answer saved, first or changed (the visit's time then counts). */
  onAnswerSaved?: () => void;
  /** After a first answer; changing one stays on the text. */
  onSaved: () => void;
  /** To the next text; undefined on the last. */
  onNext?: () => void;
}>) {
  const t = useT();
  const save = useSaveAnswer();
  // The persons of the text, each in a role; picked in the search or named in step 2.
  const [persons, setPersons] = useState<AnswerPerson[]>(saved?.kind === 'persons' ? saved.persons : []);
  // Under which name found each was picked: that name is then answered for.
  const [pickedFor, setPickedFor] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [reason, setReason] = useState<SkipReason | null>(saved?.kind === 'skipped' ? saved.reason : null);
  const [note, setNote] = useState(saved?.note ?? '');
  const [noteOpen, setNoteOpen] = useState(Boolean(saved?.note));

  const chooseKind = (next: PanelStep) => {
    onKindChange(next);
    // What was searched, else the name found not answered for yet, is most likely the name; it can still be changed.
    if (next === 'not_in_bdrc' && !name) setName(cleanName(query || (openGroups[0]?.key ?? '')));
  };
  const pickedIds = persons.flatMap((p) => (p.inBdrc ? [p.personId] : []));
  // Picking a person adds them, as main author at first; picking them again takes them back.
  const pick = (b: BdrcPerson, foundName?: string) => {
    if (foundName) setPickedFor((current) => ({ ...current, [b.id]: foundName }));
    setPersons((current) =>
      current.some((p) => p.inBdrc && p.personId === b.id)
        ? current.filter((p) => !(p.inBdrc && p.personId === b.id))
        : [...current, { inBdrc: true, personId: b.id, name: b.nameBo, role: 'author', confidence: null }],
    );
  };
  const addNamed = () => {
    const clean = cleanName(name);
    if (!clean) return;
    setPersons((current) => [...current, { inBdrc: false, name: clean, role: 'author', confidence: null }]);
    // Known after all: no longer "not sure who this is".
    setNote((current) => withoutLine(current, foundAs(clean)));
    setName('');
  };
  const changePerson = (index: number, change: PersonChange) =>
    setPersons((current) => current.map((p, i) => (i === index ? { ...p, ...change } : p)));
  const removePerson = (index: number) => setPersons((current) => current.filter((_, i) => i !== index));
  const closeNote = () => {
    setNote('');
    setNoteOpen(false);
  };

  // The names found, one entry per person, each looked up in BDRC on its own (only while
  // choosing persons), and whether the annotator has dealt with it: added the person, or
  // said in the note who it is.
  const choosing = kind === 'person';
  const groups = useMemo<NameGroup[]>(
    () =>
      groupNames(candidates.map((c) => c.name)).map((names) => ({
        key: names[0],
        names,
        candidates: names.flatMap((n) => candidates.filter((c) => c.name === n)),
        words: telling(names),
      })),
    [candidates],
  );
  const lookups = useNameLookups(groups.map((g) => g.key), choosing);
  // And whom BDRC gives as the author of the same text elsewhere, set against those names.
  const versionIds = useMemo(() => versions.flatMap((v) => v.bdrcId ?? []), [versions]);
  const fromTitle = useTitlePersons(taskTitle, versionIds, choosing);
  const clues = combineClues(
    groups.map((g) => g.key),
    lookups.map((l) => l.data ?? (l.isError ? null : undefined)),
    fromTitle.data,
  );
  // Not once BDRC has failed to answer: then the names go first.
  const firstTry = (q: { isPending: boolean; failureCount: number }) => q.isPending && q.failureCount === 0;
  const waiting = choosing && (firstTry(fromTitle) || (Boolean(fromTitle.data?.length) && lookups.some(firstTry)));
  const statuses: NameStatus[] = groups.map((g, i) => {
    const found = [...(lookups[i]?.data?.persons ?? []), ...clues.names[i].first, ...clues.names[i].titleOnly];
    const added = persons.some((p) => (p.inBdrc ? pickedFor[p.personId] === g.key || found.some((f) => f.id === p.personId) : g.names.some((n) => samePerson(n, p.name))));
    if (added) return { kind: 'added' };
    const line = noteLineOf(note, g.key);
    if (!line) return { kind: 'open' };
    const said = line.slice(notePrefix(g.key).length);
    // Written in the language the screen was in then, and kept so: read in either.
    const saidAs = (key: string) => NOTE_LANGUAGES.some((lng) => said === t(key, { lng }));
    let mark: NameMark = 'same';
    if (saidAs('names.noteMentioned')) mark = 'mentioned';
    else if (saidAs('names.noteUnsure')) mark = 'unsure';
    return { kind: 'noted', line, mark };
  });
  const openGroups = groups.filter((_, i) => statuses[i].kind === 'open');

  // "The same person as …" says who, when there is one person to say: name and BDRC id as they came.
  const only = persons.length === 1 ? persons[0] : null;
  const sameLabel = only && (only.inBdrc ? `${only.name} (${only.personId})` : only.name);
  const withoutLine = (current: string, name: string) =>
    current
      .split('\n')
      .filter((l) => !l.startsWith(notePrefix(name)))
      .join('\n');
  // An answer written into the note replaces the one before for that name.
  // Written in Tibetan whatever the screen's language, so BDRC gets these lines in one language
  // (as annotators write their notes); lines from before are still read in either.
  const markName = (name: string, what: NameMark) => {
    const lng = NOTE_WRITTEN_IN;
    let said = t('names.noteUnsure', { lng });
    if (what === 'mentioned') said = t('names.noteMentioned', { lng });
    if (what === 'same') said = sameLabel ? t('names.noteSame', { person: sameLabel, lng }) : t('names.noteSameAny', { lng });
    const line = `${notePrefix(name)}${said}`;
    setNote((current) => {
      const rest = withoutLine(current, name);
      return rest.trim() ? `${rest.trimEnd()}\n${line}` : line;
    });
    setNoteOpen(true);
    setAnother((keys) => keys.filter((k) => k !== name));
  };
  /** A name typed, as the name found it is (its note line starts with that), else as typed. */
  const foundAs = (typed: string) => groups.find((g) => g.names.some((n) => samePerson(n, typed)))?.key ?? typed;
  // A Sanskrit name whose person they can't tell: the text is skipped, and the note keeps the name.
  const cantTell = () => {
    markName(foundAs(cleanName(name)), 'unsure');
    setReason('author_not_found');
    onKindChange('skipped');
  };
  // "Another person who worked on this text": nothing written; the person is added instead.
  const [another, setAnother] = useState<string[]>([]);
  const chooseAnother = (name: string) => {
    setNote((current) => withoutLine(current, name));
    setAnother((keys) => (keys.includes(name) ? keys : [...keys, name]));
  };
  // The answer chosen again: taken back, its note line too, and the name is open again.
  const clearName = (name: string) => {
    setNote((current) => withoutLine(current, name));
    setAnother((keys) => keys.filter((k) => k !== name));
  };
  const picking: Picking = {
    pickedIds,
    onPick: pick,
    onMark: markName,
    onAnother: chooseAnother,
    onClear: clearName,
    isAnother: (name) => another.includes(name),
    sameLabel: persons.length > 0 ? (sameLabel ?? '') : null,
  };

  // Before saving, every person found is answered for: those not yet, when Submit was
  // pressed, are asked about in a box (kept in it while being answered).
  const [checking, setChecking] = useState<string[] | null>(null);

  const keys = persons.map(keyOf);
  const twice = new Set(keys).size !== keys.length;
  const roleMissing = persons.some((p) => p.role === 'other' && !p.roleOther?.trim());
  const sureMissing = persons.some((p) => p.confidence == null);
  const draft = (): AuthorAnswer | null => {
    const noted = { note: note.trim() };
    if (kind === 'other') return null;
    if (kind === 'skipped') return reason ? { kind, reason, ...noted } : null;
    if (persons.length === 0 || sureMissing || roleMissing || twice) return null;
    const cleaned = persons.map((p) => (p.role === 'other' ? { ...p, roleOther: p.roleOther?.trim() } : { ...p, roleOther: undefined }));
    return { kind: 'persons', persons: cleaned, ...noted };
  };
  const answer = draft();
  // Anyone to choose from: in their own search (the same as its results, shared cache), else under the names found.
  const results = usePersonSearch(searched);
  const fromClues = clues.apart.length + clues.names.reduce((n, p) => n + p.first.length + p.titleOnly.length, 0);
  const total = searched ? (results.data?.pages[0]?.total ?? 0) : lookups.reduce((n, l) => n + (l.data?.total ?? 0), fromClues);
  const nobody = total === 0 && (searched ? results.isSuccess : !waiting && lookups.length > 0 && lookups.every((l) => l.isSuccess));
  const answering = kind === 'person' || kind === 'not_in_bdrc';
  // What is still missing, said on the button's hover.
  let missing = '';
  if (kind === 'skipped' && !reason) missing = t('panel.missingReason');
  else if (answering && persons.length === 0) missing = t(kind === 'not_in_bdrc' ? 'panel.missingAdd' : 'panel.missingPerson');
  else if (answering && roleMissing) missing = t('panel.missingRoleOther');
  else if (answering && twice) missing = t('panel.samePersonTwice');
  else if (answering && sureMissing) missing = t(persons.length > 1 ? 'panel.missingConfidenceEach' : 'panel.missingConfidence');

  // Any person found not yet dealt with is asked about first.
  const trySubmit = () => {
    if (choosing && openGroups.length > 0) setChecking(openGroups.map((g) => g.key));
    else void submit();
  };

  const submit = async () => {
    if (!answer) return;
    try {
      await save.mutateAsync({ taskId, editionId, answer });
    } catch (e) {
      toast.error(t('panel.saveFailed', { error: e instanceof Error ? e.message : t('panel.tryAgain') }), { position: 'top-center' });
      return;
    }
    onAnswerSaved?.();
    if (saved) {
      onEditingChange(false);
      toast.success(t('panel.changed'), { position: 'top-center' });
    } else {
      onSaved();
    }
  };

  if (saved && !editing) {
    return (
      <section aria-label={t('panel.author')} className="flex h-full min-h-0 flex-col bg-white">
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div className="flex items-center gap-2 text-sm font-medium text-green-700">
            <Check className="h-4 w-4" /> {t('panel.saved')}
          </div>
          <div>
            {saved.kind === 'skipped' ? (
              <div className="text-lg text-gray-900">{t('answer.skippedLabel', { reason: skipLabel(saved.reason) })}</div>
            ) : (
              <ul className="space-y-2">
                {saved.persons.map((p) => (
                  <li key={keyOf(p)}>
                    <div className="break-words font-monlam text-lg leading-loose text-gray-900">{personLabel(p)}</div>
                    <p className="text-sm text-gray-600">
                      {t('panel.roleOf', { role: p.role === 'other' && p.roleOther ? p.roleOther : roleLabel(p.role) })}
                      {p.confidence != null && <> · {t('panel.confidenceOf', { n: p.confidence })}</>}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {saved.note && (
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-600">
                <span className="font-medium text-gray-700">{t('panel.noteLabel')}</span> {saved.note}
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-2 border-t border-gray-200 px-4 py-2.5">
          <Button variant="outline" className="h-10 flex-1 cursor-pointer bg-white" onClick={() => onEditingChange(true)}>
            {t('panel.changeAnswer')}
          </Button>
          {onNext && (
            <Button variant="outline" className="h-10 flex-1 cursor-pointer bg-white" onClick={onNext}>
              {t('panel.nextText')} <ArrowRight />
            </Button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section aria-label={t('panel.author')} className="flex h-full min-h-0 flex-col bg-white">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
        <NamesFound
          groups={groups}
          statuses={statuses}
          versions={versions}
          searched={kind === 'person' ? searched : ''}
          onSearch={onSearch}
          text={{ id: taskId, title: taskTitle }}
          clues={clues}
          waiting={waiting}
          listed={lookups.map((l) => !l.isError && l.data?.total !== 0)}
          // Persons are picked here only in the search step, as in the search below.
          picking={choosing ? picking : undefined}
          onShowEvidence={onShowEvidence}
          onShowVersion={onShowVersion}
          onShowVersions={onShowVersions}
        />

        {kind === 'person' ? (
          <div>
            <h2 className="mb-2 text-sm font-semibold text-gray-900">{t(groups.length > 0 ? 'panel.findSomeoneElse' : 'panel.findInBdrc')}</h2>
            <PersonSearch
              text={{ id: taskId, title: taskTitle }}
              query={query}
              searched={searched}
              onQueryChange={onQueryChange}
              onSearch={onSearch}
              onShowVersions={onShowVersions}
              selectedIds={pickedIds}
              onSelect={(p) => pick(p)}
            />
            {/* Nobody found: step 2 is the next thing to do, right here. */}
            {nobody && (
              <div className="mt-4">
                <h3 className="mb-2 text-sm font-semibold text-gray-900">{t('panel.stillNotFound')}</h3>
                <OtherChoices onChoose={chooseKind} />
              </div>
            )}
          </div>
        ) : (
          <OtherStep
            kind={kind}
            onKindChange={chooseKind}
            name={name}
            onNameChange={setName}
            onAdd={addNamed}
            // Not once someone is chosen: skipping would lose them.
            onCantTell={persons.length === 0 ? cantTell : undefined}
            reason={reason}
            onReasonChange={setReason}
          />
        )}
      </div>

      {/* The way to step 2: kept in sight under the results, however many there are, and set
          apart from them. Not once someone is chosen: the list below has its own way. */}
      {kind === 'person' && persons.length === 0 && !nobody && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-gray-200 bg-gray-50 px-4 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-800">{t(total > 0 ? 'panel.noneOfThese' : 'panel.cantFind')}</p>
            <p className="text-xs text-gray-500">{t('panel.cantFindHelp')}</p>
          </div>
          <Button variant="outline" size="sm" className="shrink-0 cursor-pointer bg-white" onClick={() => chooseKind('other')}>
            {t('panel.otherAnswers')} <ArrowRight aria-hidden />
          </Button>
        </div>
      )}

      {kind !== 'other' && (
        <div className="space-y-2.5 border-t border-gray-200 px-4 py-2.5">
          {answering && persons.length > 0 && (
            <ChosenPersons
              persons={persons}
              twice={twice}
              onChange={changePerson}
              onRemove={removePerson}
              onAddNotInBdrc={kind === 'person' ? () => chooseKind('not_in_bdrc') : undefined}
            />
          )}
          {noteOpen ? (
            <div className="text-sm">
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="author-note" className="font-medium text-gray-700">
                  {t('panel.note')} <span className="font-normal text-gray-500">{t('panel.optional')}</span>
                </label>
                <button
                  type="button"
                  onClick={closeNote}
                  aria-label={t('panel.removeNote')}
                  title={t('panel.removeNote')}
                  className="cursor-pointer rounded p-0.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <Textarea
                id="author-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('panel.notePlaceholder')}
                className={FIELD}
              />
            </div>
          ) : (
            <button type="button" onClick={() => setNoteOpen(true)} className={`inline-flex items-center gap-1 text-sm ${LINK}`}>
              <Plus className="h-3.5 w-3.5" aria-hidden /> {t('panel.addNote')}
            </button>
          )}
          <div className="flex gap-2">
            {saved && (
              <Button variant="outline" className="h-10 cursor-pointer bg-white" onClick={() => onEditingChange(false)}>
                {t('panel.cancel')}
              </Button>
            )}
            <Button
              className="h-10 flex-1 cursor-pointer bg-green-600 text-white hover:bg-green-700"
              disabled={!answer || save.isPending}
              title={missing || undefined}
              onClick={trySubmit}
            >
              {save.isPending ? t('panel.saving') : t(kind === 'skipped' ? 'panel.skipText' : 'panel.submit')}
            </Button>
          </div>
        </div>
      )}

      <NameCheckDialog
        open={checking != null}
        onClose={() => setChecking(null)}
        groups={groups.filter((g) => checking?.includes(g.key))}
        statuses={statuses.filter((_, i) => checking?.includes(groups[i].key))}
        people={clues.names.filter((_, i) => checking?.includes(groups[i].key))}
        picking={picking}
        note={note}
        onNoteChange={(text) => {
          setNote(text);
          setNoteOpen(true);
        }}
        ready={Boolean(answer)}
        saving={save.isPending}
        onSave={() => {
          setChecking(null);
          void submit();
        }}
      />
    </section>
  );
}

type PersonChange = Partial<Pick<AnswerPerson, 'role' | 'roleOther' | 'confidence'>>;

/**
 * The persons chosen for the text, each with their role and how sure the annotator is of them:
 * the answer as it will be sent (one person or several, the same way).
 * More are added from the search (or, not in BDRC, from step 2).
 */
function ChosenPersons({
  persons,
  twice,
  onChange,
  onRemove,
  onAddNotInBdrc,
}: Readonly<{
  persons: AnswerPerson[];
  /** The same person twice in one role. */
  twice: boolean;
  onChange: (index: number, change: PersonChange) => void;
  onRemove: (index: number) => void;
  /** Only in the search. */
  onAddNotInBdrc?: () => void;
}>) {
  const t = useT();
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h3 className="text-sm font-semibold text-gray-900">{t('panel.personsTitle', { count: persons.length })}</h3>
        {onAddNotInBdrc && (
          <button type="button" onClick={onAddNotInBdrc} className={`inline-flex items-center gap-1 text-xs ${LINK}`}>
            <Plus className="h-3 w-3" aria-hidden /> {t('panel.addNotInBdrc')}
          </button>
        )}
      </div>
      <ul className="max-h-72 space-y-2 overflow-y-auto">
        {persons.map((p, i) => (
          <li key={`${keyOf(p)}-${i}`} className="rounded-lg border border-gray-200 bg-gray-50/60 px-3 py-2">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 break-words font-monlam text-base leading-loose text-gray-900">{personLabel(p)}</span>
              <button
                type="button"
                onClick={() => onRemove(i)}
                aria-label={t('panel.removePerson', { name: p.name })}
                title={t('panel.removePerson', { name: p.name })}
                className="mt-1 cursor-pointer rounded p-0.5 text-gray-500 hover:bg-gray-200 hover:text-gray-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-1 grid grid-cols-1 items-center gap-x-3 gap-y-1 min-[400px]:grid-cols-[max-content_minmax(0,1fr)] min-[400px]:gap-y-2">
              <RolePicker
                id={`role-${i}`}
                value={p.role}
                onChange={(role) => onChange(i, { role })}
                other={p.roleOther ?? ''}
                onOtherChange={(roleOther) => onChange(i, { roleOther })}
              />
              <ConfidencePicker id={`sure-${i}`} value={p.confidence} onChange={(confidence) => onChange(i, { confidence })} />
            </div>
          </li>
        ))}
      </ul>
      {twice ? (
        <p className="mt-1.5 text-xs text-red-700">{t('panel.samePersonTwice')}</p>
      ) : (
        onAddNotInBdrc && <p className="mt-1.5 text-xs text-gray-500">{t('panel.addAnotherHint')}</p>
      )}
    </div>
  );
}

/** Step 2, when the author can't be found in BDRC: not in BDRC, or skip the text. */
function OtherStep({
  kind,
  onKindChange,
  name,
  onNameChange,
  onAdd,
  onCantTell,
  reason,
  onReasonChange,
}: Readonly<{
  kind: Exclude<PanelStep, 'person'>;
  onKindChange: (kind: PanelStep) => void;
  name: string;
  onNameChange: (name: string) => void;
  /** Add the name written to the persons of the text. */
  onAdd: () => void;
  /** Skip the text instead of adding a Sanskrit name whose person they can't tell. */
  onCantTell?: () => void;
  reason: SkipReason | null;
  onReasonChange: (reason: SkipReason) => void;
}>) {
  const t = useT();
  const chosen = OTHER_KINDS.find((k) => k.kind === kind);
  const toSkip = kind === 'not_in_bdrc';
  return (
    <div>
      <button type="button" onClick={() => onKindChange('person')} className={`mb-2 inline-flex items-center gap-1 text-sm ${LINK}`}>
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> {t('panel.backToSearch')}
      </button>
      <h2 className="mb-2 text-sm font-semibold text-gray-900">{t('panel.otherTitle')}</h2>

      {/* First the choice; once made, only that answer, with what it needs right under it. */}
      {chosen ? (
        <>
          <div className="overflow-hidden rounded-lg border border-blue-600">
            <div className="bg-blue-50 px-3 py-2 text-sm">
              <span className="block font-medium text-gray-900">{t(chosen.label)}</span>
              <span className="block text-xs text-gray-600">{t(chosen.hint)}</span>
            </div>
            <div className="border-t border-blue-100 bg-white px-3 py-3">
              {chosen.kind === 'not_in_bdrc' ? (
                <div className="space-y-3">
                  <p className="text-sm text-gray-600">{t('panel.notInBdrcHelp')}</p>
                  <form
                    className="text-sm"
                    onSubmit={(e) => {
                      e.preventDefault();
                      onAdd();
                    }}
                  >
                    <label htmlFor="not-in-bdrc-name" className="mb-1 block font-medium text-gray-700">
                      {t('panel.nameInTibetan')}
                    </label>
                    <div className="flex gap-2">
                      <Input
                        id="not-in-bdrc-name"
                        value={name}
                        onChange={(e) => onNameChange(e.target.value)}
                        lang="bo"
                        className={`h-10 flex-1 font-monlam text-base md:text-base ${FIELD}`}
                      />
                      <Button type="submit" variant="outline" className="h-10 cursor-pointer bg-white" disabled={!cleanName(name)}>
                        <Plus /> {t('panel.addPerson')}
                      </Button>
                    </div>
                  </form>
                  {/* Their Tibetan name may well be in BDRC: a new person would be the same one twice. */}
                  {isSanskritName(name) && (
                    <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-gray-800">
                      <p>{t('panel.sanskritName')}</p>
                      {onCantTell && (
                        <Button type="button" variant="outline" size="sm" className="h-auto min-h-8 cursor-pointer whitespace-normal bg-white text-left" onClick={onCantTell}>
                          {t('panel.cantTell')}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-sm text-gray-600">{t('panel.whySkip')}</legend>
                  {/* A reason no longer offered (author_unknown) stays listed for an answer that has it. */}
                  {(reason && !SKIP_REASONS.some((r) => r.id === reason) ? [...SKIP_REASONS, { id: reason }] : SKIP_REASONS).map((r) => (
                    <label
                      key={r.id}
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm ${
                        reason === r.id ? 'border-blue-600 bg-blue-50' : 'border-gray-200 bg-white hover:border-gray-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="skip-reason"
                        checked={reason === r.id}
                        onChange={() => onReasonChange(r.id)}
                        className="h-4 w-4 shrink-0 accent-blue-600"
                      />
                      <span className="flex flex-col">
                        <span>{skipLabel(r.id)}</span>
                        {skipHint(r.id) && <span className="text-xs text-gray-500">{skipHint(r.id)}</span>}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          </div>
          {/* The other answer, said in plain words, instead of a bare "Change". */}
          <p className="mt-3 text-sm text-gray-600">
            {t(toSkip ? 'panel.switchToSkipQuestion' : 'panel.switchToNotInBdrcQuestion')}{' '}
            <button type="button" onClick={() => onKindChange(toSkip ? 'skipped' : 'not_in_bdrc')} className={LINK}>
              {t(toSkip ? 'panel.switchToSkip' : 'panel.switchToNotInBdrc')}
            </button>
          </p>
        </>
      ) : (
        <OtherChoices onChoose={onKindChange} />
      )}
    </div>
  );
}

/** The two answers when the author isn't found: each a plain button with what it means. */
function OtherChoices({ onChoose }: Readonly<{ onChoose: (kind: PanelStep) => void }>) {
  const t = useT();
  return (
    <div className="space-y-2">
      {OTHER_KINDS.map((k) => (
        <button
          key={k.kind}
          type="button"
          onClick={() => onChoose(k.kind)}
          className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-left text-sm hover:border-blue-400 hover:bg-blue-50/50"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-gray-900">{t(k.label)}</span>
            <span className="block text-xs text-gray-500">{t(k.hint)}</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
        </button>
      ))}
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

/** The text a duplicate is reported from. */
interface ReportedFrom {
  id: string;
  title: string;
}

/** Dealing with the persons found, straight from their names: add one from BDRC, or answer "Who is this?" in the note. */
interface Picking {
  pickedIds: string[];
  /** Pick a person for a name found, or take them back. */
  onPick: (person: BdrcPerson, foundName?: string) => void;
  onMark: (name: string, what: NameMark) => void;
  /** "Another person who worked on this text" chosen: the BDRC matches to add from. */
  onAnother: (name: string) => void;
  isAnother: (name: string) => boolean;
  /** The chosen answer to "Who is this?" taken back. */
  onClear: (name: string) => void;
  /** Once someone is chosen: who, for "The same person as …" ('' when several); null before. */
  sameLabel: string | null;
}

/** The author names found in the text and its versions (BDRC's editions API), one entry per person, with where. */
function NamesFound({
  groups,
  statuses,
  versions,
  searched,
  onSearch,
  text,
  listed,
  clues,
  waiting,
  picking,
  onShowEvidence,
  onShowVersion,
  onShowVersions,
}: Readonly<{
  groups: NameGroup[];
  statuses: NameStatus[];
  versions: TextVersion[];
  searched: string;
  onSearch: (name: string) => void;
  /** The text, for a duplicate reported from a match. */
  text: ReportedFrom;
  /** For each group, whether its people are (or are about to be) listed under it. */
  listed: boolean[];
  /** Whom the text's title points to, and whether that is still on its way. */
  clues: CombinedClues;
  waiting: boolean;
  /** Each person's BDRC matches are looked up and shown, to add in one click, with what was done about them. */
  picking?: Picking;
  onShowEvidence: (evidence: string) => void;
  onShowVersion: (versionId: string) => void;
  onShowVersions: () => void;
}>) {
  const t = useT();
  const done = statuses.filter((s) => s.kind !== 'open').length;
  let badge: ReactNode = null;
  if (picking && groups.length > 0) {
    const all = done === groups.length;
    badge = (
      <span className={`ml-auto rounded-full px-2 text-xs font-medium leading-5 ${all ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}>
        {t('names.checkedOf', { done, count: groups.length })}
      </span>
    );
  } else if (groups.length > 1) {
    badge = <span className="ml-auto rounded-full bg-amber-100 px-2 text-xs font-medium leading-5 text-amber-900">{t('names.people', { count: groups.length })}</span>;
  }
  return (
    <div className="rounded-lg border border-gray-200 bg-white shadow-xs">
      <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2">
        <ScrollText className="h-4 w-4 text-gray-500" aria-hidden />
        <h2 className="text-sm font-semibold text-gray-900">{t('names.title')}</h2>
        {badge}
      </div>
      {groups.length > 0 ? (
        <>
          <ul className="divide-y divide-gray-200 px-3">
            {groups.map((g, i) => (
              <li key={g.key} className="py-2.5">
                {(picking || g.names.length > 1) && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {picking && <StatusLabel status={statuses[i]} />}
                    {g.names.length > 1 && (
                      <span className="rounded-full bg-gray-100 px-2 text-xs leading-5 text-gray-600">{t('names.spellings', { count: g.names.length })}</span>
                    )}
                  </div>
                )}
                <div className={g.names.length > 1 ? 'divide-y divide-dashed divide-gray-200' : ''}>
                  {g.candidates.map((c) => (
                    <Candidate
                      key={c.name}
                      candidate={c}
                      versions={versions}
                      // Its people are right under it: searching it again would only repeat them.
                      searchable={searched !== c.name && !(picking && c.name === g.key && listed[i])}
                      onSearch={() => onSearch(c.name)}
                      onShowEvidence={onShowEvidence}
                      onShowVersion={onShowVersion}
                    />
                  ))}
                </div>
                {picking && (
                  <>
                    <BdrcMatches name={g.key} words={g.words} people={clues.names[i]} waiting={waiting} picking={picking} reportFrom={text} />
                    {/* Before anyone is chosen, these are the matches to choose the author from. */}
                    {picking.sameLabel != null && statuses[i].kind !== 'added' && <WhoIsThis name={g.key} status={statuses[i]} picking={picking} />}
                  </>
                )}
              </li>
            ))}
          </ul>
          <p className="border-t border-gray-100 px-3 py-1.5 text-xs text-gray-500">{t('names.caution')}</p>
        </>
      ) : (
        <p className="px-3 py-2.5 text-sm text-gray-600">
          {t('names.none')}{' '}
          <button type="button" onClick={onShowVersions} className={LINK}>
            {t('names.checkVersions')}
          </button>
          .
        </p>
      )}
      {picking && clues.apart.length > 0 && (
        <div className="border-t border-gray-100 bg-gray-50/70 px-3 py-2">
          <p className="mb-1 text-xs text-gray-500">{t('names.fromTitle')}</p>
          <MatchList persons={clues.apart} searched="" picking={picking} reportFrom={text} />
        </div>
      )}
    </div>
  );
}

/** Whether a person found is answered for yet: added, answered in the note, or not yet. */
function StatusLabel({ status }: Readonly<{ status: NameStatus }>) {
  const t = useT();
  if (status.kind === 'added') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700">
        <Check className="h-3.5 w-3.5" aria-hidden /> {t('names.statusAdded')}
      </span>
    );
  }
  if (status.kind === 'noted') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
        <NotebookPen className="h-3.5 w-3.5" aria-hidden /> {t('names.statusNoted')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
      <Circle className="h-3.5 w-3.5" aria-hidden /> {t('names.statusOpen')}
    </span>
  );
}

type WhoAnswer = 'another' | NameMark;

/**
 * "Who is this?" for a person found not added, as one question with four plain answers.
 * Another person who worked on the text is added from the BDRC matches (with a role); the
 * other three are written into the note, one line for the name, changed by choosing again.
 */
function WhoIsThis({
  name,
  status,
  picking,
  matches,
}: Readonly<{
  name: string;
  status: NameStatus;
  picking: Picking;
  /** Where the BDRC matches are shown for "another person": here (in the box), or above (in the panel). */
  matches?: ReactNode;
}>) {
  const t = useT();
  const id = useId();
  let selected: WhoAnswer | null = null;
  if (status.kind === 'noted') selected = status.mark;
  else if (picking.isAnother(name)) selected = 'another';
  const choose = (answer: WhoAnswer) => (answer === 'another' ? picking.onAnother(name) : picking.onMark(name, answer));
  const same = picking.sameLabel ? t('who.same', { person: picking.sameLabel }) : t('who.sameAny');
  const options: { id: WhoAnswer; label: string; hint?: string }[] = [
    { id: 'another', label: t('who.another'), hint: t('who.anotherHint') },
    { id: 'same', label: same },
    { id: 'mentioned', label: t('who.mentioned'), hint: t('who.mentionedHint') },
    { id: 'unsure', label: t('who.unsure'), hint: t('who.unsureHint') },
  ];
  return (
    <fieldset className="mt-2 rounded-md border border-amber-200 bg-amber-50/40 px-2.5 pt-1 pb-2">
      <legend className="px-1 text-sm font-semibold text-gray-900">{t('who.title')}</legend>
      {options.map((o) => (
        <div key={o.id}>
          <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 hover:bg-white">
            <input
              type="radio"
              name={`who-${id}`}
              checked={selected === o.id}
              onChange={() => choose(o.id)}
              // A radio cannot be unticked; clicking the chosen answer again takes it back.
              onClick={() => selected === o.id && picking.onClear(name)}
              className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-blue-600"
            />
            <span className="min-w-0">
              <span className="block break-words text-sm text-gray-900">{o.label}</span>
              {o.hint && <span className="block text-xs text-gray-500">{o.hint}</span>}
            </span>
          </label>
          {o.id === 'another' && selected === 'another' && (
            <div className="mb-1 ml-7">
              <p className="text-xs text-blue-700">{t(matches ? 'who.anotherBelow' : 'who.anotherAbove')}</p>
              {matches}
            </div>
          )}
        </div>
      ))}
    </fieldset>
  );
}

const CHIP = 'cursor-pointer rounded-md border px-2 text-xs font-medium leading-6 transition-colors';
const IN_TEXT = `${CHIP} border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400`;
const IN_VERSION = `${CHIP} border-gray-300 bg-white text-gray-700 hover:border-blue-400 hover:text-blue-700`;

/** One way the name is written, with a quote around it and where it was found. */
function Candidate({
  candidate,
  versions,
  searchable,
  onSearch,
  onShowEvidence,
  onShowVersion,
}: Readonly<{
  candidate: NameCandidate;
  versions: TextVersion[];
  /** Searching it would show more than what is there already. */
  searchable: boolean;
  onSearch: () => void;
  onShowEvidence: (evidence: string) => void;
  onShowVersion: (versionId: string) => void;
}>) {
  const t = useT();
  const { name, found } = candidate;
  // A quote around the name; not the name itself again.
  const evidence = found.find((f) => f.evidence && !sameName(f.evidence, name))?.evidence;
  const inText = found.find((f) => f.versionId == null);
  const inVersions = found.flatMap((f) => {
    const index = f.versionId == null ? -1 : versions.findIndex((v) => v.id === f.versionId);
    return index < 0 ? [] : [{ id: versions[index].id, number: index + 1 }];
  });
  return (
    <div className="py-1.5">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 break-words font-monlam text-lg leading-loose text-gray-900">{name}</span>
        {searchable && (
          <Button variant="outline" size="sm" className="mt-1 h-7 shrink-0 cursor-pointer bg-white text-xs" aria-label={t('names.searchName', { name })} onClick={onSearch}>
            <Search /> {t('names.search')}
          </Button>
        )}
      </div>
      {evidence && (
        <p className="break-words text-sm">
          <mark className="rounded bg-amber-200 px-0.5 font-monlam leading-loose text-gray-900">{evidence}</mark>
        </p>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {inText && (
          <button type="button" className={IN_TEXT} title={t('names.showInText')} onClick={() => onShowEvidence(inText.evidence ?? '')}>
            {t('names.inText')}
          </button>
        )}
        {inVersions.length > 0 && <span className="text-xs text-gray-500">{t(inText ? 'names.andWrittenIn' : 'names.writtenIn')}</span>}
        {inVersions.map((v) => (
          <button key={v.id} type="button" className={IN_VERSION} title={t('names.openVersion')} onClick={() => onShowVersion(v.id)}>
            {t('names.version', { n: v.number })}
          </button>
        ))}
        {!inText && inVersions.length > 0 && <span className="text-xs text-gray-500">{t('names.notInText')}</span>}
      </div>
    </div>
  );
}

// Enough to choose from at a glance; the rest are one click away.
const MATCHES_SHOWN = 3;
const FORMS_SHOWN = 3;

/**
 * The BDRC persons for a name found, looked up without asking, each to add (or take back) in
 * one click. Those whose name has the words that tell the person apart (a place, a family)
 * come first. "See all" opens the whole list right there, a page at a time. In the box at
 * Submit (inline), where the panel's search is out of reach, it has a search box of its own,
 * filled with the name looked up, for another form of the name.
 */
function BdrcMatches({
  name,
  words,
  people,
  waiting = false,
  picking,
  inline = false,
  reportFrom,
}: Readonly<{
  name: string;
  words: string[];
  /** Those the text's title points to. */
  people: NamePeople;
  /** What the title says is on its way: shown together, so that nobody moves under the pointer. */
  waiting?: boolean;
  picking: Picking;
  inline?: boolean;
  /** Given: a person listed can be reported as a duplicate, from this text. */
  reportFrom?: ReportedFrom;
}>) {
  const t = useT();
  const lookup = useNameLookup(name, true);
  const [expanded, setExpanded] = useState(false);
  // What was searched instead of the name: its Tibetan form or, inline, what is typed in the box (null: the name).
  const [typed, setTyped] = useState<string | null>(null);
  const [searched, setSearched] = useState<string | null>(null);
  // The whole list, only once asked for.
  const all = usePersonSearch(searched ?? (expanded && lookup.data ? lookup.data.query : ''));
  // Waiting, or trying again after a failure.
  if (waiting || lookup.isPending || (lookup.isError && lookup.isFetching)) {
    return (
      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> {t('names.lookingUp')}
      </p>
    );
  }
  const failed = (
    <p className="mt-1.5 text-xs text-red-700">
      {t('names.lookupFailed')}{' '}
      <button type="button" className="cursor-pointer font-medium underline" onClick={() => void lookup.refetch()}>
        {t('common.tryAgain')}
      </button>
    </p>
  );
  const query = lookup.data?.query ?? cleanName(name);
  const total = lookup.data?.total ?? 0;
  const persons = lookup.data?.persons ?? [];
  const nobody = total === 0 && people.first.length === 0;
  const forms = tibetanForms(name).slice(0, FORMS_SHOWN);
  if (nobody && forms.length === 0 && people.titleOnly.length === 0 && !inline) {
    return (
      <>
        {lookup.isError ? failed : <p className="mt-1.5 text-xs text-gray-500">{t('names.noMatch')}</p>}
        <ColophonLines name={name} />
      </>
    );
  }

  const box = typed ?? query;
  const find = (e: FormEvent) => {
    e.preventDefault();
    const text = cleanName(box);
    if (!text) return;
    // The name looked up again: back to its matches.
    if (text === query) {
      setSearched(null);
      setExpanded(true);
    } else {
      setSearched(text);
    }
  };
  const searchBox = inline && (
    <form onSubmit={find} className="mb-2 flex gap-2">
      <Input
        value={box}
        onChange={(e) => setTyped(e.target.value)}
        lang="bo"
        aria-label={t('search.find')}
        className={`h-8 flex-1 bg-white font-monlam text-base md:text-base ${FIELD}`}
      />
      <Button type="submit" size="sm" variant="outline" className="h-8 cursor-pointer bg-white" disabled={!cleanName(box)}>
        <Search /> {t('search.find')}
      </Button>
    </form>
  );

  // A Sanskrit name: BDRC may have the person under the Tibetan form of it.
  const searchForm = (form: string) => {
    setTyped(form);
    setSearched(form);
  };
  const inTibetan = forms.length > 0 && (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-gray-200 pt-2 text-xs text-gray-600">
      {t('names.inTibetan')}
      {forms.map((form) => (
        <button
          key={form}
          type="button"
          aria-pressed={searched === form}
          aria-label={t('names.searchName', { name: form })}
          onClick={() => searchForm(form)}
          className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-gray-800 hover:border-blue-600 hover:text-blue-700 ${
            searched === form ? 'border-blue-600 bg-blue-50' : 'border-gray-300 bg-white'
          }`}
        >
          <Search className="h-3 w-3" aria-hidden /> <span className="font-monlam text-sm leading-relaxed">{form}</span>
        </button>
      ))}
    </div>
  );

  // Another form of the name searched: its results, a page at a time.
  if (searched != null) {
    const found = all.data?.pages.flatMap((page) => page.persons) ?? [];
    const foundTotal = all.data?.pages[0]?.total ?? 0;
    return (
      <div className="mt-2 rounded-md border border-gray-200 bg-gray-50/70 px-2.5 py-2">
        {searchBox}
        {!inline && (
          <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 text-xs text-gray-500">
            <span>
              {t('names.matchesFor')} <span className="font-monlam text-sm text-gray-700">{searched}</span>
            </span>
            <button
              type="button"
              className={LINK}
              onClick={() => {
                setTyped(null);
                setSearched(null);
              }}
            >
              {t('names.backToName')}
            </button>
          </div>
        )}
        {all.isPending && (
          <p className="flex items-center gap-1.5 text-xs text-gray-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> {t('search.searching')}
          </p>
        )}
        {all.isError && found.length === 0 && <p className="text-xs text-red-700">{t('names.lookupFailed')}</p>}
        {all.isSuccess && foundTotal === 0 && (
          <p className="text-xs text-gray-600">
            <Trans t={t} i18nKey="search.nobody" values={{ name: searched }} components={{ name: <span className="font-monlam text-sm text-gray-900" /> }} />{' '}
            {t('names.tryShorter')}
          </p>
        )}
        {found.length > 0 && (
          <>
            <MatchList persons={found} name={name} searched={searched} picking={picking} reportFrom={reportFrom} scroll={inline} />
            <MoreRow shown={found.length} total={foundTotal} list={all} />
          </>
        )}
        {inTibetan}
      </div>
    );
  }

  // Found with a shorter form of the name: say which, so a wrong match can be told.
  const asFound = sameName(query, name);
  const { first, titleOnly } = people;
  const lifted = new Set([...first, ...titleOnly].map((p) => p.id));
  // What the title says weighs on the others too: none of them is the likeliest any more.
  const byName = persons.filter((p) => !lifted.has(p.id)).map((p) => (lifted.size > 0 ? { ...p, suggested: false } : p));
  const top = [...first, ...rankByTelling(byName, words)].slice(0, Math.max(MATCHES_SHOWN, first.length));
  // Opened: the top ones first, then the rest in BDRC's order as pages load.
  const rest = expanded
    ? (all.data?.pages.flatMap((page) => page.persons) ?? []).filter((p) => !lifted.has(p.id) && !top.some((x) => x.id === p.id))
    : [];
  const listed = [...top, ...rest];
  const list = { name, searched: query, picking, reportFrom };
  return (
    <div className="mt-2 rounded-md border border-gray-200 bg-gray-50/70 px-2.5 py-2">
      {searchBox}
      {lookup.isError && failed}
      {titleOnly.length > 0 && (
        <div className={listed.length > 0 ? 'mb-2 border-b border-gray-200 pb-2' : ''}>
          <p className="mb-1 text-xs text-gray-500">{t('names.fromTitle')}</p>
          <MatchList persons={titleOnly} {...list} />
        </div>
      )}
      {nobody && !lookup.isError && <p className="text-xs text-gray-600">{t('names.noMatch')}</p>}
      {listed.length > 0 && (
        <>
          <p className="mb-1 text-xs text-gray-500">
            {asFound ? t('names.matches') : <>{t('names.matchesFor')} <span className="font-monlam text-sm text-gray-700">{query}</span></>}
          </p>
          <MatchList persons={listed} {...list} scroll={expanded && inline} />
          {expanded ? (
            <MoreRow shown={listed.length} total={Math.max(total, listed.length)} list={all} onFewer={() => setExpanded(false)} />
          ) : (
            total > top.length && (
              <button type="button" onClick={() => setExpanded(true)} className={`mt-1 text-xs ${LINK}`}>
                {t('names.seeAll', { count: total })}
              </button>
            )
          )}
        </>
      )}
      {inTibetan}
      <ColophonLines name={name} />
    </div>
  );
}

/** BDRC persons to add in one click, each with their details to check first. */
function MatchList({
  persons,
  name,
  searched,
  picking,
  reportFrom,
  scroll = false,
}: Readonly<{
  persons: BdrcPerson[];
  /** The name found they are listed for: answered once one is added. */
  name?: string;
  /** What found them, to start from when reporting a duplicate. */
  searched: string;
  picking: Picking;
  reportFrom?: ReportedFrom;
  /** A long list, in a box of its own. */
  scroll?: boolean;
}>) {
  // Whose details are open.
  const [viewing, setViewing] = useState<number | null>(null);
  const [reporting, setReporting] = useState<BdrcPerson | null>(null);
  const onPick = (p: BdrcPerson) => picking.onPick(p, name);
  const onReport = reportFrom && setReporting;
  return (
    <>
      <ul className={`divide-y divide-gray-200/70 ${scroll ? 'max-h-72 overflow-y-auto pr-1' : ''}`}>
        {persons.map((p, i) => (
          <MatchRow key={p.id} person={p} added={picking.pickedIds.includes(p.id)} onPick={onPick} onView={() => setViewing(i)} onReport={onReport} />
        ))}
      </ul>
      {/* The same details as from the search. */}
      <PersonDialog
        persons={persons}
        index={viewing}
        total={persons.length}
        selectedIds={picking.pickedIds}
        loadingMore={false}
        loadFailed={false}
        onIndexChange={setViewing}
        onSelect={(p) => {
          // "Selected" there stays selected; only the row's button takes it back.
          if (!picking.pickedIds.includes(p.id)) onPick(p);
          setViewing(null);
        }}
        onReport={
          onReport &&
          ((p) => {
            setViewing(null);
            onReport(p);
          })
        }
        onClose={() => setViewing(null)}
      />
      {/* Keyed so each report starts empty. */}
      {reporting && reportFrom && (
        <DuplicateDialog key={reporting.id} person={reporting} searched={searched} text={reportFrom} onClose={() => setReporting(null)} />
      )}
    </>
  );
}

/** Under a list opened in full: how many of how many, the next page, and back to the few. */
function MoreRow({
  shown,
  total,
  list,
  onFewer,
}: Readonly<{ shown: number; total: number; list: ReturnType<typeof usePersonSearch>; onFewer?: () => void }>) {
  const t = useT();
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="text-gray-500">{t('names.shownOf', { shown, total })}</span>
      {list.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" aria-hidden />}
      {list.isError && <span className="text-red-700">{t('names.lookupFailed')}</span>}
      {list.hasNextPage && !list.isFetching && (
        <button type="button" onClick={() => void list.fetchNextPage()} className={LINK}>
          {t('names.showMore')}
        </button>
      )}
      {onFewer && (
        <button type="button" onClick={onFewer} className={LINK}>
          {t('names.showFewer')}
        </button>
      )}
    </div>
  );
}

/** One BDRC person to check, and to add, or, added, to take back. */
function MatchRow({
  person: p,
  added,
  onPick,
  onView,
  onReport,
}: Readonly<{
  person: BdrcPerson;
  added: boolean;
  onPick: (person: BdrcPerson) => void;
  onView: () => void;
  onReport?: (person: BdrcPerson) => void;
}>) {
  const t = useT();
  const prefetch = usePrefetchPerson();
  return (
    <li className={`flex items-center gap-2 py-1.5 ${p.suggested ? '-mx-1.5 rounded-md bg-blue-50 px-1.5 ring-1 ring-blue-200' : ''}`}>
      <div className="min-w-0 flex-1">
        <div className="break-words font-monlam text-base leading-relaxed text-gray-900">{p.nameBo}</div>
        {/* The name of theirs that was found, when it is another one: why they are here. */}
        {p.matchedName && (
          <div className="break-words font-monlam text-sm leading-relaxed text-gray-600">
            {BO.otherName} {p.matchedName}
          </div>
        )}
        <WhySuggested person={p} />
        <div className="text-xs text-gray-500">
          {p.id}
          {p.dates && <> · {p.dates}</>} <PersonReports personId={p.id} />
        </div>
        <button
          type="button"
          onClick={onView}
          // Their record takes a while to come: asked for as soon as it looks wanted.
          onPointerEnter={() => prefetch(p.id)}
          onFocus={() => prefetch(p.id)}
          aria-label={t('person.viewDetailsOf', { name: p.nameBo })}
          className={`py-0.5 text-xs ${LINK}`}
        >
          {t('person.viewDetails')}
        </button>
        {onReport && (
          <button
            type="button"
            onClick={() => onReport(p)}
            aria-label={t('person.reportDuplicateOf', { name: p.nameBo, id: p.id })}
            className="ml-3 cursor-pointer py-0.5 text-xs font-medium text-gray-600 underline-offset-2 hover:text-gray-900 hover:underline"
          >
            {t('person.reportDuplicate')}
          </button>
        )}
      </div>
      <Button
        size="sm"
        variant="outline"
        aria-pressed={added}
        aria-label={t(added ? 'names.removeName' : 'names.addName', { name: p.nameBo })}
        title={added ? t('names.removeName', { name: p.nameBo }) : undefined}
        onClick={() => onPick(p)}
        className={`h-7 shrink-0 cursor-pointer text-xs ${
          added ? 'border-green-300 bg-green-50 text-green-800 hover:bg-green-100' : 'bg-white text-blue-700 hover:bg-blue-50'
        }`}
      >
        {added ? <Check /> : <Plus />} {t(added ? 'names.added' : 'names.add')}
      </Button>
    </li>
  );
}

/**
 * On Submit, while a person found is not answered for: those persons, each with "Who is this?".
 * They stay in the box once answered, so the answer can still be changed; it saves once all are.
 */
function NameCheckDialog({
  open,
  onClose,
  groups,
  statuses,
  people,
  picking,
  note,
  onNoteChange,
  ready,
  saving,
  onSave,
}: Readonly<{
  open: boolean;
  onClose: () => void;
  /** The persons found not answered for when Submit was pressed. */
  groups: NameGroup[];
  statuses: NameStatus[];
  /** For each, those the text's title points to. */
  people: NamePeople[];
  picking: Picking;
  /** The answer's note, the same as in the panel: the lines of "Who is this?" show here as they are written. */
  note: string;
  onNoteChange: (note: string) => void;
  /** The answer is complete (each person added has a role and how sure). */
  ready: boolean;
  saving: boolean;
  onSave: () => void;
}>) {
  const t = useT();
  const scope = useToolScope();
  const noteId = useId();
  const left = statuses.filter((s) => s.kind === 'open').length;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={`${scope} flex max-h-[90dvh] flex-col gap-0 overflow-hidden bg-white p-0 sm:max-w-lg`}>
        <div className="border-b border-gray-200 px-4 py-4 pr-12 sm:px-5">
          <DialogTitle className="text-base font-semibold">{t('check.title')}</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-gray-600">{t('check.description')}</DialogDescription>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          <ul className="divide-y divide-gray-200">
            {groups.map((g, i) => (
              <li key={g.key} className="py-3">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <span className="text-xs text-gray-500">{t('who.intro')}</span>
                  <StatusLabel status={statuses[i]} />
                </div>
                {g.names.map((n) => (
                  <div key={n} className="break-words font-monlam text-lg leading-loose text-gray-900">
                    {n}
                  </div>
                ))}
                {statuses[i].kind === 'added' ? null : (
                  <WhoIsThis
                    name={g.key}
                    status={statuses[i]}
                    picking={picking}
                    matches={<BdrcMatches name={g.key} words={g.words} people={people[i]} picking={picking} inline />}
                  />
                )}
              </li>
            ))}
          </ul>
          <div className="border-t border-gray-200 pt-3 pb-1 text-sm">
            <label htmlFor={noteId} className="mb-1 block font-medium text-gray-700">
              {t('check.note')}
            </label>
            <Textarea
              id={noteId}
              rows={3}
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              placeholder={t('check.notePlaceholder')}
              className={`font-monlam text-base md:text-base ${FIELD}`}
            />
            <p className="mt-1 text-xs text-gray-500">{t('check.noteHint')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-gray-200 px-4 py-3 sm:px-5">
          <span className="text-xs text-gray-500">{left > 0 ? t('check.left', { count: left }) : !ready && t('check.backHint')}</span>
          {left === 0 && ready ? (
            <Button className="h-9 cursor-pointer bg-green-600 text-white hover:bg-green-700" disabled={saving} onClick={onSave}>
              {t('check.save')}
            </Button>
          ) : (
            <Button variant="outline" className="h-9 cursor-pointer bg-white" onClick={onClose}>
              {t('check.back')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
