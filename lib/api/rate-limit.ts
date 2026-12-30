const rateWindows = new Map<string, { startedAt: number; count: number }>();
const WINDOW_MS = 60_000;
// Ceiling across all callers of one route, so rotating forwarded-IP values cannot raise it.
const INSTANCE_MULTIPLIER = 6;

function activeWindow(key: string, now: number): { startedAt: number; count: number } {
  const current = rateWindows.get(key);
  return current && now - current.startedAt < WINDOW_MS ? current : { startedAt: now, count: 0 };
}

/**
 * Best-effort, in-memory throttle for ONE server process. It resets on restart, is not shared
 * between instances, and is not authentication. Forwarded headers are only as trustworthy as
 * the proxy that sets them.
 */
export function consumeRateLimit(request: Request, route: string, maxPerWindow = 5): boolean {
  const client = (request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")
    || "local").slice(0, 64);
  const now = Date.now();
  const clientKey = `client|${route}|${client}`;
  const instanceKey = `instance|${route}`;
  const clientWindow = activeWindow(clientKey, now);
  const instanceWindow = activeWindow(instanceKey, now);
  if (clientWindow.count >= maxPerWindow || instanceWindow.count >= maxPerWindow * INSTANCE_MULTIPLIER) return false;

  if (instanceWindow.count === 0) {
    for (const [key, item] of rateWindows) if (now - item.startedAt >= WINDOW_MS) rateWindows.delete(key);
  }
  clientWindow.count += 1;
  instanceWindow.count += 1;
  rateWindows.set(clientKey, clientWindow);
  rateWindows.set(instanceKey, instanceWindow);
  return true;
}
