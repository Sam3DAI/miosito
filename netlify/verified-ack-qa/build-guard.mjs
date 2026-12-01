import { STAGING_SITE_ID } from './settings.mjs';

if (process.env.SITE_ID !== STAGING_SITE_ID || process.env.CONTEXT !== 'production') {
  throw new Error('VERIFIED_ACK_QA_WRONG_BUILD_TARGET');
}
