/**
 * Text a relay sent, made safe to print: a title, a question or a message another participant wrote
 * can carry escape sequences, so everything printed goes through `line` or `block`, which blank every
 * control character, separator and bidirectional override. It imports nothing that imports cli.ts,
 * so cli.ts and every command can use it.
 */
import { LINE_BREAK } from '@parley/shared/text';

/** A character as it prints: itself, or a space where it is a control, a separator or a bidirectional override. */
function safeChar(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  const blank = cp < 0x20 || (cp >= 0x7f && cp <= 0x9f) || cp === 0x2028 || cp === 0x2029 || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069);
  return blank ? ' ' : ch;
}

/** One line of participant-written text: breaks and controls become spaces, so it cannot start a line of its own. */
export const line = (s: string): string => [...s].map(safeChar).join('').replace(/\s+/g, ' ').trim();

/** Several lines of participant-written text: line breaks kept (any kind becomes a newline), every other control blanked. */
export const block = (s: string): string =>
  s
    .split(LINE_BREAK)
    .map((l) => [...l].map(safeChar).join('').trimEnd())
    .join('\n');
