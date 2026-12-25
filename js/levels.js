(function (global) {
  'use strict';

  var INITIAL_HORIZON = 500;
  var levelHorizon = INITIAL_HORIZON;
  var levelCache = {};
  var levelCacheKeys = [];

  var SCREW_COLORS = [
    { id: 'red',    fill: '#ff4757', light: '#ff8a95', rim: '#a81424', label: 'Red' },
    { id: 'blue',   fill: '#2e86de', light: '#74b9ff', rim: '#134e91', label: 'Blue' },
    { id: 'green',  fill: '#2ed573', light: '#7bed9f', rim: '#148441', label: 'Green' },
    { id: 'amber',  fill: '#ffa502', light: '#ffd166', rim: '#aa6500', label: 'Amber' },
    { id: 'violet', fill: '#a55eea', light: '#cf9fff', rim: '#6125a3', label: 'Violet' },
    { id: 'cyan',   fill: '#00d2d3', light: '#72f5f6', rim: '#007d7e', label: 'Cyan' }
  ];

  var PLATE_THEMES = [
    { fill: 'rgba(56, 189, 248, 0.56)', stroke: 'rgba(186, 230, 253, 0.72)', tint: '#0284c7', mat: 'acrylic' },
    { fill: 'rgba(194, 120, 56, 0.78)', stroke: 'rgba(245, 200, 145, 0.75)', tint: '#7c4316', mat: 'wood' },
    { fill: 'rgba(148, 163, 184, 0.72)', stroke: 'rgba(226, 232, 240, 0.78)', tint: '#475569', mat: 'steel' },
    { fill: 'rgba(167, 139, 250, 0.58)', stroke: 'rgba(221, 214, 254, 0.72)', tint: '#6d28d9', mat: 'acrylic' },
    { fill: 'rgba(52, 211, 153, 0.58)', stroke: 'rgba(167, 243, 208, 0.72)', tint: '#047857', mat: 'acrylic' },
    { fill: 'rgba(217, 119, 6, 0.68)', stroke: 'rgba(253, 230, 138, 0.75)', tint: '#92400e', mat: 'copper' },
    { fill: 'rgba(244, 114, 182, 0.56)', stroke: 'rgba(251, 207, 232, 0.72)', tint: '#be185d', mat: 'acrylic' },
    { fill: 'rgba(71, 85, 105, 0.80)', stroke: 'rgba(148, 163, 184, 0.75)', tint: '#1e293b', mat: 'carbon' }
  ];

  var ENDLESS_CHAPTERS = [
    { name: 'Timber Workshop',   badge: 'Foundations' },
    { name: 'Alloy Forge',       badge: 'Clever' },
    { name: 'Cryo Clockwork',    badge: 'Tricky' },
    { name: 'Precision Foundry', badge: 'Hard' },
    { name: 'Grandmaster Vault', badge: 'Master' }
  ];

  var CYCLE_NAMES = ['', 'Apex', 'Quantum', 'Titan', 'Omega', 'Hyper', 'Infinite'];

  var ARCH_NAMES = [
    'Crossroads Gate', 'Twin Planks', 'Clockwork Ring', 'Star Pinwheel',
    'Diamond Core', 'L-Bracket Stack', 'Hexagon Mesh', 'Split Bridges',
    'Octagon Shield', 'Vault Interlock', 'Spiral Tower', 'Fortress Grid'
  ];

  function ensureHorizon(levelNum) {
    var lv = Math.max(1, Math.floor(levelNum || 1));
    // Auto-expand horizon by +500 batches as soon as player approaches the 500 boundary (e.g. 450+, 500+, 950+...)
    if (lv >= levelHorizon - 50) {
      levelHorizon = Math.max(levelHorizon + 500, Math.ceil((lv + 60) / 500) * 500);
    }
    return levelHorizon;
  }

  function getHorizon() {
    return levelHorizon;
  }

  function getLevelMeta(levelNum) {
    var lv = Math.max(1, Math.floor(levelNum || 1));
    ensureHorizon(lv);
    var chapIdx = Math.floor((lv - 1) / 20);
    var baseCh = ENDLESS_CHAPTERS[chapIdx % ENDLESS_CHAPTERS.length];
    var cycle = Math.floor(chapIdx / ENDLESS_CHAPTERS.length);
    var cyclePrefix = cycle > 0 ? ((CYCLE_NAMES[cycle] || ('Tier ' + (cycle + 1))) + ' ') : '';

    var kind = (lv % 500 === 0) ? 'TITAN'
      : (lv % 100 === 0) ? 'APEX'
      : (lv % 10 === 0) ? 'BOSS'
      : (lv % 5 === 0) ? 'HARD' : '';
    var title = lv === 1 ? 'First Bolts'
      : lv === 2 ? 'Crossbar Unlock'
      : lv === 5 ? 'Iron Gauntlet'
      : lv === 10 ? 'Steel Trap'
      : lv === 100 ? 'Apex Core'
      : lv === 500 ? 'Titan Horizon'
      : ARCH_NAMES[(lv * 7 + Math.floor(lv / 3)) % ARCH_NAMES.length];
    return {
      level: lv,
      horizon: levelHorizon,
      chapterName: cyclePrefix + baseCh.name,
      chapterBadge: cycle > 0 ? ('Cycle ' + (cycle + 1) + ' · ' + baseCh.badge) : baseCh.badge,
      kind: kind,
      title: title
    };
  }

  function mkRng(seed) {
    var h = (seed * 2654435761) >>> 0;
    if (!h) h = 123456789;
    return function () {
      h ^= h << 13; h >>>= 0;
      h ^= h >>> 17; h >>>= 0;
      h ^= h << 5; h >>>= 0;
      return (h >>> 0) / 4294967296;
    };
  }

  function pointInPoly(lx, ly, sides, r, pad) {
    var apothem = r * Math.cos(Math.PI / sides) + pad;
    if (apothem <= 2) return false;
    var step = (Math.PI * 2) / sides;
    var offset = (sides % 2 === 0) ? Math.PI / sides : -Math.PI / 2;
    for (var k = 0; k < sides; k++) {
      var a = offset + k * step;
      if (lx * Math.cos(a) + ly * Math.sin(a) > apothem) return false;
    }
    return true;
  }

  function pointInPlate(px, py, plate, pad, overrideAng) {
    var ang = (typeof overrideAng === 'number') ? overrideAng : (plate.ang || 0);
    var dx = px - plate.x;
    var dy = py - plate.y;
    var c = Math.cos(-ang), s = Math.sin(-ang);
    var lx = dx * c - dy * s;
    var ly = dx * s + dy * c;
    var p = pad || 0;
    var shape = plate.shape || 'rect';
    var hw = plate.w / 2;
    var hh = plate.h / 2;

    if (shape === 'circle') {
      var rad = hw + p;
      return rad > 2 && (lx * lx + ly * ly <= rad * rad);
    }
    if (shape === 'hex') return pointInPoly(lx, ly, 6, hw, p);
    if (shape === 'oct') return pointInPoly(lx, ly, 8, hw, p);
    if (shape === 'diamond') {
      var rx = hw + p, ry = hh + p;
      if (rx <= 2 || ry <= 2) return false;
      return (Math.abs(lx) / rx + Math.abs(ly) / ry) <= 1.0;
    }
    if (shape === 'cross') {
      var arm = Math.min(plate.w, plate.h) * 0.42;
      var ha = arm / 2 + p;
      return (Math.abs(lx) <= hw + p && Math.abs(ly) <= ha) ||
             (Math.abs(lx) <= ha && Math.abs(ly) <= hh + p);
    }
    if (shape === 'lshape') {
      var tArm = Math.min(plate.w, plate.h) * 0.44;
      var inSpine = (lx >= -hw - p && lx <= -hw + tArm + p && Math.abs(ly) <= hh + p);
      var inFoot = (Math.abs(lx) <= hw + p && ly >= hh - tArm - p && ly <= hh + p);
      return inSpine || inFoot;
    }
    return Math.abs(lx) <= hw + p && Math.abs(ly) <= hh + p;
  }

  // Strict 16px edge clearance + exact pivot-swing transform matching canvas render()
  function isScrewBlockedByPlates(screw, plates, activeMap, useCurAng) {
    var sPlate = null;
    for (var i = 0; i < plates.length; i++) {
      if (plates[i].id === screw.plateId) { sPlate = plates[i]; break; }
    }
    var sLayer = sPlate ? sPlate.layer : 0;
    for (var j = 0; j < plates.length; j++) {
      var p = plates[j];
      if (!activeMap[p.id]) continue;
      if (p.layer > sLayer) {
        if (useCurAng && p.pivotId && !p.falling && typeof p.curAng === 'number') {
          var dA = p.curAng - (p.baseAng || p.ang || 0);
          var vx = p.x - p.pivotX, vy = p.y - p.pivotY;
          var dc = Math.cos(dA), ds = Math.sin(dA);
          var livePlate = {
            x: p.pivotX + vx * dc - vy * ds,
            y: p.pivotY + vx * ds + vy * dc,
            w: p.w, h: p.h, ang: p.curAng, shape: p.shape
          };
          if (pointInPlate(screw.x, screw.y, livePlate, 16, p.curAng)) return true;
        } else {
          if (pointInPlate(screw.x, screw.y, p, 16, p.ang)) return true;
        }
      }
    }
    return false;
  }

  function computeUnlockOrder(plates, screws, rng) {
    var active = {};
    var pScrews = {};
    plates.forEach(function (p) { active[p.id] = true; pScrews[p.id] = 0; });
    screws.forEach(function (s) { pScrews[s.plateId]++; });
    var rem = screws.slice();
    var order = [];
    while (rem.length > 0) {
      var avail = [];
      for (var i = 0; i < rem.length; i++) {
        if (!isScrewBlockedByPlates(rem[i], plates, active, false)) avail.push(i);
      }
      if (!avail.length) return null;
      avail.sort(function (ia, ib) {
        var da = pScrews[rem[ia].plateId];
        var db = pScrews[rem[ib].plateId];
        if (da !== db && rng() < 0.55) return da - db;
        return rng() - 0.5;
      });
      var pickPos = avail[Math.floor(Math.min(avail.length - 1, rng() * Math.min(3, avail.length)))];
      var chosen = rem.splice(pickPos, 1)[0];
      order.push(chosen);
      pScrews[chosen.plateId]--;
      if (pScrews[chosen.plateId] <= 0) active[chosen.plateId] = false;
    }
    return order;
  }

  function verifySolvable(plates, screws, boxQueue, activeBoxesCount, bufferCap) {
    var active = {};
    var pScrews = {};
    var removedIds = {};
    plates.forEach(function (p) { active[p.id] = true; pScrews[p.id] = 0; });
    screws.forEach(function (s) { pScrews[s.plateId]++; });
    var rem = screws.slice();
    var qIdx = 0;
    var boxes = [];
    for (var b = 0; b < activeBoxesCount && qIdx < boxQueue.length; b++) {
      boxes.push({ color: boxQueue[qIdx++], count: 0 });
    }
    var buf = [];

    function flushBuffer() {
      var moved = true;
      while (moved) {
        moved = false;
        for (var i = buf.length - 1; i >= 0; i--) {
          for (var k = 0; k < boxes.length; k++) {
            if (boxes[k].color === buf[i] && boxes[k].count < 3) {
              boxes[k].count++;
              buf.splice(i, 1);
              if (boxes[k].count === 3) {
                boxes.splice(k, 1);
                if (qIdx < boxQueue.length) boxes.push({ color: boxQueue[qIdx++], count: 0 });
              }
              moved = true;
              break;
            }
          }
          if (moved) break;
        }
      }
    }

    var steps = 0;
    while (rem.length > 0 && steps++ < 650) {
      flushBuffer();
      var avail = [];
      for (var i = 0; i < rem.length; i++) {
        var cand = rem[i];
        if (cand.lockedBy && !removedIds[cand.lockedBy]) continue;
        if (!isScrewBlockedByPlates(cand, plates, active, false)) avail.push(i);
      }
      if (!avail.length) return false;

      var pick = -1;
      for (var a = 0; a < avail.length; a++) {
        var sc = rem[avail[a]];
        for (var k = 0; k < boxes.length; k++) {
          if (boxes[k].color === sc.color && boxes[k].count < 3) { pick = avail[a]; break; }
        }
        if (pick >= 0) break;
      }
      if (pick < 0) {
        if (buf.length >= bufferCap) return false;
        avail.sort(function (ia, ib) {
          var aKey = rem[ia].unlocksId ? -2 : 0;
          var bKey = rem[ib].unlocksId ? -2 : 0;
          return (pScrews[rem[ia].plateId] + aKey) - (pScrews[rem[ib].plateId] + bKey);
        });
        pick = avail[0];
      }

      var s = rem.splice(pick, 1)[0];
      removedIds[s.id] = true;
      pScrews[s.plateId]--;
      if (pScrews[s.plateId] <= 0) active[s.plateId] = false;

      var placed = false;
      for (var k2 = 0; k2 < boxes.length; k2++) {
        if (boxes[k2].color === s.color && boxes[k2].count < 3) {
          boxes[k2].count++;
          if (boxes[k2].count === 3) {
            boxes.splice(k2, 1);
            if (qIdx < boxQueue.length) boxes.push({ color: boxQueue[qIdx++], count: 0 });
          }
          placed = true;
          break;
        }
      }
      if (!placed) {
        if (buf.length >= bufferCap) return false;
        buf.push(s.color);
      }
    }
    flushBuffer();
    return rem.length === 0 && buf.length === 0 && boxes.length === 0 && qIdx === boxQueue.length;
  }

  function addPlateWithScrews(plates, screws, spec, screwAnchors, sidRef) {
    var plate = {
      id: plates.length + 1,
      x: Math.round(spec.x),
      y: Math.round(spec.y),
      w: Math.round(spec.w),
      h: Math.round(spec.h),
      ang: spec.ang || 0,
      layer: plates.length,
      shape: spec.shape || 'rect',
      theme: spec.theme || PLATE_THEMES[plates.length % PLATE_THEMES.length]
    };
    plates.push(plate);

    var c = Math.cos(plate.ang), s = Math.sin(plate.ang);
    var added = 0;
    for (var i = 0; i < screwAnchors.length; i++) {
      var lx = screwAnchors[i][0];
      var ly = screwAnchors[i][1];
      var wx = plate.x + lx * c - ly * s;
      var wy = plate.y + lx * s + ly * c;
      if (wx < 38 || wx > 362 || wy < 34 || wy > 336) continue;
      if (!pointInPlate(wx, wy, plate, -14)) continue;
      var clash = false;
      for (var e = 0; e < screws.length; e++) {
        if (Math.hypot(screws[e].x - wx, screws[e].y - wy) < 31) { clash = true; break; }
      }
      if (!clash) {
        screws.push({
          id: sidRef.val++,
          plateId: plate.id,
          x: Math.round(wx * 10) / 10,
          y: Math.round(wy * 10) / 10,
          lx: lx,
          ly: ly,
          color: 'red',
          ice: 0,
          mystery: false,
          lockedBy: 0,
          unlocksId: 0
        });
        added++;
      }
    }
    return added;
  }

  function anchorsForShape(shape, w, h, count, rng) {
    var hw = w / 2, hh = h / 2;
    if (shape === 'circle' || shape === 'hex' || shape === 'oct') {
      var r = Math.min(hw, hh) * 0.58;
      var pts = [];
      var a0 = rng() * 0.7;
      for (var i = 0; i < count; i++) {
        if (count >= 4 && i === count - 1 && r > 32) pts.push([0, 0]);
        else {
          var div = (count >= 4 && r > 32) ? (count - 1) : count;
          var a = a0 + (i / div) * Math.PI * 2;
          pts.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
      }
      return pts;
    }
    if (shape === 'cross') return [[-hw * 0.62, 0], [hw * 0.62, 0], [0, -hh * 0.62], [0, hh * 0.62]].slice(0, Math.min(4, count));
    if (shape === 'lshape') {
      var tArm = Math.min(w, h) * 0.44;
      var sx = -hw + tArm * 0.5;
      var by = hh - tArm * 0.5;
      return [[sx, -hh * 0.62], [sx, by], [hw * 0.54, by]].slice(0, Math.min(3, count));
    }
    if (shape === 'diamond') return [[-hw * 0.45, 0], [hw * 0.45, 0], [0, -hh * 0.44], [0, hh * 0.44]].slice(0, Math.min(4, count));
    var span = (w >= h ? w : h) * 0.34;
    var horiz = w >= h;
    var ptsR = [];
    for (var k = 0; k < count; k++) {
      var t = count === 1 ? 0 : (-1 + 2 * k / (count - 1));
      ptsR.push(horiz ? [t * span, (rng() - 0.5) * Math.max(0, h - 42) * 0.3] : [(rng() - 0.5) * Math.max(0, w - 42) * 0.3, t * span]);
    }
    return ptsR;
  }

  function buildArchitecturalGeometry(levelNum, rng, targetPlates, targetScrews) {
    var plates = [];
    var screws = [];
    var sidRef = { val: 1 };
    var arch = (levelNum - 1) % 12;
    var shapesPool = levelNum <= 4
      ? ['rect', 'rect', 'diamond', 'circle']
      : levelNum <= 15
      ? ['rect', 'circle', 'hex', 'diamond', 'cross', 'lshape']
      : ['rect', 'circle', 'hex', 'oct', 'diamond', 'cross', 'lshape'];

    var themeBase = (levelNum * 3) % PLATE_THEMES.length;

    for (var p = 0; p < targetPlates; p++) {
      var frac = targetPlates > 1 ? p / (targetPlates - 1) : 0;
      var cx = 200, cy = 185, pw = 210, ph = 74, ang = 0, shape = 'rect';

      if (arch === 0) {
        shape = p % 3 === 2 ? 'circle' : 'rect';
        cx = 155 + (p % 2) * 90 + (rng() - 0.5) * 32;
        cy = 78 + frac * 205 + (rng() - 0.5) * 18;
        pw = shape === 'circle' ? (108 + rng() * 34) : (190 + rng() * 65);
        ph = shape === 'circle' ? pw : (70 + rng() * 18);
        ang = (p % 2 === 0 ? -1 : 1) * (0.12 + rng() * 0.25);
      } else if (arch === 1 || arch === 7) {
        shape = (p === targetPlates - 1 && levelNum >= 5) ? 'cross' : (p % 2 === 0 ? 'rect' : 'hex');
        if (shape === 'cross') {
          cx = 200 + (rng() - 0.5) * 55; cy = 180 + (rng() - 0.5) * 55;
          pw = 168 + rng() * 35; ph = 168 + rng() * 35; ang = (rng() - 0.5) * 0.35;
        } else if (shape === 'hex') {
          cx = 135 + rng() * 130; cy = 95 + rng() * 175;
          pw = 118 + rng() * 28; ph = pw; ang = rng() * 0.5;
        } else {
          var tall = p % 4 === 1;
          cx = 115 + rng() * 170; cy = 82 + rng() * 195;
          pw = tall ? (70 + rng() * 18) : (185 + rng() * 65);
          ph = tall ? (175 + rng() * 55) : (70 + rng() * 18);
          ang = (rng() - 0.5) * 0.45;
        }
      } else if (arch === 2 || arch === 10) {
        var ringA = p * 1.15 + rng() * 0.4;
        var radOff = p === targetPlates - 1 ? 18 : (42 + rng() * 52);
        cx = 200 + Math.cos(ringA) * radOff;
        cy = 184 + Math.sin(ringA) * (radOff * 0.85);
        shape = shapesPool[(p + levelNum) % shapesPool.length];
        if (shape === 'circle' || shape === 'hex' || shape === 'oct') {
          pw = 112 + (targetPlates - p) * 6 + rng() * 20; ph = pw;
        } else if (shape === 'cross' || shape === 'lshape' || shape === 'diamond') {
          pw = 152 + rng() * 35; ph = 142 + rng() * 35;
        } else {
          pw = 190 + rng() * 55; ph = 72 + rng() * 18;
        }
        ang = ringA * 0.45 + (rng() - 0.5) * 0.4;
      } else {
        shape = shapesPool[(p + arch + Math.floor(rng() * 2)) % shapesPool.length];
        cx = 108 + rng() * 184;
        cy = 80 + rng() * 200;
        if (shape === 'circle' || shape === 'hex' || shape === 'oct') { pw = 110 + rng() * 42; ph = pw; }
        else if (shape === 'cross') { pw = 155 + rng() * 38; ph = 155 + rng() * 38; }
        else if (shape === 'lshape') { pw = 158 + rng() * 42; ph = 148 + rng() * 42; }
        else if (shape === 'diamond') { pw = 148 + rng() * 52; ph = 128 + rng() * 42; }
        else {
          var isV = rng() < 0.45;
          pw = isV ? (70 + rng() * 20) : (175 + rng() * 75);
          ph = isV ? (168 + rng() * 65) : (70 + rng() * 20);
        }
        ang = (rng() - 0.5) * 0.72;
      }

      cx = Math.max(94, Math.min(306, cx));
      cy = Math.max(80, Math.min(284, cy));
      var desiredPerPlate = Math.max(2, Math.min(4, Math.round(targetScrews / targetPlates + (p === 0 ? 0.5 : 0))));
      var anchors = anchorsForShape(shape, pw, ph, desiredPerPlate, rng);
      addPlateWithScrews(plates, screws, {
        x: cx, y: cy, w: pw, h: ph, ang: ang, shape: shape,
        theme: PLATE_THEMES[(themeBase + p) % PLATE_THEMES.length]
      }, anchors, sidRef);
    }

    plates = plates.filter(function (pl) {
      return screws.some(function (sc) { return sc.plateId === pl.id; });
    });

    var safety = 0;
    while (screws.length < targetScrews && safety++ < 75) {
      var rp = plates[Math.floor(rng() * plates.length)];
      if (!rp) break;
      var lx = (rng() - 0.5) * (rp.w * 0.58);
      var ly = (rng() - 0.5) * (rp.h * 0.58);
      var c = Math.cos(rp.ang), s = Math.sin(rp.ang);
      var wx = rp.x + lx * c - ly * s;
      var wy = rp.y + lx * s + ly * c;
      if (wx < 38 || wx > 362 || wy < 34 || wy > 336) continue;
      if (!pointInPlate(wx, wy, rp, -14)) continue;
      var okDist = true;
      for (var ei = 0; ei < screws.length; ei++) {
        if (Math.hypot(screws[ei].x - wx, screws[ei].y - wy) < 31) { okDist = false; break; }
      }
      if (okDist) {
        screws.push({
          id: sidRef.val++, plateId: rp.id,
          x: Math.round(wx * 10) / 10, y: Math.round(wy * 10) / 10,
          lx: lx, ly: ly, color: 'red', ice: 0, mystery: false, lockedBy: 0, unlocksId: 0
        });
      }
    }

    var remMod = screws.length % 3;
    while (remMod > 0 && screws.length > 6) {
      var trimmed = false;
      for (var r = screws.length - 1; r >= 0; r--) {
        var pid = screws[r].plateId;
        var cnt = 0;
        for (var q = 0; q < screws.length; q++) if (screws[q].plateId === pid) cnt++;
        if (cnt > 1) { screws.splice(r, 1); remMod--; trimmed = true; break; }
      }
      if (!trimmed) break;
    }

    plates.forEach(function (pl, idx) { pl.layer = idx; });
    return { plates: plates, screws: screws };
  }

  function generateHandcraftedStarter(levelNum) {
    if (levelNum === 1) {
      var p1 = { id: 1, x: 200, y: 145, w: 235, h: 72, ang: -0.05, layer: 0, shape: 'rect', theme: PLATE_THEMES[1] };
      var p2 = { id: 2, x: 200, y: 262, w: 245, h: 72, ang: 0.06, layer: 1, shape: 'rect', theme: PLATE_THEMES[0] };
      var sc1 = [
        { id: 1, plateId: 1, x: 122, y: 149, lx: -78, ly: 0, color: 'blue', ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 2, plateId: 1, x: 200, y: 145, lx: 0,   ly: 0, color: 'blue', ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 3, plateId: 1, x: 278, y: 141, lx: 78,  ly: 0, color: 'blue', ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 4, plateId: 2, x: 122, y: 257, lx: -78, ly: 0, color: 'red',  ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 5, plateId: 2, x: 200, y: 262, lx: 0,   ly: 0, color: 'red',  ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 6, plateId: 2, x: 278, y: 267, lx: 78,  ly: 0, color: 'red',  ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 }
      ];
      return { level: 1, plates: [p1, p2], screws: sc1, boxQueue: ['red', 'blue'], activeBoxCount: 2, bufferCap: 5, diffTag: 'Intro' };
    }
    if (levelNum === 2) {
      var a1 = { id: 1, x: 200, y: 126, w: 235, h: 70, ang: 0, layer: 0, shape: 'rect', theme: PLATE_THEMES[1] };
      var a2 = { id: 2, x: 200, y: 260, w: 235, h: 70, ang: 0, layer: 1, shape: 'rect', theme: PLATE_THEMES[4] };
      var a3 = { id: 3, x: 200, y: 193, w: 145, h: 155, ang: 0, layer: 2, shape: 'diamond', theme: PLATE_THEMES[2] };
      var sc2 = [
        { id: 1, plateId: 1, x: 110, y: 126, lx: -90, ly: 0, color: 'green', ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 2, plateId: 1, x: 290, y: 126, lx: 90,  ly: 0, color: 'green', ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 3, plateId: 2, x: 110, y: 260, lx: -90, ly: 0, color: 'blue',  ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 4, plateId: 2, x: 200, y: 260, lx: 0,   ly: 0, color: 'green', ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 5, plateId: 2, x: 290, y: 260, lx: 90,  ly: 0, color: 'blue',  ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 6, plateId: 3, x: 200, y: 140, lx: 0,   ly: -53, color: 'red', ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 7, plateId: 3, x: 158, y: 193, lx: -42, ly: 0, color: 'blue',  ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 8, plateId: 3, x: 242, y: 193, lx: 42,  ly: 0, color: 'red',   ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 },
        { id: 9, plateId: 3, x: 200, y: 244, lx: 0,   ly: 51, color: 'red',  ice: 0, mystery: false, lockedBy: 0, unlocksId: 0 }
      ];
      return { level: 2, plates: [a1, a2, a3], screws: sc2, boxQueue: ['red', 'blue', 'green'], activeBoxCount: 2, bufferCap: 5, diffTag: 'Easy' };
    }
    return null;
  }

  // Sawtooth + Dynamic Difficulty + Player Style Profile for Levels 3..100
  function computeDifficultyProfile(levelNum, adaptiveOpt) {
    var tier = 'standard', style = 'balanced', mercyStart = false;
    if (typeof adaptiveOpt === 'string') {
      tier = adaptiveOpt;
    } else if (adaptiveOpt && typeof adaptiveOpt === 'object') {
      tier = adaptiveOpt.tier || 'standard';
      style = adaptiveOpt.style || 'balanced';
      mercyStart = !!adaptiveOpt.mercyStart;
    }
    var isBoss = (levelNum % 10 === 0);
    var isHard = (!isBoss && levelNum % 5 === 0);
    var isBreather = (levelNum >= 6 && levelNum <= 9) || (!isBoss && !isHard && (levelNum % 10 >= 6));

    var intensity = 1;
    if (isBoss) intensity = 3;
    else if (isHard) intensity = 2;
    else if (isBreather) intensity = 0.5;
    else if (levelNum >= 11 && levelNum % 5 === 4) intensity = 1.6;

    if (tier === 'pro') {
      intensity += isBreather ? 0.9 : 0.7;
    } else if (tier === 'relaxed' && !isBoss && !isHard) {
      intensity = Math.max(0.2, intensity - 0.6);
    } else if (tier === 'relaxed' && (isBoss || isHard)) {
      intensity -= 0.4;
    }

    var activeBoxCount = (levelNum <= 5 || isHard || (isBoss && levelNum <= 50) || (tier === 'pro' && levelNum <= 35)) ? 2 : 3;

    var targetPlates = levelNum === 5 ? 5
      : isBoss ? Math.min(9, 5 + Math.floor(levelNum / 15))
      : isHard ? Math.min(8, 5 + Math.floor(levelNum / 18))
      : isBreather ? Math.min(7, 3 + Math.floor(levelNum / 16))
      : Math.min(8, 4 + Math.floor(levelNum / 14));
    if (style === 'speed' && levelNum >= 7) targetPlates = Math.min(9, targetPlates + 1);

    var targetBoxes = levelNum === 3 ? 4
      : levelNum === 4 ? 4
      : levelNum === 5 ? 5
      : (levelNum >= 6 && levelNum <= 9) ? 4
      : levelNum === 10 ? 6
      : isBoss ? Math.min(12, 6 + Math.floor(levelNum / 16))
      : isHard ? Math.min(11, 5 + Math.floor(levelNum / 16))
      : isBreather ? Math.min(9, 4 + Math.floor(levelNum / 18))
      : Math.min(10, 5 + Math.floor(levelNum / 15));

    if (tier === 'pro' && levelNum >= 6) targetBoxes = Math.min(12, targetBoxes + 1);

    var numColors = levelNum <= 4 ? 3
      : levelNum === 5 ? 4
      : (levelNum >= 6 && levelNum <= 9) ? 3
      : levelNum === 10 ? 5
      : levelNum <= 18 ? 4
      : levelNum <= 35 ? 5 : 6;
    if ((tier === 'pro' || style === 'planner') && levelNum >= 6 && levelNum <= 9) numColors = 4;
    if (style === 'planner' && levelNum >= 19 && levelNum <= 35) numColors = 6;

    return {
      intensity: intensity,
      isHard: isHard,
      isBoss: isBoss,
      isBreather: isBreather,
      tier: tier,
      style: style,
      mercyStart: mercyStart || (tier === 'relaxed'),
      activeBoxCount: activeBoxCount,
      targetPlates: targetPlates,
      targetScrews: targetBoxes * 3,
      numColors: numColors
    };
  }

  function scoreCandidateDifficulty(plates, screws, boxQueue, activeBoxCount, prof) {
    if (!verifySolvable(plates, screws, boxQueue, activeBoxCount, 5)) return -9999;

    var minCap = 5;
    for (var cap = 1; cap <= 4; cap++) {
      if (verifySolvable(plates, screws, boxQueue, activeBoxCount, cap)) { minCap = cap; break; }
    }

    var initActive = {};
    plates.forEach(function (pl) { initActive[pl.id] = true; });
    var startBoxes = boxQueue.slice(0, activeBoxCount);
    var firstBoxColor = boxQueue[0];
    var immMatches = 0, firstMatches = 0, immAvail = 0;
    for (var i = 0; i < screws.length; i++) {
      if (!screws[i].lockedBy && !isScrewBlockedByPlates(screws[i], plates, initActive, false)) {
        immAvail++;
        if (startBoxes.indexOf(screws[i].color) >= 0) immMatches++;
        if (screws[i].color === firstBoxColor) firstMatches++;
      }
    }

    // Mercy opening after repeated fails: ensure 1-2 immediate clean taps on first toolbox!
    if (prof.mercyStart) {
      return (minCap <= 2 ? 22 : 10) + Math.min(2, firstMatches) * 14 + Math.min(3, immMatches) * 4;
    }
    if (prof.intensity >= 1.8) {
      return minCap * 25 - immMatches * 10 + (immAvail >= 2 ? 4 : 0);
    }
    if (prof.intensity < 0.8) {
      return (minCap <= 2 ? 20 : 8) + Math.min(3, immMatches) * 4;
    }
    return (minCap === 2 || minCap === 3 ? 25 : minCap * 7) - immMatches * 4;
  }

  function cacheKeyFor(levelNum, adaptiveOpt) {
    var tier = typeof adaptiveOpt === 'string' ? adaptiveOpt : ((adaptiveOpt && adaptiveOpt.tier) || 'standard');
    var style = (adaptiveOpt && adaptiveOpt.style) || 'balanced';
    var mercy = (adaptiveOpt && adaptiveOpt.mercyStart) ? 1 : 0;
    return levelNum + ':' + tier + ':' + style + ':' + mercy;
  }

  function cloneLevel(lvlObj) {
    return {
      level: lvlObj.level,
      plates: lvlObj.plates.map(function (p) { return Object.assign({}, p); }),
      screws: lvlObj.screws.map(function (s) { return Object.assign({}, s); }),
      boxQueue: lvlObj.boxQueue.slice(),
      activeBoxCount: lvlObj.activeBoxCount,
      bufferCap: lvlObj.bufferCap,
      diffTag: lvlObj.diffTag
    };
  }

  function storeCache(key, obj) {
    if (levelCache[key]) return;
    levelCache[key] = obj;
    levelCacheKeys.push(key);
    if (levelCacheKeys.length > 48) {
      var oldest = levelCacheKeys.shift();
      delete levelCache[oldest];
    }
  }

  function generateScrewLevel(levelNum, adaptiveOpt) {
    levelNum = Math.max(1, Math.floor(levelNum || 1));
    ensureHorizon(levelNum);
    var cKey = cacheKeyFor(levelNum, adaptiveOpt);
    if (levelCache[cKey]) return cloneLevel(levelCache[cKey]);

    var starter = generateHandcraftedStarter(levelNum);
    if (starter) {
      storeCache(cKey, starter);
      return cloneLevel(starter);
    }

    var built = generateScrewLevelUncached(levelNum, adaptiveOpt);
    storeCache(cKey, built);
    return cloneLevel(built);
  }

  function prewarmLevels(startLv, count, adaptiveOpt) {
    var base = Math.max(1, Math.floor(startLv || 1));
    ensureHorizon(base + (count || 1));
    for (var i = 0; i < (count || 4); i++) {
      generateScrewLevel(base + i, adaptiveOpt);
    }
  }

  function generateScrewLevelUncached(levelNum, adaptiveOpt) {

    var prof = computeDifficultyProfile(levelNum, adaptiveOpt);
    var seedShift = prof.tier === 'pro' ? 331 : (prof.tier === 'relaxed' ? 197 : 0);
    if (prof.style === 'planner') seedShift += 41;
    else if (prof.style === 'speed') seedShift += 89;
    var rng = mkRng(levelNum * 1009 + 773 + seedShift);
    var palette = SCREW_COLORS.slice(0, prof.numColors);

    var bestLevel = null;
    var bestScore = -9999;

    for (var geoAttempt = 0; geoAttempt < 45; geoAttempt++) {
      var geo = buildArchitecturalGeometry(levelNum, rng, prof.targetPlates, prof.targetScrews);
      var plates = geo.plates;
      var screws = geo.screws;
      if (plates.length < 2 || screws.length < 6 || screws.length % 3 !== 0) continue;

      var unlockOrder = computeUnlockOrder(plates, screws, rng);
      if (!unlockOrder || unlockOrder.length !== screws.length) continue;

      var numBoxes = screws.length / 3;
      var baseColors = [];
      for (var bi = 0; bi < numBoxes; bi++) {
        baseColors.push(palette[(bi + levelNum) % palette.length].id);
      }

      var boxQueue = baseColors.slice();
      for (var q = boxQueue.length - 1; q > 0; q--) {
        var jq = Math.floor(rng() * (q + 1));
        var tmpB = boxQueue[q]; boxQueue[q] = boxQueue[jq]; boxQueue[jq] = tmpB;
      }

      // Inversion bias: on Hard/Boss/Pro, rotate boxQueue relative to top unlockOrder screws to create deeper traps!
      var maxWin = prof.intensity >= 1.8 ? 9 : (prof.intensity < 0.8 ? 4 : 6);
      for (var winSize = maxWin; winSize >= 0; winSize -= 3) {
        for (var cTry = 0; cTry < 5; cTry++) {
          for (var w = 0; w < numBoxes; w++) {
            for (var sIdx = w * 3; sIdx < w * 3 + 3; sIdx++) {
              unlockOrder[sIdx].color = boxQueue[w];
              unlockOrder[sIdx].ice = 0;
              unlockOrder[sIdx].mystery = false;
              unlockOrder[sIdx].lockedBy = 0;
              unlockOrder[sIdx].unlocksId = 0;
            }
          }

          // Deep-burial trap for Hard / Boss / Pro: swap early colors toward mid/deep slots so player must drop trap plates first
          if (winSize > 0) {
            var swaps = Math.min(screws.length * 3, 6 + Math.floor(prof.intensity * 6) + Math.floor(levelNum / 4));
            for (var sw = 0; sw < swaps; sw++) {
              var iA = Math.floor(rng() * screws.length);
              var iB = Math.max(0, Math.min(screws.length - 1, iA + Math.floor((rng() - 0.5) * 2 * winSize)));
              if (iA === iB) continue;
              var tc = unlockOrder[iA].color;
              unlockOrder[iA].color = unlockOrder[iB].color;
              unlockOrder[iB].color = tc;
            }
          }

          // Special Mechanics:
          // Mystery '?' bolts (Boss Lv 10 introduces early mystery teaser, regular Lv 21+, Planners get +1!)
          if (levelNum === 10 || levelNum >= 21) {
            var initActive = {};
            plates.forEach(function (pl) { initActive[pl.id] = true; });
            var mysBudget = levelNum === 10 ? 2 : Math.min(7, 1 + Math.floor((levelNum - 18) / 14) + (prof.intensity >= 2 ? 1 : 0) + (prof.style === 'planner' ? 1 : 0));
            for (var mi = 0; mi < unlockOrder.length && mysBudget > 0; mi++) {
              if (isScrewBlockedByPlates(unlockOrder[mi], plates, initActive, false) && rng() < 0.5) {
                unlockOrder[mi].mystery = true;
                mysBudget--;
              }
            }
          }

          // Frost / Ice caps (Lv 36+, Hard/Boss Lv 25+, Speed Tappers get +1 to slow down rushing!)
          if (levelNum >= 36 || ((prof.isHard || prof.isBoss || prof.style === 'speed') && levelNum >= 25)) {
            var iceBudget = Math.min(7, 1 + Math.floor(levelNum / 18) + (prof.intensity >= 2 ? 1 : 0) + (prof.style === 'speed' ? 1 : 0));
            for (var ii = 0; ii < unlockOrder.length && iceBudget > 0; ii++) {
              if (!unlockOrder[ii].mystery && rng() < 0.3) {
                unlockOrder[ii].ice = 1;
                iceBudget--;
              }
            }
          }

          // Golden Key -> Padlock linked bolts (Lv 45+, plus Boss Lv 20 showcase!)
          if ((levelNum >= 45 || levelNum === 20 || (prof.isBoss && levelNum >= 20)) && unlockOrder.length >= 9) {
            var pairs = levelNum >= 75 ? 2 : 1;
            for (var pr = 0; pr < pairs; pr++) {
              var kIdx = Math.min(unlockOrder.length - 6, 1 + pr * 4);
              var lIdx = Math.min(unlockOrder.length - 1, kIdx + 4 + Math.floor(rng() * 3));
              var keySc = unlockOrder[kIdx];
              var lockSc = unlockOrder[lIdx];
              if (keySc && lockSc && keySc.id !== lockSc.id && !keySc.lockedBy && !lockSc.unlocksId && !lockSc.lockedBy) {
                keySc.unlocksId = lockSc.id;
                lockSc.lockedBy = keySc.id;
              }
            }
          }

          var scScore = scoreCandidateDifficulty(plates, screws, boxQueue, prof.activeBoxCount, prof);
          if (scScore > bestScore) {
            bestScore = scScore;
            bestLevel = {
              level: levelNum,
              plates: JSON.parse(JSON.stringify(plates)),
              screws: JSON.parse(JSON.stringify(screws)),
              boxQueue: boxQueue.slice(),
              activeBoxCount: prof.activeBoxCount,
              bufferCap: 5,
              diffTag: prof.isBoss ? 'BOSS' : prof.isHard ? 'HARD' : (prof.tier === 'pro' ? 'PRO' : (prof.isBreather ? 'Steady' : 'Standard'))
            };
          }
          // Fast accept once we find a genuinely high-quality challenge match!
          if ((prof.intensity >= 1.8 && scScore >= 40) || (prof.intensity < 1.8 && scScore >= 20)) {
            return bestLevel;
          }
        }
      }
      if (bestLevel && geoAttempt >= 12) return bestLevel;
    }

    if (bestLevel) return bestLevel;

    // Guaranteed unique parametric fallback
    var pRng = mkRng(levelNum * 997 + 13 + seedShift);
    var safePlates = [], safeScrews = [], sid = { val: 1 };
    var countP = Math.min(6, 3 + Math.floor(levelNum / 18));
    var safeShapes = ['rect', 'circle', 'hex', 'diamond', 'cross'];
    for (var sp = 0; sp < countP; sp++) {
      var sh = safeShapes[(levelNum + sp) % safeShapes.length];
      var isC = (sh === 'circle' || sh === 'hex');
      var w0 = isC ? 118 : 210, h0 = isC ? 118 : 72;
      var an = anchorsForShape(sh, w0, h0, 3, pRng);
      addPlateWithScrews(safePlates, safeScrews, {
        x: 135 + ((sp % 2) * 125) + (pRng() - 0.5) * 28, y: 88 + sp * 36,
        w: w0, h: h0, ang: (pRng() - 0.5) * 0.2, shape: sh,
        theme: PLATE_THEMES[(levelNum + sp) % PLATE_THEMES.length]
      }, an, sid);
    }
    while (safeScrews.length % 3 !== 0 && safeScrews.length > 6) safeScrews.pop();
    var uo = computeUnlockOrder(safePlates, safeScrews, pRng) || safeScrews;
    var bq = [];
    for (var qb = 0; qb < uo.length / 3; qb++) {
      var colId = palette[(qb + levelNum) % palette.length].id;
      bq.push(colId);
      uo[qb * 3].color = colId; uo[qb * 3 + 1].color = colId; uo[qb * 3 + 2].color = colId;
    }
    return {
      level: levelNum, plates: safePlates, screws: safeScrews,
      boxQueue: bq, activeBoxCount: prof.activeBoxCount, bufferCap: 5, diffTag: 'Standard'
    };
  }

  global.ScrewLevels = {
    INITIAL_HORIZON: INITIAL_HORIZON,
    COLORS: SCREW_COLORS,
    ensureHorizon: ensureHorizon,
    getHorizon: getHorizon,
    getLevelMeta: getLevelMeta,
    pointInPlate: pointInPlate,
    isScrewBlockedByPlates: isScrewBlockedByPlates,
    verifySolvable: verifySolvable,
    prewarm: prewarmLevels,
    generate: generateScrewLevel
  };
})(typeof window !== 'undefined' ? window : global);
