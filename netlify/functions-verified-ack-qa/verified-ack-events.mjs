import { makeQaAcknowledgments, readQaSettings } from '../verified-ack-qa/settings.mjs';

export default {
  async formSubmitted(event) {
    // Netlify verifies the platform event signature before invoking this handler.
    const scope = readQaSettings(globalThis.Netlify?.context);
    const leadId = event?.data?.lead_id;
    const formName = event?.data?.['form-name'];
    if (!scope?.authorizeScope(leadId, formName)) return;
    try {
      const acknowledgments = await makeQaAcknowledgments(scope);
      await acknowledgments.recordPlatformVerified({ data: { lead_id: leadId, 'form-name': formName } });
    } catch {
      throw new Error('VERIFIED_ACK_QA_RECORD_FAILED');
    }
  }
};
