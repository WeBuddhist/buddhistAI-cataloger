// From the Author Identification annotation guideline (Kaldan, 25 Nov 2026).
import { tr } from './i18n';

/**
 * Every reason this tool knows for skipping a text. The text's own problems (not clean, not
 * cropped) go to BDRC as a rejected text with that reason. The author ones go as "I don't
 * know", with which case in data.unknown_reason (UNKNOWN_REASON). "author_unknown" is the
 * single case of before (8 Dec 2026, split in two with Emma and Elie): no longer offered,
 * still shown for answers given with it.
 */
export const ALL_SKIP_REASONS = [
  'text_not_clean', 'text_not_cropped', 'author_not_known', 'author_not_found', 'author_unknown',
] as const;

export type SkipReason = (typeof ALL_SKIP_REASONS)[number];

/** The reasons an annotator can choose, in this order. */
export const SKIP_REASONS: readonly { id: SkipReason }[] = [
  { id: 'text_not_clean' }, { id: 'text_not_cropped' }, { id: 'author_not_known' }, { id: 'author_not_found' },
];

export const isSkipReason = (value: string | null | undefined): value is SkipReason =>
  (ALL_SKIP_REASONS as readonly string[]).includes(value ?? '');

/** The reasons sent as "I don't know" (person_answer "unknown"), not as a rejected text. */
export const isUnknownAuthor = (reason: SkipReason) =>
  reason === 'author_not_known' || reason === 'author_not_found' || reason === 'author_unknown';

/** data.unknown_reason as sent to BDRC; none for the old single case. */
export const UNKNOWN_REASON: Partial<Record<SkipReason, string>> = {
  author_not_known: 'not_known',
  author_not_found: 'not_found',
};

/** The skip reason of a saved "I don't know", from its data.unknown_reason. */
export const unknownReasonOf = (value: unknown): SkipReason =>
  ALL_SKIP_REASONS.find((r) => UNKNOWN_REASON[r] !== undefined && UNKNOWN_REASON[r] === value) ?? 'author_unknown';

/** The one reason that fits a single name found, not the whole text: it is then not added, and
 * the text is not skipped. Kept with the answer in data.skipped_names, for our reviewers; not sent to BDRC. */
export const NAME_SKIP: SkipReason = 'author_not_found';

/** In the language chosen (translations: authorIdentification.skip.*). */
export const skipLabel = (reason: SkipReason) => tr(`skip.${reason}`);

/** What a reason means, for the author ones (translations: authorIdentification.skipHint.*); else ''. */
export const skipHint = (reason: SkipReason) => (UNKNOWN_REASON[reason] ? tr(`skipHint.${reason}`) : '');

/**
 * Every role this tool knows, including "commentator", which is no longer offered (decided
 * with Elie and Emma, 8 Dec 2026: the author of a commentary is its main author) but is still
 * read so that answers given with it show as they were.
 */
export const ALL_PERSON_ROLES = [
  'author', 'commentator', 'terton', 'transcriber', 'oral_teacher', 'lotsawa', 'compiler', 'other',
] as const;

export type PersonRole = (typeof ALL_PERSON_ROLES)[number];

/** The roles an annotator can choose; "other" with the role in the annotator's words. */
export const PERSON_ROLES: readonly PersonRole[] = [
  'author', 'terton', 'transcriber', 'oral_teacher', 'lotsawa', 'compiler', 'other',
];

/**
 * BDRC's role codes (GET /editions/roles). Lotsawa and compiler have no code in BDRC's
 * editions API yet: they are sent as "other" with a fixed role_other (OTHER_ROLE_TEXT).
 */
export const ROLE_CODE: Record<PersonRole, string> = {
  author: 'R0ER0019',
  commentator: 'R0ER0014',
  terton: 'R0ER0025',
  transcriber: 'R0ER0024',
  oral_teacher: 'R0ER0032',
  lotsawa: 'other',
  compiler: 'other',
  other: 'other',
};

/** The fixed role_other sent for the roles BDRC's API takes only as "other". */
export const OTHER_ROLE_TEXT: Partial<Record<PersonRole, string>> = {
  lotsawa: 'lotsawa',
  compiler: 'compiler',
};

/**
 * The role of a code (and role_other, for "other"); the main author's for none or a code
 * this tool doesn't know.
 */
export const roleOfCode = (code: string | null | undefined, roleOther?: string | null): PersonRole => {
  if (code === 'other') {
    const text = (roleOther ?? '').trim().toLowerCase();
    const fixed = ALL_PERSON_ROLES.find((r) => OTHER_ROLE_TEXT[r] === text);
    return fixed ?? 'other';
  }
  return ALL_PERSON_ROLES.find((r) => r !== 'other' && ROLE_CODE[r] === code) ?? 'author';
};

/** The role as BDRC's API takes it: its code, and role_other for "other" and the fixed ones. */
export const roleForApi = (role: PersonRole, roleOther?: string): { role: string; role_other?: string } => {
  const fixed = OTHER_ROLE_TEXT[role];
  if (fixed) return { role: 'other', role_other: fixed };
  return role === 'other' ? { role: 'other', role_other: roleOther ?? '' } : { role: ROLE_CODE[role] };
};

/** In the language chosen (translations: authorIdentification.personRole.*). */
export const roleLabel = (role: PersonRole) => tr(`personRole.${role}`);

/** Confidence, 1 to 5, as BDRC takes it. The guideline's High / Medium / Low are 5, 3 and 1. */
export const CONFIDENCE = [1, 2, 3, 4, 5] as const;

/** What a level means, for 1, 3 and 5 (translations: authorIdentification.confidence.*); none for 2 and 4. */
export const confidenceHint = (value: number): string => ([1, 3, 5].includes(value) ? tr(`confidence.${value}`) : '');

/** BDRC's own guidelines, when they are on a page of theirs; else our guidelines page is shown. */
export const GUIDELINES_URL: string | null = null;

export const GUIDELINES_PATH = '/author-identification/guidelines';
