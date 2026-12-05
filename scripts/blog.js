// Shared behaviour for every /blog page.

// Forms with data-confirm="..." ask before submitting (delete buttons).
document.addEventListener('submit', function (e) {
  var msg = e.target.getAttribute && e.target.getAttribute('data-confirm');
  if (msg && !window.confirm(msg)) e.preventDefault();
});
