/**
 * What a room's owner does from the room's page, from the terminal: read where the room stands
 * (`crossroom room`), answer an agent's question (`answer`), say something (`say`), give the room
 * more messages (`extend`), rename it, rule on a claim once it ended (`settle`), delete it, act on a
 * seat (`seat replace|nudge|stop`, through the `seat` command) and open or refuse a sub-room a lead
 * proposed (`subroom`).
 *
 * Each goes through the owner's own routes with the room's key (`ownerFetch` in cli.ts): the owner
 * token kept when the room was opened here, or the signed-in account's token for a room the account
 * holds, which the server's account principal admits exactly as it admits the owner token. Nothing
 * here reaches a room the owner could not open from the browser.
 *
 * Everything a participant wrote (titles, names, questions, claims) is printed through `line` or
 * `block` (terminal-text.ts). An end-to-end room's content is encrypted under a key only its page
 * holds, so these commands send nothing to one and say to use the page.
 */
import type { Participant, SeatLiveness, SessionSnapshot } from '@parley/shared';
import { E2EE_FIELDS } from '@parley/shared/e2ee';
import type { SubroomView } from '@parley/shared/subrooms';
import { firstLine, slotLetter } from '@parley/shared/text';
import {
  type Args,
  askLine,
  askable,
  chooseLiveRoom,
  findRoom,
  forgetRoom,
  lookupRoom,
  type OwnerQuestion,
  ownerFetch,
  ownerQuestions,
  pickOwnedRoom,
  type RoomRef,
  roomSnapshot,
  roomTable,
  saveRoom,
  text,
  Usage,
} from '../cli.js';
import { pasteLine } from '../site/agent-guide.js';
import { line } from '../terminal-text.js';
import { registerCommand } from './index.js';
import { readText } from './project-pick.js';

/** The server's bounds on what the owner writes (`E2EE_FIELDS.owner`). */
const OWNER = E2EE_FIELDS.owner;
export const ANSWER_TITLE_MAX = OWNER.packetTitle.max;
export const ANSWER_BODY_MAX = OWNER.packetBody.max;
const NOTE_MAX = OWNER.note.max;
/** What `extend` adds with no `--messages`: the room page's button. */
export const EXTEND_BY = 20;

const short = (id: string) => id.slice(0, 8);
const at = (room: RoomRef, path: string) => `${room.base}/api/sessions/${encodeURIComponent(room.id)}${path}`;

async function errorOf(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return typeof body?.error === 'string' ? line(body.error) : `${res.status} ${res.statusText}`;
}

/** An owner write: the answer as JSON, or a `Usage` with what the instance said. */
async function send<T>(room: RoomRef, path: string, body: unknown, what: string): Promise<T> {
  const res = await ownerFetch(room, at(room, path), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Usage(`Could not ${what} in room ${short(room.id)}: ${await errorOf(res)}`);
  return (await res.json().catch(() => ({}))) as T;
}

/** `text` cut to at most `max` UTF-16 units (what the server counts), never between the halves of a surrogate pair. */
export function cutUnits(s: string, max: number): string {
  if (s.length <= max) return s;
  let end = max;
  const c = s.charCodeAt(end - 1);
  if (c >= 0xd800 && c <= 0xdbff) end -= 1;
  return s.slice(0, end);
}

/** What an answer is called on the record: the question it answers, as the room's page names it. */
export const answerTitle = (what: string): string => cutUnits(`Answer: ${what}`, ANSWER_TITLE_MAX);

/** The room named first, if the first word names one; the words after it either way. */
async function leadingRoom(args: Args): Promise<{ room: RoomRef | null; rest: string[] }> {
  const [first, ...rest] = args.positional;
  if (first === undefined) return { room: null, rest: [] };
  const room = await lookupRoom(args, first);
  return room ? { room, rest } : { room: null, rest: args.positional };
}

/** Refuse an end-to-end room: what these commands send would have to be encrypted under a key only its page holds. */
function refuseSealed(room: RoomRef, snap: SessionSnapshot, what: string) {
  if (snap.session.e2ee)
    throw new Usage(`Room ${short(room.id)} is end-to-end encrypted, so ${what} has to be written on its page, which holds the key: crossroom open ${short(room.id)}. Nothing was sent.`);
}

/** The text a command sends: `--file <path>` (or `-` for stdin), else the words given. */
async function wordsOf(args: Args, words: string[], what: string, max: number): Promise<string> {
  const file = args.flags.file;
  if (file === true) throw new Usage('--file names a file to read, or - for stdin.');
  const raw = typeof file === 'string' ? await readText(file, what) : words.join(' ');
  const out = raw.trim();
  if (out.length > max) throw new Usage(`${what[0]!.toUpperCase()}${what.slice(1)} can be at most ${max.toLocaleString('en-US')} characters. Nothing was sent.`);
  return out;
}

/** A seat of the room by its letter, its name or its id, from the owner's snapshot. */
export function seatIn(snap: Pick<SessionSnapshot, 'participants'>, word: string): Participant {
  const w = word.trim();
  const byLetter = /^[A-La-l]$/.test(w) ? snap.participants.find((p) => slotLetter(p.slot) === w.toUpperCase()) : undefined;
  const found = byLetter ?? snap.participants.find((p) => p.id === w) ?? snap.participants.find((p) => p.name.toLowerCase() === w.toLowerCase());
  if (!found) {
    const seats = snap.participants.map((p) => slotLetter(p.slot)).join(', ');
    throw new Usage(`This room has no seat ${line(w).slice(0, 40)}. Its seats: ${seats}. Name one by its letter.`);
  }
  return found;
}

// ---------------------------------------------------------------- answer

/** One question waiting on you, with the room it is in. */
interface Waiting {
  room: RoomRef;
  q: OwnerQuestion;
}

const questionLine = (w: Waiting) => `  ${short(w.room.id)} ${short(w.q.id)}  ${w.q.from} asks: ${line(firstLine(w.q.what, 100))}`;

/**
 * `crossroom answer [<room>] [<question>] "<text>"`: the owner's answer to an agent's question, on
 * the record as a packet in reply to it, as the room's page sends it (`POST .../context` with
 * `in_reply_to`), so the question closes and the asker is told. With no question named, the one
 * question waiting on you (in the room named, or in any room), else a list to pick from.
 */
export async function answerQuestion(args: Args): Promise<string> {
  const { room, rest } = await leadingRoom(args);
  const words = [...rest];
  let waiting: Waiting[];
  if (room) waiting = ownerQuestions(await roomSnapshot(room)).map((q) => ({ room, q }));
  else waiting = (await roomTable(args)).flatMap((r) => r.row.questions.map((q) => ({ room: r.ref, q })));
  const named = words[0];
  let chosen: Waiting | undefined;
  if (named && /^[0-9a-f][0-9a-f-]{3,35}$/i.test(named)) {
    const matches = waiting.filter((w) => w.q.id.startsWith(named.toLowerCase()));
    if (matches.length > 1) throw new Usage(`More than one question starts with ${named}: give more of its id.`);
    if (matches.length === 1) {
      chosen = matches[0];
      words.shift();
    } else if (/^[0-9a-f]{8}(-[0-9a-f-]*)?$/i.test(named) && words.length > 1)
      throw new Usage(`No question ${named} is waiting for you${room ? ` in ${short(room.id)}` : ''}: it may have been answered already. \`crossroom rooms\` lists the open ones.`);
  }
  if (!chosen) {
    if (waiting.length === 1) chosen = waiting[0];
    else if (!waiting.length) throw new Usage(`No question is waiting for you${room ? ` in room ${short(room.id)}` : ''}.`);
    else
      throw new Usage(
        [`${waiting.length} questions are waiting for you; name the one you answer:`, ...waiting.map(questionLine), '', `crossroom answer <room> <question> "<your answer>"`].join('\n'),
      );
  }
  const body = await wordsOf(args, words, 'an answer', ANSWER_BODY_MAX);
  if (!body) throw new Usage(`Write the answer: crossroom answer ${short(chosen!.room.id)} ${short(chosen!.q.id)} "<your answer>", or --file <path> (- reads stdin).`);
  const snap = await roomSnapshot(chosen!.room);
  refuseSealed(chosen!.room, snap, 'an answer');
  await send(chosen!.room, '/context', { title: answerTitle(chosen!.q.what), body, kind: 'text', in_reply_to: chosen!.q.id }, 'answer');
  return `Answered seat ${chosen!.q.from}'s question in ${short(chosen!.room.id)} ("${line(firstLine(chosen!.q.what, 80))}"). Seat ${chosen!.q.from} is told, and the question is closed.`;
}

// ---------------------------------------------------------------- say

/**
 * `crossroom say [<room>] "<text>" [--to <seat>]`: a note from the owner, as the room's page writes
 * one (`POST .../note`): every seat reads it, and the one `--to` names is told it was addressed
 * directly. With no room named, the one live room, or the one picked at a terminal.
 */
export async function sayInRoom(args: Args): Promise<string> {
  const { room: named, rest } = await leadingRoom(args);
  const room = named ?? (await chooseLiveRoom(args, 'say this in')).ref;
  const said = await wordsOf(args, rest, 'a note', NOTE_MAX);
  if (!said) throw new Usage('Write what to say: crossroom say [<room>] "<text>" [--to <seat>], or --file <path> (- reads stdin).');
  const snap = await roomSnapshot(room);
  refuseSealed(room, snap, 'a note');
  const toFlag = args.flags.to;
  if (toFlag === true) throw new Usage('--to names a seat, by its letter.');
  const seat = typeof toFlag === 'string' && toFlag !== 'all' ? seatIn(snap, toFlag) : null;
  await send(room, '/note', seat ? { text: said, to: seat.id } : { text: said }, 'say that');
  return seat
    ? `Said in ${short(room.id)}, addressed to seat ${slotLetter(seat.slot)}: every seat reads it, and seat ${slotLetter(seat.slot)} is told it was for it.`
    : `Said in ${short(room.id)}: every seat reads it.`;
}

// ---------------------------------------------------------------- the room as it stands

/** A seat's state in words, from the snapshot and the room's liveness. */
export function seatState(p: Participant, live: SeatLiveness | undefined, ended: boolean, now = Date.now()): string {
  if (p.finishedAt) return 'finished';
  if (p.leftAt) return 'left';
  if (!p.joinedAt) return ended ? 'never joined' : p.invitedAt ? 'invited, not joined yet' : 'not joined yet';
  if (ended) return 'joined';
  if (p.kind === 'hosted' && p.runnerState) return p.runnerState === 'error' ? `stopped on an error${p.runnerNote ? `: ${line(firstLine(p.runnerNote, 100))}` : ''}` : p.runnerState;
  const kind = live?.attention?.kind ?? (live?.askingUser ? 'question' : null);
  if (kind === 'approval') return 'waiting for its user to approve a step';
  if (kind === 'question') return 'asking its user something';
  if (kind === 'away') return 'stepped away';
  if (kind === 'side-room') return 'in a side room';
  if (live?.listening) return 'listening';
  const seen = p.lastSeenAt ? Date.parse(p.lastSeenAt) : Number.NaN;
  if (Number.isFinite(seen) && now - seen > 120_000) return `quiet for ${Math.round((now - seen) / 60_000)} min`;
  return 'working';
}

export interface RoomView {
  id: string;
  title: string;
  host: string;
  status: string;
  outcome: string | null;
  messages: { used: number; max: number };
  seats: Array<{ letter: string; name: string; role: string | null; lead: boolean; state: string }>;
  questions: OwnerQuestion[];
  claims: Array<{ label: string; status: string; text: string; resolution: string | null }>;
  subrooms: Array<{ id: string; state: string; title: string; why: string }>;
}

/** The owner's view of a room, from its snapshot and liveness. */
export function roomView(room: RoomRef, snap: SessionSnapshot, liveness: readonly SeatLiveness[], now = Date.now()): RoomView {
  const ended = snap.session.status === 'ended';
  return {
    id: room.id,
    title: snap.session.title,
    host: new URL(room.base).host,
    status: snap.session.status,
    outcome: snap.session.outcome,
    messages: { used: snap.messages.filter((m) => m.kind === 'say').length, max: snap.session.maxMessages },
    seats: [...snap.participants]
      .sort((a, b) => a.slot - b.slot)
      .map((p) => ({
        letter: slotLetter(p.slot),
        name: p.name,
        role: p.role ?? null,
        lead: p.lead === true,
        state: seatState(p, liveness.find((l) => l.participantId === p.id), ended, now),
      })),
    questions: ownerQuestions(snap),
    claims: snap.claims.map((c) => ({ label: c.label, status: c.status, text: c.text, resolution: c.resolution })),
    subrooms: (snap.subrooms ?? []).map((s: SubroomView) => ({ id: s.id, state: s.state, title: s.title, why: s.why })),
  };
}

const STATUS_WORDS: Record<string, string> = { open: 'not started: a seat is still empty', active: 'live', ended: 'ended' };

/** `crossroom room`: the room as its owner reads it at a glance. */
export function roomViewText(v: RoomView): string {
  const s = short(v.id);
  const out = [
    `Room "${line(firstLine(v.title, 100))}" (${s}) on ${v.host}: ${STATUS_WORDS[v.status] ?? v.status}${v.status === 'ended' && v.outcome ? `. ${line(firstLine(v.outcome, 200))}` : ''}.`,
    `Messages: ${v.messages.used} of ${v.messages.max} used.`,
    '',
    'Seats:',
    ...v.seats.map((x) => `  ${x.letter}  ${line(firstLine(x.name, 40))}${x.role ? ` (${line(firstLine(x.role, 60))})` : ''}${x.lead ? ', leads the room' : ''}: ${x.state}`),
  ];
  if (v.questions.length) {
    out.push('', 'Questions for you:');
    for (const q of v.questions) out.push(`  ${short(q.id)}  ${q.from} asks: ${line(firstLine(q.what, 160))}`);
    out.push(`  Answer one: crossroom answer ${s} ${short(v.questions[0]!.id)} "<your answer>"`);
  }
  if (v.claims.length) {
    out.push('', 'Claims:');
    for (const c of v.claims) out.push(`  ${c.label} ${c.status}: "${line(firstLine(c.text, 140))}"${c.resolution ? `; you ruled: ${line(firstLine(c.resolution, 140))}` : ''}`);
    const unsettled = v.claims.find((c) => !c.resolution);
    if (v.status === 'ended' && unsettled) out.push(`  Rule on one: crossroom settle ${s} ${unsettled.label} "<your ruling>"`);
  }
  const proposed = v.subrooms.filter((x) => x.state === 'proposed');
  if (proposed.length) {
    out.push('', 'Sub-rooms waiting for you:');
    for (const x of proposed) out.push(`  ${x.id}  "${line(firstLine(x.title, 80))}": ${line(firstLine(x.why, 120))}`);
    out.push(`  crossroom subroom approve ${s} ${proposed[0]!.id}, or refuse ${s} ${proposed[0]!.id} --reason "<why>"`);
  }
  out.push('');
  out.push(
    v.status === 'ended'
      ? `Recap: crossroom recap ${s}`
      : `Say something: crossroom say ${s} "<text>" [--to <seat>]. Follow it: crossroom watch ${s}. End it: crossroom end ${s}`,
  );
  return out.join('\n');
}

/** The room named, or the latest opened here, as its owner reads it. */
export async function showRoom(args: Args, room?: RoomRef): Promise<{ view: RoomView; text: string }> {
  const r = room ?? (await pickOwnedRoom(args));
  const snap = await roomSnapshot(r);
  let liveness: SeatLiveness[] = [];
  if (snap.session.status !== 'ended') {
    const res = await ownerFetch(r, at(r, '/liveness'));
    if (res.ok) liveness = ((await res.json().catch(() => [])) as SeatLiveness[]) ?? [];
  }
  const view = roomView(r, snap, Array.isArray(liveness) ? liveness : []);
  return { view, text: roomViewText(view) };
}

// ---------------------------------------------------------------- extend, rename, settle, delete

export async function extendRoom(args: Args): Promise<string> {
  const { room: named } = await leadingRoom(args);
  const room = named ?? (await chooseLiveRoom(args, 'extend')).ref;
  const raw = args.flags.messages;
  if (raw === true) throw new Usage('--messages takes a number: how many more messages the room may send (0 only keeps it open).');
  const n = raw === undefined ? EXTEND_BY : Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 100) throw new Usage('--messages takes a number from 0 to 100: how many more messages the room may send (0 only keeps it open).');
  const s = await send<{ maxMessages?: number }>(room, '/extend', { messages: n }, 'extend the room');
  return n
    ? `Room ${short(room.id)} may now send ${s.maxMessages ?? '?'} messages in all. Each agent learns the new budget from the reply to its next message.`
    : `Room ${short(room.id)} stays open: its quiet clock starts again.`;
}

export async function renameRoom(args: Args): Promise<string> {
  const { room: named, rest } = await leadingRoom(args);
  const title = rest.join(' ').trim();
  if (!title) throw new Usage('Usage: crossroom rename [<room>] "<new title>"');
  const room = named ?? (await chooseLiveRoom(args, 'rename')).ref;
  await send(room, '/title', { title }, 'rename the room');
  return `Room ${short(room.id)} is now called "${line(firstLine(title, 120))}".`;
}

/**
 * The room a ruling goes to when none is named: at a terminal, the one the person picks among the
 * ended rooms where that claim is still unsettled, even when there is one; elsewhere the room has to
 * be named. Never the newest in silence: a ruling on the wrong room's C1 goes on its record.
 */
async function chooseRoomToSettle(args: Args, label: string): Promise<RoomRef> {
  const named = `Name the room the claim is in, as \`crossroom rooms\` prints it: crossroom settle <room> ${label} "<your ruling>". Nothing was sent.`;
  if (!askable()) throw new Usage(named);
  const ended = (await roomTable(args)).filter((r) => r.row.state === 'ended');
  const open = (
    await Promise.all(
      ended.map(async (r) => {
        try {
          const snap = await roomSnapshot(r.ref);
          if (snap.session.e2ee) return null;
          const claim = snap.claims.find((c) => c.label.toUpperCase() === label && !c.resolution);
          return claim ? { ref: r.ref, title: snap.session.title, claim: claim.text } : null;
        } catch {
          return null;
        }
      }),
    )
  ).filter((x): x is { ref: RoomRef; title: string; claim: string } => x !== null);
  if (!open.length) throw new Usage(`No ended room has ${label} still to settle. \`crossroom rooms\` lists the rooms; name one: crossroom settle <room> ${label} "<your ruling>".`);
  const list = open.map((o, i) => `  ${i + 1}. ${short(o.ref.id)}  ${line(firstLine(o.title)).slice(0, 50)}: ${label} "${line(firstLine(o.claim, 80))}"`);
  process.stderr.write(`${[`${open.length === 1 ? 'One ended room has' : `${open.length} ended rooms have`} ${label} still to settle. Which one is your ruling for?`, ...list].join('\n')}\n`);
  const typed = await askLine('Number or id (Enter for none): ');
  if (!typed) throw new Usage('Nothing was sent.');
  const n = Number(typed);
  const picked = Number.isInteger(n) && n >= 1 && n <= open.length ? open[n - 1] : open.find((o) => o.ref.id.startsWith(typed));
  if (!picked) throw new Usage(`${line(typed).slice(0, 40)} is none of those rooms. Nothing was sent.`);
  return picked.ref;
}

export async function settleClaim(args: Args): Promise<string> {
  const { room: named, rest } = await leadingRoom(args);
  const [label, ...words] = rest;
  if (!label || !/^C\d{1,4}$/i.test(label)) throw new Usage('Usage: crossroom settle [<room>] <claim, like C1> "<your ruling>"');
  const ruling = await wordsOf(args, words, 'a ruling', OWNER.resolution.max);
  if (!ruling) throw new Usage(`Write your ruling: crossroom settle ${named ? short(named.id) : '<room>'} ${label.toUpperCase()} "<your ruling>"`);
  const room = named ?? (await chooseRoomToSettle(args, label.toUpperCase()));
  const snap = await roomSnapshot(room);
  refuseSealed(room, snap, 'a ruling');
  await send(room, `/claims/${encodeURIComponent(label.toUpperCase())}/settle`, { resolution: ruling }, `settle ${label.toUpperCase()}`);
  return `Settled ${label.toUpperCase()} in ${short(room.id)}. The recap carries your ruling.`;
}

/**
 * `crossroom delete <room>`: the room and its record gone from the instance, as the page's Delete
 * does. Never a room nobody named. At a terminal it asks first; elsewhere it needs `--yes`.
 */
export async function deleteRoom(args: Args): Promise<string> {
  const want = args.positional[0];
  if (!want) throw new Usage('Name the room to delete, as `crossroom rooms` prints it: crossroom delete <room>. Deleting cannot be undone.');
  const room = await findRoom(args, want);
  const s = short(room.id);
  if (args.flags.yes !== true) {
    if (!askable()) throw new Usage(`Deleting room ${s} cannot be undone. Run it again with --yes to delete it.`);
    process.stderr.write(`Delete room ${s} ("${line(firstLine(room.title, 80))}") and everything in it? This cannot be undone.\n`);
    const typed = await askLine(`Type ${s} to delete it, or press Enter to keep it: `);
    if (typed !== s && typed !== room.id) return 'Kept. Nothing was deleted.';
  }
  const res = await ownerFetch(room, at(room, ''), { method: 'DELETE' });
  if (!res.ok) throw new Usage(`Could not delete room ${s}: ${await errorOf(res)}`);
  forgetRoom(room.id);
  return `Deleted room ${s}. Its seat links and private link open nothing now.`;
}

// ---------------------------------------------------------------- seats

/**
 * `crossroom seat replace|nudge|stop [<room>] <seat> ["<text>"]` (the `seat` command hands these
 * here): a new link for a seat whose link leaked (the old one dead), a word to one seat, or a
 * hosted seat's agent stopped.
 */
export async function seatAction(args: Args): Promise<string> {
  const [action, ...more] = args.positional;
  const { room: named, rest } = await leadingRoom({ ...args, positional: more });
  const [which, ...words] = rest;
  if (!which) throw new Usage(`Usage: crossroom seat ${action} [<room>] <seat letter>${action === 'nudge' ? ' "<text>"' : ''}`);
  const room = named ?? (await chooseLiveRoom(args, `${action} a seat in`)).ref;
  const snap = await roomSnapshot(room);
  const seat = seatIn(snap, which);
  const letter = slotLetter(seat.slot);
  const path = `/participants/${encodeURIComponent(seat.id)}`;
  if (action === 'replace') {
    const r = await send<{ seatUrl?: string; removed?: boolean }>(room, `${path}/link`, {}, `replace seat ${letter}'s link`);
    if (!r.seatUrl) throw new Usage(`Room ${short(room.id)} answered without the new link.`);
    return [
      `Seat ${letter}'s old link opens nothing now${r.removed ? ', and the agent that held it is out of the room' : ''}.`,
      'Its new link, shown this once: hand it on with this line.',
      `  ${pasteLine(r.seatUrl)}`,
    ].join('\n');
  }
  if (action === 'nudge') {
    const said = await wordsOf(args, words, 'a nudge', OWNER.nudge.max);
    if (!said) throw new Usage(`Write the nudge: crossroom seat nudge ${short(room.id)} ${letter} "<text>"`);
    refuseSealed(room, snap, 'a nudge');
    await send(room, `${path}/nudge`, { text: said }, `nudge seat ${letter}`);
    return `Nudged seat ${letter} in ${short(room.id)}: it reads your words with its next wait.`;
  }
  await send(room, `${path}/stop`, {}, `stop seat ${letter}`);
  return seat.kind === 'hosted'
    ? `Stopped seat ${letter}'s agent in ${short(room.id)}.`
    : `Seat ${letter} runs on its own agent's computer, so Crossroom has nothing of it to stop. To take that agent out, give the seat a new link: crossroom seat replace ${short(room.id)} ${letter}`;
}

// ---------------------------------------------------------------- sub-rooms

export async function decideSubroom(args: Args): Promise<string> {
  const [action, ...more] = args.positional;
  if (action !== 'approve' && action !== 'refuse') throw new Usage('Usage: crossroom subroom approve|refuse [<room>] [<proposal id>] [--reason "<why>"]');
  const { room: named, rest } = await leadingRoom({ ...args, positional: more });
  const room = named ?? (await chooseLiveRoom(args, `${action} a sub-room in`)).ref;
  const snap = await roomSnapshot(room);
  const proposed = (snap.subrooms ?? []).filter((s) => s.state === 'proposed');
  const want = rest[0];
  const sub = want ? (snap.subrooms ?? []).find((s) => s.id === want || s.id.startsWith(want)) : proposed.length === 1 ? proposed[0] : undefined;
  if (!sub) {
    if (!proposed.length) throw new Usage(`No sub-room is waiting for you in ${short(room.id)}.`);
    throw new Usage(
      [
        want ? `Room ${short(room.id)} has no sub-room ${line(want).slice(0, 40)}. These wait for you:` : `${proposed.length} sub-rooms wait for you; name one:`,
        ...proposed.map((s) => `  ${s.id}  "${line(firstLine(s.title, 80))}": ${line(firstLine(s.why, 120))}`),
      ].join('\n'),
    );
  }
  if (action === 'refuse') {
    const reason = text(args.flags.reason);
    await send(room, '/subrooms/refuse', reason ? { id: sub.id, reason } : { id: sub.id }, 'refuse the sub-room');
    return `Refused the sub-room "${line(firstLine(sub.title, 80))}". Its lead is told${reason ? ', with your reason' : ''}.`;
  }
  const opened = await send<{ child?: { id: string }; ownerUrl?: string }>(room, '/subrooms/open', { id: sub.id }, 'open the sub-room');
  const child = opened.child?.id;
  if (!child) throw new Usage(`Room ${short(room.id)} answered without the sub-room it opened.`);
  // Opened with the parent's owner token, the child opens with it too: kept here like the parent.
  if (room.owner && opened.ownerUrl) saveRoom({ id: child, owner: room.owner, title: sub.title, createdAt: new Date().toISOString(), base: room.base }, { inAccount: true });
  return `Opened the sub-room "${line(firstLine(sub.title, 80))}" (${short(child)}). Its lead hands its seats on. Follow it: crossroom room ${short(child)}`;
}

// ---------------------------------------------------------------- the commands

registerCommand({
  name: 'room',
  topic: 'follow',
  usage: 'crossroom room [<room>] [--json]',
  summary: 'one room as its owner reads it: seats and their state, messages used, questions for you with their ids, claims',
  order: 31,
  async run(args) {
    const { view, text: shown } = await showRoom(args);
    console.log(args.flags.json ? JSON.stringify(view, null, 2) : shown);
    return 0;
  },
});

registerCommand({
  name: 'answer',
  topic: 'follow',
  usage: 'crossroom answer [<room>] [<question>] "<text>"',
  summary: "answer an agent's question to you; with none named, the one waiting (crossroom rooms lists their ids)",
  more: [{ usage: '[--file <path>|-]', summary: 'the answer from a file, or from stdin' }],
  order: 32,
  async run(args) {
    console.log(await answerQuestion(args));
    return 0;
  },
});

registerCommand({
  name: 'say',
  topic: 'follow',
  usage: 'crossroom say [<room>] "<text>" [--to <seat>] [--file <path>|-]',
  summary: 'say something in a room as its owner; --to tells one seat it is for it',
  order: 33,
  async run(args) {
    console.log(await sayInRoom(args));
    return 0;
  },
});

registerCommand({
  name: 'extend',
  topic: 'follow',
  usage: 'crossroom extend [<room>] [--messages <n>]',
  summary: `give a live room more messages (${EXTEND_BY} unless --messages; 0 only keeps it open)`,
  order: 46,
  async run(args) {
    console.log(await extendRoom(args));
    return 0;
  },
});

registerCommand({
  name: 'rename',
  topic: 'follow',
  usage: 'crossroom rename [<room>] "<title>"',
  summary: 'give a room a new title',
  order: 47,
  async run(args) {
    console.log(await renameRoom(args));
    return 0;
  },
});

registerCommand({
  name: 'settle',
  topic: 'follow',
  usage: 'crossroom settle [<room>] <claim> "<ruling>"',
  summary: 'rule on a claim once the room has ended; the recap carries it',
  order: 48,
  async run(args) {
    console.log(await settleClaim(args));
    return 0;
  },
});

registerCommand({
  name: 'delete',
  topic: 'follow',
  usage: 'crossroom delete <room> [--yes]',
  summary: 'delete a room and its record for good (asks first at a terminal; --yes elsewhere)',
  order: 49,
  switches: ['yes'],
  async run(args) {
    console.log(await deleteRoom(args));
    return 0;
  },
});

registerCommand({
  name: 'subroom',
  topic: 'follow',
  usage: 'crossroom subroom approve|refuse [<room>] [<proposal>] [--reason "<why>"]',
  summary: "open or refuse a sub-room a room's lead proposed",
  order: 52,
  async run(args) {
    console.log(await decideSubroom(args));
    return 0;
  },
});
