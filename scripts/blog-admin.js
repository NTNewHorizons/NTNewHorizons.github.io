// Blog admin panel: tabs, post editor (Markdown toolbar, live preview,
// shortcuts, slug auto-fill) and image uploads. Loaded (deferred) after
// marked.min.js on /blog/admin pages only.
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  // ── Tabs ──────────────────────────────────────────────────────────────────
  document.querySelectorAll('.admin-tab').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var name = btn.dataset.tab;
      document.querySelectorAll('.admin-tab').forEach(function (t) {
        t.classList.toggle('active', t === btn);
      });
      document.querySelectorAll('.admin-panel').forEach(function (p) {
        p.classList.toggle('active', p.id === 'tab-' + name);
      });
      history.replaceState(null, '', name === 'users' ? '/blog/admin/users' : '/blog/admin');
    });
  });

  var form   = $('postForm');
  var editor = $('mdEditor');
  if (!form || !editor) return;

  // ── Live preview ──────────────────────────────────────────────────────────
  var preview = $('mdPreview');
  function updatePreview() {
    if (window.marked && preview) {
      preview.innerHTML = window.marked.parse(editor.value, { gfm: true, breaks: true });
    }
  }
  editor.addEventListener('input', updatePreview);
  updatePreview();

  // ── Slug auto-fill for new posts (until the slug is edited by hand) ──────
  if (form.dataset.new) {
    var slug = $('slugInput');
    var slugEdited = false;
    slug.addEventListener('input', function () { slugEdited = true; });
    $('titleInput').addEventListener('input', function () {
      if (!slugEdited) {
        slug.value = this.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
      }
    });
  }

  // ── Cover image preview ───────────────────────────────────────────────────
  var coverInput   = $('imageUrlInput');
  var coverPreview = $('coverPreview');
  // Same rule as the server (isImageUrl in blog/routes/admin.js): absolute
  // http(s) URLs, or "/..." paths on this site. Anything else isn't previewed.
  function safeImageUrl(raw) {
    if (!raw || /\s/.test(raw)) return '';
    var url;
    try { url = new URL(raw, window.location.origin); } catch (e) { return ''; }
    if (raw.charAt(0) === '/' && raw.charAt(1) !== '/') {
      return url.origin === window.location.origin ? url.href : '';
    }
    return /^https?:\/\//i.test(raw) ? url.href : '';
  }

  function updateCoverPreview() {
    var url = safeImageUrl(coverInput.value.trim());
    coverPreview.classList.toggle('show', !!url);
    if (url) coverPreview.src = url; else coverPreview.removeAttribute('src');
  }
  coverInput.addEventListener('input', updateCoverPreview);
  updateCoverPreview(); // also vets a stored cover URL on page load

  // ── Uploads ───────────────────────────────────────────────────────────────
  // Buttons with data-pick="<file input id>" open that file picker.
  document.querySelectorAll('[data-pick]').forEach(function (btn) {
    btn.addEventListener('click', function () { $(btn.dataset.pick).click(); });
  });

  // POST the file; multipart bodies are parsed after the CSRF check, so the
  // token goes in the x-csrf-token header. Resolves to the uploaded URL.
  function uploadImage(file) {
    var fd = new FormData();
    fd.append('image', file);
    var token = form.querySelector('input[name="_csrf"]');
    return fetch('/blog/admin/upload', {
      method: 'POST',
      body: fd,
      headers: { 'x-csrf-token': token ? token.value : '' },
    }).then(function (res) {
      return res.json().catch(function () { return { error: 'HTTP ' + res.status }; });
    }).then(function (data) {
      if (!data.url) throw new Error(data.error || 'Upload failed');
      return data.url;
    });
  }

  // Wire a hidden file input: run `onUrl` with the uploaded URL.
  function onFilePicked(inputId, btnId, onStart, onUrl, onError) {
    var input = $(inputId);
    var btn   = $(btnId);
    if (!input || !btn) return;
    input.addEventListener('change', function () {
      var file = input.files[0];
      if (!file) return;
      btn.disabled = true;
      onStart(btn);
      uploadImage(file).then(onUrl, onError).then(function () {
        btn.disabled = false;
        input.value = '';
      });
    });
  }

  var coverStatus = $('coverStatus');
  onFilePicked('coverFileInput', 'coverUploadBtn',
    function () { coverStatus.textContent = 'Uploading...'; },
    function (url) {
      coverInput.value = url;
      updateCoverPreview();
      coverStatus.textContent = 'Uploaded!';
      setTimeout(function () { coverStatus.textContent = ''; }, 2500);
    },
    function (err) { coverStatus.textContent = 'Error: ' + err.message; });

  var imgBtnLabel = '';
  onFilePicked('mdImgFileInput', 'mdImgUploadBtn',
    function (btn) { imgBtnLabel = btn.innerHTML; btn.textContent = '⏳ Uploading...'; },
    function (url) { $('mdImgUploadBtn').innerHTML = imgBtnLabel; insert('\n![image](' + url + ')\n'); },
    function (err) { $('mdImgUploadBtn').innerHTML = imgBtnLabel; alert('Upload failed: ' + err.message); });

  // ── Markdown formatting ───────────────────────────────────────────────────
  function selection() {
    return editor.value.substring(editor.selectionStart, editor.selectionEnd);
  }

  // Replace the selection with `text`; the caret ends up after it.
  function insert(text) {
    var start = editor.selectionStart;
    editor.value = editor.value.substring(0, start) + text + editor.value.substring(editor.selectionEnd);
    editor.selectionStart = editor.selectionEnd = start + text.length;
    editor.focus();
    updatePreview();
  }

  // Wrap the selection (or a placeholder) and keep the inner text selected.
  function wrap(before, after, placeholder) {
    var start = editor.selectionStart;
    var inner = selection() || placeholder;
    editor.value = editor.value.substring(0, start) + before + inner + after + editor.value.substring(editor.selectionEnd);
    editor.selectionStart = start + before.length;
    editor.selectionEnd   = start + before.length + inner.length;
    editor.focus();
    updatePreview();
  }

  // Block-level insert on its own line: prefix + (selection or placeholder).
  function block(prefix, placeholder) {
    insert('\n' + prefix + (selection() || placeholder) + '\n');
  }

  var FENCE = '```';
  var ACTIONS = {
    bold:      function () { wrap('**', '**', 'bold text'); },
    italic:    function () { wrap('_', '_', 'italic text'); },
    strike:    function () { wrap('~~', '~~', 'strikethrough'); },
    code:      function () { wrap('`', '`', 'code'); },
    h1:        function () { block('# ', 'Heading 1'); },
    h2:        function () { block('## ', 'Heading 2'); },
    h3:        function () { block('### ', 'Heading 3'); },
    ul:        function () { block('- ', 'List item'); },
    ol:        function () { block('1. ', 'List item'); },
    quote:     function () { block('> ', 'Quoted text'); },
    hr:        function () { insert('\n\n---\n\n'); },
    codeblock: function () { insert('\n' + FENCE + '\n' + (selection() || 'code here') + '\n' + FENCE + '\n'); },
    table:     function () {
      insert('\n| Column 1 | Column 2 | Column 3 |\n|----------|----------|----------|\n| Cell     | Cell     | Cell     |\n');
    },
    link: function () {
      var url = prompt('URL:', 'https://');
      if (url) insert('[' + (selection() || 'link text') + '](' + url + ')');
    },
    imgurl: function () {
      var url = prompt('Image URL:', 'https://');
      if (url) insert('\n![' + (selection() || 'alt text') + '](' + url + ')\n');
    },
  };

  document.querySelectorAll('[data-md]').forEach(function (btn) {
    btn.addEventListener('click', function () { ACTIONS[btn.dataset.md](); });
  });

  var SHORTCUTS = { b: 'bold', i: 'italic', k: 'link' };
  editor.addEventListener('keydown', function (e) {
    var action = SHORTCUTS[e.key];
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && action) {
      e.preventDefault();
      ACTIONS[action]();
    }
  });
})();
