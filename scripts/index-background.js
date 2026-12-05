// Home page background: cycles between the local black-hole video and muted
// YouTube clips, cross-fading ~2.5 s before each one ends. Also provides the
// shared YouTube IFrame API loader used by the trailer in index-script.js.
(function () {
  'use strict';

  // ── YouTube IFrame API: load once, queue callbacks until it is ready ──
  var ytQueue = [];
  var ytLoaded = false;
  window.onYouTubeIframeAPIReady = function () {
    ytLoaded = true;
    ytQueue.splice(0).forEach(function (cb) { cb(); });
  };
  window.whenYouTubeReady = function (cb) {
    if (ytLoaded) cb(); else ytQueue.push(cb);
  };
  var api = document.createElement('script');
  api.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(api);

  // ── Background rotation ──
  var BLACKHOLE = 'blackhole';
  var VIDEOS = [BLACKHOLE, 'a9n6abjdiKI', 'wMe3Qcc5_Ns']; // 'blackhole' or YouTube ids
  var FADE_MS = 800;
  var LEAD_S  = 2.5; // start the cross-fade this long before the end

  var bhVideo = document.getElementById('blackholeVideo');
  var bhBg    = document.getElementById('blackholeContainer');
  var ytBg    = document.getElementById('youtubeBg');
  if (!bhVideo || !bhBg || !ytBg) return;

  var currentIdx = -1;
  var busy = false;
  var ytPlayer = null;
  var ytReady = false;
  var ytTimer = null;

  function pickNext() {
    var pool = [];
    for (var i = 0; i < VIDEOS.length; i++) if (i !== currentIdx) pool.push(i);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function playBlackhole() {
    currentIdx = 0;
    bhVideo.currentTime = 0;
    bhVideo.play();
    bhBg.classList.add('bg-active');
  }

  function showBg(idx) {
    if (idx === currentIdx || busy) return;
    busy = true;
    var prev = currentIdx;
    currentIdx = idx;

    if (prev !== -1) {
      if (VIDEOS[prev] === BLACKHOLE) {
        bhBg.classList.remove('bg-active');
      } else {
        ytBg.classList.remove('bg-active');
        if (ytPlayer && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
      }
    }

    setTimeout(function () {
      if (VIDEOS[idx] === BLACKHOLE || !ytReady) {
        playBlackhole(); // also the fallback while YouTube isn't ready
      } else {
        ytPlayer.loadVideoById(VIDEOS[idx]);
        ytBg.classList.add('bg-active');
      }
      busy = false;
    }, FADE_MS);
  }

  function nextBg() { showBg(pickNext()); }

  // Black-hole video: fade out shortly before it ends.
  var bhFadeStarted = false;
  bhVideo.addEventListener('timeupdate', function () {
    if (!bhFadeStarted && bhVideo.duration && bhVideo.duration - bhVideo.currentTime < LEAD_S) {
      bhFadeStarted = true;
      nextBg();
    }
  });
  bhVideo.addEventListener('ended', function () {
    if (!bhFadeStarted) nextBg();
    bhFadeStarted = false;
  });
  bhVideo.addEventListener('playing', function () { bhFadeStarted = false; });

  // YouTube clips: poll the play position (the API has no "near end" event).
  function onYtState(e) {
    clearInterval(ytTimer);
    if (e.data === YT.PlayerState.PLAYING) {
      ytTimer = setInterval(function () {
        var dur = ytPlayer.getDuration();
        if (dur && dur - ytPlayer.getCurrentTime() < LEAD_S) {
          clearInterval(ytTimer);
          nextBg();
        }
      }, 250);
    } else if (e.data === YT.PlayerState.ENDED) {
      nextBg(); // safety net if the poll missed the window
    }
  }

  window.whenYouTubeReady(function () {
    ytPlayer = new YT.Player('ytBgPlayer', {
      host: 'https://www.youtube-nocookie.com',
      videoId: VIDEOS[1],
      playerVars: {
        autoplay: 0, mute: 1, controls: 0,
        modestbranding: 1, rel: 0,
        iv_load_policy: 3, disablekb: 1, fs: 0,
        playsinline: 1, cc_load_policy: 0,
      },
      events: {
        onReady: function () { ytReady = true; },
        onStateChange: onYtState,
      },
    });
  });

  setTimeout(playBlackhole, 300);
})();
