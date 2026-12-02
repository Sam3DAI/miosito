import assert from "node:assert/strict";
import test from "node:test";
import { createPulse, createHeartbeat, HEARTBEAT_PATH, HEARTBEAT_STATUS_PATH } from "../netlify/acq01-monitor/runtime-core.mjs";
import { config as pulseConfig } from "../netlify/functions-acq01-monitor/solvex-acq01-pulse.mjs";
import { config as heartbeatConfig } from "../netlify/functions-acq01-monitor/solvex-acq01-heartbeat.mjs";

const origin = "https://solvex-ai3d-measurement-staging.netlify.app";
const siteId = "c9b5c607-1d8c-480a-ad77-756de5927f7c";
const context = { site: { id: siteId, url: origin }, deploy: { published: true, context: "production" } };
const env = { ACQ01_MONITOR_MODE: "observe", ACQ01_MONITOR_ORIGIN: origin,
  ACQ01_MONITOR_SITE_ID: siteId, ACQ01_MONITOR_HEARTBEAT: "yes" };
const request = new Request(origin + HEARTBEAT_PATH);

function blobs() {
  const values = new Map();
  const calls = [];
  let version = 0;
  return {
    calls,
    async openStore(name, options) {
      calls.push({ name, options });
      return {
        async getWithMetadata(key) { return structuredClone(values.get(name + "/" + key) ?? null); },
        async setJSON(key, data, condition) {
          const keyName = name + "/" + key;
          const previous = values.get(keyName);
          if ((condition.onlyIfNew && previous) || (condition.onlyIfMatch && condition.onlyIfMatch !== previous?.etag)) {
            return { modified: false };
          }
          const etag = String(++version);
          values.set(keyName, { etag, data: structuredClone(data) });
          return { modified: true, etag };
        }
      };
    }
  };
}

function fixture(extra = {}) {
  const storage = blobs();
  let time = Date.parse("2026-12-02T00:00:00.000Z");
  const now = () => time;
  const observeFreshness = async () => ({ status: "missing", checkedAt: new Date(now()).toISOString() });
  const observePublic = async () => ({ categories: { public_site: { status: "PUBLIC_SITE_OK", paths: [] }, public_resource: { status: "PUBLIC_RESOURCE_OK", paths: [] }, public_forms: { status: "PUBLIC_FORM_STRUCTURE_OK", paths: [] } } });
  const settings = { env, now, openStore: storage.openStore, observeFreshness, observePublic, ...extra };
  return { pulse: createPulse(settings), heartbeat: createHeartbeat(settings), storage, setTime: (value) => { time = value; }, now };
}

test("unpublished, another site or omitted opt-in touches no function, store or sender", async () => {
  const lab = fixture();
  for (const different of [
    { ...context, deploy: { ...context.deploy, published: false } },
    { ...context, site: { ...context.site, id: "00000000-0000-0000-0000-000000000000" } },
    { ...context, site: { ...context.site, url: "https://example.test" } }
  ]) assert.equal((await lab.pulse(null, different)).status, "NOT_ENABLED");
  assert.equal((await fixture({ env: {} }).pulse(null, context)).status, "NOT_ENABLED");
  assert.deepEqual(lab.storage.calls, []);
});

test("observation needs no mail or Forms credential; missing GitHub is still a completed observation", async () => {
  const lab = fixture({ createSender: () => { throw new Error("Sender must never run"); } });
  assert.equal((await lab.heartbeat(request, context)).status, 503);
  const result = await lab.pulse(null, context);
  assert.equal(result.status, "OBSERVED");
  assert.equal(result.complete, true);
  assert.equal((await lab.heartbeat(request, context)).status, 204);
  const stores = [...new Set(lab.storage.calls.map(({ name }) => name))];
  assert.deepEqual(stores, ["solvex-acq01-runtime-heartbeat"]);
  assert.ok(lab.storage.calls.every(({ options }) => options.region === "eu-central-1" && options.consistency === "strong"));
});

test("the public readout only serves the exact opt-in endpoint with GET or HEAD", async () => {
  const lab = fixture({ env: { ...env, ACQ01_MONITOR_HEARTBEAT: "no" } });
  assert.equal((await lab.heartbeat(request, context)).status, 404);
  assert.deepEqual(lab.storage.calls, []);
  const enabled = fixture();
  for (const invalid of [
    new Request(origin + HEARTBEAT_PATH, { method: "POST" }),
    new Request("https://example.test" + HEARTBEAT_PATH),
    new Request(origin + "/.netlify/functions/solvex-acq01-heartbeat")
  ]) assert.equal((await enabled.heartbeat(invalid, context)).status, 404);
  assert.deepEqual(enabled.storage.calls, []);
  assert.equal((await enabled.heartbeat(new Request(origin + HEARTBEAT_PATH, { method: "HEAD" }), context)).status, 503);
});

test("cache expires by deadline and stale/future or read errors never return success", async () => {
  const lab = fixture();
  const onTime = lab.now();
  await lab.pulse(null, context);
  lab.setTime(onTime + 45 * 60_000 - 1000);
  const near = await lab.heartbeat(request, context);
  assert.equal(near.status, 204);
  assert.match(near.headers.get("Netlify-CDN-Cache-Control"), /, max-age=1$/);
  assert.equal(await near.text(), "");
  assert.equal(near.headers.get("Cache-Control"), "no-store");
  lab.setTime(onTime + 45 * 60_000);
  assert.equal((await lab.heartbeat(request, context)).status, 503);
  lab.setTime(onTime - 1000);
  assert.equal((await lab.heartbeat(request, context)).status, 503);
  const failure = fixture({ openStore: () => { throw new Error("unavailable"); } });
  assert.equal((await failure.heartbeat(request, context)).status, 503);
});

test("another completed cycle cannot be overwritten by an older heartbeat", async () => {
  let state = null;
  let writes = 0;
  const lab = fixture({ openStore: async () => ({
    async getWithMetadata() { return state; },
    async setJSON(_key, data) {
      writes++;
      state = { etag: "newer", data: { ...data, startedAt: data.startedAt + 1, complete: false } };
      return { modified: false };
    }
  }) });
  assert.equal((await lab.pulse(null, context)).complete, true);
  assert.equal(writes, 1);
  assert.equal((await lab.heartbeat(request, context)).status, 503);
});

test("on the separate stage even an enabled watcher setting cannot read production records", async () => {
  const lab = fixture({
    env: { ...env, ACQ01_MONITOR_MODE: "alerts", ACQ01_MONITOR_WATCHER: "ready" },
    alertCycle: async ({ readWatcher, prepareSender }) => {
      assert.equal(readWatcher, undefined);
      assert.equal(typeof prepareSender, "function");
      return { status: "RECONCILIATION_REQUIRED" };
    }
  });
  const result = await lab.pulse(null, context);
  assert.equal(result.status, "RECONCILIATION_REQUIRED");
  assert.equal(result.complete, false);
  assert.equal((await lab.heartbeat(request, context)).status, 503);
  assert.deepEqual([...new Set(lab.storage.calls.map(({ name }) => name))], [
    "solvex-acq01-runtime-heartbeat", "solvex-acq01-runtime-outbox"
  ]);
});

test("uncertain delivery loses the healthy bit immediately; accepted still never signifies inbox proof", async () => {
  let status = "API_ACCEPTED_INBOX_NOT_PROVED";
  const lab = fixture({
    env: { ...env, ACQ01_MONITOR_MODE: "alerts" },
    alertCycle: async () => ({ status })
  });
  assert.equal((await lab.pulse(null, context)).status, "API_ACCEPTED_INBOX_NOT_PROVED");
  assert.equal((await lab.heartbeat(request, context)).status, 204);
  lab.setTime(lab.now() + 1000);
  status = "SEND_UNCERTAIN_STOP";
  assert.equal((await lab.pulse(null, context)).complete, false);
  assert.equal((await lab.heartbeat(request, context)).status, 503);
});

test("bounded fetch applies the shared or tighter caller deadline to external and Blob calls", async () => {
  const aborted = AbortSignal.abort();
  const spent = [];
  const fetchImpl = async (_url, init) => { spent.push(init.signal); return { ok: true }; };
  const lab = fixture({ fetchImpl, observeFreshness: async ({ fetchImpl: fetch, timeoutMs }) => {
    assert.equal(timeoutMs, 5000);
    await fetch("https://api.github.com/", { signal: aborted });
    return { status: "pending" };
  } });
  await lab.pulse(null, context);
  const blobFetch = lab.storage.calls[0].options.fetch;
  await blobFetch("https://example.test");
  assert.ok(spent.every((signal) => signal instanceof AbortSignal));
  assert.equal(spent[0].aborted, true);
  assert.equal(spent[1].aborted, false);
  assert.deepEqual(pulseConfig, { schedule: "2,17,32,47 * * * *" });
  assert.deepEqual(heartbeatConfig.rateLimit, { windowLimit: 6, windowSize: 60, aggregateBy: ["ip", "domain"] });
});

test("public reads are constrained to the two authorized origins and unauthenticated GETs", async () => {
  for (const [url, options] of [
    ["https://unrelated.example/", {}],
    ["https://solvex-ai3d.com/", { method: "POST" }],
    ["https://solvex-ai3d.com/", { headers: { Authorization: "not-an-actual-token" } }],
    ["https://api.github.com/", { headers: { Cookie: "not-actual-cookie" } }]
  ]) {
    let calls = 0;
    const lab = fixture({ fetchImpl: async () => { calls++; throw new Error("Forbidden provider call"); },
      observeFreshness: ({ fetchImpl }) => fetchImpl(url, options) });
    await assert.rejects(lab.pulse(null, context), /QA_PUBLIC_REQUEST_FORBIDDEN/);
    assert.equal(calls, 0);
  }
  assert.equal((await fixture().heartbeat(new Request(origin + HEARTBEAT_PATH + "?x=1"), context)).status, 404);
});

test("isolated installed alert and recovery QA uses a single bounded pair", async () => {
  const startedAt = Date.parse("2026-12-02T03:02:00.000Z");
  const messages = [];
  const lab = fixture({ env: { ...env, ACQ01_MONITOR_MODE: "alerts",
    ACQ01_MONITOR_QA_START: new Date(startedAt).toISOString() },
    createSender: async () => async (message) => { messages.push(message); return { accepted: true }; } });

  lab.setTime(startedAt + 5000);
  const started = await lab.pulse(null, context);
  assert.equal(started.complete, true);
  assert.equal(started.qa, "API_ACCEPTED_INBOX_NOT_PROVED");
  lab.setTime(startedAt + 6000);
  assert.equal((await lab.pulse(null, context)).qa, "QA_STAGE_ALREADY_ACCEPTED");
  lab.setTime(startedAt + 15 * 60_000 + 5000);
  assert.equal((await lab.pulse(null, context)).qa, "API_ACCEPTED_INBOX_NOT_PROVED");
  assert.equal(messages.length, 2);
  assert.ok(messages.every(m => m.fromAddress === "info@solvex-ai3d.com"
    && m.toAddress === "info@solvex-ai3d.com" && m.subject.includes("[QA-ACQ01-NETLIFY-RUNTIME]")));
  assert.match(messages[0].subject, /avvisi operativi/);
  assert.match(messages[1].subject, /rientro operativo/);
  assert.equal(lab.storage.calls.some(x => x.name === "solvex-acq01-runtime-outbox"), false);
});

test("expiry or an unaccepted QA alarm cannot cause a QA recovery to be sent", async () => {
  const startedAt = Date.parse("2026-12-02T03:02:00.000Z");
  const messages = [];
  const lab = fixture({ env: { ...env, ACQ01_MONITOR_MODE: "alerts",
    ACQ01_MONITOR_QA_START: new Date(startedAt).toISOString() },
    createSender: async () => async (message) => { messages.push(message); return { accepted: true }; } });

  lab.setTime(startedAt + 15 * 60_000 + 5000);
  assert.equal((await lab.pulse(null, context)).qa, "QA_NO_ACCEPTED_ALERT");
  assert.equal(messages.length, 0);
  lab.setTime(startedAt + 30 * 60_000);
  assert.equal((await lab.pulse(null, context)).qa, null);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].subject.includes("QA-ACQ01"), false);
});

test("the readable GET status is a separate uncached route and does not change the original probe", async () => {
  const lab = fixture();
  const statusRequest = new Request(origin + HEARTBEAT_STATUS_PATH);
  const oldHead = new Request(origin + HEARTBEAT_PATH, { method: "HEAD" });
  assert.deepEqual(heartbeatConfig.path, [HEARTBEAT_PATH, HEARTBEAT_STATUS_PATH]);

  async function checkStatus(response, marker) {
    assert.equal(response.status, 200);
    assert.equal(await response.text(), marker);
    assert.equal(response.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("netlify-cdn-cache-control"), "no-store");
    assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
  }

  await checkStatus(await lab.heartbeat(statusRequest, context), "SOLVEX_MONITOR_STALE");
  assert.equal((await lab.heartbeat(oldHead, context)).status, 503);
  await lab.pulse(null, context);
  await checkStatus(await lab.heartbeat(statusRequest, context), "SOLVEX_MONITOR_FRESH");
  const original = await lab.heartbeat(oldHead, context);
  assert.equal(original.status, 204);
  assert.equal(await original.text(), "");
  assert.equal(original.headers.get("Netlify-CDN-Cache-Control"), "public, durable, max-age=60");
  lab.setTime(lab.now() + 45 * 60_000);
  await checkStatus(await lab.heartbeat(statusRequest, context), "SOLVEX_MONITOR_STALE");
  assert.equal((await lab.heartbeat(oldHead, context)).status, 503);

  const oldGet = await lab.heartbeat(request, context);
  assert.equal(oldGet.status, 503);
  assert.equal(await oldGet.text(), "");
});

test("readable status refuses wrong method, query, origin, site, unpublished context or opt-out", async () => {
  const lab = fixture();
  for (const [invalid, caseContext] of [
    [new Request(origin + HEARTBEAT_STATUS_PATH, { method: "HEAD" }), context],
    [new Request(origin + HEARTBEAT_STATUS_PATH, { method: "POST" }), context],
    [new Request(origin + HEARTBEAT_STATUS_PATH + "?x=1"), context],
    [new Request(origin + HEARTBEAT_STATUS_PATH + "/"), context],
    [new Request("https://example.test" + HEARTBEAT_STATUS_PATH), context],
    [new Request(origin + HEARTBEAT_STATUS_PATH), { ...context, site: { id: "another-id", url: origin } }],
    [new Request(origin + HEARTBEAT_STATUS_PATH), { ...context, deploy: { ...context.deploy, published: false } }]
  ]) {
    const response = await lab.heartbeat(invalid, caseContext);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), "");
  }
  assert.deepEqual(lab.storage.calls, []);
  const off = fixture({ env: { ...env, ACQ01_MONITOR_HEARTBEAT: "no" } });
  assert.equal((await off.heartbeat(new Request(origin + HEARTBEAT_STATUS_PATH), context)).status, 404);
  assert.deepEqual(off.storage.calls, []);
});

test("unreadable Blob state cannot supply a fresh marker", async () => {
  const lab = fixture({ openStore: () => { throw new Error("unavailable"); } });
  const result = await lab.heartbeat(new Request(origin + HEARTBEAT_STATUS_PATH), context);
  assert.equal(result.status, 200);
  assert.equal(await result.text(), "SOLVEX_MONITOR_STALE");
});
