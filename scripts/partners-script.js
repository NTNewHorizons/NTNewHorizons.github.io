// Partners page: click a discount code to copy it.
(function () {
  'use strict';

  document.querySelectorAll('.perk-code[data-copy]').forEach(function (btn) {
    var label = btn.querySelector('span');
    var code = btn.getAttribute('data-copy');

    btn.addEventListener('click', function () {
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(code).then(function () {
        btn.classList.add('copied');
        label.textContent = 'Copied!';
        setTimeout(function () {
          btn.classList.remove('copied');
          label.textContent = code;
        }, 1500);
      }).catch(function () { /* clipboard blocked: the code is visible anyway */ });
    });
  });
})();
