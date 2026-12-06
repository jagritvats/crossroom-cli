/**
 * Requests to the Crossroom a room lives on, for commands that read or write a room with its owner
 * token (`crossroom memory`, `ask --recall`): the hosted instance, a self-hosted one, or the one on
 * this computer. Through `node:https` and `node:http`, so no `Sec-Fetch-Mode` is sent (a digest read
 * here is never counted as a browser viewing the page), no redirect is followed (the owner token
 * goes to the room's own origin and nowhere else), and answers are bounded.
 */
import http from 'node:http';
import https from 'node:https';
import { isLoopbackHost } from './credentials.js';

/** What a request needs and what its answer gives: a subset of `fetch` that `app.request` also fits. */
export interface RoomRequest {
	method: 'GET' | 'POST';
	headers: Record<string, string>;
	body?: string;
	signal: AbortSignal;
	redirect: 'error';
}
export type RoomFetch = (url: string, init: RoomRequest) => Promise<{ status: number; text(): Promise<string> }>;

/** The most a room server's answer may be: a `wait` can carry several large packets. */
const ANSWER_MAX = 8 * 1024 * 1024;
/** The longest base a saved room may name. */
const BASE_MAX = 256;

/**
 * The base as it will be used, or `undefined` when it is not a plain instance origin: `https:`, or
 * `http:` on this computer's loopback only (an owner token never crosses a network in the clear), no
 * credentials, no path beyond `/`, no query or fragment.
 */
export function roomBase(raw: unknown): string | undefined {
	if (typeof raw !== 'string' || raw.length > BASE_MAX) return undefined;
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return undefined;
	}
	if (url.username || url.password) return undefined;
	if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) return undefined;
	if ((url.pathname !== '/' && url.pathname !== '') || url.search || url.hash || raw.includes('#') || raw.includes('?')) return undefined;
	return url.origin;
}

/** The host a base names, for saying where something went: `app.crossroom.dev`, `127.0.0.1:4747`. */
export function hostOfBase(base: string): string {
	try {
		return new URL(base).host;
	} catch {
		return base;
	}
}

/** Requests through `node:https` or `node:http`: no `Sec-Fetch-Mode`, no redirects followed, bounded answers. */
export const roomFetch: RoomFetch = (url, init) =>
	new Promise((resolve, reject) => {
		const target = new URL(url);
		const body = init.body;
		const send = target.protocol === 'https:' ? https.request : http.request;
		const request = send(
			{
				hostname: target.hostname.replace(/^\[|\]$/g, ''),
				port: target.port,
				path: target.pathname + target.search,
				method: init.method,
				headers: { ...init.headers, ...(body === undefined ? {} : { 'content-length': String(Buffer.byteLength(body)) }) },
				signal: init.signal,
			},
			(response) => {
				const chunks: Buffer[] = [];
				let size = 0;
				response.on('data', (chunk: Buffer) => {
					size += chunk.length;
					if (size > ANSWER_MAX) request.destroy(new Error('answer too large'));
					else chunks.push(chunk);
				});
				response.on('end', () => {
					const text = Buffer.concat(chunks).toString('utf8');
					resolve({ status: response.statusCode ?? 0, text: () => Promise.resolve(text) });
				});
				response.on('error', reject);
			},
		);
		request.on('error', reject);
		request.end(body);
	});
