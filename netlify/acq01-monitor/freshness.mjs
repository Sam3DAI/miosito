import { pathToFileURL } from 'node:url';

const repository = 'Sam3DAI/miosito';
const workflowId = 437203594;
const branch = 'main';
const workflowPath = '.github/workflows/solvex-public-health.yml';
const apiUrl = 'https://api.github.com/repos/' + repository + '/actions/workflows/' + workflowId;
const maxAgeMinutes = 45;
const activeRunStatuses = new Set(['queued', 'in_progress', 'requested', 'waiting', 'pending']);
const completedConclusions = new Set([
  'success', 'failure', 'neutral', 'cancelled', 'skipped', 'timed_out', 'action_required', 'stale',
  'startup_failure'
]);

class ObservationError extends Error {
  constructor(status, details = {}) {
    super(status);
    this.status = status;
    this.details = details;
  }
}

function retryAt(headers, nowMs) {
  const retryAfter = headers.get('retry-after');
  if (retryAfter !== null) {
    const value = /^\d+$/.test(retryAfter) ? nowMs + Number(retryAfter) * 1000 : Date.parse(retryAfter);
    if (Number.isFinite(value) && value >= nowMs && value < 8.64e15) return new Date(value).toISOString();
  }
  const reset = Number(headers.get('x-ratelimit-reset')) * 1000;
  return reset >= nowMs && reset < 8.64e15 ? new Date(reset).toISOString() : null;
}

async function githubJson(fetchImpl, url, stage, timeoutMs, now) {
  const signal = AbortSignal.timeout(timeoutMs);
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'SolveX-ACQUISIZIONE-01-freshness',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      signal
    });
  } catch {
    throw new ObservationError(signal.aborted ? 'timeout' : 'network_error', { stage });
  }
  if (!response.ok) {
    const httpStatus = response.status;
    const rateLimited = httpStatus === 429 || (httpStatus === 403
      && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')));
    if (rateLimited) {
      throw new ObservationError('rate_limited', {
        stage, httpStatus, retryAt: retryAt(response.headers, now())
      });
    }
    throw new ObservationError('api_error', { stage, httpStatus });
  }
  try {
    return await response.json();
  } catch (error) {
    const status = signal.aborted ? 'timeout' : (error instanceof SyntaxError ? 'shape_error' : 'network_error');
    throw new ObservationError(status, { stage });
  }
}

function compareRunTime(a, b) {
  return a.createdMs - b.createdMs || a.run.id - b.run.id;
}

function runDetails(candidate) {
  const { run, createdMs } = candidate;
  return {
    id: run.id,
    url: 'https://github.com/' + repository + '/actions/runs/' + run.id,
    headSha: typeof run.head_sha === 'string' ? run.head_sha : null,
    createdAt: new Date(createdMs).toISOString(),
    status: run.status,
    conclusion: run.conclusion
  };
}

function scheduleSummary(body, checkedAt) {
  if (!Number.isSafeInteger(body?.total_count) || body.total_count < 0 || !Array.isArray(body.workflow_runs)
      || (body.total_count > 0 && body.workflow_runs.length === 0)
      || body.workflow_runs.length > body.total_count) {
    throw new ObservationError('shape_error', { stage: 'runs' });
  }

  const candidates = [];
  for (const run of body.workflow_runs) {
    if (typeof run?.event !== 'string' || typeof run.head_branch !== 'string') {
      throw new ObservationError('shape_error', { stage: 'runs' });
    }
    if (run.event !== 'schedule' || run.head_branch !== branch) continue;

    const createdMs = Date.parse(run.created_at);
    const validConclusion = run.status === 'completed'
      ? completedConclusions.has(run.conclusion)
      : activeRunStatuses.has(run.status) && run.conclusion === null;
    if (run.workflow_id !== workflowId || !Number.isSafeInteger(run.id) || run.id <= 0
        || !validConclusion || typeof run.created_at !== 'string'
        || !Number.isFinite(createdMs) || createdMs > checkedAt) {
      throw new ObservationError('shape_error', { stage: 'runs' });
    }
    candidates.push({ run, createdMs });
  }

  candidates.sort((a, b) => compareRunTime(b, a));
  if (candidates.length === 0) return { status: 'missing' };
  const latest = candidates[0];
  const maxAgeMs = maxAgeMinutes * 60_000;
  const latestAgeMs = checkedAt - latest.createdMs;
  if (latestAgeMs >= maxAgeMs) {
    return { status: 'stale', reason: 'no_recent_scheduled_run', ageMs: latestAgeMs, nativeRun: runDetails(latest) };
  }

  const completed = candidates.find(({ run }) => run.status === 'completed');
  if (completed) {
    const ageMs = checkedAt - completed.createdMs;
    const nativeRun = runDetails(completed);
    const pending = completed === latest ? {} : { pendingRun: runDetails(latest) };
    if (ageMs >= maxAgeMs) {
      return { status: 'stale', reason: 'no_recent_completion', ageMs, nativeRun, ...pending };
    }
    return { status: completed.run.conclusion === 'success' ? 'healthy' : 'failed', ageMs, nativeRun, ...pending };
  }

  const ageMs = checkedAt - candidates[candidates.length - 1].createdMs;
  const nativeRun = runDetails(latest);
  if (ageMs >= maxAgeMs) return { status: 'stale', reason: 'no_recent_completion', ageMs, nativeRun };
  return { status: 'pending', ageMs: latestAgeMs, nativeRun };
}

export async function checkFreshness({
  fetchImpl = globalThis.fetch,
  now = Date.now,
  timeoutMs = 8000
} = {}) {
  const summary = { repository, workflowId, branch, maxAgeMinutes };
  try {
    const workflow = await githubJson(fetchImpl, apiUrl, 'workflow', timeoutMs, now);
    if (workflow?.id !== workflowId || workflow.path !== workflowPath
        || typeof workflow.state !== 'string' || !/^(active|deleted|disabled_\w+)$/.test(workflow.state)) {
      throw new ObservationError('shape_error', { stage: 'workflow' });
    }
    summary.workflowState = workflow.state;
    if (workflow.state !== 'active') {
      return { ...summary, checkedAt: new Date(now()).toISOString(), status: 'inactive' };
    }
    const query = new URLSearchParams({ event: 'schedule', branch, per_page: '10' });
    const runs = await githubJson(fetchImpl, apiUrl + '/runs?' + query, 'runs', timeoutMs, now);
    const checkedAt = now();
    return { ...summary, checkedAt: new Date(checkedAt).toISOString(), ...scheduleSummary(runs, checkedAt) };
  } catch (error) {
    if (!(error instanceof ObservationError)) throw error;
    return {
      ...summary, checkedAt: new Date(now()).toISOString(), status: error.status, ...error.details
    };
  }
}

const scheduleFaults = new Map([
  ['missing', 'not_running'], ['stale', 'not_running'], ['failed', 'failed'], ['inactive', 'inactive']
]);
const observerFaults = new Set(['api_error', 'shape_error', 'network_error', 'timeout', 'rate_limited']);

function updateIncident(nextState, notifications, scope, category, observation) {
  const previous = nextState[scope];
  if (previous?.category === category || (!previous && category === null)) return;

  if (category === null) {
    nextState[scope] = null;
    notifications.push({
      type: 'recovery',
      scope,
      id: scope + '/' + previous.category + '/' + previous.openedAt + '/recovery',
      observation
    });
    return;
  }
  const openedAt = observation.checkedAt;
  nextState[scope] = { category, openedAt };
  notifications.push({
    type: 'alert',
    scope,
    id: scope + '/' + category + '/' + openedAt + '/alert',
    observation
  });
}

// Persist the returned state and notices together, then deliver pending notices using their IDs.
// An observation failure does not resolve an outstanding schedule incident.
export function planNotifications(previousState, observation, { notifyMissingSchedule = true } = {}) {
  if (!observerFaults.has(observation.status) && !scheduleFaults.has(observation.status)
      && observation.status !== 'pending' && observation.status !== 'healthy') {
    throw new TypeError('Invalid freshness observation status.');
  }
  const nextState = { schedule: previousState?.schedule ?? null, observer: previousState?.observer ?? null };
  const notifications = [];
  const scheduleFault = scheduleFaults.get(observation.status) ?? null;
  if (!notifyMissingSchedule && nextState.schedule?.category === 'not_running') nextState.schedule = null;
  if (observerFaults.has(observation.status)) {
    updateIncident(nextState, notifications, 'observer', 'unavailable', observation);
  } else {
    updateIncident(nextState, notifications, 'observer', null, observation);
    if (observation.status !== 'pending' && (notifyMissingSchedule || scheduleFault !== 'not_running')) {
      updateIncident(nextState, notifications, 'schedule', scheduleFault, observation);
    }
  }
  return { nextState, notifications };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const observation = await checkFreshness();
  console.log(JSON.stringify(observation, null, 2));
  process.exitCode = observation.status === 'healthy' ? 0 : 1;
}
