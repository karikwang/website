'use strict';
const {randomBytes, createHash, scrypt, timingSafeEqual} = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
const names = require('./names');
const page = require('./pages');
const IDLE = 900;
const random = () => randomBytes(24).toString('hex');
const hash = s => createHash('sha256').update(s).digest('hex');
const token = s => typeof s === 'string' && /^[a-f0-9]{48}$/.test(s);
const compare = (left,right) => token(left) && token(right) &&
  timingSafeEqual(Buffer.from(left,'hex'),Buffer.from(right,'hex'));
const expired = '剪贴板已失效，或链接有误。';
const busy = '暂时无法保存或读取，请稍后重试。';
const blocked = '操作过于频繁，请稍后重试。';
const textOf = input => typeof input === 'string' ? input.replace(/\r\n?/g,'\n') : '';
const locks = new Map();

// Serialize requests for the same note within one running process. The form
// revision also prevents an old editing page from overwriting a newer save.
async function serial(key, work) {
  const prev = locks.get(key);
  let release;
  const next = new Promise(resolve => { release = resolve; });
  locks.set(key, next);
  if (prev) await prev;
  try { return await work(); }
  finally {
    release();
    if (locks.get(key) === next) locks.delete(key);
  }
}

async function makeLock(password) {
  const salt = random();
  const digest = (await derive(password, salt, 24)).toString('hex');
  return {salt, digest, access:random()};
}

module.exports = async function handle(req, res, {store, root, name='', client}) {
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('Pragma','no-cache');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
  res.setHeader('Content-Security-Policy',"default-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:");
  const send = (html, code=200) => {
    res.statusCode = code;
    res.end(req.method==='HEAD' ? '' : html);
  };
  const fail = (code, message, draft) => send(page.status(message,draft),code);
  const redirect = where => {
    res.setHeader('Location',where);
    send('<a href="'+where+'">打开 '+page.title+'</a>',303);
  };
  const post = req.method === 'POST';
  if (!post && req.method!=='GET' && req.method!=='HEAD') return fail(405,'不支持这个操作。');
  const headers = req.headers;
  if (post) {
    // Old browsers may omit Origin and Sec-Fetch-Site. Updates also need
    // a random, per-revision hidden value and the appropriate access rights.
    if ((headers.origin && headers.origin !== root) ||
        (headers['sec-fetch-site'] && !['same-origin','none'].includes(headers['sec-fetch-site']))) {
      return fail(403,'请在本站打开剪贴板后再提交。');
    }
    if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(headers['content-type']||'')) {
      return fail(415,'页面已更新，请打开新版剪贴板。');
    }
    if (+headers['content-length'] > 620000) return fail(413,'文字太长，请分段保存。');
  }
  let draft;
  try {
    const form = post ? req.body || {} : {};
    if (post && Object.values(form).some(value => typeof value !== 'string')) return fail(400,'表单有误，请重试。');
    const {op, password=''} = form;
    if (post && op==='save') {
      draft = textOf(form.text);
      if (draft.length>60000) return fail(413,'文字不能超过 6 万个字符。',draft);
    }
    if (password.length>128) return fail(400,'密码最多 128 个字符。',draft);
    const limited = async (scope,max,seconds=60) => {
      const key = 'limit:'+hash(scope+':'+client+':'+Math.floor(Date.now()/(seconds*1000)));
      const n = Number(await store.get(key))||0;
      if (n >= max) return true;
      await store.set(key,n+1,{ttl:seconds+1});
      return false;
    };
    const issue = (id,value) => {
      const secure = root.startsWith('https://') ? '; Secure' : '';
      res.setHeader('Set-Cookie','clip_'+id+'='+value+'; Path=/'+id+'; HttpOnly; SameSite=Lax'+secure);
    };
    const save = async (slot, record) => {
      const next = {...record, until: Date.now()+IDLE*1000};
      await store.set(slot,next,{ttl:IDLE});
      // Never confirm a write the store did not actually accept.
      const check = await store.get(slot);
      if (!check || check.version!==next.version) throw Error('Write not confirmed');
    };
    if (!name) {
      if (post) return fail(405,'请打开新版剪贴板。');
      if (req.method==='HEAD') return send('');
      if (await limited('create',20)) return fail(429,blocked);
      const owner = random();
      for (let i=0; i<8; i++) {
        const id = names.shortName();
        const created = await serial(id,async()=>{
          if (await store.get('note:'+id)) return false;
          await save('note:'+id,{owner:hash(owner),lock:null,version:random(),text:''});
          return true;
        });
        if (!created) continue;
        issue(id,owner);
        return redirect('/'+id);
      }
      return fail(503,busy,draft);
    }
    if (!names.valid(name)) return fail(404,expired);
    return await serial(name,async()=>{
      const slot = 'note:'+name;
      const record = await store.get(slot);
      if (!record || record.until<=Date.now()) {
        if (await limited('missing',35)) return fail(429,blocked);
        return fail(410,expired,draft);
      }
      const cookie = (headers.cookie||'').split(/;\s*/).find(c=>c.startsWith('clip_'+name+'=')) || '';
      const key = cookie.slice(cookie.indexOf('=')+1);
      const owner = token(key) && hash(key)===record.owner;
      const lock = record.lock;
      const authorized = owner || !lock || compare(key,lock.access);
      const touch = async () => {
        if (req.method==='HEAD') return;
        // No background polling. Only explicit reads, unlocks and edits renew.
        if (record.until <= Date.now()) throw Error('Expired');
        await store.set(slot,{...record,until:Date.now()+IDLE*1000},{ttl:IDLE});
      };
      if (post && op==='unlock') {
        if (authorized) return redirect('/'+name);
        if (await limited('unlock:'+name,8,300) || await limited('unlock',25)) return fail(429,blocked);
        const digest = (await derive(password,lock.salt,24)).toString('hex');
        if (!compare(digest,lock.digest)) return send(page.unlock(name,'密码不正确，请重新输入。'),403);
        await touch();
        issue(name,lock.access);
        return send(page.read(name,record,root,false));
      }
      if (!authorized) {
        if (draft) return fail(403,'访问权限已更改，请重新打开链接。',draft);
        return send(page.unlock(name));
      }
      if (!post || op==='edit' || op==='confirm') {
        if (op==='confirm') {
          if (!owner) return fail(403,'只有创建者可以销毁。');
          return send(page.confirm(name,record));
        }
        await touch();
        if (!record.text || op==='edit') return send(page.edit(name,record,root,owner));
        return send(page.read(name,record,root,owner));
      }
      if (!['save','destroy'].includes(op)) return fail(400,'操作无效。');
      if (!compare(form.version,record.version)) return fail(409,'另一台设备已保存新版。请复制草稿后重新打开链接。',draft);
      if (op==='destroy') {
        if (!owner) return fail(403,'只有创建者可以销毁。');
        await store.delete(slot);
        if (await store.get(slot)) return fail(503,'未能销毁，请重试。');
        return send(page.status('剪贴板已销毁，链接已失效。'));
      }
      if (!draft.trim()) return send(page.edit(name,record,root,owner,'请先输入文字。',draft),400);
      if (!owner && (password || form.remove)) return fail(403,'只有创建者可以设置密码。',draft);
      if (form.remove && password) return send(page.edit(name,record,root,owner,'移除密码时请留空密码栏。',draft),400);
      if (await limited('save',45)) return fail(429,blocked,draft);
      const updated = password ? await makeLock(password) : form.remove==='1' ? null : lock;
      await save(slot,{...record, text:draft, lock:updated, version:random()});
      return redirect('/'+name);
    });
  } catch {
    return fail(503,busy,draft);
  }
};
