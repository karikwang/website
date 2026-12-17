'use strict';
const title = 'Kindle 云剪贴板';
const qrImage = require('./png');
const escape = text => String(text).replace(/[&<>"']/g, ch =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);

// The reader is plain HTML. Only explicit web URLs become links, never markup.
function linked(text) {
  let result = '', start = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'`，。！？；、【】（）《》「」]+/gi)) {
    const url = match[0].replace(/[.,!?;:]+$/g,'');
    if (url.length > 4096 || !URL.canParse(url)) continue;
    const parsed = new URL(url);
    if (parsed.username || parsed.password || !parsed.hostname) continue;
    result += escape(text.slice(start, match.index));
    result += '<a rel="noreferrer nofollow noopener" href="' + escape(url) + '">' + escape(url) + '</a>';
    start = match.index + url.length;
  }
  return result + escape(text.slice(start));
}
const newClip = '<a class="btn right" href="/clip">新建</a>';
const warn = message => message ? '<p class="warn" role="alert">' + escape(message) + '</p>' : '';
const hidden = (name,value) => '<input type="hidden" name="'+name+'" value="'+escape(value)+'">';
const password = (label,mode='new-password') => '<input type="password" name="password" maxlength="128" class="short" aria-label="'+label+'" placeholder="'+label+'" autocomplete="'+mode+'">';
const post = path => '<form action="'+path+'" accept-charset="UTF-8" method="post" autocomplete="off">';
const area = text => '<textarea name="text" rows="10" cols="28" maxlength="60000" aria-label="共享文字" placeholder="输入或粘贴文字、网址…" spellcheck="false" dir="auto">\n'+escape(text)+'</textarea>';

function page(tools, body, enhance=false) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="same-origin">
<title>${escape(title)} · Karik</title>
<link rel="icon" href="/clip-assets/paper.svg">
<link rel="stylesheet" href="/clip-assets/style.css?v=9">
</head><body><div id="page">
<div class="top">${tools}<h1><img src="/clip-assets/paper.svg" alt="" width="32" height="32">${escape(title)}</h1></div>
${body}</div>${enhance?'<script src="/clip-assets/app.js?v=9"></script>':''}</body></html>`;
}

function share(name, note, root, owner) {
  const url = root+'/'+name;
  const qr = qrImage(url).toString('base64');
  const destroy = owner ? post('/'+name)+hidden('op','confirm')+
    '<button class="link danger" type="submit">立即销毁</button></form>' : '';
  return '<div class="share"><img alt="分享二维码" src="data:image/png;base64,'+qr+'" width="111" height="111">' +
    '<a class="code" id="url" href="'+escape(url)+'">'+escape(url.replace(/^https?:\/\//,''))+'</a> '+
    '<button type="button" class="link js" id="share">复制链接</button>' +
    '<p class="muted">服务器暂存 · 闲置 15 分钟自动销毁<br>' +
    (note.lock ? '已设置访问密码' : '有链接即可读写，请勿存放敏感信息') + '</p>'+destroy+'</div>';
}

function read(name, note, root, owner) {
  const path = '/'+name;
  return page(newClip,
    '<div id="note" class="paper" dir="auto">' + linked(note.text) + '</div>' +
    post(path) + hidden('op','edit') +
    '<div class="tools"><button type="submit">编辑</button> <a class="btn" href="'+path+'">刷新</a> ' +
    '<button type="button" class="primary right js" id="copy">复制全文</button></div></form>' +
    share(name,note,root,owner),true);
}

function edit(name, note, root, owner, message='', text=note.text) {
  const path = '/'+name;
  const settings = owner ? password(note.lock ? '更改密码' : '密码（可选）') +
    (note.lock ? ' <label><input name="remove" type="checkbox" value="1"> 移除密码</label>' : '') : '';
  const top = note.text ? '<a class="btn right" href="'+path+'">取消</a>' : newClip;
  return page(top,
    warn(message) + post(path) + hidden('op','save') + hidden('version',note.version) + area(text) +
    '<div class="tools"><button type="submit" class="primary right">保存</button>'+settings+
    (!note.text ? ' <a class="btn" href="'+path+'">刷新</a>' : '')+'</div></form>'+
    '<p class="hint">保存后，在另一台设备上打开或刷新此网址。</p>' +
    share(name,note,root,owner),true);
}

function unlock(name, message='') {
  return page(newClip, '<p class="muted">'+escape(name)+'</p>'+warn(message) + post('/'+name) + hidden('op','unlock') +
    password('访问密码','current-password') + ' <button class="primary" type="submit">打开</button></form>');
}

function confirm(name, note) {
  return page('', '<h2>销毁 '+escape(name)+'？</h2><p>链接会立即失效，内容无法恢复。</p>' +
    post('/'+name) + hidden('op','destroy') + hidden('version',note.version) +
    '<div class="tools"><a class="btn" href="/'+name+'">取消</a> <button class="danger" type="submit">确认销毁</button></div></form>');
}

function status(message, draft) {
  return page(newClip, '<p>'+escape(message)+'</p>' +
    (draft ? '<p class="hint">这次修改尚未保存，请先复制下方文字。</p>'+area(draft) : ''));
}
module.exports = { title, read, edit, unlock, confirm, status };
