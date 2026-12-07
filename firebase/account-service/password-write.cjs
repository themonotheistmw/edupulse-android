'use strict';

const http = require('node:http');
const https = require('node:https');
const {requestReason} = require('./reset-receipt.cjs');

// updateUser() also fetches the resulting profile. Only a response from the
// password mutation itself can establish that this particular write was refused.
async function preparePasswordWrite(auth) {
  const {projectId, credential} = auth.app.options;
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  let endpoint, token;
  if (emulator) {
    if (projectId !== 'demo-edupulse' || emulator !== '127.0.0.1:9099' ||
        process.env.FIREBASE_DATABASE_EMULATOR_HOST !== '127.0.0.1:9000') {
      throw Error('Unexpected Auth emulator configuration.');
    }
    endpoint = 'http://' + emulator + '/identitytoolkit.googleapis.com';
    token = 'owner';
  } else {
    if (!['edupulse-mw', 'edupulse-pin-reset-qa'].includes(projectId)) throw Error('Unexpected Auth project.');
    endpoint = 'https://identitytoolkit.googleapis.com';
    token = (await credential.getAccessToken()).access_token;
    if (!token) throw Error('Reset service authorization unavailable.');
  }
  const url = new URL(endpoint + '/v1/projects/' + projectId + '/accounts:update');
  return (uid, pin, operation) => sendPassword(url, token, uid, pin, operation);
}

function sendPassword(url, token, uid, pin, operation) {
  const transport = url.protocol === 'https:' ? https : http;
  const payload = JSON.stringify({localId:uid, password:pin});
  return new Promise((resolve, reject) => {
    // Exactly one POST. Never follow a redirect, retry the mutation, or return
    // provider messages that might contain submitted account information.
    const req = transport.request(url, {
      method:'POST', agent:false, signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json',
        'Content-Length':Buffer.byteLength(payload), 'X-Goog-Request-Reason':requestReason(operation)}
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('error', () => reject(Error('Password update outcome unavailable.')));
      res.on('data', chunk => {
        body += chunk;
        if (body.length > 16384) req.destroy(Error('Unexpected Auth response.'));
      });
      res.on('end', () => {
        let result;
        try { result = JSON.parse(body); } catch { /* An incomplete response proves no outcome. */ }
        if (res.statusCode === 200 && result?.localId === uid) return resolve();
        const failure = Error('Password update could not be confirmed.');
        const code = result?.error?.status;
        const message = result?.error?.message;
        const reason = typeof message === 'string' ? message.split(' : ')[0] : '';
        if (message != null && typeof message !== 'string') return reject(failure);
        if ((res.statusCode === 403 && (code === 'PERMISSION_DENIED' || ['INSUFFICIENT_PERMISSION','PERMISSION_DENIED'].includes(reason))) ||
            (res.statusCode === 401 && code === 'UNAUTHENTICATED') ||
            (res.statusCode === 400 && ['USER_NOT_FOUND','INVALID_PASSWORD','WEAK_PASSWORD','PASSWORD_DOES_NOT_MEET_REQUIREMENTS'].includes(reason)) ||
            (res.statusCode === 429 && code === 'RESOURCE_EXHAUSTED')) {
          failure.noPasswordWrite = true;
          failure.status = res.statusCode === 429 ? 429 : res.statusCode === 400 ? 400 : 503;
        }
        reject(failure);
      });
    });
    req.on('error', () => reject(Error('Password update outcome unavailable.')));
    req.end(payload);
  });
}

module.exports = {preparePasswordWrite, sendPassword};
