const {strict:a}=require('node:assert');
const crypto=require('node:crypto'), {clean,local,selected}=require('../../clip-assets/wire');
const Module=require('node:module'),main=Module._load;
let time=Date.now(); Date.now=()=>time;
const map=new Map();
let cache={set:async(k,v,{ttl})=>{map.set(k,{v:structuredClone(v),until:time+ttl*1000})},get:async k=>map.get(k)?.until>time?structuredClone(map.get(k)?.v):null,delete:async k=>map.delete(k)};
Module._load=(p,...rest)=>p==='@vercel/functions'?{getCache:()=>cache}:main(p,...rest);
const handler=require('../../api/clip');Module._load=main;
const secret=()=>crypto.randomBytes(32).toString('hex');
const owner=secret(),guest=secret(),attacker=secret();
let room='';
async function call(op,secret,extras={},expected=200,origin='https://go.karik.wang'){
 const res={status(s){this.s=s;return this},json(x){return x},setHeader(){}};
 const o=await handler({method:'POST',body:{op,room,secret,...extras},headers:{origin,host:'go.karik.wang','content-type':'application/json','x-vercel-forwarded-for':'10.10.0.2'}},res);
 a.equal(res.s,expected,op+':'+res.s+' expected '+expected);return o;
}
const sdp=['v=0','o=- 912384789 1 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE 0','a=msid-semantic: WMS','m=application 3456 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 192.168.0.2','a=candidate:129975124 1 udp 2113937151 17a23e69-667a-43aa-99de-397cf59600bb.local 50994 typ host generation 0 network-cost 999','a=ice-ufrag:Lwf9','a=ice-pwd:031250MAbUlfxFR1K9aHbiGv','a=ice-options:trickle','a=fingerprint:sha-256 '+Array(32).fill('A0').join(':'),'a=setup:actpass','a=mid:0','a=sctp-port:5000','a=max-message-size:262144',''].join('\r\n');
module.exports={call,sdp,handler,map,now:()=>time,advance:n=>time+=n};
if(require.main===module)(async()=>{
  for(const addr of ['192.168.1.1','10.0.0.4','172.16.1.1','172.31.255.1','fe80::88','fd20::13','random.local','169.254.2.1'])a.ok(local(addr),addr);
  for(const addr of ['172.32.0.2','172.15.1.1','www.example.org','127.0.0.1','0.0.0.0','8.8.8.8','10.2.333.0','fd21:127::xxxx','::1','foo.local.test','2001:db8::1'])a.ok(!local(addr),addr);
  const masked={type:'host',port:50994,address:'private-label'};
  a(selected(masked,sdp)); a(!selected({...masked,port:4454},sdp)); a(!selected(masked,sdp.replace('.local ','.org ')));
  const peer={...masked,type:'prflx'};
  a(selected(peer,sdp));a(!selected({...peer,port:44},sdp));
  a(!selected({...peer,address:'8.8.8.8'},sdp)); a(!selected(peer,sdp.replace(/[\da-f-]+\.local/,'192.168.1.1')));
  for(const type of ['relay','srflx'])a(!selected({...masked,type},sdp));
  for(const address of ['1.2.3.4','2001:db8::1','::ffff:8.8.8.8'])a(!selected({...masked,address},sdp));
  a(clean(sdp));a.equal(clean(sdp),clean(clean(sdp)));
  for(const bad of [sdp.replace('typ host','typ relay'),sdp.replace('typ host','typ srflx'),sdp.replace('udp','tcp'),sdp.replace('.local ','.com '),sdp+'m=video 99\r\n',sdp.replace(/[\da-f-]+\.local/,'8.8.8.8')])a.equal(clean(bad),null);
  console.log('ok: SDP local allowlist, masking, safe media, relay/public rejection');
  room=(await call('create',owner)).room;a.match(room,/^[a-z]{2,5}-[a-z]{2,5}$/);
  await call('poll',attacker,{remaining:900000},403);
  await call('end',attacker,{},403);
  await call('offer',guest,{sdp},403,'https://invalid.example');
  await call('offer',guest,{sdp:'text'},400);
  await call('offer',guest,{sdp,text:'abc'},400);
  await call('offer',guest,{sdp,password:'s'},400);
  await call('offer',guest,{sdp});await call('offer',guest,{sdp});
  const {offers}=await call('poll',owner,{remaining:900000});a.equal(offers.length,1);
  const id=offers[0].id;
  await call('answer',attacker,{id,sdp},403);
  await call('answer',owner,{id,sdp});
  a.deepEqual(await call('take',attacker),{});
  a.equal((await call('take',guest)).sdp,clean(sdp));
  time+=41000;a.deepEqual(await call('take',guest),{});
  console.log('ok: two-way handshake, owner permissions, origin, token isolation, 40s signal expiry');
  time+=858999;await call('poll',owner,{remaining:1});time++;await call('offer',guest,{sdp},410);
  room=(await call('create',owner)).room;time+=780000;await call('poll',owner,{remaining:900000});time+=130000;
  await call('offer',guest,{sdp});await call('end',owner);await call('offer',guest,{sdp},410);
  console.log('ok: passive polling expires after 15 min, activity extension, destroy');
  for(let j=0;j<80;j++){
    if(j%15===0)time+=61000;
    a.match((await call('create',secret())).room,/^[a-z]{2,5}-[a-z]{2,5}$/);
  }
  console.log('ok: 80 room names');
})().catch(e=>{console.error(e);process.exit(1)})
