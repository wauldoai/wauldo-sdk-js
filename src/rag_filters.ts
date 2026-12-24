/**
 * Document tags (`tags` of the uploads) and the `filters` of `ragQuery`.
 */

import { ValidationError } from './errors.js';
import type { RagQueryFilters } from './http_types.js';

/** Most tags on one document, or in one filter. */
export const MAX_TAGS = 20;
/** Longest tag, in characters. */
export const MAX_TAG_CHARS = 64;

const FILTER_KEYS = ['tags', 'indexed_from', 'indexed_before'];

/** The spelling the server compares: NFC, spaces collapsed, lower case. */
const folded = (tag: string): string =>
  tag.normalize('NFC').split(/\s+/).filter(Boolean).join(' ').toLowerCase();

/**
 * `tags` as sent, or a ValidationError with the limits the server applies
 * (it also folds case and spaces: `RH` and ` rh ` are one tag).
 */
export function checkTags(tags: unknown, field = 'tags'): string[] {
  if (!Array.isArray(tags)) throw new ValidationError(`${field} must be a list of tags`, field);
  tags.forEach((tag: unknown, i) => {
    if (typeof tag !== 'string' || !tag.trim()) {
      throw new ValidationError(`${field}[${i}] is empty or not a string`, field);
    }
    if ([...folded(tag)].length > MAX_TAG_CHARS) {
      throw new ValidationError(`${field}[${i}] exceeds ${MAX_TAG_CHARS} characters`, field);
    }
    if (tag.includes(',')) throw new ValidationError(`${field}[${i}] holds a comma`, field);
  });
  if (new Set((tags as string[]).map(folded)).size > MAX_TAGS) {
    throw new ValidationError(`${field} holds at most ${MAX_TAGS} tags`, field);
  }
  return [...(tags as string[])];
}

/** An ISO 8601 string as sent, a Date as its ISO form. */
function instant(value: unknown, field: string): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === 'string' && value.trim()) return value.trim();
  throw new ValidationError(`${field} must be a Date or an ISO 8601 string`, field);
}

/**
 * `filters` as the server reads it, or a ValidationError: documents carrying
 * at least one of the tags, first indexed in `[indexed_from, indexed_before)`.
 */
export function checkFilters(filters: unknown): RagQueryFilters {
  if (typeof filters !== 'object' || filters === null || Array.isArray(filters)) {
    throw new ValidationError(
      'filters is an object: { tags, indexed_from, indexed_before }', 'filters',
    );
  }
  const asked = filters as Record<string, unknown>;
  const unknown = Object.keys(asked).find((k) => !FILTER_KEYS.includes(k));
  if (unknown) throw new ValidationError(`filters: unknown key "${unknown}"`, 'filters');
  const out: RagQueryFilters = {};
  if (asked.tags != null) {
    const tags = checkTags(asked.tags, 'filters.tags');
    if (!tags.length) throw new ValidationError('filters.tags is empty: leave it out', 'filters');
    out.tags = tags;
  }
  if (asked.indexed_from != null) {
    out.indexed_from = instant(asked.indexed_from, 'filters.indexed_from');
  }
  if (asked.indexed_before != null) {
    out.indexed_before = instant(asked.indexed_before, 'filters.indexed_before');
  }
  if (!Object.keys(out).length) {
    throw new ValidationError('filters is empty: leave it out to ask every document', 'filters');
  }
  return out;
}
