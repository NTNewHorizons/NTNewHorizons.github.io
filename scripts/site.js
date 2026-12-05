// Shared behaviour for every main (EJS) page. Loaded from partials/footer.ejs
// before the page's own script.
(function () {
  'use strict';

  // ── Footer year ──
  var yearEl = document.getElementById('currentYear');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  // ── Scroll reveal: .reveal elements fade in once they enter the viewport ──
  var revealEls = document.querySelectorAll('.reveal');
  if (revealEls.length) {
    var revealObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add('visible');
          revealObs.unobserve(e.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -50px 0px' });
    revealEls.forEach(function (el) { revealObs.observe(el); });
  }

  // In-page links scroll natively (html { scroll-behavior: smooth } plus
  // scroll-margin-top in CSS), so the URL and history update as usual.

  // ── Dismissible banners (state kept in localStorage) ──
  function dismissible(el, storageKey, closeBtn) {
    if (!el) return;
    if (localStorage.getItem(storageKey)) { el.remove(); return; }
    if (!closeBtn) return;
    closeBtn.addEventListener('click', function () {
      el.classList.add('hiding');
      el.addEventListener('animationend', function () { el.remove(); }, { once: true });
      localStorage.setItem(storageKey, 'true');
    });
  }

  // Joke cookie banner (the site sets no tracking cookies): Accept/Decline
  // open Wikipedia pages, the X dismisses it.
  dismissible(document.getElementById('jokeBanner'), 'jokeBannerDismissed',
    document.getElementById('jokeBannerClose'));
  var jokeLinks = {
    jokeAccept:  'https://en.wikipedia.org/wiki/Cookie',
    jokeDecline: 'https://en.wikipedia.org/wiki/Diabetes',
  };
  Object.keys(jokeLinks).forEach(function (id) {
    var btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', function () { window.open(jokeLinks[id], '_blank'); });
  });

  // OST announcement bar
  dismissible(document.getElementById('announcementBar'), 'ostAnnouncementDismissed',
    document.getElementById('announcementClose'));
})();
