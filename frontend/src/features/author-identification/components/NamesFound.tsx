import { useId, useState, type FormEvent, type ReactNode, type UIEvent } from 'react';
import { ArrowLeft, Check, Loader2, Plus, Search, Star, X } from 'lucide-react';
import { Trans } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useNameLookup, usePersonSearch, usePrefetchPerson } from '../hooks';
import { NAME_SKIP, skipHint, skipLabel } from '../guidelines';
import type { AnswerPerson, BdrcPerson, CollectionAuthor, NameCandidate, TextVersion } from '../types';
import type { NamePeople } from '../clues';
import { BO } from '../labels';
import { cleanName, FIELD, personLabel, rankByTelling, sameName, shorterForms, withoutTitles } from '../utils';
import { isSanskritName } from '../sanskrit';
import { tibetanForms } from '../tibetanForms';
import ColophonLines from './ColophonLines';
import DuplicateDialog from './DuplicateDialog';
import PersonDialog from './PersonDialog';
import PersonReports from './PersonReports';
import RoleAndSure, { type PersonChange } from './RoleAndSure';
import { ShortReasons } from './WhySuggested';
import { useT } from '../i18n';
import { useToolScope } from '../tibetan';

const LINK = 'cursor-pointer font-medium text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline';

/** The names found for one person (spellings of one person together), and what tells them apart in BDRC. */
export interface NameGroup {
  /** Its first name: what is looked up, and what the note says. */
  key: string;
  names: string[];
  candidates: NameCandidate[];
  words: string[];
}

/** What the annotator did about a name: added a person, said in the note whom it is the same as, skipped it, or nothing yet. */
export type NameStatus = { kind: 'added' } | { kind: 'noted'; line: string } | { kind: 'skipped' } | { kind: 'open' };

/** A name found, what was done about it, and whom BDRC's records point to for it. */
export interface NameEntry {
  group: NameGroup;
  status: NameStatus;
  /** The persons added for it. */
  added: AnswerPerson[];
  /** Those the text's title points to. */
  people: NamePeople;
  /** Authors of the whole collection with this name. */
  ofCollection: BdrcPerson[];
}

/** The text a duplicate is reported from. */
export interface ReportedFrom {
  id: string;
  title: string;
}

/** Dealing with the names found: add a person from BDRC, say whom a name is the same as, or skip it. */
export interface Picking {
  pickedIds: string[];
  /** Pick a person for a name found, or take them back. */
  onPick: (person: BdrcPerson, foundName?: string) => void;
  /** The same person as one already added (`person`, as the note says it): written in the note. */
  onSame: (name: string, person: string) => void;
  /** Not added, as they couldn't find who it is: kept with the answer, not in the note. */
  onSkip: (name: string) => void;
  /** The quick answer taken back. */
  onClear: (name: string) => void;
  /** The persons of the answer, and a change to one: their role, or how sure of them. */
  persons: AnswerPerson[];
  onChange: (person: AnswerPerson, change: PersonChange) => void;
  /** The persons added so far: their name, and how the note names them. */
  chosen: { name: string; label: string }[];
}

interface Shown {
  onShowEvidence: (evidence: string) => void;
  onShowVersion: (versionId: string) => void;
}

/** The author names found in the text and its versions, one box per person, with whom BDRC has for each. */
export default function NamesFound({
  entries,
  versions,
  text,
  apart,
  collection,
  waiting,
  picking,
  onShowEvidence,
  onShowVersion,
  onShowVersions,
}: Readonly<
  {
    entries: NameEntry[];
    versions: TextVersion[];
    /** The text, for a duplicate reported from a match. */
    text: ReportedFrom;
    /** Whom the title points to, when there is no one name they would go under. */
    apart: BdrcPerson[];
    /** Authors of the whole collection whose name was not found. */
    collection: { persons: BdrcPerson[]; authors: CollectionAuthor[] };
    /** Whom the text's title points to is still on its way. */
    waiting: boolean;
    /** Only while choosing persons: then each name's people are looked up, to add in one click. */
    picking?: Picking;
    onShowVersions: () => void;
  } & Shown
>) {
  const t = useT();
  const count = entries.length;
  const done = entries.filter((e) => e.status.kind !== 'open').length;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-900">{t('names.title')}</h2>
        {picking && count > 1 && (
          <span className={`rounded-full px-2 text-xs font-medium leading-5 ${done === count ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}>
            {t('names.checkedOf', { done, count })}
          </span>
        )}
      </div>
      <div className="space-y-4">
        {entries.map((entry, i) => (
          <NameBox key={entry.group.key} entry={entry} n={i + 1} count={count} picking={picking} header={<NameHeader group={entry.group} versions={versions} onShowEvidence={onShowEvidence} onShowVersion={onShowVersion} />}>
            {picking && <BdrcMatches entry={entry} waiting={waiting} picking={picking} reportFrom={text} />}
          </NameBox>
        ))}
        {count === 0 && (
          <p className="rounded-xl border border-gray-200 px-3 py-2.5 text-sm text-gray-600">
            {t('names.none')}{' '}
            <button type="button" onClick={onShowVersions} className={LINK}>
              {t('names.checkVersions')}
            </button>
            .
          </p>
        )}
        {picking && apart.length > 0 && (
          <section className="rounded-xl border border-gray-300 px-3 pt-2.5 pb-3">
            <p className="mb-2 text-xs text-gray-600">{t('names.fromTitle')}</p>
            <MatchList persons={apart} searched="" picking={picking} reportFrom={text} />
          </section>
        )}
        {picking && collection.persons.length > 0 && <CollectionBox {...collection} picking={picking} reportFrom={text} />}
      </div>
      {count > 0 && <p className="mt-2 text-xs text-gray-500">{t('names.caution')}</p>}
    </div>
  );
}

/** One name: a card, or with several names a numbered box, its header in sight while its people are read. */
function NameBox({
  entry: { group, status },
  n,
  count,
  picking,
  header,
  children,
}: Readonly<{ entry: NameEntry; n: number; count: number; picking?: Picking; header: ReactNode; children?: ReactNode }>) {
  const t = useT();
  const answered = status.kind !== 'open';
  const said = { added: 'names.statusAdded', noted: 'names.statusNoted', skipped: 'names.statusSkipped', open: 'names.statusOpen' }[status.kind];
  const several = count > 1;
  // With one name, only once someone else is added: until then the people are the question.
  const quick = picking && status.kind !== 'added' && (several || answered || picking.chosen.length > 0);
  return (
    <section aria-label={t('names.nameOf', { n, count })} className="rounded-xl border border-gray-300 bg-white">
      {several ? (
        // At the very top of what scrolls, over its padding (py-3): nothing shows above it.
        <div className="sticky -top-3 z-10 flex gap-2.5 rounded-t-[11px] border-b border-gray-300 bg-slate-100 px-3 pt-1.5 pb-2.5">
          <span
            className={`mt-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[13px] font-semibold text-white ${picking && answered ? 'bg-green-600' : 'bg-gray-700'}`}
          >
            {picking && answered ? <Check className="h-4 w-4" aria-hidden /> : n}
          </span>
          {picking && <span className="sr-only">{t(said)}</span>}
          <div className="min-w-0 flex-1">{header}</div>
        </div>
      ) : (
        <div className="px-3 pt-1.5">{header}</div>
      )}
      <div className="px-3 pt-2 pb-3">
        {children}
        {quick && <QuickAnswers name={group.key} status={status} picking={picking} />}
      </div>
    </section>
  );
}

const CHIP = 'cursor-pointer rounded-md border px-2 text-xs font-medium leading-[22px] transition-colors disabled:pointer-events-none';
const IN_TEXT = `${CHIP} border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-400`;
const IN_VERSION = `${CHIP} border-gray-300 bg-white text-gray-700 hover:border-blue-400 hover:text-blue-700`;

/** A person's name as found, its other spellings, and where each is. */
function NameHeader({ group, versions, ...shown }: Readonly<{ group: NameGroup; versions: TextVersion[] } & Partial<Shown>>) {
  const t = useT();
  return group.candidates.map((c, i) => {
    // A quote around the name; not the name itself again.
    const evidence = c.found.find((f) => f.evidence && !sameName(f.evidence, c.name))?.evidence;
    return (
      <div key={c.name} className={i > 0 ? 'mt-1 border-t border-dashed border-gray-300 pt-1' : ''}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {i > 0 && <span className="text-xs text-gray-600">{t('names.alsoWritten')}</span>}
          <span className={`min-w-0 break-words font-monlam text-gray-900 ${i > 0 ? 'text-base leading-relaxed' : 'text-lg leading-loose'}`}>{c.name}</span>
          <Places candidate={c} versions={versions} {...shown} />
        </div>
        {evidence && (
          <p className="break-words text-sm">
            <mark className="rounded bg-amber-200 px-0.5 font-monlam leading-loose text-gray-900">{evidence}</mark>
          </p>
        )}
      </div>
    );
  });
}

/** Where a name was found: the text and the versions, each to open; or only in BDRC's record. */
function Places({ candidate, versions, onShowEvidence, onShowVersion }: Readonly<{ candidate: NameCandidate; versions: TextVersion[] } & Partial<Shown>>) {
  const t = useT();
  const { found } = candidate;
  const inText = found.find((f) => f.versionId == null && !f.inBdrc);
  const inVersions = versions.flatMap((v, i) => (found.some((f) => f.versionId === v.id) ? [{ id: v.id, number: i + 1 }] : []));
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-gray-600">
      {inText && (
        <button type="button" className={IN_TEXT} title={t('names.showInText')} disabled={!onShowEvidence} onClick={() => onShowEvidence?.(inText.evidence ?? '')}>
          {t('names.inText')}
        </button>
      )}
      {inVersions.map((v) => (
        <button key={v.id} type="button" className={IN_VERSION} title={t('names.openVersion')} disabled={!onShowVersion} onClick={() => onShowVersion?.(v.id)}>
          {t('names.version', { n: v.number })}
        </button>
      ))}
      {!inText && inVersions.length === 0 && found.some((f) => f.inBdrc) && <span>{t('names.byBdrc')}</span>}
      {!inText && <span>{t('names.notInText')}</span>}
    </span>
  );
}

const ANSWER = 'cursor-pointer rounded-md border px-2.5 py-1 text-left text-[13px] transition-colors';

/** For a name whose person is not added: whom it is the same as (a line in the note), or skip it. Again takes it back. */
function QuickAnswers({ name, status, picking }: Readonly<{ name: string; status: NameStatus; picking: Picking }>) {
  const t = useT();
  const noted = status.kind === 'noted' ? status : null;
  const answer = (key: string, on: boolean, label: ReactNode, choose: () => void, title?: string) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      title={title}
      onClick={() => (on ? picking.onClear(name) : choose())}
      className={`${ANSWER} ${on ? 'border-green-300 bg-green-50 font-medium text-green-800' : 'border-gray-300 bg-white text-gray-700 hover:border-blue-500'}`}
    >
      {on && <Check className="mr-1 inline h-3.5 w-3.5" aria-hidden />}
      {label}
    </button>
  );
  const skipId = useId();
  return (
    <div className="mt-3 space-y-2">
      {picking.chosen.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {picking.chosen.map((p) =>
            answer(
              `same ${p.label}`,
              Boolean(noted?.line.includes(p.label)),
              <Trans t={t} i18nKey="who.same" values={{ person: p.name }} components={{ name: <span className="font-monlam" /> }} />,
              () => picking.onSame(name, p.label),
              p.label,
            ),
          )}
        </div>
      )}
      <div role="group" aria-labelledby={skipId} className="flex flex-wrap items-center gap-1.5">
        <span id={skipId} className="mr-0.5 text-[13px] text-gray-600">
          {t('who.skip')}
        </span>
        {answer('skip', status.kind === 'skipped', skipLabel(NAME_SKIP), () => picking.onSkip(name), skipHint(NAME_SKIP))}
      </div>
      {noted && <p className="text-xs text-gray-500">{t('who.notedHint')}</p>}
      {status.kind === 'skipped' && <p className="text-xs text-gray-500">{t('who.skippedHint')}</p>}
    </div>
  );
}

// Enough to choose from at a glance; the rest are one click away.
const MATCHES_SHOWN = 3;
const FORMS_SHOWN = 3;

/** The authors BDRC gives for the whole collection the text is in: to add if one wrote it, with no answer asked. */
function CollectionBox({
  persons,
  authors,
  picking,
  reportFrom,
}: Readonly<{ persons: BdrcPerson[]; authors: CollectionAuthor[]; picking: Picking; reportFrom: ReportedFrom }>) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const titles = new Map(authors.flatMap((a) => a.collections.map((c) => [c.id, c.title] as const)));
  return (
    <section aria-label={t('names.collection')} className="rounded-xl border border-gray-300 px-3 pt-2.5 pb-3">
      <h3 className="text-sm font-semibold text-gray-900">{t('names.collection')}</h3>
      {[...new Set(titles.values())].map((title) => (
        <p key={title} title={title} className="truncate font-monlam text-sm leading-relaxed text-gray-700">
          {title}
        </p>
      ))}
      <p className="mt-0.5 mb-2 text-xs text-gray-600">{t('names.collectionHint')}</p>
      <MatchList persons={open ? persons : persons.slice(0, MATCHES_SHOWN)} searched="" picking={picking} reportFrom={reportFrom} apart />
      {persons.length > MATCHES_SHOWN && (
        <button type="button" onClick={() => setOpen(!open)} className={`mt-1.5 text-xs ${LINK}`}>
          {open ? t('names.showFewer') : t('names.seeAll', { count: persons.length })}
        </button>
      )}
    </section>
  );
}

/**
 * The BDRC persons for a name found, looked up without asking, each to add (or take back) in one
 * click: in one list, the suggested one first. "See all" opens the whole list in place, in a box
 * that scrolls by itself. In the box at Submit (inline), where the panel is out of reach, it has
 * a search of its own, filled with the name looked up, and asks here about a person added.
 */
function BdrcMatches({
  entry: { group, added, people, ofCollection },
  waiting = false,
  picking,
  inline = false,
  reportFrom,
}: Readonly<{
  entry: NameEntry;
  /** What the title says is on its way: shown together, so that nobody moves under the pointer. */
  waiting?: boolean;
  picking: Picking;
  inline?: boolean;
  /** Given: a person listed can be reported as a duplicate, from this text. */
  reportFrom?: ReportedFrom;
}>) {
  const t = useT();
  const name = group.key;
  const lookup = useNameLookup(name, true);
  const [expanded, setExpanded] = useState(false);
  // What was searched instead of the name: another form of it or, inline, what is typed in the box (null: the name).
  const [typed, setTyped] = useState<string | null>(null);
  const [searched, setSearched] = useState<string | null>(null);
  // The whole list, only once asked for.
  const all = usePersonSearch(searched ?? (expanded && lookup.data ? lookup.data.query : ''));
  // Waiting, or trying again after a failure.
  if (waiting || lookup.isPending || (lookup.isError && lookup.isFetching)) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-gray-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> {t('names.lookingUp')}
      </p>
    );
  }
  const query = lookup.data?.query ?? cleanName(name);
  const total = lookup.data?.total ?? 0;
  const used = lookup.data?.searched ?? [query];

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

  // Inline, someone added who is not in the list shown now (another search, "Show fewer"): still to be answered about.
  const addedElsewhere = (shown: BdrcPerson[]) =>
    inline && <AddedPersons persons={added.filter((a) => a.inBdrc && !shown.some((p) => p.id === a.personId))} picking={picking} />;

  // Other forms to search by hand: a Sanskrit name in Tibetan, any other name shorter (or as also written).
  const inTibetan = tibetanForms(name);
  const others = isSanskritName(name) ? [] : [...group.names.map(withoutTitles), ...shorterForms(name)];
  const forms = (inTibetan.length > 0 ? inTibetan : [...others, ...(lookup.data?.alsoFound ?? [])])
    .filter((form, i, list) => list.findIndex((f) => sameName(f, form)) === i && ![name, ...used].some((u) => sameName(u, form) || sameName(withoutTitles(u), form)))
    .slice(0, FORMS_SHOWN);
  const otherForms = forms.length > 0 && (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-gray-600">
      {t(inTibetan.length > 0 ? 'names.inTibetan' : 'names.alsoSearch')}
      {forms.map((form) => (
        <button
          key={form}
          type="button"
          aria-pressed={searched === form}
          aria-label={t('names.searchName', { name: form })}
          onClick={() => {
            setTyped(form);
            setSearched(form);
          }}
          className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 text-gray-800 hover:border-blue-600 hover:text-blue-700 ${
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
      <div>
        {searchBox}
        {addedElsewhere(found)}
        {!inline && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 text-xs text-gray-600">
            <SearchedWith label={t('names.searchedWith')} names={[searched]} />
            <button
              type="button"
              className={`inline-flex items-center gap-1 ${LINK}`}
              onClick={() => {
                setTyped(null);
                setSearched(null);
              }}
            >
              <ArrowLeft className="h-3 w-3" aria-hidden /> {t('names.backToName')}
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
            <MatchList persons={found} name={name} searched={searched} picking={picking} reportFrom={reportFrom} list={all} ask={inline} />
            <MoreRow shown={found.length} total={foundTotal} list={all} />
          </>
        )}
        {otherForms}
      </div>
    );
  }

  const persons = lookup.data?.persons ?? [];
  // Those BDRC's records point to first, by the title, then as authors of the collection; then by name alone.
  const fromTitle = [...people.titleOnly, ...people.first];
  const lifted = [
    ...fromTitle.map((p) => ({ ...p, collections: ofCollection.find((c) => c.id === p.id)?.collections })),
    ...ofCollection.filter((c) => !fromTitle.some((p) => p.id === c.id)).map((c) => ({ ...c, ...persons.find((p) => p.id === c.id) })),
  ];
  const isLifted = (p: BdrcPerson) => lifted.some((l) => l.id === p.id);
  // What the title says weighs on the others too: none of them is the likeliest any more.
  const byName = persons.filter((p) => !isLifted(p)).map((p) => (fromTitle.length > 0 ? { ...p, suggested: false } : p));
  const top = [...lifted, ...rankByTelling(byName, group.words)]
    .slice(0, Math.max(MATCHES_SHOWN, lifted.length))
    .sort((a, b) => Number(b.suggested ?? false) - Number(a.suggested ?? false));
  // Opened: the top ones first, then the rest in BDRC's order as pages load.
  const rest = expanded ? [...byName, ...(all.data?.pages.flatMap((page) => page.persons) ?? [])].filter((p) => !isLifted(p) && !top.some((x) => x.id === p.id)) : [];
  const listed = [...top, ...rest.filter((p, i) => rest.findIndex((x) => x.id === p.id) === i)];
  return (
    <div>
      {searchBox}
      {addedElsewhere(listed)}
      {lookup.isError && (
        <p className="mb-2 text-xs text-red-700">
          {t('names.lookupFailed')}{' '}
          <button type="button" className="cursor-pointer font-medium underline" onClick={() => void lookup.refetch()}>
            {t('common.tryAgain')}
          </button>
        </p>
      )}
      {total === 0 && !lookup.isError && <p className={`text-xs text-gray-600 ${listed.length > 0 ? 'mb-2' : ''}`}>{t('names.noMatch')}</p>}
      {/* Found with another form of the name: say which, so a wrong match can be told. */}
      {total > 0 && used.length > 1 && <SearchedWith label={t('names.searchedWith')} names={used} className="mb-2" />}
      {total > 0 && used.length === 1 && !sameName(query, name) && <SearchedWith label={t('names.noExact')} names={used} className="mb-2" />}
      {listed.length > 0 && (
        <>
          <MatchList persons={listed} name={name} searched={query} picking={picking} reportFrom={reportFrom} list={expanded ? all : undefined} ask={inline} />
          {expanded ? (
            <MoreRow shown={listed.length} total={Math.max(total, listed.length)} list={all} onFewer={() => setExpanded(false)} />
          ) : (
            total > top.length && (
              <button type="button" onClick={() => setExpanded(true)} className={`mt-1.5 text-xs ${LINK}`}>
                {t('names.seeAll', { count: total })}
              </button>
            )
          )}
        </>
      )}
      {otherForms}
      <ColophonLines name={name} />
    </div>
  );
}

/** Which names were searched. */
function SearchedWith({ label, names, className = '' }: Readonly<{ label: string; names: string[]; className?: string }>) {
  return (
    <p className={`text-xs text-gray-600 ${className}`}>
      {label}{' '}
      {names.map((n, i) => (
        <span key={n}>
          {i > 0 && ' · '}
          <span className="font-monlam text-sm leading-relaxed text-gray-900">{n}</span>
        </span>
      ))}
    </p>
  );
}

// How near the end of the box the next page is asked for.
const NEAR_END_PX = 120;

/** BDRC persons to add in one click, each with their details to check first. */
function MatchList({
  persons,
  name,
  searched,
  picking,
  reportFrom,
  list,
  apart = false,
  ask = false,
}: Readonly<{
  persons: BdrcPerson[];
  /** The name found they are listed for: answered once one is added. */
  name?: string;
  /** What found them, to start from when reporting a duplicate. */
  searched: string;
  picking: Picking;
  reportFrom?: ReportedFrom;
  /** A long list, in a box of its own: the next page loads as its end comes near. */
  list?: ReturnType<typeof usePersonSearch>;
  /** Under a heading that says why they are listed. */
  apart?: boolean;
  /** Ask about a person added right under them; else the answer below the panel does. */
  ask?: boolean;
}>) {
  const t = useT();
  // Whose details are open.
  const [viewing, setViewing] = useState<number | null>(null);
  const [reporting, setReporting] = useState<BdrcPerson | null>(null);
  const onPick = (p: BdrcPerson) => picking.onPick(p, name);
  const onScroll = ({ currentTarget: box }: UIEvent<HTMLUListElement>) => {
    const nearEnd = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END_PX;
    if (nearEnd && list?.hasNextPage && !list.isFetching && !list.isError) void list.fetchNextPage();
  };
  const scrolls = list ? { onScroll, tabIndex: 0, 'aria-label': t('names.allResults') } : {};
  return (
    <>
      <ul className={`divide-y divide-gray-200 rounded-lg border border-gray-300 ${list ? 'max-h-[330px] overflow-y-auto' : 'overflow-hidden'}`} {...scrolls}>
        {persons.map((p, i) => (
          <MatchRow key={p.id} person={p} added={picking.pickedIds.includes(p.id)} onPick={onPick} onView={() => setViewing(i)} apart={apart}>
            {ask &&
              picking.persons
                .filter((a) => a.inBdrc && a.personId === p.id)
                .map((a, n) => <RoleAndSure key={n} person={a} onChange={(change) => picking.onChange(a, change)} />)}
          </MatchRow>
        ))}
      </ul>
      {/* The same details as from the search, with why they are listed. */}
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
          reportFrom &&
          ((p) => {
            setViewing(null);
            setReporting(p);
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
      {onFewer && (
        <button type="button" onClick={onFewer} className={LINK}>
          {t('names.showFewer')}
        </button>
      )}
      <span className="text-gray-500">{t('names.shownOf', { shown, total })}</span>
      {list.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" aria-hidden />}
      {list.isError && <span className="text-red-700">{t('names.lookupFailed')}</span>}
      {list.hasNextPage && !list.isFetching && (
        <button type="button" onClick={() => void list.fetchNextPage()} className={LINK}>
          {t('names.showMore')}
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
  apart,
  children,
}: Readonly<{
  person: BdrcPerson;
  added: boolean;
  onPick: (person: BdrcPerson) => void;
  onView: () => void;
  apart: boolean;
  /** Under them, once added. */
  children?: ReactNode;
}>) {
  const t = useT();
  const prefetch = usePrefetchPerson();
  return (
    <li className={`px-2.5 py-2 ${p.suggested ? 'bg-blue-50' : 'bg-white'}`}>
      <div className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          {p.suggested && (
            <span className="mb-1 inline-flex items-center gap-1 rounded-[4px] bg-blue-900 px-1.5 text-xs font-semibold leading-5 text-white">
              <Star className="h-3 w-3 fill-current" aria-hidden /> {t('why.suggested')}
            </span>
          )}
          <div className="break-words font-monlam text-base leading-relaxed text-gray-900">{p.nameBo}</div>
          {/* The name of theirs that was found, when it is another one: why they are here. */}
          {p.matchedName && (
            <div className="break-words font-monlam text-sm leading-relaxed text-gray-600">
              {BO.otherName} {p.matchedName}
            </div>
          )}
          <ShortReasons person={apart ? { ...p, collections: undefined } : p} />
          <div className="text-xs leading-5 text-gray-600">
            {p.id}
            {p.dates && <> · {p.dates}</>} ·{' '}
            <button
              type="button"
              onClick={onView}
              // Their record takes a while to come: asked for as soon as it looks wanted.
              onPointerEnter={() => prefetch(p.id)}
              onFocus={() => prefetch(p.id)}
              aria-label={t('person.viewDetailsOf', { name: p.nameBo })}
              className={`text-xs ${LINK}`}
            >
              {t('person.viewDetails')}
            </button>{' '}
            <PersonReports personId={p.id} />
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          aria-pressed={added}
          aria-label={t(added ? 'names.removeName' : 'names.addName', { name: p.nameBo })}
          title={added ? t('names.removeName', { name: p.nameBo }) : undefined}
          onClick={() => onPick(p)}
          className={`mt-0.5 h-7 shrink-0 cursor-pointer text-xs ${
            added ? 'border-green-300 bg-green-50 text-green-800 hover:bg-green-100' : 'bg-white text-blue-700 hover:bg-blue-50'
          }`}
        >
          {added ? <Check /> : <Plus />} {t(added ? 'names.added' : 'names.add')}
        </Button>
      </div>
      {children}
    </li>
  );
}

/** Persons added who are not in the list shown, each with what is asked about them, and to take back. */
function AddedPersons({ persons, picking }: Readonly<{ persons: AnswerPerson[]; picking: Picking }>) {
  const t = useT();
  return persons.map((p, n) => (
    <div key={n} className="mb-2 rounded-lg border border-green-300 bg-white px-2.5 py-2">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 break-words font-monlam text-base leading-relaxed text-gray-900">{personLabel(p)}</span>
        <button
          type="button"
          onClick={() => p.inBdrc && picking.onPick({ id: p.personId, nameBo: p.name, matchedName: null, dates: null })}
          aria-label={t('panel.removePerson', { name: p.name })}
          title={t('panel.removePerson', { name: p.name })}
          className="mt-1 cursor-pointer rounded p-0.5 text-gray-500 hover:bg-gray-200 hover:text-gray-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <RoleAndSure person={p} onChange={(change) => picking.onChange(p, change)} />
    </div>
  ));
}

/**
 * On Submit, while a name is not answered for: those names, each with its people and a skip; a
 * person added there is also asked about there, so that the answer can be finished in the box.
 * They stay in the box once answered, so the answer can still be changed. It saves once all are,
 * or once the annotator has written about them in the note in their own words.
 */
export function NameCheckDialog({
  open,
  onClose,
  entries,
  versions,
  picking,
  note,
  noteWritten,
  onNoteChange,
  noteOpen,
  onNoteOpen,
  missing,
  saving,
  onSave,
}: Readonly<{
  open: boolean;
  onClose: () => void;
  /** The names not answered for when Submit was pressed. */
  entries: NameEntry[];
  versions: TextVersion[];
  picking: Picking;
  /** The answer's note, the same as in the panel, and opened as there. */
  note: string;
  /** There is more in it than whom a name is the same as: the annotator's own words. */
  noteWritten: boolean;
  onNoteChange: (note: string) => void;
  noteOpen: boolean;
  onNoteOpen: () => void;
  /** What the answer still needs (a role, how sure), as said on Submit; '' once complete. */
  missing: string;
  saving: boolean;
  onSave: () => void;
}>) {
  const t = useT();
  const scope = useToolScope();
  const noteId = useId();
  const left = entries.filter((e) => e.status.kind === 'open').length;
  const dealtWith = left === 0 || noteWritten;
  let hint = '';
  if (!dealtWith) hint = t('check.left', { count: left });
  else if (missing) hint = missing;
  else if (left > 0) hint = t('check.withNote');
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className={`${scope} flex max-h-[90dvh] flex-col gap-0 overflow-hidden bg-white p-0 sm:max-w-lg`}
        // Not into the first search box: that opens the keyboard on a phone.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus();
        }}
      >
        <div className="border-b border-gray-200 px-4 py-4 pr-12 sm:px-5">
          <DialogTitle className="text-base font-semibold">{t('check.title')}</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-gray-600">{t('check.description')}</DialogDescription>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3 sm:px-5">
          {entries.map((entry, i) => (
            <NameBox key={entry.group.key} entry={entry} n={i + 1} count={entries.length} picking={picking} header={<NameHeader group={entry.group} versions={versions} />}>
              <BdrcMatches entry={entry} picking={picking} inline />
            </NameBox>
          ))}
          <div className="border-t border-gray-200 pt-3 pb-1 text-sm">
            {noteOpen ? (
              <>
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
              </>
            ) : (
              <button type="button" onClick={onNoteOpen} className={`inline-flex items-center gap-1 ${LINK}`}>
                <Plus className="h-3.5 w-3.5" aria-hidden /> {t('panel.addNote')}
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-gray-200 px-4 py-3 sm:px-5">
          <span className="text-xs text-gray-600" role="status">
            {hint}
          </span>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button variant="outline" className="h-9 cursor-pointer bg-white" onClick={onClose}>
              {t('check.back')}
            </Button>
            <Button className="h-9 cursor-pointer bg-green-600 text-white hover:bg-green-700" disabled={!dealtWith || missing !== '' || saving} onClick={onSave}>
              {t('check.save')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
