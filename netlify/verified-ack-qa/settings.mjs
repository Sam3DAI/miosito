import { createHash } from 'node:crypto';
import { createAcknowledgments, isScopeValid } from './verified-ack.mjs';

export const STAGING_SITE_ID = "c9b5c607-1d8c-480a-ad77-756de5927f7c";
export const STAGING_ORIGIN = "https://solvex-ai3d-measurement-staging.netlify.app";
const STOP_AFTER = Date.parse("2026-12-02T23:00:00.000Z");
const CONTACT_FORM = 'contact-main';
const FIXTURE_LEAD_DIGEST = "8dffd3548d768235eb74a96ebbb521136209a9cbe804b51d8d6fccc3b4151f99";

function scopeFor(context, published, now) {
  const site = context?.site;
  const deploy = context?.deploy;
  if (site?.id !== STAGING_SITE_ID || ![STAGING_ORIGIN, STAGING_ORIGIN + '/'].includes(site.url)
    || deploy?.context !== 'production' || deploy.published !== published || !/^[a-f0-9]{24}$/i.test(deploy.id)
    || deploy.id === "6acd9403e45cb211fe2be519" || !(now < STOP_AFTER)) return null;

  function authorizeScope(leadId, formName) {
    if (formName !== CONTACT_FORM || !isScopeValid(leadId, formName)) return false;
    return createHash('sha256').update(leadId.toLowerCase()).digest('hex') === FIXTURE_LEAD_DIGEST;
  }

  return {
    origin: published ? STAGING_ORIGIN : STAGING_ORIGIN.replace('https://', 'https://' + deploy.id + '--'),
    deployId: deploy.id,
    authorizeScope,
    resolveFixtureForm(leadId, submittedFormName) {
      // The signed event guarantees verification. Only the single pinned QA
      // UUID can identify the fixture when the routing field is omitted.
      if (!published || (submittedFormName !== undefined && submittedFormName !== CONTACT_FORM)) return null;
      return authorizeScope(leadId, CONTACT_FORM) ? CONTACT_FORM : null;
    }
  };
}

export function readQaSettings(context, now = Date.now()) {
  return scopeFor(context, true, now);
}

export function readQaCleanupSettings(context, now = Date.now()) {
  return scopeFor(context, false, now);
}

export async function makeQaAcknowledgments(scope) {
  // Netlify supplies the runtime credential. The test only reads/writes this deploy store.
  const { getDeployStore } = await import('@netlify/blobs');
  const store = getDeployStore({ name: 'solvex-verified-ack-qa', region: 'eu-central-1', consistency: 'strong',
    siteID: STAGING_SITE_ID, deployID: scope.deployId });
  return createAcknowledgments(store);
}
