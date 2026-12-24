/**
 * Access groups of the documents (`accessGroups` of the uploads,
 * `setDocumentAccess`) and the `access` of `ragQuery`.
 *
 * Your application decides who may read what: it gives each document the
 * groups allowed to read it, and each question the groups of the person
 * asking. A document without groups is read by every question; a question
 * without `access` reads every document (your own view, as the key holder).
 */

import { ValidationError } from './errors.js';

/** Most groups allowed to read one document. */
export const MAX_DOCUMENT_GROUPS = 20;
/** Most groups of the person asking a question. */
export const MAX_READER_GROUPS = 100;
/** Longest group, in characters. */
export const MAX_GROUP_CHARS = 128;

/** The spelling the server compares: NFC, spaces collapsed, lower case. */
const folded = (group: string): string =>
  group.normalize('NFC').split(/\s+/).filter(Boolean).join(' ').toLowerCase();

/**
 * `groups` as sent, or a ValidationError with the limits the server applies
 * (it also folds case and spaces: `RH` and ` rh ` are one group).
 */
function checkGroups(groups: unknown, field: string, limit: number): string[] {
  if (!Array.isArray(groups)) throw new ValidationError(`${field} must be a list of groups`, field);
  groups.forEach((group: unknown, i) => {
    if (typeof group !== 'string' || !group.trim()) {
      throw new ValidationError(`${field}[${i}] is empty or not a string`, field);
    }
    if ([...folded(group)].length > MAX_GROUP_CHARS) {
      throw new ValidationError(`${field}[${i}] exceeds ${MAX_GROUP_CHARS} characters`, field);
    }
    if (group.includes(',')) throw new ValidationError(`${field}[${i}] holds a comma`, field);
  });
  if (new Set((groups as string[]).map(folded)).size > limit) {
    throw new ValidationError(`${field} holds at most ${limit} groups`, field);
  }
  return [...(groups as string[])];
}

/** The groups allowed to read a document (at most 20). */
export function checkAccessGroups(groups: unknown): string[] {
  return checkGroups(groups, 'accessGroups', MAX_DOCUMENT_GROUPS);
}

/**
 * The `access` of a question: the groups of the person asking (at most 100).
 * An empty list is a person in no group, who reads only the documents
 * without groups.
 */
export function checkAccess(groups: unknown): { groups: string[] } {
  return { groups: checkGroups(groups, 'access', MAX_READER_GROUPS) };
}

/**
 * A request body whose `access` (the groups of the person asking) is put in
 * the shape the server reads, `{"groups": [...]}`, once checked; left out
 * when not given.
 */
export function withReaderAccess<T extends { access?: string[] }>(
  body: T,
): Omit<T, 'access'> & { access?: { groups: string[] } } {
  const { access, ...rest } = body;
  return access === undefined ? rest : { ...rest, access: checkAccess(access) };
}
