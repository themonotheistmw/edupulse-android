'use strict';

// The Admin connection intentionally cannot be used for these multi-path
// writes: the database must compare ownership *at commit time* on the server.
async function guardedBatch(auth, actor, uid, operation, changes) {
  const {initializeApp, deleteApp} = require('firebase-admin/app');
  const {getDatabase} = require('firebase-admin/database');
  const {randomUUID} = require('node:crypto');
  const app = initializeApp({...auth.app.options, databaseAuthVariableOverride:{
    uid:actor, token:{edupulseResetTarget:uid, edupulseResetOperation:operation}
  }}, 'pin-batch-' + randomUUID());
  try {
    await getDatabase(app).ref().update(changes);
  } finally {
    await deleteApp(app).catch(() => {});
  }
}

module.exports = {guardedBatch};
