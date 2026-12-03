/**
 * The value stored under `key` in a plain record, or undefined. A bracket
 * lookup also finds inherited properties, so an id such as `constructor` or
 * `toString` from a source would resolve to a function. Use this wherever the
 * key comes from a document, a request or a user.
 */
export function ownEntry<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
