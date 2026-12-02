import { checkFreshness } from "../acq01-scheduler-lib/freshness.mjs";
import { checkPublicSurface } from "../acq01-scheduler-lib/public-surface.mjs";

const SITE_ID = "c9b5c607-1d8c-480a-ad77-756de5927f7c";
const SITE_URL = "https://solvex-ai3d-measurement-staging.netlify.app";
const WINDOW_MS = 4 * 60_000;
const SLOTS = [Date.parse("2026-12-02T01:17:00Z"), Date.parse("2026-12-02T01:32:00Z")];
const NEXT = [SLOTS[1], Date.parse("2027-12-02T01:17:00Z")];
const githubOutcomes = new Set(["missing", "healthy", "pending", "stale", "failed", "inactive"]);
const surfaceOutcomes = new Set(["PUBLIC_SITE_OK", "PUBLIC_SITE_FAILED", "PUBLIC_RESOURCE_OK", "PUBLIC_RESOURCE_FAILED",
  "PUBLIC_FORM_STRUCTURE_OK", "PUBLIC_FORM_STRUCTURE_FAILED"]);

// Netlify cron uses UTC. Only two production-context slots on this isolated
// staging site can do work. The absolute date also closes any yearly repeat.
export const config = { schedule: "17,32 1 2 12 *" };

function safePublicFetch(fetchImpl, signal) {
  return (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (!["https://api.github.com", "https://solvex-ai3d.com"].includes(url.origin)
      || url.username || url.password || (init.method && init.method !== "GET") || init.body
      || headers.has("authorization") || headers.has("cookie")) throw new Error("QA_PUBLIC_REQUEST_FORBIDDEN");
    return fetchImpl(url, { ...init, method: "GET", redirect: "error", credentials: "omit",
      signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal });
  };
}

async function invocationSlot(request, now, report) {
  const index = SLOTS.findIndex((slot) => now >= slot && now < slot + WINDOW_MS);
  if (index < 0) return null;
  try {
    const payload = await request.json();
    if (Date.parse(payload?.next_run) === NEXT[index]) return index;
  } catch { /* No work for invalid or manual-like request shape. */ }
  report({ event: "QA_NATIVE_METADATA_UNEXPECTED", slot: new Date(SLOTS[index]).toISOString() });
  return null;
}

export function createScheduler({ now = Date.now, fetchImpl = globalThis.fetch,
  observeFreshness = checkFreshness, observePublic = checkPublicSurface,
  report = (entry) => console.info(JSON.stringify(entry)) } = {}) {
  return async (request, context) => {
    if (context?.site?.id !== SITE_ID || context.site.url?.replace(/\/$/, "") !== SITE_URL
      || context?.deploy?.context !== "production" || context.deploy.published !== true
      || typeof context.deploy.id !== "string") return;
    const started = now();
    const slot = await invocationSlot(request, started, report);
    if (slot === null) return;

    const stamp = new Date(SLOTS[slot]).toISOString();
    const metadata = { event: "SOLVEX_ACQ01_NATIVE_SCHEDULER_QA", slot: stamp,
      started: new Date(started).toISOString(), next: new Date(NEXT[slot]).toISOString() };
    try {
      const readDeadline = AbortSignal.timeout(14_000);
      const publicFetch = safePublicFetch(fetchImpl, readDeadline);
      const [gh, site] = await Promise.all([observeFreshness({ fetchImpl: publicFetch, now, timeoutMs: 5000 }),
        observePublic({ fetchImpl: publicFetch, now, timeoutMs: 5000 })]);
      const categories = site?.categories;
      const summary = {
        github: githubOutcomes.has(gh?.status) ? gh.status : "UNOBSERVED",
        site: surfaceOutcomes.has(categories?.public_site?.status) ? categories.public_site.status : "UNOBSERVED",
        helper: surfaceOutcomes.has(categories?.public_resource?.status) ? categories.public_resource.status : "UNOBSERVED",
        forms: surfaceOutcomes.has(categories?.public_forms?.status) ? categories.public_forms.status : "UNOBSERVED"
      };
      const complete = Object.values(summary).every((value) => value !== "UNOBSERVED");
      report({ ...metadata, ...summary, complete });
      if (complete) return;
    } catch {
      report({ ...metadata, complete: false });
    }
    throw new Error("ACQ01_SCHEDULER_QA_FAILED");
  };
}

export default createScheduler();
