'use strict';
const { getCache } = require('@vercel/functions');
const { createHash } = require('node:crypto');
const handle = require('../lib/clip/clipboard');
const hash = key => createHash('sha256').update(key).digest('hex');

module.exports = function handler(req,res) {
  const query = req.query || {};
  const root = 'https://' + req.headers.host;
  return handle(req, res, {
    store: getCache({namespace:'kwtext1', keyHashFunction:hash}),
    root, name: query.note || '',
    client: req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress || ''
  });
};
