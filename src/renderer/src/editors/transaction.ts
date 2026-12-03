/**
 * Marks a multi-file change that awaits between its writes — removing a
 * meta-tile reads each map, then rewrites it — as one change.
 *
 * In this app it only runs `fn`: every write goes to disk as it happens. A
 * host that turns writes into undoable edits (the VS Code extension, where one
 * gesture must be one undo step across every file it touched) installs a hook
 * and holds its edits from `begin` to `end`. Without it, each `await` would cut
 * the change into separate undo steps.
 */

export interface TransactionHook {
  begin(): void
  end(): void
}

let hook: TransactionHook | null = null

/** Installs (or, with null, removes) the hook. */
export function setTransactionHook(next: TransactionHook | null): void {
  hook = next
}

export function transaction<T>(fn: () => Promise<T>): Promise<T> {
  const end = beginTransaction()
  return fn().finally(end)
}

/**
 * The same bracket for a function that cannot wrap its body: call it where the
 * change starts and the returned `end` in a `finally`. Adds no tick to the
 * caller, so its own timing is exactly what it was — some callers have status
 * lines whose last writer wins.
 */
export function beginTransaction(): () => void {
  const active = hook
  if (!active) return () => undefined
  active.begin()
  let ended = false
  return () => {
    if (ended) return
    ended = true
    active.end()
  }
}
