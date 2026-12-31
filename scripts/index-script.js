// Home page: hero logo + splash text, stat counters, screenshot slider,
// click-to-load trailer and ModDex reviews. Shared behaviour (reveal,
// smooth scroll, footer) is in site.js; the background video and the
// YouTube API loader (window.whenYouTubeReady) are in index-background.js.

// ═══ Hero logo + Minecraft-style splash text ═══
(function () {
  'use strict';

  var heroLogo   = document.querySelector('.hero-logo');
  var heroSplash = document.getElementById('heroSplash');

  // Logo: try the production copy once, then fall back to a text title.
  if (heroLogo) {
    var fallbackHeroLogo = function () {
      if (!heroLogo.dataset.remoteFallback) {
        heroLogo.dataset.remoteFallback = 'true';
        heroLogo.src = 'https://ntnewhorizons.com/resources/hero-title.png';
        return;
      }
      heroLogo.hidden = true;
      var fallbackTitle = document.querySelector('.hero-logo-fallback');
      if (fallbackTitle) fallbackTitle.hidden = false;
    };
    heroLogo.addEventListener('error', fallbackHeroLogo);
    if (heroLogo.complete && !heroLogo.naturalWidth) fallbackHeroLogo();
  }

  if (!heroSplash) return;

  // The splash appears once its text is loaded AND the logo's intro animation is done.
  var splashTextReady = false;
  var splashLogoReady = !heroLogo;
  function revealSplash() {
    if (splashTextReady && splashLogoReady) heroSplash.classList.add('is-visible');
  }
  function markLogoReady() {
    splashLogoReady = true;
    revealSplash();
  }
  function onHeroLogoReady() {
    var animation = heroLogo.getAnimations
      ? heroLogo.getAnimations().find(function (a) { return a.animationName === 'heroLogoIn'; })
      : null;
    if (animation && animation.playState !== 'finished') {
      animation.finished.then(markLogoReady, markLogoReady);
    } else {
      markLogoReady();
    }
  }
  if (heroLogo) {
    heroLogo.addEventListener('load', onHeroLogoReady);
    heroLogo.addEventListener('error', function () { if (heroLogo.hidden) markLogoReady(); });
    if ((heroLogo.complete && heroLogo.naturalWidth) || heroLogo.hidden) onHeroLogoReady();
  }

  // Shrink the rotated splash so it fits under the logo and above the buttons.
  var measure = document.createElement('canvas').getContext('2d');
  function fitSplashText() {
    var logoWrap = heroSplash.closest('.hero-logo-wrap');
    var actions  = document.querySelector('.hero-actions');
    if (!measure || !logoWrap || !actions || !heroSplash.textContent) return;

    heroSplash.style.removeProperty('font-size');
    var styles = getComputedStyle(heroSplash);
    measure.font = styles.font;
    var textWidth  = measure.measureText(heroSplash.textContent).width;
    var angle      = 20 * Math.PI / 180;
    var lineHeight = parseFloat(styles.lineHeight);
    var overhang   = (textWidth * Math.sin(angle) + lineHeight * Math.cos(angle) - lineHeight) / 2;
    var available  = actions.getBoundingClientRect().top - logoWrap.getBoundingClientRect().bottom
                   + (parseFloat(styles.bottom) || 0) - 3;
    var widthFit   = logoWrap.clientWidth * 0.8 / textWidth;
    var heightFit  = overhang > 0 ? available / overhang : 1;
    var fit        = Math.max(0, Math.min(1, widthFit, heightFit));
    heroSplash.style.fontSize = (parseFloat(styles.fontSize) * fit) + 'px';
  }

  function setSplash(text) {
    heroSplash.textContent = text;
    fitSplashText();
    splashTextReady = true;
    revealSplash();
  }

  fetch('/splash.txt')
    .then(function (res) {
      if (!res.ok) throw new Error('Unable to load splash text');
      return res.text();
    })
    .then(function (text) {
      var lines = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
      setSplash(lines.length ? lines[Math.floor(Math.random() * lines.length)] : 'Nuclear Tech: New Horizons');
    })
    .catch(function () { setSplash('Nuclear Tech: New Horizons'); });

  window.addEventListener('resize', fitSplashText);
  if (document.fonts) document.fonts.ready.then(fitSplashText);

  // Gentle pulse, like the Minecraft title screen.
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var pulse = function (now) {
      var phase = ((now % 1000) / 1000) * Math.PI * 2;
      var scale = (1.8 - Math.abs(Math.sin(phase)) * 0.1) / 1.8;
      heroSplash.style.transform = 'rotate(-20deg) scale(' + scale + ')';
      requestAnimationFrame(pulse);
    };
    requestAnimationFrame(pulse);
  }
})();

// ═══ Animated stat counters ([data-count], optional data-suffix) ═══
(function () {
  'use strict';

  var DURATION = 1400;

  function animateCounter(el) {
    var target = parseInt(el.dataset.count, 10);
    var suffix = el.dataset.suffix || '';
    var start  = performance.now();
    function step(now) {
      var progress = Math.min((now - start) / DURATION, 1);
      var eased    = 1 - Math.pow(1 - progress, 3); // ease-out cubic
      el.textContent = Math.round(eased * target) + suffix;
      if (progress < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        animateCounter(entry.target);
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.5 });

  document.querySelectorAll('[data-count]').forEach(function (el) { observer.observe(el); });
})();

// ═══ Screenshot slider (data: /resources/screenshots/list.json) ═══
(function () {
  'use strict';

  var DURATION      = 5000; // ms per slide
  var SLIDE_TIME_MS = 550;  // must match the track transition below

  var sliderEl     = document.getElementById('screenshotSlider');
  if (!sliderEl) return;
  var viewport     = document.getElementById('sliderViewport');
  var infoCard     = document.getElementById('sliderInfoCard');
  var infoTitle    = document.getElementById('sliderInfoTitle');
  var infoDesc     = document.getElementById('sliderInfoDesc');
  var dotsWrap     = document.getElementById('sliderDots');
  var counterEl    = document.getElementById('sliderCounter');
  var progressFill = document.getElementById('sliderProgressFill');

  var slides    = [];
  var current   = 0;
  var autoTimer = null;
  var paused    = false;
  var busy      = false; // blocks overlapping transitions
  var track     = null;

  // list.json is either [{ title, desc, file }] or { "<title>": { desc, file } }.
  function parse(data) {
    if (Array.isArray(data)) return data;
    return Object.keys(data).map(function (title) {
      return { title: title, desc: data[title].desc || '', file: data[title].file || '' };
    });
  }

  function build(screenshots) {
    viewport.innerHTML = '';
    dotsWrap.innerHTML = '';
    slides = screenshots;

    track = document.createElement('div');
    track.className = 'slider-track';

    screenshots.forEach(function (s, i) {
      var slide = document.createElement('div');
      slide.className = 'slider-slide';
      var img = document.createElement('img');
      img.src       = '/resources/screenshots/' + s.file;
      img.alt       = s.title || 'Screenshot ' + (i + 1);
      img.loading   = i === 0 ? 'eager' : 'lazy';
      img.draggable = false;
      slide.appendChild(img);
      track.appendChild(slide);

      var dot = document.createElement('button');
      dot.className = 'slider-dot' + (i === 0 ? ' active' : '');
      dot.setAttribute('aria-label', 'Go to screenshot ' + (i + 1) + (s.title ? ': ' + s.title : ''));
      dot.addEventListener('click', function () { goTo(i); });
      dotsWrap.appendChild(dot);
    });

    viewport.appendChild(track);
    moveTrack(0, false);
    updateMeta(0);
    startAuto();
  }

  function moveTrack(idx, animate) {
    track.style.transition = animate
      ? 'transform ' + SLIDE_TIME_MS + 'ms cubic-bezier(0.77,0,0.175,1)'
      : 'none';
    track.style.transform = 'translateX(-' + (idx * 100) + '%)';
  }

  // Info card (flickers out/in), dots and counter.
  function updateMeta(idx) {
    var s = slides[idx];
    infoCard.classList.add('transitioning');
    setTimeout(function () {
      infoTitle.textContent = s.title || '';
      infoDesc.textContent  = s.desc  || '';
      infoCard.classList.remove('transitioning');
    }, 200);
    if (counterEl) counterEl.textContent = (idx + 1) + ' / ' + slides.length;
    dotsWrap.querySelectorAll('.slider-dot').forEach(function (el, i) {
      el.classList.toggle('active', i === idx);
    });
  }

  function goTo(idx, keepAuto) {
    if (busy || slides.length < 2) return;
    var target = ((idx % slides.length) + slides.length) % slides.length;
    if (target === current) return;
    busy = true;
    current = target;
    moveTrack(current, true);
    updateMeta(current);
    setTimeout(function () { busy = false; }, SLIDE_TIME_MS);
    if (!keepAuto && !paused) startAuto();
  }

  // Auto-advance, with a progress bar filling over DURATION.
  function startAuto() {
    clearTimeout(autoTimer);
    progressFill.style.transition = 'none';
    progressFill.style.width = '0%';
    void progressFill.offsetWidth; // force reflow so the transition restarts
    progressFill.style.transition = 'width ' + DURATION + 'ms linear';
    progressFill.style.width = '100%';
    autoTimer = setTimeout(function () {
      goTo(current + 1, true);
      startAuto();
    }, DURATION);
  }

  // Pause on hover, freezing the progress bar where it is.
  sliderEl.addEventListener('mouseenter', function () {
    paused = true;
    clearTimeout(autoTimer);
    var pct = parseFloat(getComputedStyle(progressFill).width) /
              parseFloat(getComputedStyle(progressFill.parentElement).width) * 100;
    progressFill.style.transition = 'none';
    progressFill.style.width = pct.toFixed(2) + '%';
  });
  sliderEl.addEventListener('mouseleave', function () {
    paused = false;
    if (slides.length) startAuto();
  });

  document.getElementById('sliderPrev').addEventListener('click', function () { goTo(current - 1); });
  document.getElementById('sliderNext').addEventListener('click', function () { goTo(current + 1); });

  sliderEl.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft')  { e.preventDefault(); goTo(current - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); goTo(current + 1); }
  });

  // Swipe (horizontal only, so it doesn't fight page scroll) and mouse drag.
  var touchX = 0, touchY = 0;
  sliderEl.addEventListener('touchstart', function (e) {
    touchX = e.touches[0].clientX;
    touchY = e.touches[0].clientY;
  }, { passive: true });
  sliderEl.addEventListener('touchend', function (e) {
    var dx = e.changedTouches[0].clientX - touchX;
    var dy = e.changedTouches[0].clientY - touchY;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 40) goTo(current + (dx < 0 ? 1 : -1));
  }, { passive: true });

  var dragX = 0, dragging = false;
  sliderEl.addEventListener('mousedown', function (e) { dragX = e.clientX; dragging = true; });
  window.addEventListener('mouseup', function (e) {
    if (!dragging) return;
    dragging = false;
    var dx = e.clientX - dragX;
    if (Math.abs(dx) > 50) goTo(current + (dx < 0 ? 1 : -1));
  });

  fetch('/resources/screenshots/list.json')
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function (data) {
      var items = parse(data);
      if (!items.length) throw new Error('empty list');
      build(items);
    })
    .catch(function (err) {
      console.warn('[Slider] Could not load screenshots:', err);
      viewport.innerHTML =
        '<div class="slider-error"><i class="fas fa-image"></i>No screenshots found.</div>';
    });
})();

// ═══ Trailer: click-to-load (youtube-nocookie, nothing loads before the click) ═══
(function () {
  'use strict';

  var thumb = document.getElementById('videoThumb');
  var frame = document.getElementById('videoFrame');
  if (!thumb || !frame) return;

  thumb.addEventListener('click', function () {
    var iframe = document.createElement('iframe');
    iframe.id = 'trailerPlayer';
    iframe.src = 'https://www.youtube-nocookie.com/embed/vRPZX2XQVxk' +
      '?autoplay=1&rel=0&color=white&modestbranding=1&enablejsapi=1';
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    frame.appendChild(iframe);
    thumb.remove();

    // Start at 25% volume once the IFrame API can talk to the player.
    if (window.whenYouTubeReady) {
      window.whenYouTubeReady(function () {
        new YT.Player('trailerPlayer', { events: { onReady: function (e) { e.target.setVolume(25); } } });
      });
    }
  });
})();

// ═══ ModDex reviews (via the /api/moddex/reviews proxy) ═══
(function () {
  'use strict';

  var track   = document.getElementById('reviewsTrack');
  var loading = document.getElementById('reviewsLoading');
  if (!track) return;

  // Always shown, between the real reviews.
  var BOBCAT_CARD =
    '<div class="review-card review-card-special">' +
      '<div class="review-card-header">' +
        '<span class="review-author">The Bobcat</span>' +
        '<span class="review-stars">?????</span>' +
      '</div>' +
      '<div class="review-text">i see it popping up in the github fork graph on occasion and i\'m scared</div>' +
    '</div>';

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function starsHtml(rating) {
    var full = Math.floor(rating);
    var half = rating - full >= 0.5;
    var html = '';
    for (var i = 0; i < 5; i++) {
      var cls = i < full ? 'star-full' : (i === full && half ? 'star-half' : 'star-empty');
      html += '<span class="' + cls + '">★</span>';
    }
    return html;
  }

  function cardHtml(r) {
    var author = escapeHtml((r.author && r.author.name) || 'Anonymous');
    var text   = escapeHtml(r.content || r.title || '');
    var url    = 'https://moddex.gg/modpack/ntnewhorizons/reviews/' + encodeURIComponent(r.id);
    return '<a href="' + url + '" target="_blank" rel="noopener noreferrer" class="review-card">' +
        '<div class="review-card-header">' +
          '<span class="review-author">' + author + '</span>' +
          '<span class="review-stars">' + starsHtml(r.rating) + '</span>' +
        '</div>' +
        '<div class="review-text">' + text + '</div>' +
      '</a>';
  }

  // The track holds the cards twice so the CSS marquee loops seamlessly.
  function render(reviews) {
    var cards = reviews.length
      ? reviews.slice(0, 4).map(cardHtml).concat([BOBCAT_CARD], reviews.slice(4).map(cardHtml))
      : [BOBCAT_CARD];
    track.innerHTML = cards.join('') + cards.join('');
    track.style.setProperty('--scroll-duration', Math.max(20, (reviews.length + 1) * 6) + 's');
    if (loading) loading.style.display = 'none';
  }

  fetch('/api/moddex/reviews')
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function (data) {
      // The proxy already drops low-rated / empty reviews; show best first.
      render((data.data || []).sort(function (a, b) { return b.rating - a.rating; }));
    })
    .catch(function (err) {
      console.warn('[Reviews]', err);
      if (loading) loading.style.display = 'none';
      track.innerHTML = '<div class="reviews-error"><i class="fas fa-triangle-exclamation"></i>Could not load reviews.</div>';
    });
})();
