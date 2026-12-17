// The reader and forms also work without scripts. Only copy on an explicit tap.
(function () {
  var panel, attempt = 0;

  function select(field) {
    try {
      field.focus();
      field.select();
      if (field.setSelectionRange) field.setSelectionRange(0, field.value.length);
    } catch (ignore) {}
    return document.activeElement === field && field.selectionStart === 0 &&
      field.selectionEnd === field.value.length;
  }

  function enable(id, value) {
    var button = document.getElementById(id);
    if (!button || !value) return;
    var label = button.textContent, timer;
    button.style.display = 'inline-block';
    button.onclick = function () {
      var current = ++attempt;
      clearTimeout(timer);
      button.textContent = label;
      if (panel) {
        panel.parentNode.removeChild(panel);
        panel = null;
      }
      var field = document.createElement('textarea');
      field.className = 'copy-probe';
      field.readOnly = true;
      field.value = value;
      field.setAttribute('aria-label', id === 'copy' ? '供复制的全文' : '供复制的链接');
      document.body.appendChild(field);

      // Older readers may expose writeText but reject every call. Try a
      // synchronous selection copy while this click is still active.
      var copied = false;
      try {
        if (document.execCommand && select(field)) {
          copied = document.execCommand('copy') === true;
        }
      } catch (ignore) {}
      document.body.removeChild(field);

      function success() {
        if (attempt !== current) return;
        button.textContent = '已复制';
        timer = setTimeout(function () { button.textContent = label; }, 1800);
      }
      function manual() {
        if (attempt !== current) return;
        var hint = document.createElement('p');
        hint.setAttribute('role','status');
        panel = document.createElement('div');
        panel.className = 'copy-help';
        panel.appendChild(hint);
        field.className = '';
        panel.appendChild(field);
        button.parentNode.insertBefore(panel, button.nextSibling);
        hint.textContent = '未能自动复制。请长按框内文字，查看是否有「复制」选项。';
        if (select(field)) hint.textContent = '已全选，尚未复制。若菜单中有「复制」，请点它。';
      }
      if (copied) return success();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          var result = navigator.clipboard.writeText(value);
          if (result && result.then) return result.then(success, manual);
        }
      } catch (ignore) {}
      manual();
    };
  }
  var note = document.getElementById('note');
  var link = document.getElementById('url');
  if (note) enable('copy', note.textContent);
  if (link) enable('share', link.href);
}());
