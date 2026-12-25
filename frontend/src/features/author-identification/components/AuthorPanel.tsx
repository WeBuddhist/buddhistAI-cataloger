import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronRight, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CONFIDENCE, confidenceHint, NAME_SKIP, PERSON_ROLES, roleLabel, skipHint, skipLabel, SKIP_REASONS, type PersonRole, type SkipReason } from '../guidelines';
import { useNameLookups, usePersonsByIds, usePersonSearch, useSaveAnswer, useTitlePersons } from '../hooks';
import type { AnswerPerson, AuthorAnswer, BdrcPerson, CollectionAuthor, NameCandidate, SavedAnswer, TextVersion } from '../types';
import { combineClues } from '../clues';
import { cleanName, FIELD, personLabel, telling } from '../utils';
import { groupNames, samePerson } from '../groups';
import { isSanskritName } from '../sanskrit';
import NamesFound, { NameCheckDialog, type NameEntry, type NameGroup, type NameStatus, type Picking } from './NamesFound';
import PersonSearch from './PersonSearch';
import SkippedNames from './SkippedNames';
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

/** A line of the note about a name found starts with the name, so it can be found and taken back. */
const notePrefix = (name: string) => `${cleanName(name)} — `;
// The languages a name's line in the note may be in (any other falls back to English).
const NOTE_LANGUAGES = ['en', 'bo'];
const NOTE_WRITTEN_IN = 'bo';
const noteLineOf = (note: string, name: string) => note.split('\n').find((l) => l.startsWith(notePrefix(name)));
/** How the note names a person chosen: name and BDRC id as they came. */
const inNote = (p: AnswerPerson) => (p.inBdrc ? `${p.name} (${p.personId})` : p.name);

// Nobody added and every name answered: they looked, and could not tell who the author is.
const SKIP_WHEN_NONE: SkipReason = 'author_not_found';

export default function AuthorPanel({
  taskId,
  editionId,
  taskTitle,
  candidates,
  collectionAuthors,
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
  /** Whom BDRC gives for the whole collection the text is in. */
  collectionAuthors: CollectionAuthor[];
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
  // The names found that are not added: they couldn't find who it is.
  const [skippedNames, setSkippedNames] = useState<string[]>(() => (saved?.skippedNames ?? []).map((s) => s.name));

  const chooseKind = (next: PanelStep) => {
    onKindChange(next);
    // What was searched, else the name found not answered for yet, is most likely the name; it can still be changed.
    if (next === 'not_in_bdrc' && !name) setName(cleanName(query || (openGroups[0]?.key ?? '')));
  };
  const pickedIds = persons.flatMap((p) => (p.inBdrc ? [p.personId] : []));
  // Picking a person adds them, as main author at first; picking them again takes them back.
  const pick = (b: BdrcPerson, foundName?: string) => {
    const isThem = (p: AnswerPerson) => p.inBdrc && p.personId === b.id;
    if (persons.some(isThem)) {
      takeBack(isThem);
      return;
    }
    if (foundName) setPickedFor((current) => ({ ...current, [b.id]: foundName }));
    setPersons((current) => [...current, { inBdrc: true, personId: b.id, name: b.nameBo, role: 'author', confidence: null }]);
    // The names they answer for are no longer skipped.
    clearNames(groups.flatMap((g, i) => (g.key === foundName || peopleOf[i].some((p) => p.id === b.id) ? [g.key] : [])));
  };
  /** Persons taken back, with the note lines that say a name is the same person as them. */
  const takeBack = (isThem: (p: AnswerPerson, index: number) => boolean) => {
    const left = persons.filter((p, i) => !isThem(p, i));
    const gone = persons.filter((p, i) => isThem(p, i) && !left.some((l) => inNote(l) === inNote(p)));
    setPersons(left);
    setNote((current) =>
      groups.reduce((text, g) => {
        const line = noteLineOf(text, g.key);
        const same = line != null && !saysUnsure(line, g.key);
        return same && (left.length === 0 || gone.some((p) => line.includes(inNote(p)))) ? withoutLine(text, g.key) : text;
      }, current),
    );
  };
  const addNamed = () => {
    const clean = cleanName(name);
    if (!clean) return;
    setPersons((current) => [...current, { inBdrc: false, name: clean, role: 'author', confidence: null }]);
    // Known after all: no longer skipped.
    clearNames([foundAs(clean)]);
    setName('');
  };
  const changePerson = (index: number, change: PersonChange) =>
    setPersons((current) => current.map((p, i) => (i === index ? { ...p, ...change } : p)));
  const removePerson = (index: number) => takeBack((_, i) => i === index);
  const closeNote = () => {
    setNote('');
    setNoteOpen(false);
  };

  // The names found, one entry per person, each looked up in BDRC on its own (only while
  // choosing persons), and whether the annotator has dealt with it: added the person, said
  // whom it is the same as, or skipped it.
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
  // The authors of the whole collection: under the name found that is theirs, else apart. Their
  // names as BDRC lists them for the text, until their records are there.
  const theirRecords = usePersonsByIds(useMemo(() => (choosing ? collectionAuthors.map((a) => a.id) : []), [choosing, collectionAuthors]));
  const ofCollection = collectionAuthors.map((a) => {
    const person: BdrcPerson = theirRecords.data?.find((r) => r.person.id === a.id)?.person ?? { id: a.id, nameBo: a.name, matchedName: null, dates: null };
    return { person: { ...person, collections: a.collections }, group: groups.findIndex((g) => g.names.some((n) => samePerson(n, a.name))) };
  });
  const apartIds = ofCollection.filter((c) => c.group < 0).map((c) => c.person.id);
  const peopleOf = groups.map((_, i) => [
    ...(lookups[i]?.data?.persons ?? []),
    ...clues.names[i].first,
    ...clues.names[i].titleOnly,
    ...ofCollection.filter((c) => c.group === i).map((c) => c.person),
  ]);
  /** A name's line in the note may skip it (as "can't tell which person" does); else it says whom it is the same as. */
  const saysUnsure = (line: string, name: string) => {
    const said = line.slice(notePrefix(name).length);
    // Written in the language the screen was in then, and kept so: read in either.
    return NOTE_LANGUAGES.some((lng) => said === t('names.noteUnsure', { lng }));
  };
  const entries = groups.map((group, i): NameEntry => {
    const added = persons.some((p) =>
      p.inBdrc ? pickedFor[p.personId] === group.key || peopleOf[i].some((f) => f.id === p.personId) : group.names.some((n) => samePerson(n, p.name)),
    );
    const line = noteLineOf(note, group.key);
    let status: NameStatus = { kind: 'open' };
    if (added) status = { kind: 'added' };
    else if (skippedNames.includes(group.key) || (line && saysUnsure(line, group.key))) status = { kind: 'skipped' };
    else if (line) status = { kind: 'noted', line };
    return { group, status, people: clues.names[i], ofCollection: ofCollection.filter((c) => c.group === i).map((c) => c.person) };
  });
  const openGroups = entries.flatMap((e) => (e.status.kind === 'open' ? [e.group] : []));
  // Every name answered and nobody added: skipping is what those answers say, so it is not asked again.
  const skipsItself = choosing && persons.length === 0 && groups.length > 0 && openGroups.length === 0;
  const skipReason = reason ?? SKIP_WHEN_NONE;

  const withoutLine = (current: string, name: string) =>
    current
      .split('\n')
      .filter((l) => !l.startsWith(notePrefix(name)))
      .join('\n');
  /** What was answered about these names, taken back: their lines in the note and their skips. */
  const clearNames = (names: string[]) => {
    setNote((current) => names.reduce((text, name) => withoutLine(text, name), current));
    setSkippedNames((current) => current.filter((name) => !names.includes(name)));
  };
  const skipName = (name: string) => {
    clearNames([name]);
    setSkippedNames((current) => [...current, name]);
  };
  // A line written into the note replaces what was answered before for that name.
  // Written in Tibetan whatever the screen's language, so BDRC gets these lines in one language
  // (as annotators write their notes); lines from before are still read in either.
  const writeLine = (name: string, said: string) => {
    const line = `${notePrefix(name)}${said}`;
    clearNames([name]);
    setNote((current) => (current.trim() ? `${current.trimEnd()}\n${line}` : line));
    setNoteOpen(true);
  };
  /** A name typed, as the name found it is (its note line starts with that), else as typed. */
  const foundAs = (typed: string) => groups.find((g) => g.names.some((n) => samePerson(n, typed)))?.key ?? typed;
  // A Sanskrit name whose person they can't tell: the text is skipped, and the note keeps the name.
  const cantTell = () => {
    writeLine(foundAs(cleanName(name)), t('names.noteUnsure', { lng: NOTE_WRITTEN_IN }));
    setReason('author_not_found');
    onKindChange('skipped');
  };
  const picking: Picking = {
    pickedIds,
    onPick: pick,
    onSame: (name, person) => writeLine(name, t('names.noteSame', { person, lng: NOTE_WRITTEN_IN })),
    onSkip: skipName,
    onClear: (name) => clearNames([name]),
    chosen: [...new Map(persons.map((p) => [inNote(p), { name: p.name, label: inNote(p) }])).values()],
  };

  // Before saving, those names not answered for when Submit was pressed are asked about in a
  // box (kept in it while being answered); a note in their own words will do as well.
  const [checking, setChecking] = useState<string[] | null>(null);

  const keys = persons.map(keyOf);
  const twice = new Set(keys).size !== keys.length;
  const roleMissing = persons.some((p) => p.role === 'other' && !p.roleOther?.trim());
  const sureMissing = persons.some((p) => p.confidence == null);
  const draft = (): AuthorAnswer | null => {
    const skips = entries.flatMap(({ group, status }) => (status.kind === 'skipped' && skippedNames.includes(group.key) ? [{ name: group.key, reason: NAME_SKIP }] : []));
    const noted = { note: note.trim(), skippedNames: skips };
    if (kind === 'other') return null;
    if (kind === 'skipped') return reason ? { kind, reason, ...noted } : null;
    if (skipsItself) return { kind: 'skipped', reason: skipReason, ...noted };
    if (persons.length === 0 || sureMissing || roleMissing || twice) return null;
    const cleaned = persons.map((p) => (p.role === 'other' ? { ...p, roleOther: p.roleOther?.trim() } : { ...p, roleOther: undefined }));
    return { kind: 'persons', persons: cleaned, ...noted };
  };
  const answer = draft();
  // Anyone to choose from: in their own search (the same as its results, shared cache), else under the names found.
  const results = usePersonSearch(searched);
  const fromClues = clues.apart.length + clues.names.reduce((n, p) => n + p.first.length + p.titleOnly.length, 0);
  const total = searched ? (results.data?.pages[0]?.total ?? 0) : lookups.reduce((n, l) => n + (l.data?.total ?? 0), fromClues + ofCollection.length);
  const nobody = total === 0 && (searched ? results.isSuccess : !waiting && lookups.length > 0 && lookups.every((l) => l.isSuccess));
  const answering = kind === 'person' || kind === 'not_in_bdrc';
  // What is still missing, said on the button's hover.
  let missing = '';
  if (kind === 'skipped' && !reason) missing = t('panel.missingReason');
  else if (answering && persons.length === 0 && !skipsItself) missing = t(kind === 'not_in_bdrc' ? 'panel.missingAdd' : 'panel.missingPerson');
  else if (answering && roleMissing) missing = t('panel.missingRoleOther');
  else if (answering && twice) missing = t('panel.samePersonTwice');
  else if (answering && sureMissing) missing = t(persons.length > 1 ? 'panel.missingConfidenceEach' : 'panel.missingConfidence');

  // Any name not yet answered for is asked about first.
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
            {saved.skippedNames.length > 0 && (
              <div className="mt-3">
                <SkippedNames names={saved.skippedNames} />
              </div>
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
          entries={entries}
          versions={versions}
          text={{ id: taskId, title: taskTitle }}
          apart={clues.apart}
          collection={{
            persons: ofCollection.filter((c) => c.group < 0).map((c) => c.person),
            authors: collectionAuthors.filter((a) => apartIds.includes(a.id)),
          }}
          waiting={waiting}
          // Persons are picked here only in the search step, as in the search below.
          picking={choosing ? picking : undefined}
          onShowEvidence={onShowEvidence}
          onShowVersion={onShowVersion}
          onShowVersions={onShowVersions}
        />

        {kind === 'person' ? (
          <div>
            <h2 className="mb-2 text-sm font-semibold text-gray-900">{t(groups.length > 0 || collectionAuthors.length > 0 ? 'panel.findSomeoneElse' : 'panel.findInBdrc')}</h2>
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
      {skipsItself && <SkipsItself reason={skipReason} onReasonChange={setReason} onNotInBdrc={() => chooseKind('not_in_bdrc')} />}
      {kind === 'person' && persons.length === 0 && !nobody && !skipsItself && (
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
        entries={entries.filter((e) => checking?.includes(e.group.key))}
        versions={versions}
        picking={picking}
        note={note}
        noteWritten={note.split('\n').some((l) => l.trim() !== '' && !groups.some((g) => l.startsWith(notePrefix(g.key))))}
        onNoteChange={setNote}
        noteOpen={noteOpen}
        onNoteOpen={() => setNoteOpen(true)}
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

/** Nobody added and every name answered: the text is skipped, with a reason that can be changed. */
function SkipsItself({
  reason,
  onReasonChange,
  onNotInBdrc,
}: Readonly<{ reason: SkipReason; onReasonChange: (reason: SkipReason) => void; onNotInBdrc: () => void }>) {
  const t = useT();
  const [changing, setChanging] = useState(false);
  return (
    <div className="border-t border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-gray-800">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0" role="status">
          {t('panel.skipsItself')} <span className="block font-semibold text-gray-900">{skipLabel(reason)}</span>
        </p>
        <Button variant="outline" size="sm" aria-expanded={changing} className="shrink-0 cursor-pointer bg-white" onClick={() => setChanging(!changing)}>
          {t(changing ? 'common.close' : 'panel.changeReason')}
        </Button>
      </div>
      {changing && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {SKIP_REASONS.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={reason === r.id}
              onClick={() => {
                onReasonChange(r.id);
                setChanging(false);
              }}
              className={`cursor-pointer rounded-md border px-2.5 py-1 text-left text-[13px] ${
                reason === r.id ? 'border-green-300 bg-green-50 font-medium text-green-800' : 'border-gray-300 bg-white text-gray-700 hover:border-blue-500'
              }`}
            >
              {reason === r.id && <Check className="mr-1 inline h-3.5 w-3.5" aria-hidden />}
              {skipLabel(r.id)}
            </button>
          ))}
          <button type="button" onClick={onNotInBdrc} className={`px-1 text-[13px] ${LINK}`}>
            {t('panel.switchToNotInBdrc')}
          </button>
        </div>
      )}
    </div>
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
