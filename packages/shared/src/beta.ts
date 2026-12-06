/**
 * The beta programme: a signed-in person joins it from `/beta` or the account page, so the sign-up is
 * tied to their account. They may leave an address for beta news and promo codes, with its own
 * consent, separate from the inbox's email (which only ever says that something waits). People with
 * no account yet can use the operator's own form instead (`betaFormUrl` in `/api/features`), which
 * the operator reads where it lives.
 *
 * Zod-free and Node-free, so the web app imports it as it stands.
 */

/** Characters kept of what a person says they would use Crossroom for. */
export const BETA_NOTE_MAX = 500;
/** Characters an address may have (RFC 5321's path limit). */
export const BETA_EMAIL_MAX = 254;
/** Sign-ups an admin page lists at most. */
export const BETA_LIST_MAX = 1000;

export const BETA_INPUT_WRONG = 'expected {note?, email?, consent?}: an email needs consent: true';
export const BETA_EMAIL_WRONG = "That doesn't look like an email address.";
export const BETA_BROWSER_ONLY = "Joining the beta is done from Crossroom's own page while signed in, not with an API key.";

/** The words the consent box shows, kept here so the server can record which version was agreed to. */
export const BETA_CONSENT_TEXT = 'Email me beta news and promo codes. At most a couple of emails a month; stop them here any time.';

export interface BetaInput {
  note?: string;
  email?: string;
  consent?: boolean;
  /** Joining through an invite link: see `BetaInviteInput` below. */
  invite?: string;
  acceptConditions?: boolean;
}

/** What the account's own page reads. */
export interface AccountBetaView {
  joined: boolean;
  joinedAt: string | null;
  note: string | null;
  /** The address it left, shown back to it; null for none. */
  email: string | null;
  consentAt: string | null;
  /** The invite this account joined through, if any. */
  invite: AccountBetaInvite | null;
}

export interface AdminBetaItem {
  accountId: string;
  /** The name the account shows, where one is known. */
  name: string | null;
  joinedAt: string;
  note: string | null;
  /** null for none, or for a seal this instance can no longer open. */
  email: string | null;
  consentAt: string | null;
}

export interface AdminBetaView {
  total: number;
  withEmail: number;
  items: AdminBetaItem[];
}

const EMAIL = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]{2,}$/;

/** Whether text reads as one plain email address. */
export const isBetaEmail = (v: string): boolean => v.length <= BETA_EMAIL_MAX && EMAIL.test(v);

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A body checked: only the three keys, each of its type, an address that reads as one and comes with
 * consent. Blank strings are read as left out. Null for anything else.
 */
export function parseBetaInput(v: unknown): { note: string | null; email: string | null; invite: string | null } | null {
  if (!isObject(v)) return null;
  for (const k of Object.keys(v)) if (!['note', 'email', 'consent', 'invite', 'acceptConditions'].includes(k)) return null;
  if (v.invite !== undefined && !isBetaInviteCode(v.invite)) return null;
  if (v.acceptConditions !== undefined && typeof v.acceptConditions !== 'boolean') return null;
  // An invite comes with its conditions ticked, and a tick comes with an invite.
  if ((v.invite !== undefined) !== (v.acceptConditions === true)) return null;
  if (v.note !== undefined && typeof v.note !== 'string') return null;
  if (v.email !== undefined && typeof v.email !== 'string') return null;
  if (v.consent !== undefined && typeof v.consent !== 'boolean') return null;
  const note = typeof v.note === 'string' && v.note.trim() ? v.note.trim() : null;
  if (note && note.length > BETA_NOTE_MAX) return null;
  const email = typeof v.email === 'string' && v.email.trim() ? v.email.trim() : null;
  if (email && (!isBetaEmail(email) || v.consent !== true)) return null;
  return { note, email, invite: typeof v.invite === 'string' ? v.invite : null };
}

/** The operator's form address, if it is one a page may link to: https only. */
export function betaFormUrlOf(v: string | undefined | null): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------
// Beta invite links. The operator makes a link (`/beta/i/<code>`) with a label and the conditions a
// person must tick to join through it (a perk in exchange for feedback, say). Signing up through the
// link joins the beta as above and also records which invite it came through, the exact conditions
// text ticked, and when. The operator's list shows each invite's sign-ups oldest first, so "the first
// N" is the order of that list.
// ---------------------------------------------------------------------------------------------------

/** The page path an invite opens: `${BETA_INVITE_PATH}/<code>`. */
export const BETA_INVITE_PATH = '/beta/i';
/** `bi_` then 22 base64url characters. */
export const BETA_INVITE_CODE = /^bi_[A-Za-z0-9_-]{22}$/;
export const isBetaInviteCode = (v: unknown): v is string => typeof v === 'string' && BETA_INVITE_CODE.test(v);
export const BETA_INVITE_LABEL_MAX = 80;
export const BETA_CONDITIONS_MAX = 2000;
/** The most sign-ups an invite may be capped at. */
export const BETA_INVITE_CAP_MAX = 10000;

export const BETA_INVITE_GONE = "This invite link isn't valid any more.";
export const BETA_INVITE_FULL = 'This invite link has had all its sign-ups.';
export const BETA_CONDITIONS_NEEDED = 'Joining through this invite needs its conditions ticked.';
export const BETA_INVITE_INPUT_WRONG = 'expected {label, conditions, cap?}: a label and conditions of text, cap a whole number of 1 or more';
export const BETA_SELECT_INPUT_WRONG = 'expected {accountId, selected: true|false}';
export const BETA_SIGNUP_GONE = "That account didn't join through this invite.";
/** What a person selected for an invite's perk is shown, on the account page and the operator's list alike. */
export const BETA_SELECTED_TEXT = "You've been selected";

/** `GET /api/beta/invites/:code`, public. Unknown and revoked codes answer one identical 404. */
export interface BetaInviteView {
  code: string;
  label: string;
  /** The words the person ticks, shown as written. */
  conditions: string;
  /** The most sign-ups it takes; null for no cap. */
  cap: number | null;
  /** Sign-ups left under the cap; null for no cap. */
  spotsLeft: number | null;
  /** False once the cap is reached (the link still opens, joining through it is refused). */
  open: boolean;
}

/**
 * The extra fields `POST /api/account/beta` takes with an invite: `invite` the code and
 * `acceptConditions: true`, both or neither. A person already in the beta who follows an invite has
 * it recorded too (once: an account's first invite is the one kept). With an invite, a `note` or
 * `email` left out of the body keeps what the account left before (and its consent); without one,
 * the body replaces both. A malformed, unknown or revoked code answers 404 `BETA_INVITE_GONE`, a
 * full one 409 `BETA_INVITE_FULL`, an invite without the tick 400 `BETA_CONDITIONS_NEEDED`.
 */
export interface BetaInviteInput {
  invite?: string;
  acceptConditions?: boolean;
}

/** What `AccountBetaView.invite` holds once an account joined through an invite. */
export interface AccountBetaInvite {
  code: string;
  label: string;
  /** The conditions as ticked, which a later edit of the invite never changes. */
  conditions: string;
  acceptedAt: string;
  /** When the operator selected this account for the invite's perk; null for not (yet) selected. */
  selectedAt: string | null;
  /** Where the tester stands: a completed room, feedback sent, the day-15 check-in. The account routes always send it. */
  progress?: BetaTesterProgress;
}

/** `POST /api/admin/beta/invites` `{label, conditions, cap?}` answers one; `GET` lists them, newest first. */
export interface AdminBetaInvite {
  code: string;
  label: string;
  conditions: string;
  cap: number | null;
  signups: number;
  createdAt: string;
  revokedAt: string | null;
  /** `${publicUrl}${BETA_INVITE_PATH}/<code>`. */
  url: string;
}

export interface AdminBetaInviteSignup {
  accountId: string;
  name: string | null;
  acceptedAt: string;
  /** Rooms this account created since it joined, so "signed up and used it" can be checked. */
  roomsSince: number;
  /** When the operator selected it for the invite's perk; null for not selected. */
  selectedAt: string | null;
  /** How the tester has used Crossroom since accepting: counts and times only. */
  stats: AdminBetaTesterStats;
}

// ---------------------------------------------------------------------------------------------------
// Tester usage stats. An account that joined through an invite link agreed, in the words of
// `BETA_INVITE_STATS_NOTICE`, that the operator sees the counts and times of the rooms it makes tied
// to the account, and which feedback it sent. Never what was said: no title, seat name, message or
// report text is copied or answered here. Everyone else keeps the promise that the operator's counts
// are never tied to an account (TERMS.md).
//
// A room is the tester's when it was opened by a request carrying the account's live credential,
// or the account held it (`account_rooms`) after accepting, while the account was in the beta. Its
// numbers come from the room's content-free `room_facts` row, which outlives the room, so a room the
// sweep deleted still counts.
// ---------------------------------------------------------------------------------------------------

/** Shown above the invite page's tick, and said again in TERMS.md's "Beta programme". */
export const BETA_INVITE_STATS_NOTICE =
  'Joining through this link means the operator sees, tied to your account, the counts and times of the rooms you make (rooms, seats joined, messages, claims, how long they ran) and which feedback you sent. Never what was said.';

/** The day-15 check-in falls this many days after accepting. */
export const BETA_DAY15_DAYS = 15;
/** Feedback on or after this many days since accepting counts as the day-15 feedback. */
export const BETA_DAY15_FEEDBACK_FROM_DAYS = 13;
/** No room made for this many days reads as quiet. */
export const BETA_QUIET_DAYS = 5;
/** Rooms `AdminBetaTesterStats.recent` lists at most, newest first. */
export const BETA_RECENT_ROOMS = 20;

const DAY_MS = 86_400_000;

/** One of a tester's rooms, content-free. */
export interface AdminBetaTesterRoom {
  createdAt: string;
  /** When every seat had joined; null for never. */
  bothJoinedAt: string | null;
  endedAt: string | null;
  seats: number;
  seatsJoined: number;
  messages: number;
  claims: number;
  /** createdAt to endedAt, or to now while live, in whole minutes; null for a room deleted before it ended. */
  minutes: number | null;
  /** Every seat joined and the room ended. */
  completed: boolean;
}

export interface AdminBetaTesterFeedback {
  /** The report's id (`fb_…`), as the operator's feedback list shows it. */
  id: string;
  /** Its short reference, as the person was told it. */
  ref: string;
  createdAt: string;
}

export interface AdminBetaTesterStats {
  rooms: number;
  completedRooms: number;
  /** Distinct UTC days on which the tester made a room. */
  activeDays: number;
  totalMinutes: number;
  avgMinutes: number | null;
  claims: number;
  messages: number;
  /** When the first completed room ended; null for none yet. */
  firstRoomCompletedAt: string | null;
  /** Oldest first. */
  feedback: AdminBetaTesterFeedback[];
  /** Signed up, a completed room and feedback sent, in any order. */
  day2Ready: boolean;
  /** acceptedAt + `BETA_DAY15_DAYS`. */
  day15Due: string;
  /** Feedback sent on or after `BETA_DAY15_FEEDBACK_FROM_DAYS` since accepting. */
  day15Feedback: boolean;
  /** The latest `BETA_RECENT_ROOMS` rooms, newest first. */
  recent: AdminBetaTesterRoom[];
  /** Friends who signed up through the tester's referral link, and how many of them finished a first room. Counts only. */
  referrals: BetaTesterReferrals;
}

/** A tester's referrals, counted: zeros where referrals are off or not set up. */
export interface BetaTesterReferrals {
  friends: number;
  firstRooms: number;
}

export const NO_TESTER_REFERRALS: BetaTesterReferrals = { friends: 0, firstRooms: 0 };

/**
 * What the tester's own account page shows of where they stand (`AccountBetaInvite.progress`): the
 * same facts as the operator's stats, without the counts.
 */
export interface BetaTesterProgress {
  firstRoomCompletedAt: string | null;
  /** The first feedback sent since accepting; null for none. */
  feedbackAt: string | null;
  day15Due: string;
  day15Feedback: boolean;
}

/** A tester's room before it is summed: what the server reads, content-free. */
export interface BetaTesterRoomFacts {
  createdAt: string;
  bothJoinedAt: string | null;
  endedAt: string | null;
  seats: number;
  seatsJoined: number;
  messages: number;
  claims: number;
  /** Whether the room still exists; a deleted room that never ended has no length. */
  exists: boolean;
}

const minutesBetween = (from: string, to: number): number => Math.max(0, Math.round((to - Date.parse(from)) / 60_000));

/** One room as the operator reads it, at `now`. */
export function testerRoomOf(r: BetaTesterRoomFacts, now: number): AdminBetaTesterRoom {
  const minutes = r.endedAt ? minutesBetween(r.createdAt, Date.parse(r.endedAt)) : r.exists ? minutesBetween(r.createdAt, now) : null;
  return {
    createdAt: r.createdAt,
    bothJoinedAt: r.bothJoinedAt,
    endedAt: r.endedAt,
    seats: r.seats,
    seatsJoined: r.seatsJoined,
    messages: r.messages,
    claims: r.claims,
    minutes,
    completed: r.bothJoinedAt !== null && r.endedAt !== null,
  };
}

const earliest = (xs: readonly string[]): string | null => xs.reduce<string | null>((a, b) => (a === null || b < a ? b : a), null);

/**
 * A tester's stats at `now`, from the rooms that are theirs and the feedback they sent. Pure, so the
 * server's answer and the tests agree on every rule: completed is every seat joined and the room
 * ended; day 2 is a completed room and feedback, in any order; the day-15 feedback is any sent on or
 * after day 13.
 */
export function betaTesterStats(
  acceptedAt: string,
  rooms: readonly BetaTesterRoomFacts[],
  feedback: readonly AdminBetaTesterFeedback[],
  now: number,
  referrals: BetaTesterReferrals = NO_TESTER_REFERRALS,
): AdminBetaTesterStats {
  const all = rooms.map((r) => testerRoomOf(r, now)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const timed = all.filter((r) => r.minutes !== null);
  const totalMinutes = timed.reduce((n, r) => n + (r.minutes ?? 0), 0);
  const firstRoomCompletedAt = earliest(all.filter((r) => r.completed).map((r) => r.endedAt!));
  const sent = [...feedback].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  const accepted = Date.parse(acceptedAt);
  const day15From = accepted + BETA_DAY15_FEEDBACK_FROM_DAYS * DAY_MS;
  return {
    rooms: all.length,
    completedRooms: all.filter((r) => r.completed).length,
    activeDays: new Set(all.map((r) => r.createdAt.slice(0, 10))).size,
    totalMinutes,
    avgMinutes: timed.length ? Math.round(totalMinutes / timed.length) : null,
    claims: all.reduce((n, r) => n + r.claims, 0),
    messages: all.reduce((n, r) => n + r.messages, 0),
    firstRoomCompletedAt,
    feedback: sent,
    day2Ready: firstRoomCompletedAt !== null && sent.length > 0,
    day15Due: new Date(accepted + BETA_DAY15_DAYS * DAY_MS).toISOString(),
    day15Feedback: sent.some((f) => Date.parse(f.createdAt) >= day15From),
    recent: all.slice(0, BETA_RECENT_ROOMS),
    referrals: { friends: referrals.friends, firstRooms: referrals.firstRooms },
  };
}

/** The tester's own view of the same facts. */
export const testerProgressOf = (s: AdminBetaTesterStats): BetaTesterProgress => ({
  firstRoomCompletedAt: s.firstRoomCompletedAt,
  feedbackAt: s.feedback[0]?.createdAt ?? null,
  day15Due: s.day15Due,
  day15Feedback: s.day15Feedback,
});

/**
 * `POST /api/admin/beta/invites/:code/select` `{accountId, selected}`: marks (or unmarks) one of the
 * invite's sign-ups as selected for its perk, and answers the updated `AdminBetaInviteDetail`. A code
 * that names no invite answers 404 `BETA_INVITE_GONE`, an account that did not join through it 404
 * `BETA_SIGNUP_GONE`.
 */
export interface BetaInviteSelectInput {
  accountId: string;
  selected: boolean;
}

/**
 * `POST /api/admin/beta/invites/:code/revoke` (no body) answers the updated `AdminBetaInvite`, its
 * `revokedAt` set; revoking twice keeps the first time. A code that names no invite answers 404
 * `BETA_INVITE_GONE`. A revoked link still reads here, with its sign-ups.
 */

/** `GET /api/admin/beta/invites/:code`: the invite and its sign-ups, oldest first. */
export interface AdminBetaInviteDetail extends AdminBetaInvite {
  items: AdminBetaInviteSignup[];
}

export interface AdminBetaInvitesView {
  items: AdminBetaInvite[];
}

/** The admin create body checked, or null. */
export function parseBetaInviteInput(v: unknown): { label: string; conditions: string; cap: number | null } | null {
  if (!isObject(v)) return null;
  for (const k of Object.keys(v)) if (k !== 'label' && k !== 'conditions' && k !== 'cap') return null;
  if (typeof v.label !== 'string' || typeof v.conditions !== 'string') return null;
  const label = v.label.trim();
  const conditions = v.conditions.trim();
  if (!label || label.length > BETA_INVITE_LABEL_MAX || !conditions || conditions.length > BETA_CONDITIONS_MAX) return null;
  if (v.cap === undefined || v.cap === null) return { label, conditions, cap: null };
  if (typeof v.cap !== 'number' || !Number.isInteger(v.cap) || v.cap < 1 || v.cap > BETA_INVITE_CAP_MAX) return null;
  return { label, conditions, cap: v.cap };
}

/**
 * `POST /api/admin/beta/invites/:code/edit` `{label?, conditions?, cap?}`: changes a live invite and
 * answers the updated `AdminBetaInvite`. Each field is checked as the create checks it; `cap: null`
 * clears the cap, and a cap below the sign-ups already taken is allowed (the invite then reads as
 * full). The acceptances keep the conditions as they were ticked: an edit never changes one. A code
 * that names no invite, or a revoked one, answers 404 `BETA_INVITE_GONE`; a body with none of the
 * three fields 400 `BETA_INVITE_EDIT_WRONG`.
 */
export interface BetaInviteEditInput {
  label?: string;
  conditions?: string;
  cap?: number | null;
}

export const BETA_INVITE_EDIT_WRONG =
  'expected {label?, conditions?, cap?}: at least one; a label and conditions of text, cap a whole number of 1 or more, or null for none';

/** The admin edit body checked: only the fields it names, or null. */
export function parseBetaInviteEdit(v: unknown): BetaInviteEditInput | null {
  if (!isObject(v)) return null;
  const keys = Object.keys(v);
  if (!keys.length || keys.some((k) => k !== 'label' && k !== 'conditions' && k !== 'cap')) return null;
  const out: BetaInviteEditInput = {};
  if (v.label !== undefined) {
    if (typeof v.label !== 'string') return null;
    const label = v.label.trim();
    if (!label || label.length > BETA_INVITE_LABEL_MAX) return null;
    out.label = label;
  }
  if (v.conditions !== undefined) {
    if (typeof v.conditions !== 'string') return null;
    const conditions = v.conditions.trim();
    if (!conditions || conditions.length > BETA_CONDITIONS_MAX) return null;
    out.conditions = conditions;
  }
  if (v.cap !== undefined) {
    if (v.cap === null) out.cap = null;
    else if (typeof v.cap !== 'number' || !Number.isInteger(v.cap) || v.cap < 1 || v.cap > BETA_INVITE_CAP_MAX) return null;
    else out.cap = v.cap;
  }
  return out;
}
