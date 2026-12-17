(() => {
'use strict';
const $ = id => document.getElementById(id);
const text = $('text'), panel = $('panel'), field = $('field');
const IDLE = 15*60*1000, LIMIT = 100000, enc = new TextEncoder(), dec = new TextDecoder();
const route = location.pathname.replace(/^\/|\/$/g,'').toLowerCase();
const host = route === 'clip' || route === 'clip.html';
const validName = s => /^[a-z]{2,5}-[a-z]{2,5}$/.test(s);
const hex = data => Array.from(new Uint8Array(data),x=>x.toString(16).padStart(2,'0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const unhex = s => Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
const delay = ms => new Promise(done=>setTimeout(done,ms));
const peers = new Map();
let limited=false, connectionHint='';
const localHint='本机浏览器没有提供局域网地址。建议先复制文字，用另一款浏览器打开 karik.wang/clip 重新创建，再扫新码。';
const braveHint='Brave 的「禁用无代理的 UDP」会限制局域网直连。无需更改隐私设置，可以先复制文字，换个浏览器打开 karik.wang/clip 重新创建。';
const creatorHint='请在创建剪贴板的设备上换个浏览器打开 karik.wang/clip，重新创建后扫新码。';
const joinerHint='请在这台设备上换个浏览器打开同一条分享链接。创建页可以保留。';
const bothHint='请先在创建端换个浏览器打开 karik.wang/clip，再用另一款浏览器打开新的分享链接。';
const hostWarning=()=>window.navigator?.brave ? braveHint : localHint;
const networkHint='请连接同一局域网，保持创建页在前台。访客 Wi-Fi 可能会阻止设备互访。';
const failHint='文字没有经过公网中转。';
const hasRoute=sdp=>sdp?.includes('a=candidate:');
let secret, room = host ? '' : route, url, deadline = 0, stopped = false, unavailable = false;
let boardOpen = false, passKey, salt, guest, challenge, toastTimer, pollTimer, saveTimer;
let editing = false, revision = 0, sequence = 0, submitting = false, mode = '';
const remaining = () => Math.max(0,Math.min(IDLE,deadline-Date.now()));

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(()=>$('toast').hidden=true,2400);
}
function status() {
  const total = [...peers.values()].filter(p=>p.auth).length;
  $('status').textContent = total ? '已连接 · '+(host ? total+1 : guest?.count || 2)+' 台设备'
    : unavailable ? '正在恢复配对服务…' : host && limited ? '此浏览器未提供局域网地址' : '等待连接';
  $('status').parentElement.classList.toggle('online',total>0);
  $('warning').hidden = !connectionHint || total>0;
  $('warning').textContent=connectionHint;
  $('lock').hidden = !host || !boardOpen;
  $('lock').classList.toggle('protected',!!passKey);
  $('lock').querySelector('span').textContent = passKey ? '已设密码' : '设置密码';
  $('lock').querySelector('use').setAttribute('href',passKey ? '#i-lock':'#i-open');
}
function showNotice(title, detail='', retry=false, fresh=false) {
  boardOpen = false;
  $('connecting').hidden=true;
  $('board').hidden = true; $('notice').hidden = false;
  $('heading').textContent = title; $('detail').textContent = detail;
  $('retry').hidden = !retry; $('new').hidden = !fresh;
  status();
}
// Report what each endpoint advertised, without inferring the other browser's
// brand or recommending a global change to its privacy settings.
function routeHelp(here,there) {
  if(here && there)return ['两端都未提供局域网地址',bothHint];
  if(there)return ['创建端未提供局域网地址',creatorHint];
  if(here)return ['这台设备未提供局域网地址',joinerHint];
  return null;
}
function showPairing(p) {
  const help=routeHelp(limited,p.noRemoteRoute);
  showNotice(...(help || ['正在建立局域网连接…',networkHint]));
  p.waitUntil=Date.now()+15000;
  updatePairing(p);
}
function updatePairing(p) {
  if(!p?.waitUntil || stopped || boardOpen || challenge)return;
  const seconds=Math.max(0,Math.ceil((p.waitUntil-Date.now())/1000));
  const label=p.checked ? '已直连，等待创建端确认' : '正在尝试直连';
  $('connecting').hidden=false;
  $('connecting').textContent=seconds ? label+' · 剩余 '+seconds+' 秒' : '等待创建端响应…';
  if(seconds===0 && !p.checked)drop(p);
  else if(seconds===0 && p.checked){
    $('detail').textContent='已建立直连，但还未收到内容。请确认创建页在前台，或重新连接。';
    $('retry').hidden=false;
  }
}
function update() {
  $('clear').disabled = $('copy').disabled = !text.value;
  $('size').textContent = text.value.length >= LIMIT*0.9 ? text.value.length.toLocaleString()+' 字符' : '';
}
function draw(canvas,scale) {
  const code=ClipQR(url), ctx=canvas.getContext('2d');
  canvas.width=canvas.height=(code.length+8)*scale;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#141b2c';
  code.forEach((line,y)=>line.forEach((dark,x)=>{
    if(dark)ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
  }));
}
function openBoard() {
  if(stopped || boardOpen) return;
  $('connecting').hidden=true;
  boardOpen=true;
  $('board').hidden = false; $('notice').hidden = true;
  url=location.origin+'/'+room;
  $('link').querySelector('span').textContent=location.host+'/'+room;
  draw($('qr').querySelector('canvas'), 9);
  $('keep').textContent=host?'请保持本页打开':'局域网直连';
  $('end').querySelector('span').textContent=host?'立即销毁':'退出';
  update();status();tick();
}
function wipe() {
  text.value=''; field.value='';  editing=false;
  clearTimeout(saveTimer);update();
}
function stop(title='剪贴板已销毁',detail='文字已从此页面清除。',retry=false) {
  if(stopped) return;
  stopped=true;
  clearTimeout(pollTimer);clearTimeout(touchTimer);
  if(host && room) {
    for(const p of peers.values()) send(p,{type:'end'});
    api('end').catch(()=>{});
  }
  for(const p of peers.values()) drop(p);
  wipe();conflict=null;passKey=salt=secret=challenge=guest=null;deadline=0;
  if(panel.open) panel.close();
  $('toast').hidden=true;
  showNotice(title,detail,retry && !host,true);
}
function alive() {
  if(!stopped && deadline && !remaining()) stop('剪贴板已销毁','已闲置 15 分钟，文字和连接均已清除。');
  return !stopped;
}
function tick() {
  if(!host)updatePairing(guest);
  if(!alive() || !deadline) return;
  const n=Math.ceil(remaining()/1000);
  $('timer').textContent=[Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
}
function activity() {
  if(!alive() || !boardOpen) return;
  if(host) {
    deadline=Date.now()+IDLE;
    broadcast({type:'time',left:IDLE});
    schedule(200);
  } else if(guest?.auth) send(guest,{type:'touch'});
  tick();
}
setInterval(tick,500);
window.addEventListener('pagehide',()=>stop());
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
document.addEventListener('visibilitychange',()=>{
  tick();
  if(!document.hidden && host && boardOpen) schedule(0);
});
window.addEventListener('online',()=>{if(host && boardOpen)schedule(0);});

// Only negotiation data goes to the same-origin API. Text and password
// challenges are handled separately, inside the local WebRTC data channel.
async function api(op, extras={}) {
  const ctl=new AbortController();
  const timeout=setTimeout(()=>ctl.abort(),9000);
  try {
    const res=await fetch('/api/clip',{method:'POST',headers:{'Content-Type':'application/json'},
      cache:'no-store',credentials:'omit',keepalive:op==='end',signal:ctl.signal,
      body:JSON.stringify({op,room,secret,...extras})});
    if(!res.ok) throw Object.assign(new Error('pair'),{status:res.status});
    return await res.json();
  } finally {clearTimeout(timeout);}
}

function send(p,msg) {
  if(p?.dc?.readyState!=='open') return false;
  // Reliable ordered channel, bounded frame size for mobile browsers.
  const data=enc.encode(JSON.stringify(msg));
  try {
    if(p.dc.bufferedAmount>3*1024*1024) throw new Error('slow peer');
    for(let i=0;i<data.length;i+=12000) {
      const part=data.subarray(i,i+12000);
      const frame=new Uint8Array(1+part.length);
      frame[0]=i+part.length===data.length?1:0;
      frame.set(part,1);p.dc.send(frame);
    }
    return true;
  } catch {drop(p);return false;}
}
function broadcast(msg,except) {
  for(const p of peers.values()) if(p.auth && p!==except) send(p,msg);
}
function drop(p,reason='') {
  if(!peers.delete(p.id))return;
  p.auth=false;p.parts=[];p.bytes=0;
  clearTimeout(p.timeout);
  p.pc.close();
  if(stopped) return;
  if(!host && !p.checked) {
    const help=routeHelp(limited,p.noRemoteRoute);
    if(p.answered && help)return stop(help[0],help[1],true);
    if(reason)return stop('没有建立局域网连接',reason,true);
    if(!p.answered)return stop('创建页没有响应',networkHint,true);
    return stop('设备之间无法直连',networkHint+failHint,true);
  }
  if(host && !p.checked && !limited)connectionHint=p.noRemoteRoute
    ? '加入端未提供局域网地址。请在那台设备上换个浏览器打开同一条链接。'
    : reason || '有设备未能直连。'+networkHint;
  if(!host) return stop('连接已断开','请确认创建页仍然打开，且两台设备在同一局域网内。',true);
  status(); broadcast({type:'count',n:count()});
}
const count = () => 1+[...peers.values()].filter(p=>p.auth).length;
function receive(p,frame) {
  if(!alive() || !peers.has(p.id))return;
  const a=new Uint8Array(frame);
  if(a.length<2 || a.length>12001 || a[0]>1 || (p.bytes+=a.length-1)>(p.auth || !host ? 610000:1500))return drop(p);
  p.parts.push(a.subarray(1));
  if(!a[0])return;
  const raw=new Uint8Array(p.bytes);
  let offset=0;
  for(const part of p.parts){raw.set(part,offset);offset+=part.length;}
  p.parts=[];p.bytes=0;
  const message=JSON.parse(dec.decode(raw));
  return host ? fromGuest(p,message) : fromHost(p,message);
}
function attach(p,dc) {
  if(p.dc || dc.label!=='clip' || !dc.ordered) {dc.close();return;}
  p.dc=dc;dc.binaryType='arraybuffer';
  dc.onclose=()=>drop(p,'对方的连接已关闭。请确认创建页保持打开，检查两端的本地网络权限。');
  dc.onerror=()=>drop(p,'本地数据通道未能打开。'+networkHint);
  dc.onmessage=e=>{
    if(!Number.isSafeInteger(e.data?.byteLength) || e.data.byteLength>12001)return drop(p,'浏览器不支持此数据格式。');
    if(!p.checked) { if(!host && p.early.length<54) p.early.push(e.data); return; }
    try {Promise.resolve(receive(p,e.data)).catch(()=>drop(p));}catch{drop(p);}
  };
  async function connected(){
    if(p.opening)return;
    p.opening=true;
    const ice=p.pc.sctp?.transport?.iceTransport;
    const pair=ice?.getSelectedCandidatePair?.();
    for (const c of [pair?.local,pair?.remote]) {
      if(!c)continue;
      if(c.type==='relay' || c.type==='srflx')return drop(p,'检测到非直连路径，已停止传输。');
      const localSide = c===pair.local;
      const description = localSide ? p.pc.localDescription?.sdp : p.remoteSDP;
      if(!ClipWire.selected(c,description)) {
        const which=localSide?'本机':'对方';
        const label=c.address?.includes(':')?'IPv6 地址':/^[0-9.]+$/.test(c.address)?'IPv4 地址':'连接路径';
        const category=['host','prflx'].includes(c.type)?c.type:'other';
        const match=description?.includes(' '+c.port+' typ host');
        const code=category+' / '+(match?'local':c.port?'unmatched':'masked');
        return drop(p,'无法确认'+which+'的'+label+'属于局域网。请检查本地网络权限或 VPN 设置。 ('+code+')');
      }
    }
    if(p.noRemoteRoute && !ClipWire.local(pair?.remote?.address))return drop(p,'无法确认对方的本地地址，已停止传输。');
    if(!alive() || !peers.has(p.id))return;
    p.checked=true;clearTimeout(p.timeout);
    if(host) authenticate(p);
    else for(const data of p.early) dc.onmessage({data});
    p.early=[];
  }
  dc.onopen=()=>connected().catch(()=>drop(p,'浏览器无法验证直连路径。'));
  if(dc.readyState==='open') dc.onopen();
}
function makePeer(id) {
  const pc=new RTCPeerConnection({iceServers:[],iceCandidatePoolSize:0});
  const p={id,pc,auth:false,parts:[],early:[],bytes:0,attempts:0};
  peers.set(id,p);
  p.timeout=setTimeout(()=>drop(p),host?30000:45000);
  pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')drop(p,'设备协商连接失败。'+networkHint);};
  pc.oniceconnectionstatechange=()=>{if(pc.iceConnectionState==='failed')drop(p,'两端无法互访。'+networkHint);};
  if(host)pc.ondatachannel=e=>attach(p,e.channel);
  else attach(p,pc.createDataChannel('clip',{ordered:true}));
  return p;
}
async function localDescription(pc,description) {
  await pc.setLocalDescription(description);
  if(pc.iceGatheringState!=='complete') await Promise.race([delay(3500),new Promise(done=>{
    pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')done();};
  })]);
  const raw=pc.localDescription.sdp;
  const sdp=ClipWire.clean(raw,true);
  if(!sdp) throw new Error('lan');
  return sdp;
}
async function checkLan() {
  // No camera, microphone, external ICE service, or persistent identifiers.
  const pc=new RTCPeerConnection({iceServers:[]});
  try {
    pc.createDataChannel('clip');
    const local=await localDescription(pc,await pc.createOffer());
    limited=!hasRoute(local);
    if(limited) connectionHint=hostWarning();
  } catch {
    limited=true;
    connectionHint=hostWarning();
  } finally {
    pc.close();
    if(alive())status();
  }
}
async function answer({id,sdp}) {
  if(!alive() || peers.size>=8 || peers.has(id))return;
  const clean=ClipWire.clean(sdp,true);
  if(!clean)return;
  const p=makePeer(id);
  try {
    p.remoteSDP=clean;p.noRemoteRoute=!hasRoute(clean);
    await p.pc.setRemoteDescription({type:'offer',sdp:clean});
    const response=await localDescription(p.pc,await p.pc.createAnswer());
    limited=!hasRoute(response);
    if(limited)connectionHint=hostWarning();
    else if(connectionHint===hostWarning())connectionHint='';
    status();
    if(alive())await api('answer',{id,sdp:response});
    if(p.noRemoteRoute && !hasRoute(response))drop(p);
  } catch(err){
    if(err.message==='lan')toast('浏览器没有提供局域网地址，请检查本地网络权限');
    drop(p);
  }
}
let polling=false,missing=0,urgent=false;
function schedule(ms) {
  if(stopped || !host || !room)return;
  if(polling){urgent=true;return;}
  clearTimeout(pollTimer);pollTimer=setTimeout(poll,ms);
}
async function poll() {
  if(!alive() || polling)return;
  polling=true;
  try{
    const result=await api('poll',{remaining:remaining()});
    unavailable=false;missing=0;
    for(const offer of result.offers) await answer(offer);
  }catch(e){
    unavailable=true;
    if([403,410].includes(e.status) && ++missing>=3 && count()===1)
      stop('分享链接已失效','配对服务暂时不可用，请重新创建剪贴板。');
  }finally{
    polling=false;status();
    schedule(urgent?400:unavailable?3500:count()>1?4500:2000);
    urgent=false;
  }
}
async function connect() {
  showNotice('正在连接 '+room,'请保持创建页打开，并连接到同一局域网。');
  const p=guest=makePeer('host');
  const sdp=await localDescription(p.pc,await p.pc.createOffer());
  limited=!hasRoute(sdp);
  if(limited)$('detail').textContent='这台设备未提供局域网地址，正在等待创建端回应。';
  for(let i=0; i<28 && alive(); i++){
    if(i%7===0) {
      // Brief read-after-write misses can happen on a freshly created room.
      try { await api('offer',{sdp}); }
      catch(e) {
        if(i!==0 || e.status!==410)throw e;
        await delay(950);
        if(!alive())return;
        await api('offer',{sdp});
      }
    }
    await delay(850);
    if(!alive())return;
    const result=await api('take');
    if(result.sdp) {
      const clean=ClipWire.clean(result.sdp,true);
      if(!clean)throw new Error('lan');
      p.remoteSDP=clean;p.noRemoteRoute=!hasRoute(clean);p.answered=true;
      if(limited && p.noRemoteRoute)return drop(p);
      showPairing(p);
      clearTimeout(p.timeout);
      p.timeout=setTimeout(()=>drop(p),15000);
      await p.pc.setRemoteDescription({type:'answer',sdp:clean});
      return;
    }
  }
  throw new Error('timeout');
}

// Proofs use a fresh challenge per attempt. Neither a password nor its verifier
// is put in the room URL or submitted to the signaling service.
async function derive(value,seed) {
  const raw=await crypto.subtle.importKey('raw',enc.encode(value),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt:unhex(seed),iterations:600000,hash:'SHA-256'},
    raw,{name:'HMAC',hash:'SHA-256',length:256},false,['sign','verify']);
}
function authenticate(p,bad=false) {
  if(!alive() || !p.checked || !peers.has(p.id))return;
  p.auth=false;
  if(!passKey) return accept(p);
  p.nonce=random();
  p.timeout=setTimeout(()=>drop(p),120000);
  send(p,{type:'lock',salt,nonce:p.nonce,bad});status();
}
function accept(p) {
  if(!alive() || !peers.has(p.id))return;
  clearTimeout(p.timeout);p.auth=true;p.nonce=null;
  if(!limited)connectionHint='';
  deadline=Date.now()+IDLE;
  send(p,{type:'ready',value:text.value,rev:revision,n:count(),left:IDLE});
  broadcast({type:'count',n:count()},p);
  activity();status();
}
async function fromGuest(p,m) {
  if(!p.auth){
    if(m.type!=='proof' || !passKey || !p.nonce || !/^[a-f0-9]{64}$/.test(m.proof)) return;
    const nonce=p.nonce,key=passKey;
    p.nonce=null;
    const ok=await crypto.subtle.verify('HMAC',key,unhex(m.proof),enc.encode(nonce));
    if(key!==passKey || !alive() || !peers.has(p.id)) return;
    clearTimeout(p.timeout);
    if(ok) return accept(p);
    if(++p.attempts>=5){send(p,{type:'limit'});setTimeout(()=>drop(p),500);return;}
    authenticate(p,true);return;
  }
  if(m.type==='touch')return activity();
  if(m.type!=='edit' || typeof m.value!=='string' || m.value.length>LIMIT || !Number.isSafeInteger(m.seq))return;
  if(editing || m.base!==revision) {
    send(p,{type:'conflict',rev:revision,seq:m.seq,value:text.value});
    return;
  }
  text.value=m.value;update();revision++;
  send(p,{type:'ack',rev:revision,seq:m.seq});
  broadcast({type:'change',rev:revision,value:text.value},p);
  activity();
}
let inFlight=0,dirty=false,conflict=null;
function fromHost(p,m) {
  if(m.type==='lock' || m.type==='ready')p.waitUntil=0;
  if(m.type==='end')return stop();
  if(m.type==='limit')return stop('密码尝试次数过多','请确认密码后重新连接。',true);
  if(m.type==='lock') {
    p.auth=false;wipe();dirty=false;inFlight=0;conflict=null;deadline=0;
    challenge={seed:m.salt,nonce:m.nonce};
    showNotice('需要密码','输入创建者设置的密码后即可查看和编辑。',true,true);
    dialog('unlock');
    if(m.bad)$('error').textContent='密码不对，请重试。';
    return;
  }
  if(m.type==='ready') {
    if(typeof m.value!=='string' || m.value.length>LIMIT)return drop(p);
    challenge=null;p.auth=true;p.count=m.n;revision=m.rev;
    deadline=Date.now()+Math.min(m.left,IDLE);text.value=m.value;
    if(panel.open) panel.close();openBoard();return;
  }
  if(!p.auth) return;
  if(m.type==='time'){deadline=Date.now()+Math.min(m.left,IDLE);tick();return;}
  if(m.type==='count'){p.count=m.n;status();return;}
  if(m.type==='ack') {
    if(m.seq!==inFlight)return;
    revision=m.rev;inFlight=0;
    if(dirty) flush();
    return;
  }
  if(!['change','conflict'].includes(m.type) || typeof m.value!=='string' || m.value.length>LIMIT)return;
  revision=m.rev;
  if(m.type==='conflict' || dirty || editing || inFlight || conflict!==null) {
    if(m.type==='conflict')inFlight=0;
    clearTimeout(saveTimer);dirty=false;conflict=m.value;
    if(!editing)dialog('conflict');
    return;
  }
  text.value=m.value;update();
}
function flush() {
  clearTimeout(saveTimer);
  if(!alive() || !boardOpen || !dirty || editing || conflict!==null)return;
  if(host) {
    dirty=false;
    broadcast({type:'change',value:text.value,rev:revision});
  } else if(!inFlight && guest?.auth) {
    dirty=false;inFlight=++sequence;
    send(guest,{type:'edit',base:revision,seq:inFlight,value:text.value});
  }
}
function changed() {
  if(!alive() || !boardOpen){wipe();return;}
  update();dirty=true;
  if(host)revision++;
  if(conflict!==null){if(!editing)dialog('conflict');return;}
  clearTimeout(saveTimer);
  if(!editing)saveTimer=setTimeout(flush,90);
  if(host) {
    const since=IDLE-remaining();
    deadline=Date.now()+IDLE;
    if(since>700 || !lastTouch || Date.now()-lastTouch>1000){lastTouch=Date.now();activity();}
    else {clearTimeout(touchTimer);touchTimer=setTimeout(()=>{if(alive() && boardOpen)broadcast({type:'time',left:remaining()});},350);}
  } else if(editing) activity();
  if(text.value.length===LIMIT)toast('最多可输入 100,000 个字符');
}
let lastTouch=0, touchTimer;
text.oninput=changed;
text.oncompositionstart=()=>{editing=true;};
text.oncompositionend=()=>{editing=false;changed();};
text.oncopy=()=>{if(!copying)activity();};
text.addEventListener('beforeinput',e=>{if(!alive()||!boardOpen)e.preventDefault();});
text.addEventListener('paste',e=>{
  const pasted=e.clipboardData?.getData('text/plain');
  if(pasted && text.value.length-(text.selectionEnd-text.selectionStart)+pasted.length>LIMIT) {
    e.preventDefault();toast('内容过长，每次最多 100,000 个字符');
  }
});
let copying=false;
async function copy(value) {
  if(!alive() || !boardOpen || !value)return;
  try {await navigator.clipboard.writeText(value);}
  catch {
    const box=document.createElement('textarea');
    box.value=value;box.setAttribute('readonly','');box.className='temp';
    document.body.appendChild(box);box.select();copying=true;
    let ok=false;
    try{ok=document.execCommand('copy');}catch{}finally{box.remove();copying=false;}
    if(!ok){if(value===url)dialog('link');else{text.focus();text.select();toast('已选中，请手动复制');}return;}
  }
  if(alive() && boardOpen){activity();toast(value===url?'链接已复制':'已复制全文');}
}
$('copy').onclick=()=>copy(text.value);
$('link').onclick=()=>copy(url);
$('qr').onclick=()=>{if(alive()){activity();dialog('qr');}};
$('paste').onclick=async()=>{
  if(!alive() || !boardOpen)return;
  let insert;
  try {insert=await navigator.clipboard.readText();} catch {text.focus();toast('请在输入框内手动粘贴');return;}
  if(!alive() || !boardOpen)return;
  if(!insert)return toast('系统剪贴板里没有文字');
  if(text.value.length-(text.selectionEnd-text.selectionStart)+insert.length>LIMIT)return toast('内容过长，最多 100,000 个字符');
  text.focus();text.setRangeText(insert,text.selectionStart,text.selectionEnd,'end');changed();
};
$('clear').onclick=()=>{if(alive()){text.value='';changed();text.focus();}};
$('end').onclick=()=>{if(alive())dialog('end');};
$('join').onclick=()=>dialog('join');
$('lock').onclick=()=>{if(alive())dialog('set');};
$('retry').onclick=()=>location.reload();

function dialog(kind) {
  const config={
    join:['加入剪贴板',host && boardOpen && (text.value || count()>1)?'将打开新的标签页，请保留当前页面。':'输入另一台设备上的两个单词或分享链接。','加入','取消','red-fox'],
    set:[passKey?'修改密码':'设置密码','其他设备需要输入密码才能查看和编辑。请单独告知对方密码。','保存',passKey?'移除密码':'取消','输入新密码'],
    unlock:['输入密码','这个剪贴板已设置密码。','打开','退出','请输入密码'],
    end:host?['销毁剪贴板？','所有已连接页面都会清空，分享链接随即失效。','销毁','取消']:['退出剪贴板？','本页会清空，其他设备不受影响。','退出','取消'],
    conflict:['两台设备同时编辑了文字','本页保留着你的修改。选择要同步到所有设备的版本。','用我的版本','用对方的版本'],
    qr:['扫码加入',location.host+'/'+room],
    link:['复制链接','请手动复制下面的网址。','完成',null,url]
  }[kind];
  mode=kind;
  const [title,hint,ok,other,placeholder]=config;
  $('title').textContent=title;$('hint').textContent=hint;
  $('error').textContent='';$('large').hidden=kind!=='qr';
  $('submit').textContent=ok || '';$('submit').disabled=false;
  $('submit').classList.toggle('danger',kind==='end');
  $('secondary').hidden=!other;$('secondary').textContent=other || '';
  $('cancel').hidden=kind==='conflict';$('cancel').disabled=false;
  panel.querySelector('form').hidden=kind==='qr';
  field.hidden=!placeholder;field.value=kind==='link'?url:'';
  field.readOnly=kind==='link';
  field.type=['set','unlock'].includes(kind)?'password':'text';
  field.maxLength=128;field.autocomplete=field.type==='password'?'new-password':'off';
  field.placeholder=placeholder || '';submitting=false;
  if(kind==='qr')draw($('large'),12);
  if(!panel.open)panel.showModal();
  if(!field.hidden){field.focus();field.select();}
  else if(other)$('secondary').focus();
}
function cancel() {
  if(mode==='conflict' || submitting)return;
  if(mode==='unlock')return stop('已退出','可以重新打开分享链接。',true);
  field.value='';panel.close();
}
panel.oncancel=e=>{e.preventDefault();cancel();};
$('cancel').onclick=cancel;
$('secondary').onclick=()=>{
  if(submitting)return;
  if(mode==='conflict') {
    text.value=conflict;conflict=null;dirty=false;update();panel.close();return;
  }
  if(mode==='set' && passKey && alive()){
    passKey=salt=null;
    for(const p of peers.values())if(p.checked && !p.auth)accept(p);
    activity();status();toast('密码已移除');
  }
  cancel();
};
panel.onsubmit=async e=>{
  e.preventDefault();
  if(submitting)return;
  const current=mode;
  const error=message=>{$('error').textContent=message;field.focus();};
  let value=field.value;
  if(current==='join'){
    value=value.trim().toLowerCase().replace(/^https?:\/\//,'').replace(/^(?:go\.)?karik\.wang\//,'').replace(/\/$/,'').replace(/\s+/g,'-');
    if(!validName(value))return error('请输入类似 red-fox 的两个单词。');
    if(value===room && boardOpen)return error('已经在这个剪贴板里了。');
    panel.close();
    if(host && boardOpen && (text.value || count()>1))window.open('/'+value,'_blank','noopener');
    else location.assign('/'+value);
    return;
  }
  if(!alive())return;
  if(current==='end'){stop(host?'剪贴板已销毁':'已退出剪贴板');return;}
  if(current==='conflict'){conflict=null;panel.close();changed();return;}
  if(current==='link'){cancel();return;}
  if(!value.trim())return error('请输入密码。');
  submitting=true;$('submit').disabled=true;field.value='';
  try{
    if(current==='set'){
      const seed=random(), key=await derive(value,seed);
      if(!alive() || mode!==current)return;
      salt=seed;passKey=key;
      for(const p of peers.values()) {
        clearTimeout(p.timeout);p.attempts=0;
        if(p.checked)authenticate(p);
      }
      panel.close();activity();status();toast('密码已设置');
    }else if(current==='unlock'){
      const c=challenge,key=await derive(value,c.seed);
      const proof=hex(await crypto.subtle.sign('HMAC',key,enc.encode(c.nonce)));
      if(alive() && c===challenge)send(guest,{type:'proof',proof});
    }
  }catch{error('当前浏览器无法校验密码，请重试。');}
  finally{value='';submitting=false;$('submit').disabled=false;}
};
async function start(){
  if(!window.isSecureContext || !window.RTCPeerConnection || !crypto.subtle)
    return stop('当前浏览器无法直连','请使用最新版 Safari、Chrome 或 Firefox 打开 HTTPS 地址。');
  secret=random();
  try{
    if(host){
      const result=await api('create');
      if(!alive())return;
      if(!validName(result.room))throw new Error('invalid');
      room=result.room;deadline=Date.now()+IDLE;
      openBoard();schedule(300);checkLan();
    }else if(validName(room)) await connect();
    else stop('地址不正确','请检查分享链接中的两个单词。');
  }catch(e){
    if(e.status===410)return stop('剪贴板不存在或已销毁','请检查地址，或让对方重新分享。');
    if(e.status===429)return stop('请求过于频繁','请稍后再试。',true);
    if(e.message==='lan')return stop('浏览器未提供可用的本地地址','请检查两端浏览器的本地网络权限，或换用其他浏览器重试。',true);
    stop(host?'暂时无法创建剪贴板':'创建页没有响应',host?'请检查网络连接后重试。':networkHint,true);
  }
}
start();
})();
