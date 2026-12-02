/**
 * Runs `task` so that at most one runs at a time, in this tab and across tabs.
 *
 * Required by the API's refresh-token rotation: two concurrent refreshes with
 * the same cookie look like token reuse and revoke the session
 * (docs/architecture/AUTH.md, "Frontend requirement").
 *
 * - In one tab, concurrent callers share the same in-flight promise.
 * - Across tabs, the Web Locks API queues the requests; the second tab then
 *   sends the cookie the first tab's refresh just rotated.
 */
export const createSerializedTask = <TResult>(
  lockName: string,
  task: () => Promise<TResult>,
): (() => Promise<TResult>) => {
  let inFlight: Promise<TResult> | null = null;

  const runExclusively = async (): Promise<TResult> => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return task();
    return locks.request(lockName, task);
  };

  return async () => {
    if (inFlight) return inFlight;
    inFlight = runExclusively();
    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  };
};
