import { checkFreshness, planNotifications } from "./freshness.mjs";
import { OWNER_MAIL } from "./monitor-adapters.mjs";
import { PUBLIC_TARGET_PATHS } from "./public-surface.mjs";

const MAX_PENDING = 12;
const WATCHER_MAX_AGE_MS = 2 * 60 * 60_000;
const italianTime = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" });
const scopes = new Map([
  ["schedule", "GitHub Actions — esecuzione della sonda"],
  ["observer", "GitHub Actions — verifica indipendente"],
  ["watcher", "Netlify — controllo Spam"],
  ["public_site", "Sito SolveX"],
  ["public_resource", "Risorsa critica moduli"],
  ["public_forms", "Percorsi e struttura pubblica dei moduli"],
  ["public_probe", "Verifica pubblica indipendente"]
]);
const labels = new Map([
  ["missing", "nessuna esecuzione automatica rilevata"],
  ["stale", "nessuna esecuzione automatica recente"],
  ["failed", "esecuzione automatica conclusa con errore"],
  ["inactive", "workflow inattivo"],
  ["api_error", "risposta GitHub non disponibile"],
  ["shape_error", "risposta GitHub non riconosciuta"],
  ["network_error", "GitHub non raggiungibile"],
  ["rate_limited", "limite di richieste GitHub raggiunto"],
  ["timeout", "tempo di risposta GitHub superato"],
  ["healthy", "esecuzione automatica recente riuscita"],
  ["pending", "esecuzione automatica in corso"],
  ["READ_OR_PREPARE_ERROR", "errore di lettura o preparazione del recapito"],
  ["SEND_UNCERTAIN_STOP", "esito dell'invio non determinato"],
  ["BLOCKED_PENDING_RECONCILIATION", "riconciliazione necessaria prima di un nuovo invio"],
  ["WATCHER_STATUS_UNAVAILABLE", "stato dello watcher non leggibile"],
  ["WATCHER_NOT_RUNNING", "controllo Spam scaduto"],
  ["WATCHER_FRESH", "controllo Spam recente riuscito"],
  ["NO_NEW_RECORDS", "lettura del filtro Spam riuscita"],
  ["HOURLY_LIMIT_PENDING", "lettura riuscita, eventuali avvisi Spam in coda"],
  ["API_ACCEPTED_INBOX_NOT_PROVED", "verifica Spam riuscita, API mail ha accettato l'avviso"],
  ["PUBLIC_SITE_FAILED", "home non accessibile o risposta non valida"],
  ["PUBLIC_SITE_OK", "home nuovamente accessibile"],
  ["PUBLIC_RESOURCE_FAILED", "helper moduli non accessibile o risposta non valida"],
  ["PUBLIC_RESOURCE_OK", "helper moduli nuovamente accessibile"],
  ["PUBLIC_FORM_STRUCTURE_FAILED", "pagina modulo non accessibile o requisiti strutturali mancanti"],
  ["PUBLIC_FORM_STRUCTURE_OK", "verifica dei sei percorsi e delle strutture riuscita"],
  ["PUBLIC_PROBE_ERROR", "risultato della sonda indipendente non disponibile"],
  ["PUBLIC_PROBE_OK", "sonda indipendente nuovamente disponibile"]
]);
const watcherErrors = new Map([
  ["READ_OR_PREPARE_ERROR", "read_error"],
  ["SEND_UNCERTAIN_STOP", "send_uncertain"],
  ["BLOCKED_PENDING_RECONCILIATION", "send_uncertain"],
  ["WATCHER_STATUS_UNAVAILABLE", "status_unavailable"],
  ["WATCHER_NOT_RUNNING", "not_running"]
]);
const watcherHealthy = new Set(["WATCHER_FRESH", "NO_NEW_RECORDS", "HOURLY_LIMIT_PENDING", "API_ACCEPTED_INBOX_NOT_PROVED"]);
const publicLabels = new Map([
  ["public_site", ["PUBLIC_SITE_FAILED", "PUBLIC_SITE_OK"]],
  ["public_resource", ["PUBLIC_RESOURCE_FAILED", "PUBLIC_RESOURCE_OK"]],
  ["public_forms", ["PUBLIC_FORM_STRUCTURE_FAILED", "PUBLIC_FORM_STRUCTURE_OK"]]
]);

function iso(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) {
    throw new Error("ALERT_TIME_INVALID");
  }
  return value;
}

function initialState() {
  return {
    schema: 1,
    freshness: { schedule: null, observer: null },
    watcher: null,
    publicSurface: {},
    lastObservedAt: { freshness: null, watcher: null, publicSurface: null },
    pending: [],
    delivery: null,
    lastAccepted: null
  };
}

function safePaths(paths = []) {
  if (!Array.isArray(paths) || paths.length > PUBLIC_TARGET_PATHS.length
    || !paths.every((path) => PUBLIC_TARGET_PATHS.includes(path))) throw new Error("ALERT_NOTICE_PATH_INVALID");
  return [...new Set(paths)];
}

function collectNotice(notice) {
  const { scope, type, id, observation } = notice;
  if (!scopes.has(scope) || !["alert", "recovery"].includes(type)
    || typeof id !== "string" || !/^[a-z_]+\/[a-z_]+\/[0-9T:Z.\-]+\/(alert|recovery)$/.test(id)
    || id.length > 128 || !labels.has(observation.status)) {
    throw new Error("ALERT_NOTICE_INVALID");
  }
  return { id, scope, type, status: observation.status, checkedAt: iso(observation.checkedAt),
    paths: safePaths(observation.paths) };
}

// Read the watcher's separately stored state; this observer never runs the
// watcher itself and never resends its new-Spam summary.
export function classifyWatcherStatus(snapshot, clock = Date.now) {
  const now = clock();
  const checkedAt = new Date(now).toISOString();
  const state = snapshot?.data;
  if (!state) return { status: "WATCHER_NOT_RUNNING", checkedAt };
  if (state.phase === "uncertain") return { status: "SEND_UNCERTAIN_STOP", checkedAt };
  if (state.phase === "sending") {
    const lastAttemptAt = Date.parse(state.lastAttemptAt);
    if (!Number.isFinite(lastAttemptAt) || lastAttemptAt > now) return { status: "WATCHER_STATUS_UNAVAILABLE", checkedAt };
    return { status: now - lastAttemptAt >= 60_000 ? "BLOCKED_PENDING_RECONCILIATION" : "WATCHER_PENDING", checkedAt };
  }
  if (state.phase === "reading") {
    const lastCheckAt = Date.parse(state.lastCheckAt);
    if (!Number.isFinite(lastCheckAt) || lastCheckAt > now) return { status: "WATCHER_STATUS_UNAVAILABLE", checkedAt };
    return { status: now - lastCheckAt >= 60_000 ? "WATCHER_NOT_RUNNING" : "WATCHER_PENDING", checkedAt };
  }
  if (state.phase !== "idle") return { status: "WATCHER_STATUS_UNAVAILABLE", checkedAt };
  if (state.lastError) return { status: "READ_OR_PREPARE_ERROR", checkedAt };
  if (!state.lastSuccessAt) return { status: "WATCHER_NOT_RUNNING", checkedAt };
  const lastSuccessAt = Date.parse(state.lastSuccessAt);
  if (!Number.isFinite(lastSuccessAt) || lastSuccessAt > now) return { status: "WATCHER_STATUS_UNAVAILABLE", checkedAt };
  return { status: now - lastSuccessAt >= WATCHER_MAX_AGE_MS ? "WATCHER_NOT_RUNNING" : "WATCHER_FRESH", checkedAt };
}

function recordIncident(state, scope, category, observation) {
  const previous = state[scope];
  if (category === (previous?.category ?? null)) return [];
  state[scope] = category ? { category, openedAt: observation.checkedAt } : null;
  const type = category ? "alert" : "recovery";
  const incident = state[scope] ?? previous;
  return [{ id: scope + "/" + incident.category + "/" + incident.openedAt + "/" + type, scope, type, observation }];
}

export function ownerMessage(notices, qaMarker = null) {
  if (!Array.isArray(notices) || notices.length < 1 || notices.length > MAX_PENDING) {
    throw new Error("ALERT_BATCH_INVALID");
  }
  if (qaMarker !== null && (typeof qaMarker !== "string" || !/^QA-ACQ01-[A-Z0-9-]{1,48}$/.test(qaMarker))) {
    throw new Error("ALERT_QA_MARKER_INVALID");
  }
  const lines = notices.map(({ scope, type, status, checkedAt, paths }) => {
    if (!scopes.has(scope) || !labels.has(status) || !["alert", "recovery"].includes(type)) {
      throw new Error("ALERT_NOTICE_INVALID");
    }
    const observedAt = italianTime.format(new Date(iso(checkedAt)));
    const targets = safePaths(paths);
    const pathDetail = targets.length ? " Percorsi: " + targets.join(", ") + "." : "";
    return `${type === "alert" ? "Avviso" : "Rientro"} — ${scopes.get(scope)} — ${labels.get(status)} (${observedAt} Europe/Rome).${pathDetail}`;
  });
  const hasAlert = notices.some((notice) => notice.type === "alert");
  return Object.freeze({
    fromAddress: OWNER_MAIL,
    toAddress: OWNER_MAIL,
    subject: (qaMarker ? "[" + qaMarker + "] " : "") + (hasAlert ? "SolveX — avvisi operativi" : "SolveX — rientro operativo"),
    content: (qaMarker ? "Prova isolata.\n\n" : "") + lines.join("\n") + "\n\nNessun dato dei moduli è incluso.",
    mailFormat: "plaintext",
    askReceipt: "no",
    encoding: "UTF-8"
  });
}

async function observeWatcher(reader, clock) {
  if (!reader) return null;
  let observed;
  try { observed = await reader(); }
  catch { observed = { status: "WATCHER_STATUS_UNAVAILABLE" }; }
  return { status: observed?.status ?? "WATCHER_STATUS_UNAVAILABLE",
    checkedAt: iso(observed?.checkedAt ?? new Date(clock()).toISOString()) };
}

async function observePublic(reader, clock) {
  if (!reader) return null;
  try {
    const observed = await reader();
    const checkedAt = iso(observed.checkedAt);
    for (const [scope, statuses] of publicLabels) {
      const item = observed.categories[scope];
      if (item === null && scope !== "public_site") continue;
      if (!item || !statuses.includes(item.status)) throw new Error("PUBLIC_STATUS_INVALID");
      safePaths(item.paths);
    }
    return { ...observed, checkedAt };
  } catch {
    return { checkedAt: new Date(clock()).toISOString(), categories: null };
  }
}

function recordPublic(state, observation) {
  if (!observation.categories) return recordIncident(state, "public_probe", "unavailable",
    { checkedAt: observation.checkedAt, status: "PUBLIC_PROBE_ERROR" });
  const notices = recordIncident(state, "public_probe", null,
    { checkedAt: observation.checkedAt, status: "PUBLIC_PROBE_OK" });
  for (const [scope, [failed]] of publicLabels) {
    const item = observation.categories[scope];
    if (item) notices.push(...recordIncident(state, scope, item.status === failed ? "failed" : null,
      { ...item, checkedAt: observation.checkedAt }));
  }
  return notices;
}

// Use a dedicated store namespace backed by the watcher’s existing
// createBlobStateStore. Pass its owner-only prepareSender after qualification.
export async function runAlertCycle({ store, prepareSender, observeFreshness = checkFreshness,
  readWatcher, readPublic, clock = Date.now, qaMarker = null, notifyMissingSchedule = true }) {
  let snapshot = await store.read();
  let state = structuredClone(snapshot?.data ?? initialState());
  if (state.schema !== 1 || !Array.isArray(state.pending) || state.pending.length > MAX_PENDING) {
    throw new Error("ALERT_STATE_INVALID");
  }
  if (state.delivery) return { status: "RECONCILIATION_REQUIRED", phase: state.delivery.phase };

  const [freshness, watcher, publicSurface] = await Promise.all([
    observeFreshness(), observeWatcher(readWatcher, clock), observePublic(readPublic, clock)
  ]);
  const notices = [];
  const checkedAt = iso(freshness.checkedAt);
  if (!state.lastObservedAt.freshness || Date.parse(checkedAt) > Date.parse(state.lastObservedAt.freshness)) {
    const planned = planNotifications(state.freshness, freshness, { notifyMissingSchedule });
    state.freshness = planned.nextState;
    state.lastObservedAt.freshness = checkedAt;
    notices.push(...planned.notifications);
  }
  if (watcher && (!state.lastObservedAt.watcher || Date.parse(watcher.checkedAt) > Date.parse(state.lastObservedAt.watcher))) {
    if (watcherErrors.has(watcher.status) || watcherHealthy.has(watcher.status)) {
      notices.push(...recordIncident(state, "watcher", watcherErrors.get(watcher.status) ?? null, watcher));
    }
    state.lastObservedAt.watcher = watcher.checkedAt;
  }
  if (publicSurface && (!state.lastObservedAt.publicSurface
    || Date.parse(publicSurface.checkedAt) > Date.parse(state.lastObservedAt.publicSurface))) {
    state.publicSurface ??= {};
    notices.push(...recordPublic(state.publicSurface, publicSurface));
    state.lastObservedAt.publicSurface = publicSurface.checkedAt;
  }
  // Suppress any old schedule-delay notices that have never been attempted.
  const pending = notifyMissingSchedule ? state.pending
    : state.pending.filter((notice) => !notice.id.startsWith("schedule/not_running/"));
  const queued = new Map(pending.map((notice) => [notice.id, notice]));
  for (const notice of notices.map(collectNotice)) queued.set(notice.id, notice);
  if (queued.size <= MAX_PENDING) {
    state.pending = [...queued.values()];
    snapshot = await store.cas(snapshot, state);
  } else {
    // Drain the already recorded batch before accepting new observations.
    // Its checkpoints remain as they were so the next run can classify again.
    state = structuredClone(snapshot.data);
    if (pending.length !== state.pending.length) {
      state.pending = pending;
      snapshot = await store.cas(snapshot, state);
    }
  }
  if (state.pending.length === 0) return { status: "NO_TRANSITION" };

  const message = ownerMessage(state.pending, qaMarker);
  let sender;
  try { sender = await prepareSender(); }
  catch { return { status: "SENDER_PREPARATION_FAILED", queued: state.pending.length }; }
  if (typeof sender !== "function") return { status: "SENDER_PREPARATION_FAILED", queued: state.pending.length };
  const ids = state.pending.map((notice) => notice.id);
  state.delivery = { phase: "sending", ids, at: new Date(clock()).toISOString() };
  snapshot = await store.cas(snapshot, state);
  try {
    const receipt = await sender(message);
    if (receipt?.accepted !== true) throw new Error("ALERT_RECEIPT_UNCONFIRMED");
    const sendId = typeof receipt.sendId === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(receipt.sendId)
      ? receipt.sendId : null;
    await store.cas(snapshot, { ...state, pending: [], delivery: null,
      lastAccepted: { at: new Date(clock()).toISOString(), ids, sendId } });
    return { status: "API_ACCEPTED_INBOX_NOT_PROVED", count: ids.length };
  } catch {
    // Keep the durable reservation even if the uncertain marker cannot be
    // written. No other invocation may automatically repeat this POST.
    state.delivery = { ...state.delivery, phase: "uncertain" };
    try { await store.cas(snapshot, state); } catch { /* Last durable reservation stays in force. */ }
    return { status: "SEND_UNCERTAIN_STOP", count: ids.length };
  }
}
