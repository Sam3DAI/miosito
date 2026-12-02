import { checkFreshness } from "./freshness.mjs";
import { runAlertCycle } from "./alert-outbox.mjs";
import { checkPublicSurface } from "./public-surface.mjs";
import { createBlobStateStore, prepareZohoSender } from "./monitor-adapters.mjs";

const MONITOR_ORIGIN = "https://solvex-ai3d-measurement-staging.netlify.app";
const MONITOR_SITE = "c9b5c607-1d8c-480a-ad77-756de5927f7c";
const REGION = "eu-central-1";
const HEARTBEAT_STORE = "solvex-acq01-runtime-heartbeat";
const OUTBOX_STORE = "solvex-acq01-runtime-outbox";
const QA_STORE = "solvex-acq01-runtime-inbox-qa";
const MAX_AGE_MS = 45 * 60_000;
const MINUTE_MS = 60_000;
const QA_SLOT_MS = 15 * MINUTE_MS;
const QA_GRACE_MS = 4 * MINUTE_MS;
export const HEARTBEAT_PATH = "/_solvex/monitor-heartbeat";
export const HEARTBEAT_STATUS_PATH = HEARTBEAT_PATH + "/status";

const normalCompletion = new Set(["NO_TRANSITION", "API_ACCEPTED_INBOX_NOT_PROVED"]);
const githubStatuses = new Set(["inactive","healthy","failed","stale","missing","pending",
  "api_error","shape_error","network_error","timeout","rate_limited"]);
const publicStatuses = new Set(["PUBLIC_SITE_OK","PUBLIC_SITE_FAILED","PUBLIC_RESOURCE_OK",
  "PUBLIC_RESOURCE_FAILED","PUBLIC_FORM_STRUCTURE_OK","PUBLIC_FORM_STRUCTURE_FAILED"]);

function readSettings(env, context) {
  const { site, deploy } = context ?? {};
  if (site?.id !== MONITOR_SITE || typeof site.url !== "string" || site.url.replace(/\/$/, "") !== MONITOR_ORIGIN
      || deploy?.context !== "production" || deploy.published !== true) return null;
  const mode = env.ACQ01_MONITOR_MODE;
  return mode === "observe" || mode === "alerts" ? mode : null;
}

function boundedFetch(fetchImpl, budgetMs) {
  const deadline = AbortSignal.timeout(budgetMs);
  return (url, init = {}) => fetchImpl(url, {
    ...init,
    signal: init.signal ? AbortSignal.any([deadline, init.signal]) : deadline
  });
}

function probeFetch(fetch) {
  return (input, init = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (!["https://api.github.com", "https://solvex-ai3d.com"].includes(url.origin)
      || url.username || url.password || (init.method && init.method !== "GET") || init.body
      || headers.has("authorization") || headers.has("cookie")) throw new Error("QA_PUBLIC_REQUEST_FORBIDDEN");
    return fetch(url.href, { ...init, method: "GET", credentials: "omit", redirect: "error" });
  };
}

async function defaultOpenStore(name, options) {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name, ...options });
}

async function scopedStore(openStore, name, fetchImpl) {
  return createBlobStateStore(await openStore(name, { region: REGION, consistency: "strong", fetch: fetchImpl }));
}

async function updateHeartbeat(store, startedAt, observedAt, complete) {
  const state = { schema: 1, startedAt, observedAt, complete };
  for (let attempt = 0; attempt < 2; attempt++) {
    const prior = await store.read();
    if (prior?.data?.startedAt >= startedAt) return;
    try {
      await store.cas(prior, state);
      return;
    } catch (error) {
      if (!["STATE_CONFLICT", "STATE_WRITE_UNCONFIRMED"].includes(error?.message) || attempt === 1) throw error;
    }
  }
}

function inboxQaPhase(value, now) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:(02|17|32|47):00\.000Z$/.test(value)) return null;
  const start = Date.parse(value);
  if (!Number.isFinite(start) || new Date(start).toISOString() !== value) return null;
  const elapsed = now - start;
  if (elapsed < 0 || elapsed >= QA_SLOT_MS + QA_GRACE_MS) return null;
  if (elapsed < QA_GRACE_MS) return "alert";
  if (elapsed >= QA_SLOT_MS) return "recovery";
  return "between";
}

function reachedAccepted(state, phase) {
  const ids = state?.lastAccepted?.ids;
  return Array.isArray(ids) && ids.length === 1 && ids[0].endsWith("/" + phase);
}

async function runInboxQa({ phase, store, prepareSender, clock, alertCycle }) {
  // A separate store avoids polluting real incidents. Any uncertain message
  // stops this single authorized alert/recovery pair in both slots.
  const snapshot = await store.read();
  const prior = snapshot?.data;
  if (prior?.delivery) return "QA_RECONCILIATION_REQUIRED";
  if (phase === "alert" && (reachedAccepted(prior, "alert") || reachedAccepted(prior, "recovery"))
      || phase === "recovery" && reachedAccepted(prior, "recovery")) return "QA_STAGE_ALREADY_ACCEPTED";
  if (phase === "recovery" && !reachedAccepted(prior, "alert")) return "QA_NO_ACCEPTED_ALERT";
  const result = await alertCycle({
    store, prepareSender, clock, qaMarker: "QA-ACQ01-NETLIFY-RUNTIME",
    observeFreshness: async () => ({ status: phase === "alert" ? "missing" : "healthy",
      checkedAt: new Date(clock()).toISOString() })
  });
  return result.status;
}

function summarize(github, site) {
  const fields = [site?.categories?.public_site, site?.categories?.public_resource, site?.categories?.public_forms];
  const values = fields.map(item => item === null ? "CORRELATED_OUTAGE"
    : publicStatuses.has(item?.status) ? item.status : null);
  return { github: githubStatuses.has(github?.status) ? github.status : null,
    site: values[0], resource: values[1], forms: values[2] };
}

export function createPulse({
  env = process.env,
  now = Date.now,
  fetchImpl = globalThis.fetch,
  openStore = defaultOpenStore,
  observeFreshness = checkFreshness,
  observePublic = checkPublicSurface,
  alertCycle = runAlertCycle,
  createSender = prepareZohoSender
} = {}) {
  return async function pulse(_request, context) {
    const mode = readSettings(env, context);
    if (!mode) return { status: "NOT_ENABLED" };

    const startedAt = now();
    const fetch = boundedFetch(fetchImpl, 24_000);
    const publicFetch = probeFetch(fetch);
    const heartbeat = await scopedStore(openStore, HEARTBEAT_STORE, fetch);
    const [github, site] = await Promise.all([
      observeFreshness({ fetchImpl: publicFetch, now, timeoutMs: 5_000 }),
      observePublic({ fetchImpl: publicFetch, now, timeoutMs: 5_000 })
    ]);
    const prepareSender = () => createSender(env.SPAM_WATCH_ZOHO_ACCOUNT_ID, env, fetch);

    const phase = mode === "alerts" ? inboxQaPhase(env.ACQ01_MONITOR_QA_START, startedAt) : null;
    let status;
    let qa = null;
    if (mode === "observe" || phase) {
      status = "OBSERVED";
      if (phase === "alert" || phase === "recovery") {
        const qaStore = await scopedStore(openStore, QA_STORE, fetch);
        qa = await runInboxQa({ phase, store: qaStore, prepareSender, clock: now, alertCycle });
      }
    } else {
      const store = await scopedStore(openStore, OUTBOX_STORE, fetch);
      ({ status } = await alertCycle({ store, observeFreshness: async () => github, readPublic: async () => site, prepareSender, clock: now }));
    }
    const checks = summarize(github, site);
    const complete = (status === "OBSERVED" || normalCompletion.has(status))
      && Object.values(checks).every(Boolean) && checks.site !== "CORRELATED_OUTAGE";
    await updateHeartbeat(heartbeat, startedAt, now(), complete);
    return { status, complete, checks, qa };
  };
}

function emptyResponse(status, maxAge = 0) {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Netlify-CDN-Cache-Control": maxAge > 0 ? "public, durable, max-age=" + maxAge : "no-store",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

// Distinct path for readers that cannot inspect an empty HTTP response.
// This representation never fills the CDN cache of the original probe.
function heartbeatResponse(readable, fresh, maxAge = 0) {
  if (!readable) return emptyResponse(fresh ? 204 : 503, maxAge);
  return new Response(fresh ? "SOLVEX_MONITOR_FRESH" : "SOLVEX_MONITOR_STALE", {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Netlify-CDN-Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

export function createHeartbeat({
  env = process.env,
  now = Date.now,
  fetchImpl = globalThis.fetch,
  openStore = defaultOpenStore
} = {}) {
  return async function heartbeat(request, context) {
    const url = new URL(request.url);
    const readable = url.pathname === HEARTBEAT_STATUS_PATH && request.method === "GET";
    const original = url.pathname === HEARTBEAT_PATH && ["GET", "HEAD"].includes(request.method);
    if (!readSettings(env, context) || env.ACQ01_MONITOR_HEARTBEAT !== "yes" || url.origin !== MONITOR_ORIGIN
        || url.search || !(readable || original)) return emptyResponse(404);

    try {
      const fetch = boundedFetch(fetchImpl, 4_000);
      const store = await scopedStore(openStore, HEARTBEAT_STORE, fetch);
      const state = (await store.read())?.data;
      const age = now() - state?.observedAt;
      if (state?.schema !== 1 || state.complete !== true || !Number.isSafeInteger(state.observedAt)
          || !Number.isSafeInteger(age) || age < 0 || age >= MAX_AGE_MS) return heartbeatResponse(readable, false);
      const remainingSeconds = Math.floor((MAX_AGE_MS - age) / 1000);
      return heartbeatResponse(readable, true, Math.min(MINUTE_MS / 1000, remainingSeconds));
    } catch {
      return heartbeatResponse(readable, false);
    }
  };
}
