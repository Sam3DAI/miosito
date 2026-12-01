import { ACK_PATH, createLookup } from '../verified-ack-qa/verified-ack.mjs';
import { makeQaAcknowledgments, readQaCleanupSettings, readQaSettings } from '../verified-ack-qa/settings.mjs';

export const config = { path: ['/api/verified-lead-ack', '/api/verified-lead-ack/cleanup'], method: 'POST' };

export default async function verifiedAckLookup(request, context) {
  const pathname = new URL(request.url).pathname;
  const cleanup = pathname === ACK_PATH + '/cleanup';
  // Suspend event writes before physical cleanup, which runs on the old permalink.
  const scope = cleanup ? readQaCleanupSettings(context) : readQaSettings(context);
  if (!scope) return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  let scopedRequest = false;
  const acknowledgments = {
    async claim(leadId, formName) {
      scopedRequest = true;
      const storage = await makeQaAcknowledgments(scope);
      return cleanup ? storage.deleteFixture(leadId, formName) : storage.claim(leadId, formName);
    }
  };
  const response = await createLookup({ acknowledgments, ...scope, pathname: cleanup ? ACK_PATH + '/cleanup' : ACK_PATH })(request);
  if (!scopedRequest) return response;
  const headers = new Headers(response.headers);
  headers.set('X-SolveX-QA-Deploy', scope.deployId);
  return new Response(null, { status: response.status, headers });
}
