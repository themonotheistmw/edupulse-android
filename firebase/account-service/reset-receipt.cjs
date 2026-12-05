'use strict';

const method = 'google.cloud.identitytoolkit.v1.AccountManagementService.SetAccountInfo';
const service = 'identitytoolkit.googleapis.com';

async function lookupResetReceipt(auth, uid, lock) {
  // Only consult already-available audit data for an explicitly identified
  // service principal. Absence, redaction and ambiguous matches prove nothing.
  const principal = process.env.EDUPULSE_RESET_AUDIT_PRINCIPAL;
  const project = auth.app?.options?.projectId;
  if (!principal || !['edupulse-pin-reset-qa','edupulse-mw'].includes(project) ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST || !/^[0-9a-f-]{36}$/.test(lock.operation)) return null;
  const reason = 'edupulse-reset/' + lock.operation;
  const logName = 'projects/' + project + '/logs/cloudaudit.googleapis.com%2Fdata_access';
  const filter = [
    ['logName',logName], ['protoPayload.serviceName',service], ['protoPayload.methodName',method],
    ['protoPayload.authenticationInfo.principalEmail',principal], ['protoPayload.requestMetadata.requestAttributes.reason',reason]
  ].map(([field,value])=>field+'='+JSON.stringify(value)).join(' AND ');
  const token = (await auth.app.options.credential.getAccessToken()).access_token;
  const response = await fetch('https://logging.googleapis.com/v2/entries:list', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(5000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({resourceNames:['projects/'+project],filter,pageSize:2})
  });
  if (!response.ok) return null;
  return receiptOutcome(await response.json(), {logName,principal,reason,uid});
}

function receiptOutcome(result, {logName, principal, reason, uid}) {
  if (result.nextPageToken || result.entries?.length !== 1) return null;
  const entry = result.entries[0], data = entry.protoPayload;
  if (entry.logName !== logName || data?.['@type'] !== 'type.googleapis.com/google.cloud.audit.AuditLog' ||
      data.serviceName !== service || data.methodName !== method || data.authenticationInfo?.principalEmail !== principal ||
      data.requestMetadata?.requestAttributes?.reason !== reason || data.request?.localId !== uid) return null;
  // A successful response must identify the updated user too. A redacted or
  // missing response is insufficient, even if the log has no status field.
  if ((data.status?.code ?? 0) === 0 && data.response?.localId === uid) return 'auth_committed';
  return [7,16].includes(data.status?.code) ? 'auth_rejected' : null;
}

module.exports = {lookupResetReceipt, receiptOutcome};
