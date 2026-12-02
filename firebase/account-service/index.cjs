'use strict';
const {onRequest} = require('firebase-functions/v2/https');
const {initializeApp} = require('firebase-admin/app');
const {getAuth} = require('firebase-admin/auth');
const {getDatabase} = require('firebase-admin/database');
const {resetPin} = require('./reset.cjs');
initializeApp({databaseURL:'https://edupulse-mw-default-rtdb.asia-southeast1.firebasedatabase.app'});
exports.resetSchoolPin = onRequest({region:'asia-south1',cors:true,timeoutSeconds:30,maxInstances:2}, async (req,res) => {
  res.set('Cache-Control','no-store');
  if (req.method !== 'POST') return res.sendStatus(405);
  const authorization = /^Bearer (\S+)$/.exec(req.get('authorization') || '');
  if (!authorization) return res.sendStatus(401);
  const {uid,pin,schoolId} = req.body || {};
  try {
    await resetPin({auth:getAuth(),db:getDatabase(),token:authorization[1],uid,pin,schoolId});
    res.sendStatus(204);
  } catch (err) {
    res.sendStatus(Number.isInteger(err.status) ? err.status : 503);
  }
});
