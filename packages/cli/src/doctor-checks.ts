/**
 * What `crossroom doctor` checks beyond this Node and its data directory: the instance this machine
 * would use and whether it answers, whether this client is one it supports, whether this machine is
 * signed in to it, whether the plugin is installed for Claude Code or Codex, and whether the
 * background services run. Each check reads, and none sends a credential: the sign-in check reads
 * where a key is kept, never the key.
 */
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { olderThan, versionParts } from './client-version.js';
import { unreachableLine } from './net-errors.js';

export type Mark = 'ok' | '--' | '!!';
export interface Check {
  mark: Mark;
  label: string;
  detail: string;
}

/** How long the instance has to answer each of doctor's two reads. */
export const DOCTOR_TIMEOUT_MS = 8000;

/**
 * The instance: does it answer `/api/health`, and does its `/api/features` say this client is too
 * old (`client.min`). Neither read carries a credential.
 */
export async function instanceChecks(base: string, version: string, fetchImpl: typeof fetch = fetch): Promise<Check[]> {
  const host = new URL(base).host;
  const get = (p: string) => fetchImpl(`${base}${p}`, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(DOCTOR_TIMEOUT_MS) });
  type Health = { ok?: unknown; version?: unknown } | null;
  let health: Health = null;
  try {
    const res = await get('/api/health');
    if (!res.ok) return [{ mark: '!!', label: 'Instance', detail: `${base} answered ${res.status}: is it a Crossroom?` }];
    health = (await res.json().catch(() => null)) as Health;
  } catch (e) {
    return [{ mark: '!!', label: 'Instance', detail: unreachableLine(base, e, { timeoutMs: DOCTOR_TIMEOUT_MS }).line }];
  }
  if (health?.ok !== true) return [{ mark: '!!', label: 'Instance', detail: `${base} answered, but not as a Crossroom does.` }];
  const out: Check[] = [{ mark: 'ok', label: 'Instance', detail: `${base} answers${typeof health.version === 'string' ? ` (Crossroom ${health.version.slice(0, 40)})` : ''}` }];
  let min: string | null | undefined;
  try {
    const res = await get('/api/features');
    const body = res.ok ? ((await res.json().catch(() => null)) as { client?: { min?: unknown } } | null) : null;
    min = res.ok ? (typeof body?.client?.min === 'string' && versionParts(body.client.min) ? body.client.min : null) : undefined;
  } catch {
    min = undefined;
  }
  if (min === undefined) out.push({ mark: '--', label: 'This client', detail: `${host} did not say which clients it supports.` });
  else if (min && olderThan(version, min)) out.push({ mark: '!!', label: 'This client', detail: `${version} is older than ${min}, the oldest ${host} supports: update crossroom.` });
  else out.push({ mark: 'ok', label: 'This client', detail: min ? `${version}; ${host} supports ${min} and newer` : `${version}; ${host} names no oldest client` });
  return out;
}

/** Signed in: where the account's key would come from for this instance, or how to sign in. */
export function signInCheck(base: string, signedIn: { via: 'env' | 'login' } | null, keyProblem?: string): Check {
  if (keyProblem) return { mark: '!!', label: 'Signed in', detail: keyProblem };
  if (!signedIn) return { mark: '--', label: 'Signed in', detail: `not to ${base}. Rooms still open without an account; \`crossroom login\` keeps them in one.` };
  return { mark: 'ok', label: 'Signed in', detail: signedIn.via === 'env' ? `to ${base}, with CROSSROOM_API_KEY` : `to ${base} (crossroom login)` };
}

/** Where the plugin registries live, so a test can point them at a scratch folder. */
export interface PluginPlaces {
  /** Claude Code's configuration folder (`CLAUDE_CONFIG_DIR`, else `~/.claude`). */
  claude: string;
  /** Codex's home (`CODEX_HOME`, else `~/.codex`). */
  codex: string;
}

export function pluginPlaces(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): PluginPlaces {
  return { claude: env.CLAUDE_CONFIG_DIR?.trim() || path.join(home, '.claude'), codex: env.CODEX_HOME?.trim() || path.join(home, '.codex') };
}

/** A plugin id that names this plugin: `crossroom@<marketplace>`. */
const OURS = /^crossroom@[\w.-]+$/;

/** Whether Claude Code lists the plugin as installed (`plugins/installed_plugins.json`), and Codex (`config.toml`'s `[plugins."crossroom@..."]`). */
export function pluginChecks(places: PluginPlaces): Check[] {
  const claude = (() => {
    const file = path.join(places.claude, 'plugins', 'installed_plugins.json');
    if (!existsSync(file)) return null;
    try {
      const j = JSON.parse(readFileSync(file, 'utf8')) as { plugins?: Record<string, unknown> };
      return Object.keys(j?.plugins ?? {}).some((k) => OURS.test(k));
    } catch {
      return false;
    }
  })();
  const codex = (() => {
    const file = path.join(places.codex, 'config.toml');
    if (!existsSync(file)) return null;
    try {
      return /^\s*\[plugins\."crossroom@[\w.-]+"\]/m.test(readFileSync(file, 'utf8'));
    } catch {
      return false;
    }
  })();
  const row = (label: string, installed: boolean | null, add: string): Check =>
    installed
      ? { mark: 'ok', label, detail: 'the Crossroom plugin is installed' }
      : { mark: '--', label, detail: installed === null ? `not found here; with it: ${add}` : `no Crossroom plugin; to add it: ${add}` };
  return [
    row('Claude Code', claude, 'in Claude Code, /plugin marketplace add jagritvats/parley, then /plugin install crossroom@crossroom'),
    row('Codex', codex, 'codex plugin marketplace add jagritvats/parley, then codex plugin add crossroom@crossroom'),
  ];
}

/** One background service as doctor shows it, from `crossroom background status`'s rows. */
export function serviceCheck(piece: string, installed: boolean, state: string, answering: boolean | null): Check {
  const label = piece === 'server' ? 'Local server' : piece === 'runner' ? 'Runner' : piece;
  if (!installed) return { mark: '--', label, detail: answering ? 'running in a terminal (no service)' : 'no background service (crossroom background install sets one up)' };
  if (state === 'running') return { mark: answering === false ? '!!' : 'ok', label, detail: answering === false ? 'its service runs, but it does not answer: crossroom background status' : 'its service is running' };
  return { mark: '!!', label, detail: `its service is ${state}: crossroom background status` };
}
