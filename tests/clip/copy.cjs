'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(__dirname+'/../../clip-assets/app.js','utf8');
const note = '中文与换行\nhttps://karik.wang/clip\n<标签> & "引号"';
const url = 'https://go.karik.wang/sky-air-fox';

function browser({legacy,modern,blockedSelection=false}={}) {
  const calls = [];
  const document = {};
  const el = (textContent='') => ({
    textContent, style:{}, children:[],
    setAttribute(name,value){this[name]=value},
    insertBefore(child){child.parentNode=this;this.children.push(child)},
    appendChild(child){this.insertBefore(child)},
    removeChild(child){this.children.splice(this.children.indexOf(child),1); child.parentNode=null},
    focus(){if(!blockedSelection) document.activeElement=this},
    select(){if(!blockedSelection){this.selectionStart=0;this.selectionEnd=this.value.length}}
  });
  const body = el(), bar = el();
  const nodes = {copy:el('复制全文'),share:el('复制链接'),note:el(note),url:{href:url}};
  bar.appendChild(nodes.copy);
  bar.appendChild(nodes.share);
  document.body=body;
  document.getElementById=k=>nodes[k];
  document.createElement=()=>el();
  if (legacy) document.execCommand=command=>{
    const f=document.activeElement;
    calls.push([command,f.value.slice(f.selectionStart,f.selectionEnd)]);
    if(legacy==='throw') throw Error('unsupported');
    return legacy==='ok';
  };
  const navigator={};
  if(modern) navigator.clipboard={writeText(value){
    calls.push(['writeText',value]);
    if(modern==='throw') throw Error('blocked');
    return modern==='ok' ? Promise.resolve() : Promise.reject(Error('denied'));
  }};
  vm.runInNewContext(source,{navigator,document,setTimeout:()=>1,clearTimeout:()=>{}});
  return {nodes,calls,body,bar,document};
}

(async()=>{
  const old=browser({legacy:'ok',modern:'reject'});
  await old.nodes.copy.onclick();
  assert.deepEqual(old.calls,[['copy',note]]);
  assert.equal(old.nodes.copy.textContent,'已复制');
  assert.equal(old.body.children.length,0);
  const normal=browser({modern:'ok',legacy:'throw'});
  await normal.nodes.share.onclick();
  assert.deepEqual(normal.calls,[['copy',url],['writeText',url]]);
  assert.equal(normal.nodes.share.textContent,'已复制');
  for(const options of [{legacy:'denied',modern:'reject'},{modern:'throw'},{}]){
    const b=browser(options);
    await b.nodes.copy.onclick();
    const [message,selection]=b.bar.children[2].children;
    assert.equal(selection.value,note);
    assert.equal(selection.readOnly,true);
    assert.equal(selection.selectionEnd,note.length);
    assert.match(message.textContent,/尚未复制/);
    assert.equal(b.nodes.copy.textContent,'复制全文');
    await b.nodes.share.onclick();
    assert.equal(b.bar.children.length,3);
    assert.equal(b.bar.children[2].children[1].value,url);
  }
  const none=browser({blockedSelection:true,legacy:'ok'});
  await none.nodes.copy.onclick();
  assert.deepEqual(none.calls,[]);
  assert.match(none.bar.children[2].children[0].textContent,/长按/);
  console.log('Passed: selection copy, async backup, denied, unavailable, blocked selection, URL & full text');
})().catch(e=>{console.error(e);process.exitCode=1});
