// Copy is an optional enhancement. Reading, editing and sharing use HTML only.
(function () {
  function enable(id, value) {
    var button = document.getElementById(id);
    if (!button || !navigator.clipboard || !navigator.clipboard.writeText) return;
    var label = button.innerText;
    button.style.display = 'inline-block';
    button.onclick = function () {
      function status(text) {
        button.innerText = text;
        setTimeout(function () { button.innerText = label; }, 1800);
      }
      navigator.clipboard.writeText(value).then(function () { status('已复制'); },
        function () { status('请手动复制'); });
    };
  }
  var note = document.getElementById('note');
  var link = document.getElementById('url');
  if (note) enable('copy', note.textContent);
  if (link) enable('share', link.href);
}());
