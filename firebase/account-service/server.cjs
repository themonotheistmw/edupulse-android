'use strict';

const express = require('express');
const {resetSchoolPin,closeSchoolSession,deleteSchoolAdmin} = require('./index.cjs');

const app = express();
app.disable('x-powered-by');
app.get('/health', (req, res) => res.sendStatus(204));
app.all('/resetSchoolPin', express.json({limit: '4kb'}), resetSchoolPin);
app.all('/closeSchoolSession', express.json({limit:'256kb'}), closeSchoolSession);
app.all('/deleteSchoolAdmin', express.json({limit:'4kb'}), deleteSchoolAdmin);
app.listen(Number(process.env.PORT || 8080), process.env.HOST || '0.0.0.0');
