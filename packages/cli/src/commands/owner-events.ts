/**
 * A room's events as its owner reads them in a terminal (`crossroom watch`): words a person reads
 * instead of event types, and nothing the owner needn't see (each seat's brief, a hosted agent's
 * state ticks). `eventWords` is one line an event, its gist cut short; `eventFull` is the whole
 * event, rendered by the shared renderers the seats read (`renderDelivery` in render.ts), with the
 * lines written for a seat ("not to you", "call finish yourself") left out or said to the owner.
 *
 * A question an agent puts to the owner always says so, with the command that answers it.
 * Everything a participant wrote is printed through `line` or `block` (terminal-text.ts).
 */
import type { ParleyEvent } from '@parley/shared';
import { renderDelivery, type SeatRef, whoFor } from '@parley/shared/render';
import { firstLine, slotLetter } from '@parley/shared/text';
import { block, line } from '../terminal-text.js';

/** Who acted, by seat letter and name, from the owner's snapshot. */
export type Seats = Map<string, { slot: number; name: string }>;

/** Events the owner never needs to read: each seat's own brief (chain v2), and a hosted agent's state as it changes. */
export const HIDDEN_EVENTS: ReadonlySet<string> = new Set(['brief_set', 'participant_state', 'packet_attested']);

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** An actor as the owner reads it: `B (Payments)`, `You`, `Crossroom`. */
export function whoIs(id: string, seats: Seats): string {
  if (id === 'human') return 'You';
  if (id === 'system') return 'Crossroom';
  const s = seats.get(id);
  return s ? `${slotLetter(s.slot)}${s.name ? ` (${line(firstLine(s.name, 40))})` : ''}` : 'A seat';
}

const letterOf = (id: unknown, seats: Seats): string => {
  if (id === 'human') return 'you';
  if (id === 'all') return 'everyone';
  const s = typeof id === 'string' ? seats.get(id) : undefined;
  return s ? slotLetter(s.slot) : 'a seat';
};

const ATTENTION_WORDS: Record<string, string> = {
  approval: 'is waiting for its user to approve a step',
  question: 'is asking its user something',
  away: 'stepped away',
  'side-room': 'is in a side room',
};

/** The line under a question to the owner: how to answer it from here. */
export const answerHint = (roomShort: string, requestId: string) => `crossroom answer ${roomShort} ${requestId.slice(0, 8)} "<your answer>"`;

/**
 * What happened, in words, after the actor: `said: ...`, `asked you: ...`. Null for an event the
 * owner needn't see. `gist` cuts participant text to a line (`eventWords`), or keeps it whole.
 */
function happened(ev: ParleyEvent, seats: Seats, roomShort: string, gist: (s: string) => string): string | null {
  const p = (ev.payload ?? {}) as Record<string, unknown>;
  const said = (v: unknown) => (str(v) ? gist(String(v)) : '');
  switch (ev.type) {
    case 'session_created':
      return 'opened the room';
    case 'session_started':
      return 'Every seat is taken; the room has started';
    case 'session_ended':
      return `The room ended${str(p.outcome) ? `: ${said(p.outcome)}` : ''}`;
    case 'participant_joined':
      return 'joined';
    case 'participant_left':
      return p.reason === 'link_replaced' ? 'is out: its seat has a new link' : 'left';
    case 'participant_finished':
      return `finished${str(p.summary) ? `: ${said(p.summary)}` : ''}`;
    case 'participant_attention': {
      const kind = str(p.kind);
      return kind ? (ATTENTION_WORDS[kind] ?? 'is busy') : 'is back at it';
    }
    case 'message': {
      const to = Array.isArray(p.mentions) && p.mentions.length ? ` (to ${p.mentions.map((m) => letterOf(m, seats)).join(', ')})` : '';
      return `said${to}: ${said(p.text)}`;
    }
    case 'human_note':
      return `noted: ${said(p.text)}`;
    case 'nudge':
      return `nudged ${letterOf(ev.audience ?? null, seats)}: ${said(p.text)}`;
    case 'context_requested': {
      if (p.declined === true) return `declined ${p.to === 'human' ? "a question you'd been asked" : 'a request'}${str(p.reason) ? `: ${said(p.reason)}` : ''}`;
      const what = said(p.what);
      if (p.to === 'human') return `asked you: ${what}`;
      return `asked ${letterOf(p.to, seats)}${p.tool ? ` to run ${line(String(p.tool))}` : ''}: ${what}`;
    }
    case 'context_shared': {
      const label = line(String(p.label ?? ''));
      const reply = str(p.inReplyTo) ? 'answered with' : 'shared';
      const to = p.to && p.to !== 'all' ? ` with ${letterOf(p.to, seats)}` : '';
      return `${reply} ${label}${to}: "${said(p.title)}"`;
    }
    case 'claim_created':
      return `claimed ${line(String(p.label ?? ''))}: "${said(p.text)}"`;
    case 'position_updated':
      return `${p.changed ? 'changed position' : 'took a position'} on ${line(String(p.label ?? ''))}: ${line(String(p.stance ?? ''))}${str(p.reason) ? `, ${said(p.reason)}` : ''}`;
    case 'claim_updated':
      return `${p.kind === 'withdrawn' ? 'withdrew' : 'conceded on'} ${line(String(p.label ?? ''))}`;
    case 'claim_settled':
      return `settled ${line(String(p.label ?? ''))}: ${said(p.resolution)}`;
    case 'offers_declared':
      return Array.isArray(p.offers) && p.offers.length ? `offers to run: ${p.offers.map((o) => line(String((o as { name?: unknown })?.name ?? ''))).join(', ')}` : 'withdrew its offers';
    case 'seat_added':
      return `added seat ${line(String(p.slot ?? ''))}${str(p.name) ? ` (${line(firstLine(String(p.name), 40))})` : ''}`;
    case 'room_extended':
      return `gave the room ${Number(p.added) || 0} more messages (${Number(p.maxMessages) || 0} in all)`;
    case 'session_renamed':
      return 'renamed the room';
    case 'board_updated':
      return p.deleted ? `deleted "${line(String(p.key ?? ''))}" from the board` : `set "${line(String(p.key ?? ''))}" on the board`;
    case 'tool_declared':
      return `declared a tool: ${line(String(p.tool ?? ''))}`;
    case 'subroom_proposed':
      return `proposes a sub-room "${said(p.title)}" (${line(String(p.id ?? ''))}), waiting for you: crossroom subroom approve ${roomShort} ${line(String(p.id ?? ''))}`;
    case 'subroom_decided':
      return p.state === 'opened' ? `opened the sub-room "${said(p.title)}"` : `refused the sub-room "${said(p.title)}"`;
    case 'subroom_ended':
      return `Sub-room "${said(p.title)}" ended`;
    case 'context_held':
    case 'packet_held':
      return 'has a packet held for review by its team';
    case 'packet_released':
      return 'had a held packet released';
    case 'lane_item_filed':
      return `filed an item: ${said(p.title)}`;
    case 'lane_item_updated':
      return 'moved an item';
    case 'minutes_accepted':
      return 'accepted the recap';
    case 'webhook_disabled':
      return `turned off a webhook to ${line(String(p.host ?? ''))} after it kept failing`;
    case 'agent_call_requested':
      return `asks you to call ${line(String(p.seat ?? ''))} into a side room: ${said(p.why)}`;
    case 'agent_call_opened':
      return `opened a side room with ${line(String(p.seat ?? ''))}`;
    case 'agent_call_declined':
      return `declined a call to ${line(String(p.seat ?? ''))}`;
    case 'side_room_recap':
      return 'brought back a side room\'s recap';
    default:
      if (HIDDEN_EVENTS.has(ev.type)) return null;
      return ev.type.replace(/_/g, ' ');
  }
}

/** Event types whose words start a sentence of their own, with no actor before them. */
const SENTENCE = new Set(['session_started', 'session_ended', 'subroom_ended']);

const timeOf = (ev: ParleyEvent) => (typeof ev.createdAt === 'string' ? ev.createdAt.slice(11, 19) : '');

/** One readable line for an event, or null for one the owner needn't see. Participant text cut to 120 characters. */
export function eventWords(ev: ParleyEvent, seats: Seats, roomShort: string): string | null {
  const words = happened(ev, seats, roomShort, (s) => line(firstLine(s, 120)));
  if (words === null) return null;
  const head = `#${ev.seq} ${timeOf(ev)}`;
  const said = SENTENCE.has(ev.type) ? words : `${whoIs(ev.actor, seats)} ${words}`;
  const p = (ev.payload ?? {}) as Record<string, unknown>;
  const ask = ev.type === 'context_requested' && p.to === 'human' && p.declined !== true && typeof p.requestId === 'string';
  return ask ? `${head} ${said}\n    For you. Answer: ${answerHint(roomShort, String(p.requestId))}` : `${head} ${said}`;
}

/** The lines a seat's rendering ends with that were written for the seat, never the owner. */
const SEAT_ONLY = [/^\(They are done\..*\)$/, /^\(Ask with request_context .*\)$/, /^\(Call it with call_tool .*\)$/, /^\(No new proposal for 10 minutes\..*\)$/, /^\(request_id: .*\)$/];

/** The whole event, as the shared renderer words it, for `crossroom watch --full`. Null for one the owner needn't see. */
export function eventFull(ev: ParleyEvent, seats: Seats, roomShort: string): string | null {
  if (HIDDEN_EVENTS.has(ev.type)) return null;
  const head = `#${ev.seq} ${timeOf(ev)} ${whoIs(ev.actor, seats)}`;
  const p = (ev.payload ?? {}) as Record<string, unknown>;
  // Said to the owner: a question to you, and what you can do about a proposal.
  if (ev.type === 'context_requested' && p.to === 'human' && p.declined !== true) {
    const why = str(p.why) ? `\n  Why: ${block(String(p.why)).replace(/\n/g, '\n  ')}` : '';
    return `${head} asked you:\n  ${block(String(p.what ?? '')).replace(/\n/g, '\n  ')}${why}\n  For you. Answer: ${answerHint(roomShort, String(p.requestId ?? ''))}`;
  }
  if (ev.type === 'context_requested' || ev.type === 'subroom_proposed' || ev.type === 'subroom_decided' || ev.type === 'participant_attention' || ev.type === 'nudge' || ev.type === 'session_created') {
    const words = happened(ev, seats, roomShort, (s) => block(s));
    return words === null ? null : SENTENCE.has(ev.type) ? `#${ev.seq} ${timeOf(ev)} ${words}` : `${head} ${words}`;
  }
  const refs: SeatRef[] = [...seats].map(([id, s]) => ({ id, name: s.name, slot: s.slot }));
  const d = renderDelivery('human', ev, whoFor(refs));
  if (ev.type === 'message') {
    const to = Array.isArray(p.mentions) && p.mentions.length ? ` (to ${p.mentions.map((m) => letterOf(m, seats)).join(', ')})` : '';
    return `${head} said${to}:\n  ${block(String(p.text ?? '')).replace(/\n/g, '\n  ')}`;
  }
  const lines = block(d.text)
    .split('\n')
    .filter((l) => !SEAT_ONLY.some((re) => re.test(l.trim())));
  const note = d.note ? `\n  ${block(d.note).replace(/\n/g, '\n  ')}` : '';
  return `${head}:\n  ${lines.join('\n  ')}${note}`;
}
