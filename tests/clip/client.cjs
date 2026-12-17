'use strict';
const a = require('node:assert/strict');
const fs = require('node:fs');
require('./copy.cjs');
const {request} = require('./server.cjs');
const matrix = require('../../lib/clip/qr');
const {inflateSync} = require('node:zlib');
const names = require('../../lib/clip/names');
const routing = require('../../vercel.json').rewrites;

// A small HTML-only client. Follow the actual form actions and links without
// executing any JavaScript, allowing cookies or having a live creator tab.
const plain = text => text.replace(/<script[\s\S]*?<\/script>/ig,'');
function readForm(html,op) {
  const form = plain(html).match(/<form action="([^"]+)"[^>]*method="post"[^>]*>([\s\S]+?)<\/form>/);
  a.ok(form);
  const values = Object.fromEntries([...form[2].matchAll(/type="hidden" name="(\w+)" value="(\w+)"/g)].map(m=>[m[1],m[2]]));
  a.equal(values.op,op);
  a.match(form[2],/textarea name="text"/);
  a.match(form[2],/type="submit"/);
  return {path:form[1],values};
}
(async()=>{
  const startURL=await request('',null,'',{},303);
  const name=startURL.location.slice(1);
  const home=plain((await request(name)).html);
  a.match(home,/<title>Kindle 云剪贴板 · Karik<\/title>/);
  a.match(home,/Kindle 云剪贴板<\/h1>/);
  const start=readForm(home,'save');
  a.equal(start.path,'/'+name);
  a.doesNotMatch(home,/输入短码|name="open"/);
  a.ok(home.includes('id="url" href="https://go.karik.wang/'+name+'"'));
  a.ok(routing.some(r=>r.source==='/clip' && r.destination==='/api/clip'));
  const startText='测试 Kindle\nhttps://karik.wang/clip';
  const saved=await request(name,{...start.values,text:startText},'',{},303);
  a.equal(saved.location,startURL.location);
  const display=plain((await request(name)).html);
  a.match(display,/Kindle 云剪贴板<\/h1>/);
  a.match(display,/测试 Kindle/);
  a.match(display,/href="https:\/\/karik.wang\/clip"/);
  a.doesNotMatch(display,/WebRTC|canvas|WebSocket|onclick|<script|正在建立/);
  const url='https://go.karik.wang/'+name;
  a.ok(display.includes('id="url" href="'+url+'"'));
  const png=Buffer.from(display.match(/src="data:image\/png;base64,([^"]+)"/)[1],'base64');
  const pixels=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
  const expected=matrix(url);
  const stride=expected.length+9;
  for(let y=0;y<expected.length;y++) for(let x=0;x<expected.length;x++) {
    a.equal(pixels[(y+4)*8*stride+x+5],expected[y][x]?0:255);
  }
  a.match(display,/name="op" value="edit"/);
  a.doesNotMatch(display,/\?edit=|\?destroy=/);
  const edit=readForm((await request(name,{op:'edit'})).html,'save');
  a.equal(edit.path,'/'+name);
  await request(name,{...edit.values,text:'Kindle 回传'},'',{},303);
  a.match(plain((await request(name)).html),/Kindle 回传/);
  const route = routing.find(r=>r.source.startsWith('/:note('));
  const matches = new RegExp('^'+route.source.slice(6)+'$');
  for(let i=0;i<5000;i++) {
    const n=names.shortName(); a.ok(names.valid(n) && matches.test(n),n);
  }
  const source = fs.readFileSync(__dirname+'/../../clip-assets/app.js','utf8');
  a.doesNotMatch(source,/fetch\(|WebSocket|RTCPeerConnection|XMLHttpRequest|setInterval/);
  console.log('Passed: plain HTML (no JS/cookies), read/write, hyperlinks, inline PNG, 5000 short codes');
})().catch(e=>{console.error(e);process.exitCode=1});
