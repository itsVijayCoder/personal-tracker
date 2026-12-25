/** Something the code itself guarantees. When it does not hold there is a bug, so it is loud. */
export function invariant(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(`Impossible: ${message}`)
}
