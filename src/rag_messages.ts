/**
 * The conversation a follow-up `ragQuery` belongs to (`messages`).
 */

import { ValidationError } from './errors.js';
import type { RagMessage } from './http_types.js';

/** Most messages one question may carry. */
export const MAX_MESSAGES = 20;
/** Longest message, in characters. */
export const MAX_MESSAGE_CHARS = 4_000;

/** `messages` as sent, or a ValidationError with the limits the server applies. */
export function checkMessages(messages: unknown): RagMessage[] {
  if (!Array.isArray(messages)) {
    throw new ValidationError('messages must be a list of { role, content }', 'messages');
  }
  messages.forEach((m: unknown, i) => {
    const { role, content } = (m ?? {}) as Record<string, unknown>;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') {
      throw new ValidationError(
        `messages[${i}] must be { role: 'user' | 'assistant', content: string }`, 'messages',
      );
    }
    if ([...content].length > MAX_MESSAGE_CHARS) {
      throw new ValidationError(`messages[${i}] exceeds ${MAX_MESSAGE_CHARS} characters`, 'messages');
    }
  });
  if (messages.length > MAX_MESSAGES) {
    throw new ValidationError(`messages holds at most ${MAX_MESSAGES} messages`, 'messages');
  }
  return (messages as RagMessage[]).map(({ role, content }) => ({ role, content }));
}
