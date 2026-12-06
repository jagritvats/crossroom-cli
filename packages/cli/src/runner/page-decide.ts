/**
 * `crossroom runner approve <hold>` and `crossroom runner refuse <hold> --reason "<why>"`: the
 * page's Approve and Refuse, from a terminal.
 *
 * Approving checks a held packet again against what its job knew (its deny-by-content index, its
 * checkout's names), which only the process running the job holds. So the decision is still the
 * running runner's: these commands ask its page (page.ts), through the link that runner left in
 * `<home>/page-link`, with every guard the page keeps for a browser. The key goes in the page's
 * header, `Origin` is the page's own, the body is JSON, and the request goes to the loopback only.
 * Nothing follows a redirect, and what the page answers is printed on one line.
 */
import http from 'node:http';
import { oneLine } from '@parley/shared/text';
import { HOLD_ID } from '@parley/shared/runner';
import { PAGE_KEY_HEADER, REASON_MAX } from './page.js';

/** What a page link names: where to send, and the key to send. */
export interface PageAddress {
  /** `http://127.0.0.1:<port>`, the page's own origin, sent as `Origin`. */
  origin: string;
  /** The `Host` the page answers to. */
  host: string;
  /** The address to connect to, without brackets. */
  hostname: string;
  port: number;
  key: string;
}

/** The page's address and key from the link a runner wrote, or null for anything else. */
export function pageAddress(link: string): PageAddress | null {
  let u: URL;
  try {
    u = new URL(link);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' || u.username || u.password || !u.port) return null;
  if (u.hostname !== '127.0.0.1' && u.hostname !== '[::1]') return null;
  const key = new URLSearchParams(u.hash.replace(/^#/, '')).get('k') ?? '';
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) return null;
  return { origin: u.origin, host: u.host, hostname: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port), key };
}

export type Decision = { action: 'approve' } | { action: 'refuse'; reason: string };

export type DecideResult =
  | { ok: true }
  /** The page answered no: `message` is its own fixed words, on one line. */
  | { ok: false; kind: 'answered'; status: number; message: string }
  /** Nothing answered at that address: the runner that wrote the link has stopped. */
  | { ok: false; kind: 'unreachable' }
  /** It took the request and gave no answer in time: the decision may still have been made. */
  | { ok: false; kind: 'timeout' };

/** How long a decision may take: approving replays the held call through the seat's own token. */
const DECIDE_MS = 60_000;
const ANSWER_MAX = 64 * 1024;

/** Approve or refuse one held packet on the running runner's page. */
export function decideHold(page: PageAddress, holdId: string, d: Decision, timeoutMs = DECIDE_MS): Promise<DecideResult> {
  if (!HOLD_ID.test(holdId)) return Promise.resolve({ ok: false, kind: 'answered', status: 404, message: 'No such held packet.' });
  const body = JSON.stringify(d.action === 'refuse' ? { reason: oneLine(d.reason).slice(0, REASON_MAX) } : {});
  return new Promise((resolve) => {
    let settled = false;
    const done = (r: DecideResult) => {
      if (settled) return;
      settled = true;
      resolve(r);
    };
    const req = http.request(
      {
        hostname: page.hostname,
        port: page.port,
        path: `/held/${holdId}/${d.action}`,
        method: 'POST',
        headers: {
          host: page.host,
          origin: page.origin,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          [PAGE_KEY_HEADER]: page.key,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size <= ANSWER_MAX) chunks.push(c);
        });
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          if (status === 200) return done({ ok: true });
          let message = `The runner's page answered ${status}.`;
          try {
            const error = (JSON.parse(Buffer.concat(chunks).toString('utf8')) as { error?: unknown }).error;
            if (typeof error === 'string' && error) message = oneLine(error).slice(0, 300);
          } catch {}
          done({ ok: false, kind: 'answered', status, message });
        });
        res.on('error', () => done({ ok: false, kind: 'unreachable' }));
      },
    );
    req.on('timeout', () => {
      done({ ok: false, kind: 'timeout' });
      req.destroy();
    });
    req.on('error', () => done({ ok: false, kind: 'unreachable' }));
    req.end(body);
  });
}
