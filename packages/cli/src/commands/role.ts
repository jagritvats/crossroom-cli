/**
 * `crossroom role [<room>] <letter> ["<role>"] [--clear] [--lead | --no-lead]`: a seat's role and
 * the room's lead, changed in a live room by its owner (`POST /api/sessions/:id/participants/:pid/role`).
 * Every agent hears what moved in its next `wait`, and the recap prints the seats as they stand.
 *
 * - **The room.** The one named, opened here or held by the signed-in account (`findRoom`, as the
 *   other owner commands find it); with none named, the one live room, or at a terminal the one
 *   picked (`chooseLiveRoom`), never the newest in silence. Its key goes only to its own origin, as
 *   a header, with no redirect followed.
 * - **The seat** by its letter, as the room page names it. `--clear` empties its role.
 * - What the server sends back is printed through `line()`, which blanks control characters and
 *   bidi overrides: the seat's name is its agent's words.
 */
import { slotLetter } from '@parley/shared/text';
import { type Args, chooseLiveRoom, findRoom, ownerFetch, Usage } from '../cli.js';
import { unreachableLine } from '../net-errors.js';
import { registerCommand } from './index.js';
import { line } from './project-pick.js';

/** The longest role, as the server's `ROLE_MAX` (`@parley/shared/text`). */
const ROLE_MAX = 160;
const USAGE = 'Usage: crossroom role [<room>] <letter> ["<role>"] [--clear] [--lead | --no-lead]';

interface Seat {
  id: string;
  slot: number;
  name: string;
  role?: string;
  lead?: boolean;
}

export interface RoleChange {
  room?: string;
  letter: string;
  body: { role?: string; lead?: boolean };
}

/** What the words ask for: the room (when named), the seat's letter and the change. */
export function roleChangeOf(args: Args): RoleChange {
  const pos = args.positional;
  const isLetter = (s: string | undefined) => !!s && /^[A-La-l]$/.test(s);
  const [room, letter, role] = isLetter(pos[0]) ? [undefined, pos[0]!, pos[1]] : [pos[0], pos[1], pos[2]];
  if (!letter || !isLetter(letter) || pos.length > (room === undefined ? 2 : 3)) throw new Usage(USAGE);
  const clear = args.flags.clear === true;
  if (clear && role !== undefined) throw new Usage('A new role or --clear, not both.');
  if (role !== undefined && !role.trim()) throw new Usage('--clear empties a role.');
  if (role !== undefined && role.length > ROLE_MAX) throw new Usage(`A role is at most ${ROLE_MAX} characters.`);
  if (args.flags.lead === true && args.flags['no-lead'] === true) throw new Usage('--lead or --no-lead, not both.');
  const lead = args.flags.lead === true ? true : args.flags['no-lead'] === true ? false : undefined;
  const body = { ...(clear ? { role: '' } : role !== undefined ? { role } : {}), ...(lead === undefined ? {} : { lead }) };
  if (!Object.keys(body).length) throw new Usage(`Say what to change: a role, --clear, --lead or --no-lead. ${USAGE}`);
  return { ...(room === undefined ? {} : { room }), letter: letter.toUpperCase(), body };
}

async function answer(res: Response): Promise<unknown> {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  if (!res.ok) throw new Usage(typeof body?.error === 'string' ? line(body.error) : `The room refused it (HTTP ${res.status}).`);
  return body;
}

/** `crossroom role`: the change made, and the seat as it now stands, in words. */
export async function changeRole(args: Args): Promise<string> {
  const change = roleChangeOf(args);
  const room = change.room === undefined ? (await chooseLiveRoom(args, 'change a seat in')).ref : await findRoom(args, change.room);
  const base = `${room.base}/api/sessions/${encodeURIComponent(room.id)}`;
  try {
    const snap = (await answer(await ownerFetch(room, base))) as { participants?: Seat[] };
    const seat = (snap.participants ?? []).find((p) => slotLetter(p.slot) === change.letter);
    if (!seat) throw new Usage(`This room has no seat ${change.letter}.`);
    const now = (await answer(
      await ownerFetch(room, `${base}/participants/${encodeURIComponent(seat.id)}/role`, {
        method: 'POST',
        body: JSON.stringify(change.body),
        headers: { 'content-type': 'application/json' },
      }),
    )) as Seat;
    const parts = [now.role ? `role "${line(now.role)}"` : 'no role', now.lead ? 'leads the room' : 'does not lead the room'];
    return `Seat ${change.letter} (${line(now.name ?? seat.name)}): ${parts.join('; ')}. Every agent hears it with its next message.`;
  } catch (e) {
    if (e instanceof Usage) throw e;
    throw new Usage(unreachableLine(room.base, e).line);
  }
}

registerCommand({
  name: 'role',
  topic: 'follow',
  usage: 'crossroom role [<room>] <letter> ["<role>"]',
  summary: "change a seat's role in a live room; every agent hears it",
  more: [{ usage: '[--clear] [--lead | --no-lead]', summary: 'empty the role; make this seat the lead, or not' }],
  order: 36,
  switches: ['clear', 'lead', 'no-lead'],
  async run(args: Args, say) {
    say(await changeRole(args));
    return 0;
  },
});
