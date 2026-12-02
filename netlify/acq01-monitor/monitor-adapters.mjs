import { createHash } from "node:crypto";

// State and Zoho adapters shared with the qualified watcher logic.
export const OWNER_MAIL = "info@solvex-ai3d.com";
const STATE_KEY = "state-v1";
const fail = (code) => { throw new Error(code); };
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
const secret = (env, key) => {
  if (typeof env[key] !== "string" || env[key].length < 8 || /[\r\n]/.test(env[key])) fail("MISSING_CREDENTIAL");
  return env[key];
};
export function createBlobStateStore(blobStore) {
  return {
    async read() {
      const entry = await blobStore.getWithMetadata(STATE_KEY, { type: "json", consistency: "strong" });
      if (entry === null) return null;
      if (!entry.etag || typeof entry.data !== "object" || entry.data === null) fail("STATE_READ_INVALID");
      return { etag: entry.etag, data: entry.data };
    },
    async cas(previous, data) {
      const condition = previous ? { onlyIfMatch: previous.etag } : { onlyIfNew: true };
      const result = await blobStore.setJSON(STATE_KEY, data, condition);
      if (!result.modified) fail("STATE_CONFLICT");
      // Do not trust a conditional write with no ETag or a stale read-back.
      if (!result.etag) fail("STATE_WRITE_UNCONFIRMED");
      const checked = await this.read();
      if (!checked || checked.etag !== result.etag || hash(checked.data) !== hash(data)) fail("STATE_WRITE_UNCONFIRMED");
      return checked;
    }
  };
}

async function boundedJson(fetcher, url, init, code, timeout = 4_000) {
  let response;
  try { response = await fetcher(url, { ...init, redirect: "error", signal: AbortSignal.timeout(timeout) }); }
  catch { fail(`${code}_TRANSPORT`); }
  if (!response.ok) fail(`${code}_HTTP`);
  try { return await response.json(); } catch { fail(`${code}_JSON`); }
}

export async function prepareZohoSender(accountId, env, fetcher = fetch) {
  if (!/^\d{1,30}$/.test(accountId ?? "")) fail("ZOHO_ACCOUNT_MISSING");
  const body = new URLSearchParams({ grant_type: "refresh_token",
    client_id: secret(env, "SPAM_WATCH_ZOHO_CLIENT_ID"),
    client_secret: secret(env, "SPAM_WATCH_ZOHO_CLIENT_SECRET"),
    refresh_token: secret(env, "SPAM_WATCH_ZOHO_REFRESH_TOKEN") });
  // Secrets are sent in the form body, never in a URL or an error message.
  let token = await boundedJson(fetcher, "https://accounts.zoho.eu/oauth/v2/token",
    { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }, "ZOHO_OAUTH");
  if (typeof token?.access_token !== "string" || !token.access_token || token.error) fail("ZOHO_OAUTH_INVALID");
  const accessToken = token.access_token;
  token = null;
  return async (message) => {
    if (message.toAddress !== OWNER_MAIL || message.fromAddress !== OWNER_MAIL || message.ccAddress || message.bccAddress || message.attachments) fail("RECIPIENT_FORBIDDEN");
    let result = await boundedJson(fetcher, `https://mail.zoho.eu/api/accounts/${accountId}/messages`,
      { method: "POST", headers: { Authorization: `Zoho-oauthtoken ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify(message) }, "ZOHO_SEND");
    try {
      if (result?.status?.code !== 200) fail("ZOHO_SEND_UNCONFIRMED");
      const id = result?.data?.messageId;
      return { accepted: true, sendId: validId(id) ? id : null };
    } finally { result = null; }
  };
}
