(function () {
  'use strict';

  var stage = document.getElementById('stage');
  var cv = document.getElementById('cv');
  var ctx = cv.getContext('2d');
  var lvlBadge = document.getElementById('lvlBadge');
  var diffBadge = document.getElementById('diffBadge');
  var boxProg = document.getElementById('boxProg');
  var hintBanner = document.getElementById('hintBanner');
  var toastEl = document.getElementById('toast');

  var ovPause = document.getElementById('ovPause');
  var ovLevels = document.getElementById('ovLevels');
  var ovWin = document.getElementById('ovWin');
  var ovFail = document.getElementById('ovFail');
  var ovResetConfirm = document.getElementById('ovResetConfirm');

  var lvlGrid = document.getElementById('lvlGrid');
  var mapProgTxt = document.getElementById('mapProgTxt');
  var chapDesc = document.getElementById('chapDesc');
  var chapTabs = document.getElementById('chapTabs');
  var btnChapPrev = document.getElementById('btnChapPrev');
  var btnChapNext = document.getElementById('btnChapNext');

  var APP_ID = 'com.screwbolt.jam.puzzle';
  var STORAGE_KEY = 'screw_bolt_jam_save_v2';
  var state = 'play'; // 'play' | 'paused' | 'win' | 'fail'
  var pausedBySdk = false;
  var currentLevel = 1;
  var maxUnlocked = 1;
  var totalSolved = 0;
  var coins = 0;
  var winStreak = 0;
  var mapChapterRange = [1, 20];
  var chapWindowStart = 0;

  var cvConfetti = document.getElementById('cvConfetti');
  var cCtx = cvConfetti ? cvConfetti.getContext('2d') : null;
  var confetti = [];

  var hudCoins = document.getElementById('hudCoins');
  var hudStreak = document.getElementById('hudStreak');
  var streakNum = document.getElementById('streakNum');
  var streakNudge = document.getElementById('streakNudge');
  var btnUndo = document.getElementById('btnUndo');
  var badgeUndo = document.getElementById('badgeUndo');
  var badgeHole = document.getElementById('badgeHole');
  var badgeMagnet = document.getElementById('badgeMagnet');
  var badgeSmash = document.getElementById('badgeSmash');

  // Dynamic Difficulty & Player Style Adjustment (DDA)
  var playerStats = {
    fastStreak: 0,
    failStreak: 0,
    adaptiveTier: 'standard', // 'relaxed' | 'standard' | 'pro'
    style: 'balanced'         // 'speed' | 'planner' | 'balanced'
  };
  var lvlStartAt = Date.now();
  var lvlFails = 0;
  var lvlBoosters = 0;
  var tapSumMs = 0;
  var tapCount = 0;
  var lastTapAt = Date.now();
  var lastActionAt = Date.now();
  var idleHintScrewId = 0;
  var maxBufUsedThisLvl = 0;
  var streakNudgeT = 0;
  var streakWarnShown = false;
  var curDiffTag = '';
  var undoStack = [];
  var boxGen = 0;

  var colorMap = {};
  ScrewLevels.COLORS.forEach(function (c) { colorMap[c.id] = c; });

  var dpr = 1, cw = 400, ch = 560;
  var boardScale = 1, boardOx = 0, boardOy = 0;
  var boxSlots = [];
  var bufHoles = [];
  var boxQueue = [];
  var clearedBoxes = 0;
  var totalBoxes = 0;

  var plates = [];
  var screws = [];
  var flying = [];
  var particles = [];
  var holeAddsThisLvl = 0;
  var reviveUsed = false;

  var toastT = 0;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.classList.remove('show'); }, 1850);
  }

  var lastSavedAt = 0;
  var lastResetAt = 0;

  function readLocalKey(k) {
    try {
      if (window.safeStorage && typeof window.safeStorage.getItem === 'function') {
        var sv = window.safeStorage.getItem(k);
        if (sv) return sv;
      }
      if (window.localStorage && typeof window.localStorage.getItem === 'function') {
        return window.localStorage.getItem(k);
      }
    } catch (e) {}
    return null;
  }

  function writeLocalKey(k, val) {
    try {
      if (window.safeStorage && typeof window.safeStorage.setItem === 'function') {
        window.safeStorage.setItem(k, val);
      }
      if (window.localStorage && typeof window.localStorage.setItem === 'function') {
        window.localStorage.setItem(k, val);
      }
    } catch (e) {}
  }

  function idbSync(mode, val, cb) {
    try {
      var idb = window.indexedDB;
      if (!idb || typeof idb.open !== 'function') { if (cb) cb(null); return; }
      var req = idb.open('screw_bolt_jam_db', 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onerror = function () { if (cb) cb(null); };
      req.onsuccess = function () {
        try {
          var db = req.result;
          var tx = db.transaction('kv', mode === 'put' ? 'readwrite' : 'readonly');
          var st = tx.objectStore('kv');
          if (mode === 'put') {
            st.put(val, STORAGE_KEY);
          } else {
            var gr = st.get(STORAGE_KEY);
            gr.onsuccess = function () { if (cb) cb(gr.result || null); };
            gr.onerror = function () { if (cb) cb(null); };
          }
        } catch (err) { if (cb) cb(null); }
      };
    } catch (e) { if (cb) cb(null); }
  }

  function saveProgress() {
    lastSavedAt = Date.now();
    var payload = JSON.stringify({
      level: currentLevel,
      maxUnlocked: maxUnlocked,
      solved: totalSolved,
      coins: coins,
      winStreak: winStreak,
      stats: playerStats,
      savedAt: lastSavedAt,
      resetAt: lastResetAt
    });
    writeLocalKey(STORAGE_KEY, payload);
    idbSync('put', payload);
  }

  function applySavedData(d) {
    if (!d || typeof d !== 'object') return;
    // If incoming data represents a newer explicit campaign reset than what we currently hold, apply reset cleanly!
    var inReset = d.resetAt || 0;
    var inSaved = d.savedAt || 0;
    if (inReset > lastSavedAt && inReset >= lastResetAt) {
      lastResetAt = inReset;
      lastSavedAt = Math.max(lastSavedAt, inSaved);
      currentLevel = Math.max(1, Math.floor(d.level || 1));
      maxUnlocked = Math.max(1, Math.floor(d.maxUnlocked || 1));
      totalSolved = Math.max(0, Math.floor(d.solved || 0));
      winStreak = Math.max(0, Math.floor(d.winStreak || 0));
      if (d.coins >= 0) coins = Math.max(coins, Math.floor(d.coins));
      if (ScrewLevels.ensureHorizon) ScrewLevels.ensureHorizon(maxUnlocked);
      return;
    }
    // If we hold a newer explicit reset than stale incoming data, only merge coins upward and reject stale levels!
    if (lastResetAt > inSaved && inSaved > 0) {
      if (d.coins >= 0) coins = Math.max(coins, Math.floor(d.coins));
      return;
    }
    lastSavedAt = Math.max(lastSavedAt, inSaved);
    if (d.level >= 1) currentLevel = Math.max(currentLevel, Math.floor(d.level));
    if (d.maxUnlocked >= 1) maxUnlocked = Math.max(maxUnlocked, Math.floor(d.maxUnlocked));
    if (d.solved >= 0) totalSolved = Math.max(totalSolved, Math.floor(d.solved));
    if (d.coins >= 0) coins = Math.max(coins, Math.floor(d.coins));
    if (d.winStreak >= 0) winStreak = Math.max(winStreak, Math.floor(d.winStreak));
    if (d.stats && typeof d.stats === 'object') {
      playerStats.fastStreak = d.stats.fastStreak || 0;
      playerStats.failStreak = d.stats.failStreak || 0;
      if (d.stats.adaptiveTier) playerStats.adaptiveTier = d.stats.adaptiveTier;
      if (d.stats.style) playerStats.style = d.stats.style;
    }
    maxUnlocked = Math.max(maxUnlocked, currentLevel);
    if (ScrewLevels.ensureHorizon) ScrewLevels.ensureHorizon(maxUnlocked);
  }

  function loadProgress(done) {
    try {
      var raw = readLocalKey(STORAGE_KEY) || readLocalKey('screw_bolt_jam_save_v1');
      if (raw) applySavedData(JSON.parse(raw));
    } catch (e) {}

    var doneCalled = false;
    var finishOnce = function () {
      if (doneCalled) return;
      doneCalled = true;
      done();
    };

    var t = setTimeout(finishOnce, 300);
    idbSync('get', null, function (idbRaw) {
      clearTimeout(t);
      try {
        if (idbRaw) applySavedData(typeof idbRaw === 'string' ? JSON.parse(idbRaw) : idbRaw);
      } catch (e) {}
      finishOnce();
    });
  }

  function layoutBoard() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cw = Math.max(180, stage.clientWidth);
    ch = Math.max(180, stage.clientHeight);
    cv.width = Math.round(cw * dpr);
    cv.height = Math.round(ch * dpr);

    var nBox = boxSlots.length || 2;
    var boxGap = Math.max(6, Math.min(12, Math.floor(cw * 0.025)));
    var bw = Math.min(118, Math.max(52, Math.floor((cw - 24 - (nBox - 1) * boxGap) / Math.max(2, nBox))));
    var bh = Math.max(32, Math.min(54, Math.round(ch * 0.125)));
    var boxY = Math.max(7, Math.min(14, Math.round(ch * 0.025)));
    var totalBW = nBox * bw + (nBox - 1) * boxGap;
    var bx0 = (cw - totalBW) / 2;
    for (var i = 0; i < boxSlots.length; i++) {
      boxSlots[i].x = bx0 + i * (bw + boxGap);
      boxSlots[i].y = boxY;
      boxSlots[i].w = bw;
      boxSlots[i].h = bh;
    }

    var nBuf = bufHoles.length || 5;
    var r = Math.min(18, Math.max(8.5, Math.floor((cw - 26) / (nBuf * 2.85))));
    var gap = r * 2.65;
    var startX = cw / 2 - ((nBuf - 1) * gap) / 2;
    var bufY = boxY + bh + Math.max(15, Math.min(28, r + 10));
    for (var j = 0; j < bufHoles.length; j++) {
      bufHoles[j].x = startX + j * gap;
      bufHoles[j].y = bufY;
      bufHoles[j].r = r;
    }

    var topAreaH = bufY + r + 10;
    if (streakNudge) streakNudge.style.top = (topAreaH - 2) + 'px';

    var availW = Math.max(120, cw - 16);
    var availH = Math.max(120, ch - topAreaH - 14);
    boardScale = Math.min(availW / 385, availH / 345);
    boardOx = (cw - 400 * boardScale) / 2;
    boardOy = topAreaH + Math.max(2, (availH - 355 * boardScale) / 2);
  }

  function worldToScreen(wx, wy) {
    return { x: boardOx + wx * boardScale, y: boardOy + wy * boardScale };
  }

  function screenToWorld(sx, sy) {
    return { x: (sx - boardOx) / boardScale, y: (sy - boardOy) / boardScale };
  }

  function getScrewById(id) {
    for (var i = 0; i < screws.length; i++) if (screws[i].id === id) return screws[i];
    return null;
  }

  function showStreakNudge(msg, actionable, durMs) {
    if (!streakNudge) return;
    clearTimeout(streakNudgeT);
    streakNudge.textContent = msg;
    streakNudge.dataset.action = actionable ? 'hole' : '';
    streakNudge.hidden = false;
    streakNudge.classList.add('show');
    streakNudgeT = setTimeout(function () {
      streakNudge.classList.remove('show');
      setTimeout(function () {
        if (!streakNudge.classList.contains('show')) streakNudge.hidden = true;
      }, 260);
    }, durMs || 4200);
  }

  function hideStreakNudge() {
    clearTimeout(streakNudgeT);
    if (streakNudge) {
      streakNudge.classList.remove('show');
      streakNudge.hidden = true;
    }
  }

  function captureUndoSnapshot() {
    var snap = {
      plates: plates.map(function (p) { return Object.assign({}, p); }),
      screws: screws.map(function (s) { return Object.assign({}, s); }),
      boxSlots: boxSlots.map(function (b) { return { color: b.color, slots: b.slots.slice(), scale: b.scale, closing: b.closing }; }),
      boxQueue: boxQueue.slice(),
      bufHoles: bufHoles.map(function (h) { return { x: h.x, y: h.y, r: h.r, color: h.color, isExtra: !!h.isExtra }; }),
      clearedBoxes: clearedBoxes
    };
    undoStack.push(snap);
    if (undoStack.length > 15) undoStack.shift();
    updateDockBadges();
  }

  var prewarmTimer = 0;
  function startLevel(num, opts) {
    var preserveFails = !!(opts && opts.preserveFails);
    currentLevel = Math.max(1, Math.floor(num || 1));
    maxUnlocked = Math.max(maxUnlocked, currentLevel);
    if (ScrewLevels.ensureHorizon) ScrewLevels.ensureHorizon(maxUnlocked);
    state = 'play';
    reviveUsed = false;
    holeAddsThisLvl = 0;
    if (!preserveFails) lvlFails = 0;
    lvlStartAt = Date.now();
    lvlBoosters = 0;
    tapSumMs = 0;
    tapCount = 0;
    lastTapAt = Date.now();
    lastActionAt = Date.now();
    idleHintScrewId = 0;
    maxBufUsedThisLvl = 0;
    streakWarnShown = false;
    undoStack = [];
    boxGen++;
    flying = [];
    particles = [];
    hideStreakNudge();
    ovPause.hidden = true;
    ovLevels.hidden = true;
    ovWin.hidden = true;
    ovFail.hidden = true;

    var ddaOpt = {
      tier: playerStats.adaptiveTier,
      style: playerStats.style,
      mercyStart: preserveFails || playerStats.failStreak >= 1
    };
    var data = ScrewLevels.generate(currentLevel, ddaOpt);
    // Background pre-warm next 3 levels asynchronously so endless progression 500+ stays 0ms lag
    clearTimeout(prewarmTimer);
    if (ScrewLevels.prewarm) {
      prewarmTimer = setTimeout(function () {
        ScrewLevels.prewarm(currentLevel + 1, 3, { tier: playerStats.adaptiveTier, style: playerStats.style, mercyStart: false });
      }, 450);
    }
    curDiffTag = data.diffTag || '';
    boxQueue = data.boxQueue.slice();
    totalBoxes = boxQueue.length;
    clearedBoxes = 0;

    plates = data.plates.map(function (pl) {
      return {
        id: pl.id, x: pl.x, y: pl.y, w: pl.w, h: pl.h, ang: pl.ang,
        baseAng: pl.ang, curAng: pl.ang, angVel: 0,
        layer: pl.layer, shape: pl.shape || 'rect', theme: pl.theme,
        active: true, falling: false, vy: 0, fallSpin: (Math.random() - 0.5) * 3.5,
        pivotId: 0, pivotX: pl.x, pivotY: pl.y, pivotDist: 0, pivotBaseTheta: 0
      };
    });

    screws = data.screws.map(function (s) {
      return {
        id: s.id, plateId: s.plateId, x: s.x, y: s.y, lx: s.lx, ly: s.ly,
        color: s.color, ice: s.ice || 0, mystery: !!s.mystery,
        lockedBy: s.lockedBy || 0, unlocksId: s.unlocksId || 0,
        removed: false, blocked: false, pulse: 0, revealAnim: 0
      };
    });

    boxSlots = [];
    for (var b = 0; b < data.activeBoxCount && boxQueue.length > 0; b++) {
      boxSlots.push({ color: boxQueue.shift(), slots: [null, null, null], scale: 1, closing: 0 });
    }

    bufHoles = [];
    for (var h = 0; h < data.bufferCap; h++) {
      bufHoles.push({ x: 0, y: 0, r: 16, color: null });
    }

    layoutBoard();
    refreshBlockingAndPhysics(true);
    updateHud();

    // Helpful contextual banner on early intro levels & mechanic intro levels
    hintBanner.hidden = true;
    if (currentLevel === 1) {
      hintBanner.textContent = 'Tap matching bolts to sort them into the top toolboxes!';
      hintBanner.hidden = false;
    } else if (currentLevel === 21) {
      hintBanner.textContent = 'Mystery (?) bolts reveal their color once the plate above drops!';
      hintBanner.hidden = false;
    } else if (currentLevel === 36) {
      hintBanner.textContent = 'Iced bolts need 1 tap to crack frost, then 1 tap to unscrew!';
      hintBanner.hidden = false;
    } else if (currentLevel === 50) {
      hintBanner.textContent = 'Unscrew the Golden Key bolt to unlock its linked Padlock bolt!';
      hintBanner.hidden = false;
    }

    if (winStreak >= 2 && currentLevel > 1) {
      showStreakNudge('🔥 ' + winStreak + 'x Win Streak! (+20 Bonus Coins)', false, 3400);
    }

    document.getElementById('btnAddHole').disabled = false;
    saveProgress(opts);
  }

  function updateDockBadges() {
    if (btnUndo) btnUndo.disabled = undoStack.length === 0 || state !== 'play';
    if (badgeUndo) {
      badgeUndo.textContent = coins >= 50 ? '50🪙' : 'AD';
      badgeUndo.classList.toggle('coin-cost', coins >= 50);
    }
    if (badgeHole) {
      badgeHole.textContent = coins >= 100 ? '100🪙' : 'AD';
      badgeHole.classList.toggle('coin-cost', coins >= 100);
    }
    if (badgeMagnet) {
      badgeMagnet.textContent = coins >= 100 ? '100🪙' : 'AD';
      badgeMagnet.classList.toggle('coin-cost', coins >= 100);
    }
    if (badgeSmash) {
      badgeSmash.textContent = coins >= 100 ? '100🪙' : 'AD';
      badgeSmash.classList.toggle('coin-cost', coins >= 100);
    }
  }

  function updateHud() {
    var meta = ScrewLevels.getLevelMeta(currentLevel);
    lvlBadge.textContent = 'Level ' + meta.level + ' · ' + meta.title + ' ▾';
    var badgeText = meta.kind || (curDiffTag === 'PRO' ? 'CHALLENGE' : '');
    if (badgeText) {
      diffBadge.hidden = false;
      diffBadge.textContent = badgeText;
      diffBadge.className = 'diff-badge' + (badgeText === 'BOSS' || badgeText === 'APEX' || badgeText === 'TITAN' ? ' boss' : '');
    } else {
      diffBadge.hidden = true;
    }
    boxProg.textContent = clearedBoxes + ' / ' + totalBoxes;
    if (hudCoins) hudCoins.textContent = String(coins);
    if (hudStreak && streakNum) {
      hudStreak.hidden = winStreak < 1;
      streakNum.textContent = String(winStreak);
    }
    updateDockBadges();
  }

  function spawnParticles(sx, sy, col, count) {
    for (var i = 0; i < (count || 10); i++) {
      var a = Math.random() * 6.283;
      var sp = 55 + Math.random() * 145;
      particles.push({ x: sx, y: sy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, life: 1, col: col, r: 2.3 + Math.random() * 3 });
    }
  }

  function refreshBlockingAndPhysics(silent) {
    var activeMap = {};
    var attachedByPlate = {};
    plates.forEach(function (pl) {
      activeMap[pl.id] = pl.active && !pl.falling;
      attachedByPlate[pl.id] = [];
    });
    screws.forEach(function (s) {
      if (!s.removed) attachedByPlate[s.plateId].push(s);
    });

    plates.forEach(function (pl) {
      if (!pl.active || pl.falling) return;
      var att = attachedByPlate[pl.id];
      if (att.length === 0) {
        pl.falling = true;
        pl.vy = -80;
        if (!silent) Snd.plateDrop();
      } else if (att.length === 1) {
        var pv = att[0];
        if (pl.pivotId !== pv.id) {
          pl.pivotId = pv.id;
          pl.pivotX = pv.x;
          pl.pivotY = pv.y;
          var dx = pl.x - pv.x, dy = pl.y - pv.y;
          pl.pivotDist = Math.hypot(dx, dy);
          pl.pivotBaseTheta = Math.atan2(dy, dx);
          if (!silent) Snd.plateSwing();
        }
      }
    });

    activeMap = {};
    plates.forEach(function (pl) { activeMap[pl.id] = pl.active && !pl.falling; });
    var occupiedBuf = bufHoles.filter(function (bh) { return !!bh.color; }).length;
    screws.forEach(function (s) {
      if (s.removed) return;
      s.blocked = ScrewLevels.isScrewBlockedByPlates(s, plates, activeMap, true);
      if (!s.blocked && s.mystery) {
        // Last-slot rescue luck: if struggling & buffer almost full, reveal a helpful open-box color by swapping with a still-buried bolt!
        if ((playerStats.failStreak >= 1 || lvlFails >= 1) && occupiedBuf >= 4 && !findOpenBoxSlot(s.color)) {
          for (var sw = 0; sw < screws.length; sw++) {
            var other = screws[sw];
            if (other.id !== s.id && !other.removed && other.blocked && !other.lockedBy && !other.unlocksId && findOpenBoxSlot(other.color)) {
              var tmpC = s.color; s.color = other.color; other.color = tmpC;
              break;
            }
          }
        }
        s.mystery = false;
        s.revealAnim = 1;
        if (!silent) {
          Snd.mysteryReveal();
          var sp = worldToScreen(s.x, s.y);
          spawnParticles(sp.x, sp.y, colorMap[s.color].light, 10);
        }
      }
    });
  }

  function releaseKeyLock(screw) {
    if (!screw || !screw.unlocksId) return;
    var target = getScrewById(screw.unlocksId);
    if (target && target.lockedBy === screw.id) {
      target.lockedBy = 0;
      target.revealAnim = 1;
      Snd.keyUnlock();
      var sp = worldToScreen(target.x, target.y);
      spawnParticles(sp.x, sp.y, '#fde047', 14);
      showToast('Padlock unlocked!');
    }
    screw.unlocksId = 0;
  }

  function findOpenBoxSlot(colorId) {
    for (var i = 0; i < boxSlots.length; i++) {
      var box = boxSlots[i];
      if (box.closing > 0 || box.color !== colorId) continue;
      for (var k = 0; k < 3; k++) {
        if (!box.slots[k]) return { boxIdx: i, slotIdx: k };
      }
    }
    return null;
  }

  function isFilledSlot(val) {
    return !!val && val !== 'pending';
  }

  function checkBoxCompleted(boxIdx) {
    var box = boxSlots[boxIdx];
    if (!box || box.closing > 0) return;
    if (isFilledSlot(box.slots[0]) && isFilledSlot(box.slots[1]) && isFilledSlot(box.slots[2])) {
      box.closing = 0.001;
      clearedBoxes++;
      updateHud();
      Snd.boxClose();
      spawnParticles(box.x + box.w / 2, box.y + box.h / 2, colorMap[box.color].light, 16);
      var myGen = boxGen;
      setTimeout(function () {
        if (myGen !== boxGen || (state !== 'play' && state !== 'paused')) return;
        var liveIdx = boxSlots.indexOf(box);
        if (liveIdx < 0) { checkWinOrFail(); return; }
        if (boxQueue.length > 0) {
          box.color = boxQueue.shift();
          box.slots = [null, null, null];
          box.closing = 0;
          box.scale = 0.5;
          flushBufferIntoBoxes();
        } else {
          boxSlots.splice(liveIdx, 1);
          layoutBoard();
        }
        checkWinOrFail();
      }, 280);
    }
  }

  function flushBufferIntoBoxes() {
    for (var i = 0; i < bufHoles.length; i++) {
      var hole = bufHoles[i];
      if (!hole.color || hole.color === 'pending') continue;
      var target = findOpenBoxSlot(hole.color);
      if (target) {
        var col = hole.color;
        hole.color = null;
        var bx = boxSlots[target.boxIdx];
        bx.slots[target.slotIdx] = 'pending';
        var tx = bx.x + bx.w * (0.24 + target.slotIdx * 0.26);
        var ty = bx.y + bx.h * 0.56;
        flying.push({
          sx: hole.x, sy: hole.y, tx: tx, ty: ty,
          spinT: 1, spinDur: 0.01, t: 0, dur: 0.25, ang: 0,
          color: col, kind: 'box', boxObj: bx, slotIdx: target.slotIdx
        });
      }
    }
  }

  function updateDdaOnWin() {
    var elapsedSec = Math.max(1, (Date.now() - lvlStartAt) / 1000);
    var fastLimit = Math.max(16, screws.length * 1.9);
    var avgTap = tapCount > 0 ? (tapSumMs / tapCount) : 1600;

    winStreak++;
    if (avgTap < 1350 && lvlFails === 0) {
      playerStats.style = 'speed';
    } else if (lvlFails === 0 && maxBufUsedThisLvl <= 2 && avgTap >= 1350) {
      playerStats.style = 'planner';
    } else {
      playerStats.style = 'balanced';
    }

    if (lvlFails === 0 && lvlBoosters === 0 && elapsedSec <= fastLimit) {
      playerStats.fastStreak++;
      playerStats.failStreak = 0;
    } else if (lvlFails >= 2 || lvlBoosters >= 2) {
      playerStats.fastStreak = 0;
      playerStats.failStreak++;
    } else {
      playerStats.fastStreak = Math.max(0, playerStats.fastStreak - 1);
      playerStats.failStreak = Math.max(0, playerStats.failStreak - 1);
    }
    if (playerStats.fastStreak >= 2) playerStats.adaptiveTier = 'pro';
    else if (playerStats.failStreak >= 2) playerStats.adaptiveTier = 'relaxed';
    else playerStats.adaptiveTier = 'standard';
  }

  var streakBeforeFail = 0;
  function updateDdaOnStruggle() {
    lvlFails++;
    if (winStreak > 0) streakBeforeFail = winStreak;
    winStreak = 0;
    playerStats.fastStreak = 0;
    playerStats.failStreak++;
    if (playerStats.failStreak >= 2) playerStats.adaptiveTier = 'relaxed';
    updateHud();
    saveProgress();
  }

  var FEATURE_MILESTONES = [
    { lv: 5,   name: 'Iron Gauntlet',    ico: '⚡' },
    { lv: 10,  name: 'Mystery (?) Bolts', ico: '?' },
    { lv: 20,  name: 'Key & Padlock',    ico: '🔑' },
    { lv: 36,  name: 'Frost Bolts',      ico: '❄' },
    { lv: 50,  name: 'Foundry Core',     ico: '⚙' },
    { lv: 81,  name: 'Grandmaster Vault',ico: '👑' },
    { lv: 100, name: 'Master Finale',    ico: '🏆' }
  ];

  function launchConfetti() {
    confetti = [];
    var cols = ['#fde047', '#38bdf8', '#4ade80', '#fb7185', '#a78bfa', '#fb923c'];
    var w = (ovWin && ovWin.clientWidth) || cw || 390;
    var h = (ovWin && ovWin.clientHeight) || ch || 680;
    if (cvConfetti) {
      cvConfetti.width = Math.round(w * dpr);
      cvConfetti.height = Math.round(h * dpr);
    }
    for (var i = 0; i < 55; i++) {
      confetti.push({
        x: Math.random() * w,
        y: -20 - Math.random() * h * 0.45,
        vx: (Math.random() - 0.5) * 70,
        vy: 85 + Math.random() * 140,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 5,
        ang: Math.random() * 6.28,
        spin: (Math.random() - 0.5) * 8,
        col: cols[i % cols.length]
      });
    }
  }

  function populateWinOverlay(clearedLvl, earnedCoins) {
    document.getElementById('winLvlPill').textContent = 'Level ' + clearedLvl;
    document.getElementById('winCoinsTxt').textContent = String(coins);
    document.getElementById('winEarnPill').textContent = '+' + earnedCoins;
    document.getElementById('winBoltsPill').textContent = String(screws.length);

    document.getElementById('winTitle').textContent = (clearedLvl % 100 === 0) ? ('APEX ' + clearedLvl + '!') : 'COMPLETE!';
    var diffNote = winStreak >= 3
      ? ('🔥 ' + winStreak + 'x Win Streak! (+20 Bonus Coins)')
      : (curDiffTag === 'BOSS' ? 'Boss cleared!' : curDiffTag === 'HARD' ? 'Hard challenge cleared!' : 'Every bolt sorted cleanly.');
    document.getElementById('winSub').textContent = diffNote;
    document.getElementById('btnNextLvl').textContent = 'NEXT · LEVEL ' + currentLevel;

    // Find next milestone progress bar (fixed intro milestones up to 100, then endless 50-level milestones!)
    var prevLv = 0, target = null;
    for (var i = 0; i < FEATURE_MILESTONES.length; i++) {
      if (clearedLvl <= FEATURE_MILESTONES[i].lv) {
        target = FEATURE_MILESTONES[i];
        prevLv = i > 0 ? FEATURE_MILESTONES[i - 1].lv : 0;
        break;
      }
    }
    if (!target) {
      var next50 = Math.ceil((clearedLvl + 1) / 50) * 50;
      prevLv = next50 - 50;
      target = {
        lv: next50,
        name: (next50 % 500 === 0) ? ('Titan Horizon ' + next50) : (next50 % 100 === 0) ? ('Apex Core ' + next50) : ('Foundry Stage ' + next50),
        ico: (next50 % 500 === 0) ? '👑' : (next50 % 100 === 0) ? '🏆' : '⚙'
      };
    }
    var span = Math.max(1, target.lv - prevLv);
    var prog = Math.max(0, Math.min(span, clearedLvl - prevLv));
    var pct = Math.round((prog / span) * 100);
    document.getElementById('featTag').textContent = clearedLvl >= target.lv ? 'UNLOCKED!' : 'NEXT FEATURE';
    document.getElementById('featName').textContent = target.name;
    document.getElementById('featFrac').textContent = clearedLvl + ' / ' + target.lv;
    document.getElementById('featIco').textContent = target.ico;
    document.getElementById('featFill').style.width = Math.max(8, pct) + '%';

    // Bottom 4-step milestone pills window (sliding seamlessly through 5,10,15,20 -> 25..500 -> ...)
    var strip = document.getElementById('winMileStrip');
    if (strip) {
      strip.innerHTML = '';
      var base5 = Math.floor(Math.max(0, clearedLvl - 1) / 20) * 20;
      var shownNext = false;
      for (var m = 1; m <= 4; m++) {
        var mlv = base5 + m * 5;
        var pill = document.createElement('div');
        var isReached = clearedLvl >= mlv;
        var isNext = !isReached && !shownNext;
        if (isNext) shownNext = true;
        pill.className = 'mile-pill' + (isReached ? ' reached' : (isNext ? ' next' : ''));
        var label = mlv % 100 === 0 ? 'APEX' : mlv % 10 === 0 ? 'BOSS' : 'HARD';
        pill.innerHTML = '<span>Level ' + mlv + '</span><small>' + (isReached ? '✓ Done' : label) + '</small>';
        strip.appendChild(pill);
      }
    }
    launchConfetti();
  }

  function checkWinOrFail() {
    if (state !== 'play') return;
    if (clearedBoxes >= totalBoxes && flying.length === 0) {
      state = 'win';
      hideStreakNudge();
      totalSolved++;
      updateDdaOnWin();
      var clearedLvl = currentLevel;
      var earnedCoins = 100 + (winStreak >= 3 ? 20 : 0);
      coins += earnedCoins;
      currentLevel = clearedLvl + 1;
      maxUnlocked = Math.max(maxUnlocked, currentLevel);
      if (ScrewLevels.ensureHorizon) ScrewLevels.ensureHorizon(maxUnlocked);
      updateHud();
      saveProgress();
      Snd.win();
      populateWinOverlay(clearedLvl, earnedCoins);
      ovWin.hidden = false;
      if (window.PokiBridge) window.PokiBridge.gameplayStop();
      return;
    }

    var anyClosing = boxSlots.some(function (b) { return b.closing > 0; });
    if (flying.length > 0 || anyClosing) return;
    flushBufferIntoBoxes();
    if (flying.length > 0) return;

    var occCount = bufHoles.filter(function (h) { return !!h.color; }).length;
    maxBufUsedThisLvl = Math.max(maxBufUsedThisLvl, occCount);
    if (winStreak >= 2 && !streakWarnShown && occCount >= Math.max(3, bufHoles.length - 1) && occCount < bufHoles.length) {
      streakWarnShown = true;
      var costTxt = coins >= 100 ? '100🪙' : 'AD';
      showStreakNudge('🔥 ' + winStreak + 'x Streak! Tap for +1 Hole (' + costTxt + ')', true, 4800);
    }

    var hasEmptyBuf = bufHoles.some(function (h) { return !h.color; });
    if (!hasEmptyBuf) {
      var canDirectMatch = screws.some(function (s) {
        return !s.removed && !s.blocked && !s.lockedBy && !!findOpenBoxSlot(s.color);
      });
      if (!canDirectMatch) {
        state = 'fail';
        if (window.PokiBridge) window.PokiBridge.gameplayStop();
        hideStreakNudge();
        updateDdaOnStruggle();
        Snd.fail();
        var reviveBtn = document.getElementById('btnRevive');
        reviveBtn.hidden = reviveUsed;
        reviveBtn.innerHTML = streakBeforeFail >= 2
          ? '<span class="ad-pill">AD</span> Clear 3 Holes &amp; Keep 🔥 ' + streakBeforeFail + 'x Streak'
          : '<span class="ad-pill">AD</span> Clear 3 Holes &amp; Continue';
        ovFail.hidden = false;
      }
    }
  }

  function handleCanvasTap(clientX, clientY) {
    Snd.init();
    if (state !== 'play') return;
    if (window.PokiBridge) window.PokiBridge.gameplayStart();
    lastActionAt = Date.now();
    idleHintScrewId = 0;

    var rect = cv.getBoundingClientRect();
    var sx = clientX - rect.left;
    var sy = clientY - rect.top;
    var wp = screenToWorld(sx, sy);

    var best = null, bestDist = 26;
    for (var i = 0; i < screws.length; i++) {
      var s = screws[i];
      if (s.removed) continue;
      var d = Math.hypot(wp.x - s.x, wp.y - s.y);
      if (d <= bestDist) { bestDist = d; best = s; }
    }
    if (!best) return;

    var nowMs = Date.now();
    var tapGap = nowMs - lastTapAt;
    if (tapGap > 80 && tapGap < 12000) { tapSumMs += tapGap; tapCount++; }
    lastTapAt = nowMs;

    if (best.blocked) {
      best.pulse = 1;
      Snd.blocked();
      showToast('Drop the top plate first!');
      return;
    }

    if (best.lockedBy) {
      best.pulse = 1;
      Snd.blocked();
      showToast('Unscrew the Golden Key bolt first!');
      return;
    }

    // Ice / Frost cap requires 1 tap to shatter frost before unscrewing
    if (best.ice > 0) {
      captureUndoSnapshot();
      best.ice--;
      best.pulse = 0.85;
      Snd.iceCrack();
      var spIce = worldToScreen(best.x, best.y);
      spawnParticles(spIce.x, spIce.y, '#bae6fd', 12);
      hintBanner.hidden = true;
      return;
    }

    var sp = worldToScreen(best.x, best.y);
    var boxTarget = findOpenBoxSlot(best.color);
    if (boxTarget) {
      captureUndoSnapshot();
      best.removed = true;
      releaseKeyLock(best);
      Snd.unscrew();
      hintBanner.hidden = true;
      var bx = boxSlots[boxTarget.boxIdx];
      bx.slots[boxTarget.slotIdx] = 'pending';
      var tx = bx.x + bx.w * (0.24 + boxTarget.slotIdx * 0.26);
      var ty = bx.y + bx.h * 0.56;
      flying.push({
        sx: sp.x, sy: sp.y, tx: tx, ty: ty,
        spinT: 0, spinDur: 0.27, t: 0, dur: 0.26, ang: 0,
        released: false, color: best.color,
        kind: 'box', boxObj: bx, slotIdx: boxTarget.slotIdx
      });
      return;
    }

    var emptyHole = null;
    for (var j = 0; j < bufHoles.length; j++) {
      if (!bufHoles[j].color) { emptyHole = bufHoles[j]; break; }
    }
    if (emptyHole) {
      captureUndoSnapshot();
      best.removed = true;
      emptyHole.color = 'pending';
      releaseKeyLock(best);
      Snd.unscrew();
      hintBanner.hidden = true;
      flying.push({
        sx: sp.x, sy: sp.y, tx: emptyHole.x, ty: emptyHole.y,
        spinT: 0, spinDur: 0.27, t: 0, dur: 0.25, ang: 0,
        released: false, color: best.color,
        kind: 'buf', hole: emptyHole
      });
    } else {
      Snd.blocked();
      showToast('Buffer dock full!');
      checkWinOrFail();
    }
  }

  cv.addEventListener('pointerdown', function (e) {
    handleCanvasTap(e.clientX, e.clientY);
  });

  // Endless Campaign Roadmap Modal (levels locked until cleared, auto-expands 500 -> 1000 -> 1500+!)
  function renderChapterTabs(activeFromLv) {
    var horizon = ScrewLevels.getHorizon ? ScrewLevels.getHorizon() : 500;
    var totalChaps = Math.ceil(horizon / 20);
    var activeChap = Math.floor((activeFromLv - 1) / 20);
    if (chapWindowStart > activeChap || chapWindowStart + 3 < activeChap) {
      chapWindowStart = Math.max(0, Math.min(totalChaps - 4, activeChap - 1));
    }
    if (chapTabs) {
      chapTabs.innerHTML = '';
      for (var c = 0; c < 4 && (chapWindowStart + c) < totalChaps; c++) {
        (function (chapIdx) {
          var f = chapIdx * 20 + 1;
          var t = f + 19;
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chap-tab' + (f === activeFromLv ? ' active' : '');
          btn.setAttribute('data-from', String(f));
          btn.setAttribute('data-to', String(t));
          btn.textContent = f + '–' + t;
          btn.addEventListener('click', function () {
            Snd.uiTap();
            renderLevelMap(f, t);
          });
          chapTabs.appendChild(btn);
        })(chapWindowStart + c);
      }
    }
    if (btnChapPrev) btnChapPrev.disabled = chapWindowStart <= 0;
    if (btnChapNext) btnChapNext.disabled = (chapWindowStart + 4) >= totalChaps;
  }

  function renderLevelMap(fromLv, toLv) {
    mapChapterRange = [fromLv, toLv];
    var horizon = ScrewLevels.ensureHorizon ? ScrewLevels.ensureHorizon(Math.max(maxUnlocked, toLv)) : 500;
    var meta = ScrewLevels.getLevelMeta(fromLv);
    chapDesc.textContent = meta.chapterName + ' — ' + meta.chapterBadge;
    mapProgTxt.textContent = 'Unlocked: ' + maxUnlocked + ' · Cleared: ' + totalSolved + ' · Ready: ' + horizon + '+';

    renderChapterTabs(fromLv);

    lvlGrid.innerHTML = '';
    for (var lv = fromLv; lv <= toLv; lv++) {
      (function (num) {
        var btn = document.createElement('button');
        btn.type = 'button';
        var m = ScrewLevels.getLevelMeta(num);
        var unlocked = num <= maxUnlocked;
        var done = num < maxUnlocked;
        var isCur = num === currentLevel;
        btn.className = 'lvl-tile' + (isCur ? ' cur' : (done ? ' done' : '')) + (!unlocked ? ' locked' : '');
        btn.disabled = !unlocked;
        btn.innerHTML = '<span>' + num + '</span>' + (!unlocked ? '<span class="tag-mini">🔒</span>' : (m.kind ? '<span class="tag-mini">' + m.kind + '</span>' : (done ? '<span class="tag-mini">✓</span>' : '')));
        if (unlocked) {
          btn.addEventListener('click', function () {
            Snd.uiTap();
            startLevel(num);
          });
        }
        lvlGrid.appendChild(btn);
      })(lv);
    }
  }

  function openLevelMap() {
    Snd.uiTap();
    if (state === 'play') {
      state = 'paused';
      if (window.PokiBridge) window.PokiBridge.gameplayStop();
    }
    if (ScrewLevels.ensureHorizon) ScrewLevels.ensureHorizon(maxUnlocked);
    var chStart = Math.floor((currentLevel - 1) / 20) * 20 + 1;
    chapWindowStart = Math.max(0, Math.floor((currentLevel - 1) / 20) - 1);
    renderLevelMap(chStart, chStart + 19);
    ovPause.hidden = true;
    ovWin.hidden = true;
    ovLevels.hidden = false;
  }

  document.getElementById('btnLevels').addEventListener('click', openLevelMap);
  document.getElementById('btnOpenMapFromPause').addEventListener('click', openLevelMap);
  document.getElementById('btnWinMap').addEventListener('click', openLevelMap);
  document.getElementById('btnCloseLevels').addEventListener('click', function () {
    Snd.uiTap();
    ovLevels.hidden = true;
    if (ovWin.hidden && ovFail.hidden) {
      state = 'play';
      if (window.PokiBridge) window.PokiBridge.gameplayStart();
    }
  });

  if (btnChapPrev) {
    btnChapPrev.addEventListener('click', function () {
      Snd.uiTap();
      chapWindowStart = Math.max(0, chapWindowStart - 4);
      var f = chapWindowStart * 20 + 1;
      renderLevelMap(f, f + 19);
    });
  }
  if (btnChapNext) {
    btnChapNext.addEventListener('click', function () {
      Snd.uiTap();
      var horizon = ScrewLevels.getHorizon ? ScrewLevels.getHorizon() : 500;
      var totalChaps = Math.ceil(horizon / 20);
      chapWindowStart = Math.min(Math.max(0, totalChaps - 4), chapWindowStart + 4);
      var f = chapWindowStart * 20 + 1;
      renderLevelMap(f, f + 19);
    });
  }

  // Power-ups (Coins first, fallback to Poki Rewarded Break) & Modals
  function withRewarded(id, onSuccess) {
    Snd.init();
    if (window.PokiBridge && window.PokiBridge.rewardedBreak) {
      window.PokiBridge.rewardedBreak().then(function (ok) {
        if (ok) { lvlBoosters++; Snd.powerup(); onSuccess(); }
        else showToast('Ad unavailable — earn coins by clearing levels!');
      }).catch(function () { showToast('Ad unavailable right now'); });
    } else {
      lvlBoosters++;
      Snd.powerup();
      onSuccess();
    }
  }

  function withCoinOrAd(cost, adId, onSuccess) {
    Snd.init();
    lastActionAt = Date.now();
    idleHintScrewId = 0;
    if (coins >= cost) {
      coins -= cost;
      updateHud();
      saveProgress();
      Snd.powerup();
      onSuccess();
    } else {
      withRewarded(adId, onSuccess);
    }
  }

  function triggerAddHole() {
    if (state !== 'play' || holeAddsThisLvl >= 2) return;
    withCoinOrAd(100, 'screw_add_hole', function () {
      holeAddsThisLvl++;
      bufHoles.push({ x: 0, y: 0, r: 16, color: null, isExtra: true });
      layoutBoard();
      hideStreakNudge();
      showToast('Extra buffer hole added!');
      if (holeAddsThisLvl >= 2) document.getElementById('btnAddHole').disabled = true;
    });
  }

  if (btnUndo) {
    btnUndo.addEventListener('click', function () {
      if (state !== 'play' || undoStack.length === 0) return;
      withCoinOrAd(50, 'screw_undo', function () {
        var snap = undoStack.pop();
        if (!snap) return;
        boxGen++;
        flying = [];
        plates = snap.plates;
        screws = snap.screws;
        boxSlots = snap.boxSlots;
        boxQueue = snap.boxQueue;
        bufHoles = snap.bufHoles;
        clearedBoxes = snap.clearedBoxes;
        layoutBoard();
        refreshBlockingAndPhysics(true);
        updateHud();
        showToast('Move undone!');
      });
    });
  }

  if (streakNudge) {
    streakNudge.addEventListener('click', function () {
      if (streakNudge.dataset.action === 'hole') triggerAddHole();
    });
  }

  document.getElementById('btnAddHole').addEventListener('click', triggerAddHole);

  document.getElementById('btnClearDock').addEventListener('click', function () {
    if (state !== 'play') return;
    var hasAny = bufHoles.some(function (h) { return h.color && h.color !== 'pending'; });
    if (!hasAny) { showToast('Buffer dock is already empty'); return; }
    withCoinOrAd(100, 'screw_magnet', function () {
      var cleared = 0;
      for (var i = 0; i < bufHoles.length && cleared < 3; i++) {
        var h = bufHoles[i];
        if (!h.color || h.color === 'pending') continue;
        var placed = findOpenBoxSlot(h.color);
        if (placed) {
          var bx = boxSlots[placed.boxIdx];
          bx.slots[placed.slotIdx] = h.color;
          spawnParticles(h.x, h.y, colorMap[h.color].light, 10);
          h.color = null;
          checkBoxCompleted(placed.boxIdx);
          cleared++;
        }
      }
      if (cleared === 0) showToast('No matching open box right now — break a plate!');
      else showToast('Magnet matched ' + cleared + ' screw(s)!');
    });
  });

  document.getElementById('btnSmash').addEventListener('click', function () {
    if (state !== 'play') return;
    var topPlate = null;
    plates.forEach(function (pl) {
      if (pl.active && !pl.falling && (!topPlate || pl.layer > topPlate.layer)) topPlate = pl;
    });
    if (!topPlate) return;
    withCoinOrAd(100, 'screw_smash_plate', function () {
      captureUndoSnapshot();
      var target = topPlate;
      target.falling = true;
      target.vy = -120;
      Snd.plateDrop();
      screws.forEach(function (s) {
        if (s.removed || s.plateId !== target.id) return;
        s.removed = true;
        s.ice = 0;
        s.mystery = false;
        releaseKeyLock(s);
        var slot = findOpenBoxSlot(s.color);
        if (slot) {
          boxSlots[slot.boxIdx].slots[slot.slotIdx] = s.color;
          checkBoxCompleted(slot.boxIdx);
        } else {
          var eh = null;
          for (var hi = 0; hi < bufHoles.length; hi++) if (!bufHoles[hi].color) { eh = bufHoles[hi]; break; }
          if (eh) eh.color = s.color;
          else {
            bufHoles.push({ x: 0, y: 0, r: 16, color: s.color, isExtra: true });
            layoutBoard();
          }
        }
      });
      var sp = worldToScreen(target.x, target.y);
      spawnParticles(sp.x, sp.y, target.theme.stroke, 22);
      refreshBlockingAndPhysics();
      showToast('Top plate cleared!');
      setTimeout(checkWinOrFail, 320);
    });
  });

  document.getElementById('btnRestart').addEventListener('click', function () {
    Snd.uiTap();
    var hadMoves = screws.some(function (s) { return s.removed; });
    if (hadMoves) updateDdaOnStruggle();
    startLevel(currentLevel, { preserveFails: hadMoves });
  });
  document.getElementById('btnPause').addEventListener('click', function () {
    Snd.uiTap();
    if (state === 'play') {
      state = 'paused';
      ovPause.hidden = false;
      if (window.PokiBridge) window.PokiBridge.gameplayStop();
    }
  });
  document.getElementById('btnResume').addEventListener('click', function () {
    Snd.uiTap();
    lastActionAt = Date.now();
    ovPause.hidden = true; state = 'play';
    if (window.PokiBridge) window.PokiBridge.gameplayStart();
  });
  document.getElementById('btnPauseRetry').addEventListener('click', function () { Snd.uiTap(); startLevel(currentLevel, { preserveFails: true }); if (window.PokiBridge) window.PokiBridge.gameplayStart(); });
  document.getElementById('btnFailRetry').addEventListener('click', function () {
    Snd.uiTap();
    var afterRetry = function () {
      startLevel(currentLevel, { preserveFails: true });
      if (window.PokiBridge) window.PokiBridge.gameplayStart();
    };
    if (window.PokiBridge && window.PokiBridge.commercialBreak) window.PokiBridge.commercialBreak().then(afterRetry);
    else afterRetry();
  });
  document.getElementById('btnNextLvl').addEventListener('click', function () {
    Snd.uiTap();
    var clearedPrev = currentLevel - 1;
    var goNext = function () {
      startLevel(currentLevel);
      if (window.PokiBridge) window.PokiBridge.gameplayStart();
    };
    if (clearedPrev >= 4 && clearedPrev % 3 === 0 && window.PokiBridge && window.PokiBridge.commercialBreak) {
      window.PokiBridge.commercialBreak().then(goNext);
    } else {
      goNext();
    }
  });

  document.getElementById('btnRevive').addEventListener('click', function () {
    withRewarded('screw_revive', function () {
      reviveUsed = true;
      ovFail.hidden = true;
      state = 'play';
      lastActionAt = Date.now();
      if (window.PokiBridge) window.PokiBridge.gameplayStart();
      if (streakBeforeFail > 0) {
        winStreak = streakBeforeFail;
        streakBeforeFail = 0;
      }
      var freed = 0;
      for (var i = 0; i < bufHoles.length && freed < 3; i++) {
        if (!bufHoles[i].color) continue;
        var slot = findOpenBoxSlot(bufHoles[i].color);
        if (slot) {
          boxSlots[slot.boxIdx].slots[slot.slotIdx] = bufHoles[i].color;
          bufHoles[i].color = null;
          checkBoxCompleted(slot.boxIdx);
          freed++;
        }
      }
      while (freed < 3) {
        bufHoles.push({ x: 0, y: 0, r: 16, color: null, isExtra: true });
        freed++;
      }
      layoutBoard();
      updateHud();
      showToast('Extra holes unlocked — keep sorting!');
    });
  });

  // Reset Progress Confirmation Modal (keeps Coins safe!)
  var btnResetAll = document.getElementById('btnResetAll');
  var btnConfirmReset = document.getElementById('btnConfirmReset');
  var btnCancelReset = document.getElementById('btnCancelReset');
  if (btnResetAll && ovResetConfirm) {
    btnResetAll.addEventListener('click', function () {
      Snd.uiTap();
      ovPause.hidden = true;
      ovResetConfirm.hidden = false;
    });
  }
  if (btnCancelReset && ovResetConfirm) {
    btnCancelReset.addEventListener('click', function () {
      Snd.uiTap();
      ovResetConfirm.hidden = true;
      ovPause.hidden = false;
    });
  }
  if (btnConfirmReset && ovResetConfirm) {
    btnConfirmReset.addEventListener('click', function () {
      Snd.uiTap();
      lastResetAt = Date.now();
      currentLevel = 1;
      maxUnlocked = 1;
      totalSolved = 0;
      winStreak = 0;
      streakBeforeFail = 0;
      playerStats = { fastStreak: 0, failStreak: 0, adaptiveTier: 'standard', style: 'balanced' };
      // Coins stay untouched so player never loses earned Coins!
      ovResetConfirm.hidden = true;
      startLevel(1);
      showToast('Progress reset to Level 1 — Coins kept!');
    });
  }

  // Persist immediately on background / tab switch / app close across Browser, Play Store WebView & YT Playables
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) saveProgress();
  });
  window.addEventListener('pagehide', function () { saveProgress(); });

  // Sound & Music toggles
  var btnSound = document.getElementById('btnSound');
  var icoOn = document.getElementById('icoSoundOn');
  var icoOff = document.getElementById('icoSoundOff');
  var btnToggleBgm = document.getElementById('btnToggleBgm');
  btnSound.addEventListener('click', function () {
    Snd.init();
    var next = !Snd.isEnabled();
    Snd.setEnabled(next);
    icoOn.hidden = !next;
    icoOff.hidden = next;
    if (next) Snd.uiTap();
  });
  if (btnToggleBgm) {
    btnToggleBgm.addEventListener('click', function () {
      Snd.init();
      var next = !Snd.isBgmEnabled();
      Snd.setBgmEnabled(next);
      btnToggleBgm.textContent = 'Background Music: ' + (next ? 'ON' : 'OFF');
      Snd.uiTap();
    });
  }

  // PokiSDK v2 Lifecycle Hooks (commercialBreak / rewardedBreak)
  if (window.PokiBridge) {
    window.PokiBridge.onPause(function () {
      Snd.setSdkAllowed(false);
      Snd.pause();
      if (state === 'play') { state = 'paused'; pausedBySdk = true; }
    });
    window.PokiBridge.onResume(function () {
      if (pausedBySdk && state === 'paused') { pausedBySdk = false; state = 'play'; lastActionAt = Date.now(); }
      Snd.setSdkAllowed(true);
      Snd.resume();
    });
  }

  window.addEventListener('resize', layoutBoard);

  // Canvas Geometric Shape Path Builder
  function drawRoundRect(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }

  function tracePoly(sides, r) {
    ctx.beginPath();
    var offset = (sides % 2 === 0) ? Math.PI / sides : -Math.PI / 2;
    for (var i = 0; i < sides; i++) {
      var a = offset + (i / sides) * Math.PI * 2;
      var px = Math.cos(a) * r, py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function tracePlateShape(shape, pw, ph, yOff) {
    var oy = yOff || 0;
    var hw = pw / 2, hh = ph / 2;
    if (shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, oy, hw, 0, 6.283);
      return;
    }
    if (shape === 'hex' || shape === 'oct') {
      var sides = shape === 'hex' ? 6 : 8;
      ctx.save();
      ctx.translate(0, oy);
      tracePoly(sides, hw);
      ctx.restore();
      return;
    }
    if (shape === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(0, -hh + oy);
      ctx.lineTo(hw, oy);
      ctx.lineTo(0, hh + oy);
      ctx.lineTo(-hw, oy);
      ctx.closePath();
      return;
    }
    if (shape === 'cross') {
      var ha = Math.min(pw, ph) * 0.21;
      ctx.beginPath();
      ctx.moveTo(-ha, -hh + oy); ctx.lineTo(ha, -hh + oy);
      ctx.lineTo(ha, -ha + oy);  ctx.lineTo(hw, -ha + oy);
      ctx.lineTo(hw, ha + oy);   ctx.lineTo(ha, ha + oy);
      ctx.lineTo(ha, hh + oy);   ctx.lineTo(-ha, hh + oy);
      ctx.lineTo(-ha, ha + oy);  ctx.lineTo(-hw, ha + oy);
      ctx.lineTo(-hw, -ha + oy); ctx.lineTo(-ha, -ha + oy);
      ctx.closePath();
      return;
    }
    if (shape === 'lshape') {
      var tArm = Math.min(pw, ph) * 0.44;
      ctx.beginPath();
      ctx.moveTo(-hw, -hh + oy);
      ctx.lineTo(-hw + tArm, -hh + oy);
      ctx.lineTo(-hw + tArm, hh - tArm + oy);
      ctx.lineTo(hw, hh - tArm + oy);
      ctx.lineTo(hw, hh + oy);
      ctx.lineTo(-hw, hh + oy);
      ctx.closePath();
      return;
    }
    drawRoundRect(-hw, -hh + oy, pw, ph, Math.min(16, Math.min(pw, ph) * 0.22));
  }

  function drawScrewAt(sx, sy, r, colorId, blocked, pulse, ang, shaftLen, shadowOff, scwObj) {
    var col = colorMap[colorId] || ScrewLevels.COLORS[0];
    var isMystery = scwObj && scwObj.mystery;
    var hasIce = scwObj && scwObj.ice > 0;
    var isLocked = scwObj && scwObj.lockedBy > 0;
    var isKey = scwObj && scwObj.unlocksId > 0;

    ctx.save();
    if (blocked) ctx.globalAlpha = 0.56;
    if (pulse > 0) sx += Math.sin(pulse * 35) * 3.5 * pulse;

    // Threaded metallic shank visible beneath head while unscrewing out of wood
    if (shaftLen && shaftLen > 1) {
      var sw = Math.max(4, r * 0.42);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(sx - sw / 2, sy, sw, shaftLen);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      for (var ty = 3; ty < shaftLen - 1; ty += 3.5) {
        ctx.beginPath();
        ctx.moveTo(sx - sw / 2 - 1, sy + ty);
        ctx.lineTo(sx + sw / 2 + 1, sy + ty + 1.5);
        ctx.stroke();
      }
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(sx - sw / 2, sy + shaftLen);
      ctx.lineTo(sx + sw / 2, sy + shaftLen);
      ctx.lineTo(sx, sy + shaftLen + sw * 0.7);
      ctx.closePath();
      ctx.fill();
    }

    // Outer recessed grommet / drop shadow
    ctx.fillStyle = shadowOff ? 'rgba(4, 8, 16, 0.52)' : 'rgba(8, 12, 22, 0.74)';
    ctx.beginPath();
    ctx.arc(sx, sy + (shadowOff || 2), r + 2, 0, 6.283);
    ctx.fill();

    // Rim & metallic cap (or Mystery slate cap)
    var grad = ctx.createRadialGradient(sx - r * 0.3, sy - r * 0.35, r * 0.15, sx, sy, r);
    if (isMystery) {
      grad.addColorStop(0, '#64748b');
      grad.addColorStop(0.6, '#334155');
      grad.addColorStop(1, '#0f172a');
    } else {
      grad.addColorStop(0, col.light);
      grad.addColorStop(0.55, col.fill);
      grad.addColorStop(1, col.rim);
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, 6.283);
    ctx.fill();

    ctx.strokeStyle = isKey ? '#fde047' : (blocked ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.62)');
    ctx.lineWidth = isKey ? 2.4 : 1.6;
    ctx.stroke();

    if (isMystery) {
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '900 ' + Math.round(r * 1.05) + 'px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', sx, sy + 1);
    } else {
      // Rotating Phillips cross slot
      ctx.save();
      ctx.translate(sx, sy);
      if (ang) ctx.rotate(ang);
      ctx.strokeStyle = 'rgba(10, 14, 24, 0.72)';
      ctx.lineWidth = Math.max(2, r * 0.24);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.42, 0); ctx.lineTo(r * 0.42, 0);
      ctx.moveTo(0, -r * 0.42); ctx.lineTo(0, r * 0.42);
      ctx.stroke();
      ctx.restore();
    }

    // Ice / Frost cap overlay
    if (hasIce) {
      ctx.strokeStyle = '#e0f2fe';
      ctx.fillStyle = 'rgba(186, 230, 253, 0.42)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, r + 2.5, 0, 6.283);
      ctx.fill();
      ctx.stroke();
      // Crystal crack lines
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx - r * 0.65, sy - r * 0.35);
      ctx.lineTo(sx, sy);
      ctx.lineTo(sx + r * 0.55, sy - r * 0.45);
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - r * 0.2, sy + r * 0.65);
      ctx.stroke();
    }

    // Key badge or Padlock badge
    if (isKey) {
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(sx + r * 0.68, sy - r * 0.68, Math.max(5.5, r * 0.42), 0, 6.283);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#451a03';
      ctx.font = '900 ' + Math.max(8, Math.round(r * 0.55)) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('K', sx + r * 0.68, sy - r * 0.65);
    } else if (isLocked) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 0.58, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(sx - r * 0.45, sy - r * 0.05, r * 0.9, r * 0.62);
    }

    ctx.restore();
  }

  var lastT = 0;
  function tick(now) {
    var dt = Math.min(0.05, (now - (lastT || now)) / 1000);
    lastT = now;

    if (state === 'play') {
      var swung = false;
      for (var i = 0; i < plates.length; i++) {
        var pl = plates[i];
        if (!pl.active) continue;
        if (pl.falling) {
          pl.vy += 1800 * dt;
          pl.y += pl.vy * dt;
          pl.curAng += pl.fallSpin * dt;
          if (pl.y > 580) pl.active = false;
        } else if (pl.pivotId) {
          var targetDelta = 0.28 * Math.cos(pl.pivotBaseTheta);
          var acc = (targetDelta - (pl.curAng - pl.baseAng)) * 18 - pl.angVel * 3.8;
          pl.angVel += acc * dt;
          pl.curAng += pl.angVel * dt;
          if (Math.abs(pl.angVel) > 0.04) swung = true;
        }
      }
      if (swung) refreshBlockingAndPhysics(true);

      for (var si = 0; si < screws.length; si++) {
        if (screws[si].pulse > 0) screws[si].pulse = Math.max(0, screws[si].pulse - dt * 4);
        if (screws[si].revealAnim > 0) screws[si].revealAnim = Math.max(0, screws[si].revealAnim - dt * 3);
      }

      for (var bi = 0; bi < boxSlots.length; bi++) {
        if (boxSlots[bi].scale < 1) boxSlots[bi].scale = Math.min(1, boxSlots[bi].scale + dt * 3.5);
      }

      // 15-second gentle confusion hint glow on 1 best valid bolt
      if (flying.length === 0 && !idleHintScrewId && (Date.now() - lastActionAt >= 15000)) {
        var avail = screws.filter(function (sc) { return !sc.removed && !sc.blocked && !sc.lockedBy; });
        if (avail.length > 0) {
          var direct = avail.find(function (sc) { return !!findOpenBoxSlot(sc.color); });
          if (direct) {
            idleHintScrewId = direct.id;
          } else {
            var pCounts = {};
            screws.forEach(function (sc) { if (!sc.removed) pCounts[sc.plateId] = (pCounts[sc.plateId] || 0) + 1; });
            avail.sort(function (a, b) { return (pCounts[a.plateId] || 9) - (pCounts[b.plateId] || 9); });
            idleHintScrewId = avail[0].id;
          }
        }
      }

      for (var fi = flying.length - 1; fi >= 0; fi--) {
        var f = flying[fi];
        if (f.spinT < 1) {
          f.spinT = Math.min(1, f.spinT + dt / (f.spinDur || 0.27));
          f.ang = -f.spinT * Math.PI * 5;
          if (f.spinT >= 1 && !f.released) {
            f.released = true;
            spawnParticles(f.sx, f.sy, colorMap[f.color].light, 7);
            refreshBlockingAndPhysics(false);
          }
          continue;
        }
        f.t += dt / f.dur;
        f.ang -= dt * 8;
        if (f.t >= 1) {
          flying.splice(fi, 1);
          if (f.kind === 'box') {
            var bx = f.boxObj;
            var curIdx = boxSlots.indexOf(bx);
            if (bx && curIdx >= 0) {
              bx.slots[f.slotIdx] = f.color;
              Snd.screwIn();
              checkBoxCompleted(curIdx);
            }
            checkWinOrFail();
          } else if (f.kind === 'buf') {
            f.hole.color = f.color;
            Snd.screwIn();
            flushBufferIntoBoxes();
            checkWinOrFail();
          }
        }
      }
    }

    for (var pi = particles.length - 1; pi >= 0; pi--) {
      var q = particles[pi];
      q.vy += 320 * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.life -= dt * 2.2;
      if (q.life <= 0) particles.splice(pi, 1);
    }

    if (state === 'win' && cCtx && cvConfetti && confetti.length > 0) {
      var cwC = cvConfetti.width / dpr, chC = cvConfetti.height / dpr;
      cCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cCtx.clearRect(0, 0, cwC, chC);
      for (var ci = 0; ci < confetti.length; ci++) {
        var cf = confetti[ci];
        cf.x += cf.vx * dt;
        cf.y += cf.vy * dt;
        cf.ang += cf.spin * dt;
        if (cf.y > chC + 18) { cf.y = -16; cf.x = Math.random() * cwC; }
        cCtx.save();
        cCtx.translate(cf.x, cf.y);
        cCtx.rotate(cf.ang);
        cCtx.fillStyle = cf.col;
        cCtx.fillRect(-cf.w / 2, -cf.h / 2, cf.w, cf.h);
        cCtx.restore();
      }
    }

    render();
    requestAnimationFrame(tick);
  }

  function render() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    // Subtle workbench pegboard background grid
    ctx.fillStyle = 'rgba(148, 175, 224, 0.06)';
    for (var gx = 20; gx < cw; gx += 28) {
      for (var gy = 140; gy < ch - 12; gy += 28) {
        ctx.beginPath();
        ctx.arc(gx, gy, 1.5, 0, 6.283);
        ctx.fill();
      }
    }

    // 1. Top Toolboxes
    for (var i = 0; i < boxSlots.length; i++) {
      var bx = boxSlots[i];
      var col = colorMap[bx.color] || ScrewLevels.COLORS[0];
      ctx.save();
      ctx.translate(bx.x + bx.w / 2, bx.y + bx.h / 2);
      ctx.scale(bx.scale, bx.scale);
      var hw = bx.w / 2, hh = bx.h / 2;

      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      drawRoundRect(-hw, -hh + 4, bx.w, bx.h, 14);
      ctx.fill();

      var bg = ctx.createLinearGradient(0, -hh, 0, hh);
      bg.addColorStop(0, col.fill);
      bg.addColorStop(1, col.rim);
      ctx.fillStyle = bg;
      drawRoundRect(-hw, -hh, bx.w, bx.h, 14);
      ctx.fill();
      ctx.strokeStyle = col.light;
      ctx.lineWidth = 2;
      ctx.stroke();

      var slotR = Math.max(5.5, Math.min(10, bx.w * 0.105, bx.h * 0.24));
      for (var s = 0; s < 3; s++) {
        var sx = -bx.w * 0.26 + s * (bx.w * 0.26);
        var sy = Math.max(2, bx.h * 0.07);
        ctx.fillStyle = 'rgba(8, 12, 22, 0.55)';
        ctx.beginPath();
        ctx.arc(sx, sy, slotR, 0, 6.283);
        ctx.fill();
        if (bx.slots[s] && bx.slots[s] !== 'pending') {
          drawScrewAt(sx, sy, slotR * 0.9, bx.slots[s], false, 0);
        }
      }
      ctx.restore();
    }

    // 2. Buffer Dock Holes (added extra holes have a distinct golden-amber rim & socket)
    for (var h = 0; h < bufHoles.length; h++) {
      var hole = bufHoles[h];
      ctx.save();
      ctx.fillStyle = hole.isExtra ? '#241a07' : '#090e1a';
      ctx.beginPath();
      ctx.arc(hole.x, hole.y, hole.r + 3, 0, 6.283);
      ctx.fill();
      ctx.strokeStyle = hole.isExtra ? '#fbbf24' : 'rgba(148, 175, 224, 0.28)';
      ctx.lineWidth = hole.isExtra ? 2.4 : 2;
      ctx.stroke();
      if (hole.isExtra && (!hole.color || hole.color === 'pending')) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(hole.x - 5, hole.y); ctx.lineTo(hole.x + 5, hole.y);
        ctx.moveTo(hole.x, hole.y - 5); ctx.lineTo(hole.x, hole.y + 5);
        ctx.stroke();
      }
      ctx.restore();
      if (hole.color && hole.color !== 'pending') {
        drawScrewAt(hole.x, hole.y, hole.r - 1, hole.color, false, 0);
      }
    }

    // 3. Layered Multi-Shape Plates & Attached Screws
    var sortedPlates = plates.slice().sort(function (a, b) { return a.layer - b.layer; });
    for (var p = 0; p < sortedPlates.length; p++) {
      var pl = sortedPlates[p];
      if (!pl.active) continue;

      ctx.save();
      if (pl.pivotId && !pl.falling) {
        var spv = worldToScreen(pl.pivotX, pl.pivotY);
        var deltaAng = pl.curAng - pl.baseAng;
        ctx.translate(spv.x, spv.y);
        ctx.rotate(deltaAng);
        var relX = (pl.x - pl.pivotX) * boardScale;
        var relY = (pl.y - pl.pivotY) * boardScale;
        ctx.translate(relX, relY);
        ctx.rotate(pl.baseAng);
      } else {
        var sc = worldToScreen(pl.x, pl.y);
        ctx.translate(sc.x, sc.y);
        ctx.rotate(pl.curAng);
      }

      var pw = pl.w * boardScale, ph = pl.h * boardScale;
      // 3D depth rim shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      tracePlateShape(pl.shape, pw, ph, 6);
      ctx.fill();

      // Main plate body + clipped material grain
      ctx.fillStyle = pl.theme.fill;
      tracePlateShape(pl.shape, pw, ph, 0);
      ctx.fill();

      ctx.save();
      ctx.clip();
      var mat = pl.theme.mat || 'acrylic';
      if (mat === 'wood') {
        ctx.strokeStyle = 'rgba(67, 28, 7, 0.25)';
        ctx.lineWidth = 1.4;
        for (var wg = -ph * 0.45; wg <= ph * 0.48; wg += 10) {
          ctx.beginPath();
          ctx.moveTo(-pw * 0.55, wg);
          ctx.quadraticCurveTo(0, wg + Math.sin(wg) * 4, pw * 0.55, wg);
          ctx.stroke();
        }
      } else if (mat === 'steel' || mat === 'copper') {
        var sheen = ctx.createLinearGradient(-pw / 2, -ph / 2, pw / 2, ph / 2);
        sheen.addColorStop(0, 'rgba(255,255,255,0.22)');
        sheen.addColorStop(0.45, 'rgba(255,255,255,0.02)');
        sheen.addColorStop(1, 'rgba(0,0,0,0.2)');
        ctx.fillStyle = sheen;
        ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
      } else if (mat === 'carbon') {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
        ctx.lineWidth = 1;
        for (var cg = -pw; cg < pw; cg += 10) {
          ctx.beginPath();
          ctx.moveTo(cg, -ph / 2);
          ctx.lineTo(cg + ph * 0.5, ph / 2);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(-pw / 2, -ph / 2, pw, Math.max(8, ph * 0.24));
      }
      ctx.restore();

      // Plate crisp outline stroke
      tracePlateShape(pl.shape, pw, ph, 0);
      ctx.strokeStyle = pl.theme.stroke;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Countersunk empty screw sockets on this plate
      var srHole = Math.max(6.5, 8 * boardScale);
      for (var hk = 0; hk < screws.length; hk++) {
        var hsc = screws[hk];
        if (!hsc.removed || hsc.plateId !== pl.id) continue;
        var hlx = (hsc.lx || 0) * boardScale, hly = (hsc.ly || 0) * boardScale;
        ctx.fillStyle = '#070b14';
        ctx.beginPath();
        ctx.arc(hlx, hly, srHole, 0, 6.283);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.24)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();

      // Attached screws on this plate
      var sr = Math.max(11, 14.5 * boardScale);
      for (var k = 0; k < screws.length; k++) {
        var scw = screws[k];
        if (scw.removed || scw.plateId !== pl.id) continue;
        var pt = worldToScreen(scw.x, scw.y);
        var popScale = scw.revealAnim > 0 ? (1 + Math.sin(scw.revealAnim * Math.PI) * 0.28) : 1;
        drawScrewAt(pt.x, pt.y, sr * popScale, scw.color, scw.blocked, scw.pulse, 0, 0, 0, scw);
        if (idleHintScrewId === scw.id) {
          var glowA = 0.45 + 0.45 * Math.sin(lastT / 220);
          ctx.save();
          ctx.strokeStyle = 'rgba(253, 224, 71, ' + glowA.toFixed(2) + ')';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, sr + 5 + Math.sin(lastT / 220) * 2.5, 0, 6.283);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 3b. Subtle Golden Key -> Padlock tether lines
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.52)';
    ctx.lineWidth = 1.8;
    for (var li = 0; li < screws.length; li++) {
      var lockS = screws[li];
      if (!lockS.removed && lockS.lockedBy) {
        var keyS = getScrewById(lockS.lockedBy);
        if (keyS && !keyS.removed) {
          var pA = worldToScreen(keyS.x, keyS.y);
          var pB = worldToScreen(lockS.x, lockS.y);
          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.lineTo(pB.x, pB.y);
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // 4. Unscrewing & Smooth Gliding Bolts
    for (var f = 0; f < flying.length; f++) {
      var fl = flying[f];
      var baseR = Math.max(11, 14 * boardScale);
      if (fl.spinT < 1) {
        var su = fl.spinT;
        var lift = su * 18 * boardScale;
        var shLen = su * 15 * boardScale;
        drawScrewAt(fl.sx, fl.sy - lift, baseR * (1 + su * 0.14), fl.color, false, 0, fl.ang, shLen, 4 + lift * 0.5);
      } else {
        var u = Math.min(1, fl.t);
        var ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        var startLift = 18 * boardScale * (1 - ease);
        var cx = fl.sx + (fl.tx - fl.sx) * ease;
        var cy = (fl.sy - startLift) + (fl.ty - (fl.sy - startLift)) * ease;
        var shGlide = Math.max(0, 15 * boardScale * (1 - ease * 1.4));
        var scaleR = baseR * (1.14 - 0.18 * ease);
        drawScrewAt(cx, cy, scaleR, fl.color, false, 0, fl.ang, shGlide, 5 * (1 - ease));
      }
    }

    // 5. Particles
    for (var qi = 0; qi < particles.length; qi++) {
      var ptc = particles[qi];
      ctx.globalAlpha = Math.max(0, ptc.life);
      ctx.fillStyle = ptc.col;
      ctx.beginPath();
      ctx.arc(ptc.x, ptc.y, ptc.r, 0, 6.283);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 6. Level 1 Interactive 4-Screw Hand Pointer Tutorial
    if (currentLevel === 1 && state === 'play') {
      var removedCnt = 0;
      for (var rc = 0; rc < screws.length; rc++) if (screws[rc].removed) removedCnt++;
      if (removedCnt < 4) {
        // Guide player smoothly through first 4 screw taps (matching open boxes first)
        var guided = screws.filter(function (sc) { return !sc.removed && !sc.blocked && !sc.lockedBy; });
        guided.sort(function (a, b) {
          var ma = findOpenBoxSlot(a.color) ? 0 : 1;
          var mb = findOpenBoxSlot(b.color) ? 0 : 1;
          if (ma !== mb) return ma - mb;
          // On Level 1, show red plate screws (ids 4,5,6) then blue screw (id 1) cleanly left-to-right
          return (b.plateId - a.plateId) || (a.id - b.id);
        });
        var maxRingCount = Math.min(4 - removedCnt, guided.length);
        var srTut = Math.max(12, 15 * boardScale);
        var pulsePhase = (lastT % 1100) / 1100;

        for (var gi = 0; gi < maxRingCount; gi++) {
          var gPt = worldToScreen(guided[gi].x, guided[gi].y);
          ctx.save();
          ctx.strokeStyle = gi === 0 ? 'rgba(255, 255, 255, 0.92)' : 'rgba(253, 224, 71, 0.45)';
          ctx.lineWidth = gi === 0 ? 2.5 : 1.6;
          if (gi > 0) ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(gPt.x, gPt.y, srTut + (gi === 0 ? pulsePhase * 12 : 4), 0, 6.283);
          ctx.stroke();
          ctx.restore();
        }

        if (guided.length > 0 && flying.length === 0) {
          var handPt = worldToScreen(guided[0].x, guided[0].y);
          drawTutorialHand(handPt.x, handPt.y, pulsePhase, srTut);
        }
      }
    }
  }

  function drawTutorialHand(tx, ty, phase, sr) {
    // Crisp animated white-glove pointing hand tapping the screw center
    var tapCurve = Math.sin(phase * Math.PI);
    var lift = (1 - tapCurve) * 14;
    var scale = 1 - tapCurve * 0.1;

    ctx.save();
    // Expanding tap ripple when fingertip touches screw
    ctx.strokeStyle = 'rgba(255, 255, 255, ' + ((1 - phase) * 0.7).toFixed(2) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tx, ty, sr * (0.7 + phase * 0.9), 0, 6.283);
    ctx.stroke();

    ctx.translate(tx + lift * 0.55, ty + lift + 4);
    ctx.rotate(-0.35);
    ctx.scale(scale, scale);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 4;

    // Cartoon pointing hand silhouette (index finger up-left to screw center at 0,0)
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, 2);
    ctx.lineTo(-4, 24);
    ctx.quadraticCurveTo(-11, 20, -14, 25);
    ctx.quadraticCurveTo(-16, 30, -8, 36);
    ctx.lineTo(-2, 42);
    ctx.quadraticCurveTo(8, 45, 16, 39);
    ctx.quadraticCurveTo(22, 33, 20, 22);
    ctx.lineTo(18, 17);
    ctx.quadraticCurveTo(15, 13, 12, 16);
    ctx.lineTo(11, 13);
    ctx.quadraticCurveTo(8, 10, 5, 13);
    ctx.lineTo(4, 2);
    ctx.quadraticCurveTo(0, -4, -4, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Wrist cuff accent
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-2, 41, 18, 7, 3) : ctx.rect(-2, 41, 18, 7);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  // Boot (PokiSDK.init -> loadProgress -> gameLoadingFinished)
  (function boot() {
    var readyStarted = false;
    function startGame() {
      if (readyStarted) return;
      readyStarted = true;
      loadProgress(function () {
        startLevel(currentLevel, { skipCloud: true });
        requestAnimationFrame(tick);
        if (window.PokiBridge) window.PokiBridge.gameLoadingFinished();
      });
    }
    if (window.PokiBridge) {
      window.PokiBridge.init().then(startGame).catch(startGame);
    } else {
      startGame();
    }
  })();
})();
