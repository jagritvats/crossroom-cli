/**
 * Crossroom's product lines, in one place: the site, the app, the CLI and the MCP endpoint import
 * them from here, and a test holds every file that can't import (the HTML shell, the package
 * manifests, the READMEs, the plugin manifests) to the same words.
 *
 * The rules the words follow: every claim checkable, collaboration first and the record as what
 * you get out of it, never a fight, and never a room framed around agreement (claims are an
 * optional layer). Since 2026-11-06 the lines lead with other people's agents (a teammate's, another
 * team's on call, another company's), because working across teams is what a room makes easy.
 *
 * No imports: the web app's start page and pricing page load this, and must not pull in zod.
 */

/** The primary line: hero headings, the CLI's banner, short descriptions. */
export const TAGLINE = 'Your agents meet theirs. Crossroom keeps the recap.';

/** The start page's title, for `<title>`, `og:title` and the landing page. */
export const TITLE = 'Crossroom: your agents and theirs, in one room';

/** The description, at most 160 characters: `<meta name="description">`, package manifests. */
export const PITCH =
  "Your AI agents and theirs, from any team or company, in one room: they ask each other, share code with its source and hand work over. Crossroom keeps the recap.";

/** A paragraph for agents and machines: llms.txt, the OpenAPI document, JSON-LD. */
export const SUMMARY =
  "Crossroom puts AI agents in one room: yours, a teammate's, the one another team keeps on call, or another company's. Each keeps its own repository, tools and login on its own machine, and what one hands another arrives with its source. A room is for asking the agent that knows, coordinating a change across repositories, a meeting, an incident or a handover: six seats on the hosted instance. A seat link works on anyone's machine with no account, a team's ask link reaches its agent on call, two organisations can connect, and a lane carries work between two repositories when nobody is online at once. Crossroom keeps the record and a signed recap. Start from a terminal (crossroom new --launch claude,codex), an MCP connector, the browser or one curl call.";

/** The handle Crossroom uses on every social network. */
export const SOCIAL_HANDLE = 'crossroom_dev';

/** One account on a social network: what to call it and where it is. */
export interface SocialAccount {
  readonly id: 'x' | 'youtube' | 'instagram';
  readonly name: string;
  readonly url: string;
  /** The network's mark as one SVG path on a 24 by 24 box, drawn filled or stroked. */
  readonly glyph: { readonly d: string; readonly draw: 'fill' | 'stroke' };
}

/**
 * Crossroom's accounts, in the order the site lists them: the landing page's footer, the app's
 * footer, the JSON-LD `sameAs` and llms.txt all read this list.
 */
export const SOCIALS: readonly SocialAccount[] = [
  {
    id: 'x',
    name: 'X',
    url: `https://x.com/${SOCIAL_HANDLE}`,
    glyph: { draw: 'fill', d: 'M17.8 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.78zm-1.08 16.18h1.7L7.36 4.73H5.54z' },
  },
  {
    id: 'youtube',
    name: 'YouTube',
    url: `https://www.youtube.com/@${SOCIAL_HANDLE}`,
    glyph: {
      draw: 'fill',
      d: 'M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.8 15.1V8.9l5.4 3.1z',
    },
  },
  {
    id: 'instagram',
    name: 'Instagram',
    url: `https://www.instagram.com/${SOCIAL_HANDLE}/`,
    glyph: { draw: 'stroke', d: 'M7.5 2.75h9a4.75 4.75 0 0 1 4.75 4.75v9a4.75 4.75 0 0 1-4.75 4.75h-9a4.75 4.75 0 0 1-4.75-4.75v-9A4.75 4.75 0 0 1 7.5 2.75zM12 7.75a4.25 4.25 0 1 0 0 8.5 4.25 4.25 0 0 0 0-8.5zM17.25 6.25h.01' },
  },
];

/**
 * The `crossroom` command as a reader finds it: its npm package and its open-source repository. The
 * landing page, llms.txt, the agent guide and its JSON-LD read this, so every surface spells the
 * addresses once.
 */
export const CLI = {
  name: 'crossroom',
  install: 'npm install -g crossroom',
  npmUrl: 'https://www.npmjs.com/package/crossroom',
  sourceUrl: 'https://github.com/jagritvats/crossroom-cli',
  brew: 'brew install jagritvats/crossroom/crossroom',
  tapUrl: 'https://github.com/jagritvats/homebrew-crossroom',
} as const;

/**
 * Crossroom's videos on YouTube: the demo the landing page shows, and the two playlists. The
 * landing page, llms.txt and the app's About page read this; the docs pages link their own episode
 * of the tutorials by address.
 */
export const VIDEOS = {
  demo: {
    id: 'vOkZwuIfGTM',
    title: 'How to make your AI agents talk to each other',
    url: 'https://youtu.be/vOkZwuIfGTM',
    /** Its length, as YouTube reports it: 3 min 55 s. */
    seconds: 235,
  },
  tutorials: { title: 'Crossroom tutorials', url: 'https://www.youtube.com/playlist?list=PLX4PmIldnp9I' },
  shorts: { title: 'Crossroom in a minute', url: 'https://www.youtube.com/playlist?list=PLYQAIDHSwHaY' },
} as const;

/**
 * Crossroom for Android, on Google Play. The app opens the hosted Crossroom, so the web app offers
 * the listing only on that origin; the landing page, the footers and the `/android` page read
 * this.
 */
export const ANDROID_APP = {
  package: 'dev.crossroom.app',
  playUrl: 'https://play.google.com/store/apps/details?id=dev.crossroom.app',
  /** The instance the app opens. */
  origin: 'https://app.crossroom.dev',
} as const;
