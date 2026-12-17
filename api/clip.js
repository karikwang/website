'use strict';
const {getCache} = require('@vercel/functions');
const {createHash, randomInt} = require('node:crypto');
const {clean} = require('../clip-assets/wire.js');

const IDLE = 900000, SIGNAL = 40000;
const hash = s => createHash('sha256').update(s).digest('hex');
const token = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const first = ('red blue lime pink mint gold plum rose gray jade ink snow aqua sky navy sand fern rust kiwi teal ' +
  'big tiny mini tall deep high low flat thin wide slim fast slow hot warm cold cool dry wet new old ' +
  'soft loud calm shy kind wild free good nice fine glad pure safe easy even happy magic lucky neat busy ' +
  'rich wise fair late lazy swift light brave smart sweet bold quiet still hazy sunny clear foggy misty dark ' +
  'pale clean fresh round small crisp mild open young merry quick cozy snowy windy rainy vivid grand').split(' ');
const last = ('cat dog fox bear wolf fish frog bird bee ant owl duck swan crab seal bat hen rat pig goat cow ape ' +
  'yak deer mole hare kite dove crow panda otter tiger lion koala mouse whale zebra snail eagle horse sheep ' +
  'pine oak leaf tree seed fern pear peach apple lemon grape lime plum berry nut bean corn pea rice cake pie ' +
  'milk tea cup soup egg toast jam bread honey ice salt mint candy bun taco chip pizza ' +
  'sun moon star sky sea bay lake pond wave rain wind snow fire hill rock sand path field cloud river coast ' +
  'ship boat sail car bus van bike road park home room door lamp desk pen key bell box bag book note page ' +
  'hat cap sock shoe coat ring ball drum horn song map coin gem flag arch tent barn nest town train').split(' ');
const pick = list => list[randomInt(list.length)];

// The server sees only short-lived connection metadata. The owner holds the
// document and authenticates guests after WebRTC has established the channel.
module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  const reply = (status, data={}) => res.status(status).json(data);
  if (req.method !== 'POST') return reply(405);
  if (req.headers.origin !== 'https://' + req.headers.host ||
      req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return reply(403);
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '') ||
      Number(req.headers['content-length']) > 18000) return reply(400);
  try {
    const b = req.body || {};
    const {op,room,secret,id,remaining} = b;
    if (!token(secret) || Object.keys(b).some(k=>!['op','room','secret','id','sdp','remaining'].includes(k))) return reply(400);
    const cache = getCache({namespace:'kwclip1',keyHashFunction:hash});
    const key = hash(secret);
    const now = Date.now();
    if (op === 'create') {
      const source = 'burst:' + hash((req.headers['x-vercel-forwarded-for']||req.socket.remoteAddress||'') + Math.floor(now/60000));
      const count = Number(await cache.get(source)) || 0;
      if (count>=25) return reply(429);
      await cache.set(source, count + 1, {ttl:65});
      for (let n=0;n<8;n++) {
        const name = pick(first) + '-' + pick(last);
        if (await cache.get('room:'+name)) continue;
        await cache.set('room:'+name, {key,until:now+IDLE}, {ttl:900});
        return reply(200,{room:name});
      }
      return reply(503);
    }
    if (typeof room!=='string' || !/^[a-z]{2,5}-[a-z]{2,5}$/.test(room)) return reply(400);
    const slot = 'room:'+room;
    const record = await cache.get(slot);
    if (!record || record.until<=now) return reply(410);
    const queue = 'queue:' + record.key;
    const liveOffers = async () => ((await cache.get(queue)) || []).filter(o=>o.until>now);
    const answer = ticket => 'answer:' + record.key + ':' + ticket;
    if (op === 'offer') {
      const sdp = clean(b.sdp,true);
      if (!sdp) return reply(400);
      const entries = await liveOffers();
      if (!entries.some(o=>o.id===key)) {
        if (entries.length >= 8) return reply(429);
        entries.push({id:key,sdp,until:now+SIGNAL});
        await cache.set(queue,entries,{ttl:40});
      }
      return reply(200);
    }
    if (op === 'take') {
      const result = await cache.get(answer(key));
      return reply(200, result && result.until>now ? {sdp:result.sdp} : {});
    }
    if (key!==record.key) return reply(403);
    if (op === 'end') {
      await Promise.all([cache.delete(slot),cache.delete(queue)]);
      return reply(200);
    }
    if (op === 'answer') {
      const sdp = clean(b.sdp,true);
      if (!sdp || !token(id)) return reply(400);
      const entries = await liveOffers();
      if (!entries.some(o=>o.id===id)) return reply(409);
      await cache.set(answer(id),{sdp,until:now+SIGNAL},{ttl:40});
      // A guest retries a pending offer if two writers race on the queue.
      await cache.set(queue,entries.filter(o=>o.id!==id),{ttl:40});
      return reply(200);
    }
    if (op !== 'poll' || !Number.isSafeInteger(remaining) || remaining<1 || remaining>IDLE) return reply(400);
    if (now+remaining>record.until+1500) {
      await cache.set(slot,{key,until:now+remaining},{ttl:Math.ceil(remaining/1000)});
    }
    const entries = await liveOffers();
    return reply(200,{offers:entries.map(({id,sdp})=>({id,sdp}))});
  } catch {
    return reply(503);
  }
};
