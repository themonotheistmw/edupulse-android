'use strict';

const express = require('express');
const {resetSchoolPin,closeSchoolSession,deleteSchoolAdmin,recoverSchoolAdminDeletion,beginInstallation,finishInstallation,migrateSchool,restoreMissingSchool} = require('./index.cjs');

const app = express();
app.disable('x-powered-by');
app.get('/health', (req, res) => res.sendStatus(204));
app.get('/installationHealth', (req,res)=>res.set('Cache-Control','no-store').set('Access-Control-Allow-Origin','*').sendStatus(204));
app.all('/resetSchoolPin', express.json({limit: '4kb'}), resetSchoolPin);
app.all('/closeSchoolSession', express.json({limit:'256kb'}), closeSchoolSession);
app.all('/deleteSchoolAdmin', express.json({limit:'4kb'}), deleteSchoolAdmin);
app.all('/recoverSchoolAdminDeletion',express.json({limit:'4kb'}),recoverSchoolAdminDeletion);
app.all('/beginInstallation', express.json({limit:'4kb'}), beginInstallation);
app.all('/finishInstallation', express.json({limit:'4kb'}), finishInstallation);
app.all('/migrateSchool', express.json({limit:'4kb'}), migrateSchool);
app.all('/restoreMissingSchool',express.json({limit:'5mb'}),restoreMissingSchool);
app.listen(Number(process.env.PORT || 8080), process.env.HOST || '0.0.0.0');
