const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;
const SWEEP_ABOVE = 10_000;

// Keyed by e-mail, known or not, so a lockout never reveals whether an account exists.
// shortcut: in-memory, per process; with several servers, move to a shared store (Redis INCR + EXPIRE).
const failures = new Map<string, { count: number; resetAt: number }>();

export function lockedForSeconds(email: string, now = Date.now()) {
  const entry = failures.get(email);
  if (!entry || entry.count < MAX_FAILURES || entry.resetAt <= now) return 0;
  return Math.ceil((entry.resetAt - now) / 1000);
}

export function recordFailure(email: string, now = Date.now()) {
  if (failures.size > SWEEP_ABOVE)
    for (const [key, e] of failures) if (e.resetAt <= now) failures.delete(key);

  let entry = failures.get(email);
  if (!entry || entry.resetAt <= now)
    failures.set(email, (entry = { count: 0, resetAt: now + LOCK_MS }));
  if (++entry.count >= MAX_FAILURES) entry.resetAt = now + LOCK_MS;
  return entry.count;
}

export const clearFailures = (email: string) => failures.delete(email);
