import { createHash } from "node:crypto";

export const ACK_PATH = "/api/verified-lead-ack";
export const CLAIM_TTL_MS = 2 * 60_000;
export const RECORD_TTL_MS = 24 * 60 * 60_000;
const MAX_ENTRIES = 128;
const MAX_BODY_BYTES = 192;
const KEY = "ack-v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FORMS = new Set([
  "contact-main",
  "mini-demo-configuratori",
  "demo-configuratori-ecommerce",
  "demo-cpq-portali",
  "demo-planner-arredamento",
  "demo-automazioni-ai"
]);

export function isScopeValid(leadId, formName) {
  return typeof leadId === "string" && UUID.test(leadId) && FORMS.has(formName);
}

function digest(leadId, formName) {
  return createHash("sha256").update(formName).update("\0").update(leadId.toLowerCase()).digest("hex");
}

function readRows(data) {
  if (!Array.isArray(data) || data.length > MAX_ENTRIES || data.some((row) =>
    !row || Object.keys(row).sort().join() !== "claimUntil,claimed,digest,pruneAfter" ||
    !/^[a-f0-9]{64}$/.test(row.digest) || typeof row.claimed !== "boolean" ||
    !Number.isSafeInteger(row.claimUntil) || !Number.isSafeInteger(row.pruneAfter) ||
    row.pruneAfter <= row.claimUntil)) {
    throw new Error("ACK_STATE_INVALID");
  }
  return data;
}

export function createAcknowledgments(store, clock = Date.now) {
  async function update(change) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await store.getWithMetadata(KEY, { type: "json", consistency: "strong" });
      if (current && !current.etag) throw new Error("ACK_STATE_INVALID");
      const original = current ? readRows(current.data) : [];
      const now = clock();
      const rows = original.filter((row) => row.pruneAfter > now);
      const result = change(rows, now);
      if (!result.changed && rows.length === original.length) return result.value;
      const condition = current ? { onlyIfMatch: current.etag } : { onlyIfNew: true };
      const written = await store.setJSON(KEY, rows, condition);
      if (written.modified) {
        if (!written.etag) throw new Error("ACK_WRITE_UNCONFIRMED");
        const checked = await store.getWithMetadata(KEY, { type: "json", consistency: "strong" });
        if (!checked || checked.etag !== written.etag || JSON.stringify(checked.data) !== JSON.stringify(rows)) {
          throw new Error("ACK_WRITE_UNCONFIRMED");
        }
        return result.value;
      }
    }
    throw new Error("ACK_STATE_UNAVAILABLE");
  }

  return {
    // Invoke only from Netlify's signed formSubmitted handler. Trust is
    // established by Netlify's runtime before this handler receives the event.
    async recordPlatformVerified(event) {
      const leadId = event?.data?.lead_id;
      const formName = event?.data?.["form-name"];
      if (!isScopeValid(leadId, formName)) return false;
      const id = digest(leadId, formName);
      return update((rows, now) => {
        if (rows.some((row) => row.digest === id)) return { changed: false, value: false };
        if (rows.length >= MAX_ENTRIES) throw new Error("ACK_CAPACITY_EXCEEDED");
        rows.push({ digest: id, claimUntil: now + CLAIM_TTL_MS, pruneAfter: now + RECORD_TTL_MS, claimed: false });
        return { changed: true, value: true };
      });
    },

    async claim(leadId, formName) {
      if (!isScopeValid(leadId, formName)) return false;
      const id = digest(leadId, formName);
      return update((rows, now) => {
        const match = rows.find((row) => row.digest === id);
        if (!match || match.claimed || match.claimUntil <= now) return { changed: false, value: false };
        match.claimed = true;
        return { changed: true, value: true };
      });
    },

    // Called only for this fixture after the original staging deploy is restored.
    async deleteFixture(leadId, formName) {
      if (!isScopeValid(leadId, formName)) return false;
      const options = { type: "json", consistency: "strong" };
      const current = await store.getWithMetadata(KEY, options);
      if (current === null) return true;
      const rows = readRows(current.data);
      if (rows.length !== 1 || rows[0].digest !== digest(leadId, formName)) return false;
      await store.delete(KEY);
      return await store.getWithMetadata(KEY, options) === null;
    },

    pruneExpired() {
      return update(() => ({ changed: false }));
    }
  };
}

function response(status) {
  return new Response(null, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export function createLookup({ acknowledgments, origin, pathname = ACK_PATH, authorizeScope = () => true }) {
  return async (request) => {
    const url = new URL(request.url);
    if (url.origin !== origin || url.pathname !== pathname || url.search) return response(404);
    if (request.method !== "POST") return response(405);
    if (request.headers.get("Origin") !== origin || request.headers.get("Sec-Fetch-Site") !== "same-origin") {
      return response(403);
    }
    if (request.headers.get("Content-Type") !== "application/json") return response(415);
    const body = await readBody(request);
    if (!body || Object.keys(body).sort().join() !== "formName,leadId" ||
      !isScopeValid(body.leadId, body.formName) || !authorizeScope(body.leadId, body.formName)) {
      return response(404);
    }
    try {
      return response(await acknowledgments.claim(body.leadId, body.formName) ? 204 : 404);
    } catch {
      return response(503);
    }
  };
}
