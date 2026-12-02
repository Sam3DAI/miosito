import { makeQaAcknowledgments, readQaSettings } from '../verified-ack-qa/settings.mjs';

export default {
  async formSubmitted(event) {
    // Netlify verifies the platform event signature before invoking this handler.
    const context = globalThis.Netlify?.context;
    const scope = readQaSettings(context);
    if (!scope) {
      console.info(context?.site && context?.deploy
        ? 'VERIFIED_ACK_QA_CONTEXT_REJECTED'
        : 'VERIFIED_ACK_QA_CONTEXT_UNAVAILABLE');
      return;
    }

    const leadId = event?.data?.lead_id;
    if (typeof leadId !== 'string' || leadId === '') {
      console.info('VERIFIED_ACK_QA_LEAD_ID_MISSING');
      return;
    }

    const submittedFormName = event.data['form-name'];
    const formName = scope.resolveFixtureForm(leadId, submittedFormName);
    if (!formName) {
      console.info('VERIFIED_ACK_QA_FIXTURE_REJECTED');
      return;
    }

    console.info(submittedFormName === undefined
      ? 'VERIFIED_ACK_QA_FIXTURE_ACCEPTED_WITHOUT_FORM_FIELD'
      : 'VERIFIED_ACK_QA_FIXTURE_ACCEPTED_WITH_FORM_FIELD');
    try {
      const acknowledgments = await makeQaAcknowledgments(scope);
      const recorded = await acknowledgments.recordPlatformVerified({ data: { lead_id: leadId, 'form-name': formName } });
      console.info(recorded ? 'VERIFIED_ACK_QA_RECORDED' : 'VERIFIED_ACK_QA_ALREADY_RECORDED');
    } catch {
      throw new Error('VERIFIED_ACK_QA_RECORD_FAILED');
    }
  }
};
