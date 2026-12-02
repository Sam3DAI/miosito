import { DomUtils, parseDocument } from "htmlparser2";

const ORIGIN = "https://solvex-ai3d.com";
const HELPER = "/js/netlify-lead-form.js";
const FORM_NAMES = new Map([
  ["/contattaci", "contact-main"],
  ["/configuratori-3d-2d", "mini-demo-configuratori"],
  ["/configuratori-ecommerce", "demo-configuratori-ecommerce"],
  ["/software-cpq-portali-commerciali", "demo-cpq-portali"],
  ["/planner-configuratori-arredamento", "demo-planner-arredamento"],
  ["/automazioni-ai-business", "demo-automazioni-ai"]
]);
export const PUBLIC_TARGET_PATHS = Object.freeze(["/", HELPER, ...FORM_NAMES.keys()]);
const HTML_MAX = 512 * 1024;
const HELPER_MAX = 32 * 1024;
const JS_MIME = new Set(["application/javascript", "text/javascript", "application/x-javascript"]);

function elements(root, matches) {
  return DomUtils.findAll((element) => matches(element.name, element.attribs), root.children);
}

function hasExpectedForm(page, name) {
  const forms = elements(page, (tag, attrs) => tag === "form" && attrs.name === name);
  if (forms.length !== 1) return false;
  const form = forms[0];
  if ((form.attribs.method ?? "").toLowerCase() !== "post"
    || !["/richiesta-ricevuta", "/richiesta-ricevuta.html"].includes(form.attribs.action)) return false;
  const fields = elements(form, (tag, attrs) => ["input", "select", "textarea"].includes(tag) && attrs.name);
  const named = (name) => fields.filter((field) => field.attribs.name === name);
  const hidden = (name, value) => named(name).length === 1 && named(name)[0].attribs.type === "hidden"
    && (value === undefined || named(name)[0].attribs.value === value);
  return hidden("form-name", form.attribs.name) && hidden("lead_id", "") && hidden("lead_source")
    && ["name", "email", "message", "privacy"].every((name) => named(name).length >= 1)
    && elements(page, (tag, attrs) => tag === "script" && attrs.src === HELPER).length > 0;
}

async function boundedBody(response, limit) {
  if (!response.body) return { issue: "EMPTY_BODY" };
  const declared = response.headers.get("content-length");
  if (declared !== null && Number(declared) > limit) {
    await response.body.cancel();
    return { issue: "BODY_LIMIT" };
  }
  const reader = response.body.getReader();
  const text = new TextDecoder();
  const parts = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        return { issue: "BODY_LIMIT" };
      }
      parts.push(text.decode(value, { stream: true }));
    }
    parts.push(text.decode());
    const body = parts.join("");
    return body.trim() ? { body } : { issue: "EMPTY_BODY" };
  } finally {
    reader.releaseLock();
  }
}

async function check(path, fetchImpl, timeoutMs) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const isHelper = path === HELPER;
    const response = await fetchImpl(ORIGIN + path, {
      method: "GET", credentials: "omit", redirect: "error", cache: "no-store",
      referrerPolicy: "no-referrer", signal,
      headers: { Accept: isHelper ? "text/javascript, application/javascript" : "text/html" }
    });
    const type = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (response.status !== 200 || (isHelper ? !JS_MIME.has(type) : type !== "text/html")) {
      await response.body?.cancel();
      return { path, issue: response.status !== 200 ? "HTTP_RESPONSE" : "MEDIA_TYPE" };
    }
    const result = await boundedBody(response, isHelper ? HELPER_MAX : HTML_MAX);
    if (result.issue) return { path, issue: result.issue };
    if (isHelper) return { path, issue: result.body.includes("window.SolveXNetlifyLead =") ? null : "HELPER_CONTRACT" };
    const page = parseDocument(result.body);
    const links = elements(page, (tag, attrs) => tag === "link" && (attrs.rel ?? "").split(/\s+/).includes("canonical"));
    const expected = path === "/" ? [ORIGIN, ORIGIN + "/"] : [ORIGIN + path];
    if (links.length !== 1 || !expected.includes(links[0].attribs.href)) return { path, issue: "CANONICAL_MISMATCH" };
    if (path !== "/" && !hasExpectedForm(page, FORM_NAMES.get(path))) return { path, issue: "FORM_STRUCTURE" };
    return { path, issue: null };
  } catch {
    return { path, issue: signal.aborted ? "REQUEST_TIMEOUT" : "NETWORK_OR_RESPONSE_ERROR" };
  }
}

// One GET per target, with no redirects, fallback paths, POST or credentials.
// If no target can be read, a site-level alert covers the correlated failure;
// resource/form incidents remain open but can only recover on their own evidence.
export async function checkPublicSurface({ fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 5_000 } = {}) {
  const rows = await Promise.all(PUBLIC_TARGET_PATHS.map((path) => check(path, fetchImpl, timeoutMs)));
  const [home, helper, ...forms] = rows;
  const allUnreachable = rows.every((row) => row.issue && ["HTTP_RESPONSE", "REQUEST_TIMEOUT", "NETWORK_OR_RESPONSE_ERROR"].includes(row.issue));
  const failedForms = forms.filter((row) => row.issue);
  return {
    checkedAt: new Date(now()).toISOString(),
    categories: {
      public_site: { status: home.issue ? "PUBLIC_SITE_FAILED" : "PUBLIC_SITE_OK", paths: home.issue ? ["/"] : [] },
      public_resource: allUnreachable ? null : { status: helper.issue ? "PUBLIC_RESOURCE_FAILED" : "PUBLIC_RESOURCE_OK", paths: helper.issue ? [HELPER] : [] },
      public_forms: allUnreachable ? null : { status: failedForms.length ? "PUBLIC_FORM_STRUCTURE_FAILED" : "PUBLIC_FORM_STRUCTURE_OK",
        paths: failedForms.map((row) => row.path) }
    },
    issues: rows.filter((row) => row.issue)
  };
}
