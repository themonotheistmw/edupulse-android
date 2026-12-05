'use strict';

const method = 'google.cloud.identitytoolkit.v1.AccountManagementService.SetAccountInfo';
const service = 'identitytoolkit.googleapis.com';

function requestReason(operation) {
  return 'EduPulse reset ' + operation.replace(/-/g, '');
}

async function lookupResetReceipt(auth, uid, lock) {
  const principal = process.env.EDUPULSE_RESET_AUDIT_PRINCIPAL;
  const project = auth.app?.options?.projectId;
  if (!principal || !['edupulse-pin-reset-qa', 'edupulse-mw'].includes(project) ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(lock.operation)) return null;

  const legacy = 'edupulse-reset/' + lock.operation;
  const reasons = lock.protocol === 2 ? [Buffer.from(legacy).toString('base64'), legacy] : [requestReason(lock.operation)];
  const logName = 'projects/' + project + '/logs/cloudaudit.googleapis.com%2Fdata_access';
  const reasonField = 'protoPayload.requestMetadata.requestAttributes.reason';
  const filter = [
    ['logName',logName], ['protoPayload.serviceName',service], ['protoPayload.methodName',method],
    ['protoPayload.authenticationInfo.principalEmail',principal]
  ].map(([field,value]) => field + '=' + JSON.stringify(value));
  filter.push('(' + reasons.map(reason => reasonField + '=' + JSON.stringify(reason)).join(' OR ') + ')');

  const token = (await auth.app.options.credential.getAccessToken()).access_token;
  const signal = AbortSignal.timeout(5000);
  const entries = [];
  const seenTokens = new Set();
  let pageToken;
  for (let page = 0; page < 12; page++) {
    const response = await fetch('https://logging.googleapis.com/v2/entries:list', {
      method:'POST', redirect:'error', signal,
      headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'},
      body:JSON.stringify({resourceNames:['projects/' + project], filter:filter.join(' AND '), orderBy:'timestamp desc', pageSize:2, pageToken})
    });
    if (!response.ok) return null;
    const result = await response.json();
    if (result.entries != null && !Array.isArray(result.entries)) return null;
    entries.push(...(result.entries || []));
    if (entries.length > 1) return null;
    if (!result.nextPageToken) return receiptOutcome({entries}, {logName, principal, reasons, uid});
    pageToken = result.nextPageToken;
    if (typeof pageToken !== 'string' || seenTokens.has(pageToken)) return null;
    seenTokens.add(pageToken);
  }
  return null;
}

function receiptOutcome(result, {logName, principal, reasons, uid}) {
  if (result.nextPageToken || result.entries?.length !== 1) return null;
  const entry = result.entries[0], data = entry?.protoPayload;
  if (entry?.logName !== logName || data?.['@type'] !== 'type.googleapis.com/google.cloud.audit.AuditLog' ||
      data.serviceName !== service || data.methodName !== method || data.authenticationInfo?.principalEmail !== principal ||
      !reasons.includes(data.requestMetadata?.requestAttributes?.reason) || data.request?.localId !== uid) return null;
  if ((data.status?.code ?? 0) === 0 && data.response?.localId === uid) return 'auth_committed';
  return [7,16].includes(data.status?.code) ? 'auth_rejected' : null;
}

module.exports = {lookupResetReceipt, receiptOutcome, requestReason};
