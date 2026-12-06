'use strict';
const {onRequest} = require('firebase-functions/v2/https');
const {initializeApp} = require('firebase-admin/app');
const {getAuth} = require('firebase-admin/auth');
const {getDatabase} = require('firebase-admin/database');
const {resetPin} = require('./reset.cjs');
const {closeSchoolSession} = require('./founder-session.cjs');
const {deleteSchoolAdmin} = require('./founder-admin-deletion.cjs');
const localTest = process.env.GCLOUD_PROJECT === 'demo-edupulse' &&
  process.env.FIREBASE_DATABASE_EMULATOR_HOST === '127.0.0.1:9000' &&
  process.env.FIREBASE_AUTH_EMULATOR_HOST === '127.0.0.1:9099';
const qaProject = 'edupulse-pin-reset-qa';
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
if (localTest) {
  initializeApp({projectId:'demo-edupulse', databaseURL:'https://demo-edupulse.firebaseio.com'});
} else {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIREBASE_DATABASE_EMULATOR_HOST ||
      (projectId && ![qaProject, 'edupulse-mw'].includes(projectId)) ||
      (process.env.RENDER_SERVICE_NAME === 'edupulse-pin-reset-qa' && projectId !== qaProject)) {
    throw new Error('Unexpected Firebase project or emulator configuration.');
  }
  const target = projectId || 'edupulse-mw';
  initializeApp({projectId:target, databaseURL:'https://' + target + '-default-rtdb.asia-southeast1.firebasedatabase.app'});
}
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

exports.closeSchoolSession = onRequest({region:'asia-south1',cors:true,timeoutSeconds:60,maxInstances:2}, async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(req.method!=='POST')return res.sendStatus(405);
  const authorization=/^Bearer (\S+)$/.exec(req.get('authorization')||'');
  if(!authorization)return res.sendStatus(401);
  try{await closeSchoolSession({auth:getAuth(),db:getDatabase(),token:authorization[1],body:req.body});res.sendStatus(204);}
  catch(err){res.sendStatus(Number.isInteger(err.status)?err.status:503);}
});

exports.deleteSchoolAdmin = onRequest({region:'asia-south1',cors:true,timeoutSeconds:60,maxInstances:2}, async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(req.method!=='POST')return res.sendStatus(405);
 const authorization=/^Bearer (\S+)$/.exec(req.get('authorization')||'');
 if(!authorization)return res.sendStatus(401);
 try{await deleteSchoolAdmin({auth:getAuth(),db:getDatabase(),token:authorization[1],requestId:req.body?.requestId});res.sendStatus(204);}
 catch(err){res.sendStatus(Number.isInteger(err.status)?err.status:503);}
});
