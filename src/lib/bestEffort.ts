/**
 * Runs work whose failure must not undo what already happened: the value, or
 * null when it throws or rejects. For the steps after an irreversible one (an
 * account created, a one-time password handed out).
 */
export async function bestEffort<T>(work: () => Promise<T> | T): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}
