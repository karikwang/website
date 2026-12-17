const {handler,sdp,map,advance}=require('./server.cjs');
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync(require('node:path').join(__dirname,'../../clip-assets/app.js'),'utf8');
const nodeCrypto=require('node:crypto').webcrypto;
const wire=require('../../clip-assets/wire');
const bodyLog=[];
function makeNode(){
 return {open:false,hidden:true,value:'',textContent:'',setAttribute(){},classList:{toggle(){}},children:{},addEventListener(){},
  querySelector(k){return this.children[k]??=makeNode()}, getContext(){return {fillRect(){}}},focus(){},select(){},showModal(){this.open=true},close(){this.open=false}};
}
function page(path){
 const nodes={},hooks={},clocks=[];
 const $=k=>nodes[k]??=Object.assign(makeNode(),{parentElement:makeNode()});
 const win={setTimeout:(fn,ms)=>{let t=setTimeout(fn,ms);t.unref();return t},setInterval:fn=>clocks.push(fn),clearTimeout,location:{origin:'https://go.karik.wang',host:'go.karik.wang',pathname:path},
  Date,ArrayBuffer,Uint8Array,TextEncoder,TextDecoder,AbortController,crypto:nodeCrypto,isSecureContext:true,RTCPeerConnection:class{createDataChannel(){}async createOffer(){return {sdp}}async setLocalDescription(d){this.localDescription=d;this.iceGatheringState='complete'}close(){}},ClipWire:wire,ClipQR:()=>[],
  async fetch(url,opts){
   assert.equal(url,'/api/clip');bodyLog.push(opts.body);
   const res={setHeader(){},status(s){this.code=s;return this},json(obj){return {ok:this.code===200,status:this.code,json:()=>obj}}};
   return handler({method:'POST',body:JSON.parse(opts.body),headers:{host:'go.karik.wang',origin:'https://go.karik.wang','x-vercel-forwarded-for':'10.0.0.1','content-type':'application/json'}},res)
  },document:{getElementById:$,addEventListener:(e,cb)=>hooks[e]=cb},addEventListener:(e,cb)=>hooks[e]=cb};
 win.window=win;
 // Expose test handles in this isolated VM only. Production assets stay unmodified.
 vm.runInNewContext(source.replace('start();\n})();',`window.test={start,attach,peers,receive,openBoard,flush,poll,activity,alive,routeHelp,showPairing,get name(){return room},get left(){return remaining()},get stopped(){return stopped},set guest(p){guest=p},get revision(){return revision}, get protected(){return !!passKey}};})();`),win);
 return {$,test:win.test,hooks,tick(){clocks.forEach(f=>f())}};
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function pair(a,b){
 function channel(){return {label:'clip',ordered:true,readyState:'open',bufferedAmount:0,send(bytes){setImmediate(()=>this.other.onmessage({data:bytes.buffer}))}}}
 let L=channel(),R=channel();L.other=R;R.other=L;
 function peer(id){return {id,parts:[],early:[],bytes:0,attempts:0,pc:{remoteDescription:{sdp},close(){}}}}
 let host=peer('guest'),guest=peer('host');
 a.test.peers.set('guest',host);b.test.peers.set('host',guest);b.test.guest=guest;b.test.attach(guest,R);a.test.attach(host,L);
}
const edit=(p,str)=>{p.$('text').value=str;p.$('text').oninput();p.test.flush()};
const submit=(p,s)=>{p.$('field').value=s;return p.$('panel').onsubmit({preventDefault(){}})};
(async()=>{
 const trial=page('/blue-owl'),ui=trial.test;
 assert.equal(ui.routeHelp(false,false),null);
 assert.match(ui.routeHelp(true,false)[0],/这台设备/);
 assert.match(ui.routeHelp(true,true)[0],/两端/);
 const pc={id:'host',answered:true,noRemoteRoute:true,pc:{close(){}}};
 ui.guest=pc;ui.peers.set(pc.id,pc);ui.showPairing(pc);
 assert.match(trial.$('heading').textContent,/创建端/);
 assert.match(trial.$('detail').textContent,/扫新码/);
 assert.match(trial.$('connecting').textContent,/15 秒/);
 advance(14001);trial.tick();assert.match(trial.$('connecting').textContent,/1 秒/);
 advance(999);trial.tick();
 assert(ui.stopped && trial.$('connecting').hidden && !trial.$('retry').hidden);
 assert.match(trial.$('heading').textContent,/创建端/);
 console.log('ok: host, guest and both-side hints, countdown and timeout on resume');
 let a=page('/clip');await a.test.start();let b=page('/'+a.test.name);
 assert.equal(a.test.left,900000);
 const long='飞行🍐\n'.repeat(18000);
 edit(a,long);pair(a,b);await wait(30);assert.equal(b.$('text').value===long,true);
 edit(b,'guest-test-3321');await wait(25);assert.equal(a.$('text').value,'guest-test-3321');
 console.log('ok: multi-frame UTF-8 and guest -> owner sync');
 a.$('lock').onclick();await submit(a,'local-pwd-test-only');await wait(25);
 assert(a.test.protected && b.$('board').hidden && b.$('text').value==='');
 await submit(b,'no-match');await wait(25);assert.equal(b.$('error').textContent,'密码不对，请重试。');
 await submit(b,'local-pwd-test-only');await wait(25);assert.equal(b.$('text').value,'guest-test-3321');
 console.log('ok: re-lock, incorrect and correct proofs');
 advance(895000);a.tick();b.tick();assert.equal(b.$('timer').textContent,'00:05');
 await a.test.poll();assert.equal(a.test.left,5000);edit(b,'expire-check-546');await wait(20);await a.test.poll();
 assert.equal(a.test.left,900000);advance(899999);
 a.tick();b.tick();assert(!a.test.stopped && !b.test.stopped);advance(1);a.tick();await wait(20);
 assert(a.test.stopped && b.test.stopped);assert(!a.$('text').value && !b.$('text').value && !a.test.protected);
 assert(!/expire-check|guest-test|local-pwd|飞行|no-match/.test(bodyLog.join('')+JSON.stringify([...map])));
 console.log('ok: deadline at 900000 ms, cleared on both clients, no password/text in requests or cache');
})().catch(err=>{console.error(err);process.exitCode=1})
