/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* Shared collection helpers used across analyzer modules to eliminate
 * repetitive Map/Array idioms (increment, getOrCreate, topN, sum, avg). */

/** Increment a numeric counter in a Map, initializing to 0 if absent. */
export function incrementMap(map: Map<string, number>, key: string, amount: number = 1): void {
  map.set(key, (map.get(key) || 0) + amount);
}

/** Get an existing value from a Map, or create and insert a new one via `factory`. */
export function getOrCreate<K, V>(map: Map<K, V>, key: K, factory: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = factory();
    map.set(key, value);
  }
  return value;
}

/** Return entries sorted by value descending, optionally limited to the first `n`. */
export function topN(map: Map<string, number>, n?: number): Array<[string, number]> {
  const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  return n != null ? sorted.slice(0, n) : sorted;
}

/** Return the keys of a Map in sorted order. */
export function sortedKeys<V>(map: Map<string, V>): string[] {
  return Array.from(map.keys()).sort();
}

/** Sum the elements of a numeric array. Returns 0 for empty arrays. */
export function sumArray(arr: readonly number[]): number {
  return arr.reduce((a, b) => a + b, 0);
}

/** Average the elements of a numeric array. Returns `fallback` for empty arrays. */
export function avgArray(arr: readonly number[], fallback: number = 0): number {
  return arr.length > 0 ? sumArray(arr) / arr.length : fallback;
}
