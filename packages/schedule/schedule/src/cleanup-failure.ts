/** Preserve an operation failure while completing the cleanup it still owns. */

/**
 * Complete the cleanup a failure still owns and name the failure to report.
 *
 * A teardown step that fails must not skip the resources it still owns, and
 * the failure the caller needs stays the reported one.
 * @param error - Failure whose object and cause must remain available.
 * @param cleanup - Remaining cleanup, called after its consumers are quiescent.
 * @returns The failure to report: the original one, or an aggregate of both failures.
 */
export async function cleanupFailure(error: unknown, cleanup: () => void | PromiseLike<void>): Promise<Error> {
  try {
    await cleanup()
  } catch (cleanupError: unknown) {
    return new AggregateError([error, cleanupError], 'Schedule cleanup failed after another failure; cleanup may be incomplete.')
  }
  return error instanceof Error ? error : new Error(String(error))
}
