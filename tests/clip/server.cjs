'use strict';
const a = require('node:assert/strict');
const Module = require('node:module');
const native = Module._load;
const map = new Map();
let clock = 1800000000000;
Date.now = () => clock;
const cache = {
  get: async k => map.get(k)?.until > clock ? structuredClone(map.get(k).value) : null,
  set: async (k,value,{ttl}) => map.set(k,{value:structuredClone(value),until:clock+ttl*1000}),
  delete: async k => map.delete(k)
};
Module._load = (p,...rest) => p==='@vercel/functions' ? {getCache:()=>cache} : native(p,...rest);
const handler = require('../../api/clip');
Module._load = native;
const root = 'https://go.karik.wang';
const request = async (name='',data=null,cookie='',query={},expected=200,more={}) => {
  const h = {};
  const res = {setHeader(k,v){h[k.toLowerCase()]=v},end(content){this.html=content}};
  const headers = {host:'go.karik.wang','x-vercel-forwarded-for':'test',
    'content-type':'application/x-www-form-urlencoded', cookie,...more};
  await handler({headers,query:{...query,note:name},method:data?'POST':'GET',body:data},res);
  a.equal(res.statusCode,expected,JSON.stringify([res.statusCode,expected,name,data?.op,res.html.slice(-200)]));
  a.match(h['cache-control'],/no-store/);
  return {headers:h,cookie:h['set-cookie']?.split(';')[0],location:h.location,html:res.html,
    version:/name="version" value="(\w+)"/.exec(res.html)?.[1]};
};
const create = async (text,password='') => {
  const r=await request('',null,'',{},303);
  a.match(r.location,/^\/[a-z]{2,5}-[a-z]{3}-[a-z]{2,5}$/);
  a.match(r.headers['set-cookie'],/HttpOnly; SameSite=Lax; Secure/);
  const name=r.location.slice(1),cookie=r.cookie;
  const editor=await request(name,null,cookie);
  const saved=await request(name,{op:'save',text,password,version:editor.version},cookie,{},303);
  a.equal(saved.location,r.location);
  return {name,cookie};
};
module.exports={request,create,cache,map,advance:n=>clock+=n,root};
if (require.main===module) (async()=>{
  const arrival=await request('',null,'',{},303);
  const room=arrival.location.slice(1);
  const welcome=await request(room,null,arrival.cookie);
  a.match(welcome.html,/服务器暂存/);
  a.doesNotMatch(welcome.html,/输入短码|WebRTC|局域网/);
  await request(room,{op:'save',version:welcome.version,text:' '},'',{},400);
  await request(room,{op:'save',text:'文'.repeat(60001)},'',{},413);
  const {name,cookie}=await create('链接\r\nhttps://karik.wang/?a=1&b=2。\n<script>bad()</script>');
  const first=await request(name);
  a.match(first.html,/链接\n<a rel/);
  a.match(first.html,/href="https:\/\/karik.wang\/\?a=1&amp;b=2"/);
  a.match(first.html,/&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  a.doesNotMatch(first.html,/立即销毁|<script>bad|WebRTC/);
  a.match(first.html,/data:image\/png;base64,/);
  await request('red-fox',null,'',{},404);
  const {version}=await request(name,{op:'edit'},'',{});
  a.ok(version);
  await request(name,{op:'destroy',version},'',{},403);
  await request(name,{op:'save',text:'test',version},cookie,{},403,{origin:'https://other.test'});
  await request(name,{op:'save',text:'test',version,password:'lock'},'',{},403);
  await request(name,{op:'save',text:'第二台回复',version},'',{},303);
  const conflict=await request(name,{op:'save',text:'未覆盖',version},cookie,{},409);
  a.match(conflict.html,/未覆盖/);
  const owner=await request(name,null,cookie);
  a.match(owner.html,/第二台回复/);
  a.match(owner.html,/立即销毁/);
  const confirm=await request(name,{op:'confirm'},cookie,{});
  await request(name,{op:'destroy',version:confirm.version},cookie);
  await request(name,null,cookie,{},410);
  a.ok(!map.has('note:'+name));
  console.log('Passed: forms, link safety, QR, address-bar URL, cookie-free sharing, owner-only controls, stale saves, delete');

  const secure=await create('protected-message','temporary-test');
  const gate=await request(secure.name);
  a.doesNotMatch(gate.html,/protected-message|temporary-test/);
  a.doesNotMatch(JSON.stringify(map.get('note:'+secure.name)),/temporary-test/);
  await request(secure.name,{op:'unlock',password:'incorrect'},'',{},403);
  const guest=await request(secure.name,{op:'unlock',password:'temporary-test'},'',{},200);
  a.match((await request(secure.name,null,guest.cookie)).html,/protected-message/);
  const change=async fields=>{
    const update=await request(secure.name,{op:'edit'},secure.cookie,{});
    await request(secure.name,{op:'save',version:update.version,text:'protected-message',...fields},secure.cookie,{},303);
  };
  await change({password:'another-test'});
  a.doesNotMatch((await request(secure.name,null,guest.cookie)).html,/protected-message/);
  await change({remove:'1'});
  a.match((await request(secure.name)).html,/protected-message/);
  console.log('Passed: private note, invalid password, password rotation and removal');

  const idle=await create('test:15 minutes');
  clock+=899999;
  a.match((await request(idle.name)).html,/test:15 minutes/);
  clock+=899999;
  a.ok(await cache.get('note:'+idle.name));
  clock+=1;
  await request(idle.name,null,idle.cookie,{},410);
  const locked=await create('hidden','expire');
  clock+=500000;
  await request(locked.name,{op:'unlock',password:'wrong'},'',{},403);
  clock+=400000;
  await request(locked.name,null,'',{},410);
  const stale=await create('not readable after its deadline');
  map.get('note:'+stale.name).until+=50000;
  clock+=900000;
  await request(stale.name,null,'',{},410);
  console.log('Passed: sliding 15-minute TTL, rejected access does not renew, stale cache denied');
})().catch(e=>{console.error(e);process.exitCode=1});
