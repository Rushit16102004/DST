(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DstEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const X_WEIGHTS = [
    [81, 2, 0x04, 0x08],
    [27, 1, 0x04, 0x08],
    [9, 0, 0x04, 0x08],
    [3, 1, 0x01, 0x02],
    [1, 0, 0x01, 0x02],
  ];
  const Y_WEIGHTS = [
    [81, 2, 0x20, 0x10],
    [27, 1, 0x20, 0x10],
    [9, 0, 0x20, 0x10],
    [3, 1, 0x80, 0x40],
    [1, 0, 0x80, 0x40],
  ];

  const X_ENCODE = new Array(243);
  const Y_ENCODE = new Array(243);
  for (let val = -121; val <= 121; val++) {
    let rem = val;
    const bx = [0, 0, 0];
    for (const [w, idx, posBit, negBit] of X_WEIGHTS) {
      const thresh = (w - 1) >> 1;
      if (rem > thresh) {
        bx[idx] |= posBit;
        rem -= w;
      } else if (rem < -thresh) {
        bx[idx] |= negBit;
        rem += w;
      }
    }
    X_ENCODE[val + 121] = bx;

    rem = val;
    const by = [0, 0, 0];
    for (const [w, idx, posBit, negBit] of Y_WEIGHTS) {
      const thresh = (w - 1) >> 1;
      if (rem > thresh) {
        by[idx] |= posBit;
        rem -= w;
      } else if (rem < -thresh) {
        by[idx] |= negBit;
        rem += w;
      }
    }
    Y_ENCODE[val + 121] = by;
  }

  function encodeRecord(dx, dy, cmd, rawCtrl) {
    if (cmd === 'END') return [0x00, 0x00, 0xf3];
    if (dx < -121 || dx > 121 || dy < -121 || dy > 121) {
      throw new Error(`Delta out of Tajima range [-121, 121]: dx=${dx}, dy=${dy}`);
    }
    const bx = X_ENCODE[dx + 121];
    const by = Y_ENCODE[dy + 121];
    const b0 = bx[0] | by[0];
    const b1 = bx[1] | by[1];
    let b2 = bx[2] | by[2] | 0x03;

    if (cmd === 'STITCH') {
      // 0x03
    } else if (cmd === 'JUMP') {
      b2 |= 0x80;
    } else if (cmd === 'COLOR') {
      b2 |= 0xc0;
    } else if (cmd === 'STOP') {
      b2 |= 0x40;
    } else if (typeof rawCtrl === 'number') {
      b2 = (b2 & 0x3c) | (rawCtrl & 0xc3);
    }
    return [b0, b1, b2];
  }

  function decodeDst(uint8Array) {
    if (!uint8Array || uint8Array.length < 515) {
      throw new Error('File too small to be a valid .DST file (minimum 515 bytes).');
    }

    let headerRaw = '';
    for (let i = 0; i < 512; i++) {
      const c = uint8Array[i];
      if (c === 0 || c === 0x1a) break;
      headerRaw += String.fromCharCode(c);
    }

    const labelMatch = headerRaw.match(/LA:([^\r\n]*)/);
    const label = labelMatch ? labelMatch[1].trim() : 'DESIGN';

    const records = [];
    let x = 0;
    let y = 0;
    let minX = 0, maxX = 0, minY = 0, maxY = 0;
    let stitchCount = 0;
    let jumpCount = 0;
    let colorChanges = 0;
    let stopCount = 0;
    let tinyCount = 0;
    let maxStitchUnits = 0;

    for (let i = 512; i + 2 < uint8Array.length; i += 3) {
      const b0 = uint8Array[i];
      const b1 = uint8Array[i + 1];
      const b2 = uint8Array[i + 2];

      if (b0 === 0 && b1 === 0 && b2 === 0xf3) {
        records.push({ dx: 0, dy: 0, cmd: 'END', ctrl: 0xf3, x, y });
        break;
      }

      let dx = 0;
      let dy = 0;
      if (b0 & 0x01) dx += 1;
      if (b0 & 0x02) dx -= 1;
      if (b0 & 0x04) dx += 9;
      if (b0 & 0x08) dx -= 9;
      if (b1 & 0x01) dx += 3;
      if (b1 & 0x02) dx -= 3;
      if (b1 & 0x04) dx += 27;
      if (b1 & 0x08) dx -= 27;
      if (b2 & 0x04) dx += 81;
      if (b2 & 0x08) dx -= 81;

      if (b0 & 0x80) dy += 1;
      if (b0 & 0x40) dy -= 1;
      if (b0 & 0x20) dy += 9;
      if (b0 & 0x10) dy -= 9;
      if (b1 & 0x80) dy += 3;
      if (b1 & 0x40) dy -= 3;
      if (b1 & 0x20) dy += 27;
      if (b1 & 0x10) dy -= 27;
      if (b2 & 0x20) dy += 81;
      if (b2 & 0x10) dy -= 81;

      const ctrl = b2 & 0xc3;
      let cmd = 'STITCH';
      if (ctrl === 0x03) {
        cmd = 'STITCH';
        stitchCount++;
        const len = Math.hypot(dx, dy);
        if (len < 5) tinyCount++;
        if (len > maxStitchUnits) maxStitchUnits = len;
      } else if (ctrl === 0x83) {
        cmd = 'JUMP';
        jumpCount++;
      } else if (ctrl === 0xc3) {
        cmd = 'COLOR';
        colorChanges++;
      } else if (ctrl === 0x43) {
        cmd = 'STOP';
        stopCount++;
      } else {
        cmd = 'OTHER';
      }

      x += dx;
      y += dy;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      records.push({ dx, dy, cmd, ctrl, x, y });
    }

    return {
      label,
      headerRaw,
      records,
      stats: {
        totalRecords: records.length,
        stitches: stitchCount,
        jumps: jumpCount,
        colors: colorChanges,
        colorChanges,
        colorCount: colorChanges + 1,
        stops: stopCount,
        tinyStitches: tinyCount,
        maxStitchUnits,
        minX,
        maxX,
        minY,
        maxY,
        widthMm: (maxX - minX) * 0.1,
        heightMm: (maxY - minY) * 0.1,
        endX: x,
        endY: y,
      },
    };
  }

  function encodeDst(records, label) {
    const body = [];
    let curX = 0;
    let curY = 0;
    let minX = 0, maxX = 0, minY = 0, maxY = 0;
    let totalCount = 0;
    let colorChanges = 0;

    function pushStep(dx, dy, cmd, ctrl) {
      const rec = encodeRecord(dx, dy, cmd, ctrl);
      body.push(rec[0], rec[1], rec[2]);
      curX += dx;
      curY += dy;
      if (curX < minX) minX = curX;
      if (curX > maxX) maxX = curX;
      if (curY < minY) minY = curY;
      if (curY > maxY) maxY = curY;
      totalCount++;
      if (cmd === 'COLOR') colorChanges++;
    }

    for (const r of records) {
      if (r.cmd === 'END') continue;
      const tx = r.x;
      const ty = r.y;
      const remDx = tx - curX;
      const remDy = ty - curY;
      const maxD = Math.max(Math.abs(remDx), Math.abs(remDy));

      if (maxD > 121) {
        const steps = Math.ceil(maxD / 110);
        const midCmd = r.cmd === 'STITCH' ? 'STITCH' : 'JUMP';
        for (let s = 1; s <= steps; s++) {
          const frac = 1.0 / (steps - s + 1);
          const nx = Math.round(curX + (tx - curX) * frac);
          const ny = Math.round(curY + (ty - curY) * frac);
          const sdx = Math.max(-121, Math.min(121, nx - curX));
          const sdy = Math.max(-121, Math.min(121, ny - curY));
          pushStep(sdx, sdy, s < steps ? midCmd : r.cmd, r.ctrl);
        }
      } else {
        pushStep(remDx, remDy, r.cmd, r.ctrl);
      }
    }

    body.push(0x00, 0x00, 0xf3, 0x1a);
    totalCount++;

    const safeLabel = (label || 'DESIGN')
      .replace(/[^\x20-\x7e]/g, '_')
      .slice(0, 16)
      .padEnd(16, ' ');

    const padNum = (n, w) => String(Math.min(9999999, Math.max(0, Math.round(n)))).padStart(w, ' ');
    const signed5 = (n) => (n >= 0 ? '+' : '-') + String(Math.min(99999, Math.abs(Math.round(n)))).padStart(5, ' ');

    const headerStr =
      `LA:${safeLabel}\r` +
      `ST:${padNum(totalCount, 7)}\r` +
      `CO:${padNum(colorChanges, 3)}\r` +
      `+X:${padNum(Math.max(0, maxX), 5)}\r` +
      `-X:${padNum(Math.abs(Math.min(0, minX)), 5)}\r` +
      `+Y:${padNum(Math.max(0, maxY), 5)}\r` +
      `-Y:${padNum(Math.abs(Math.min(0, minY)), 5)}\r` +
      `AX:${signed5(curX)}\r` +
      `AY:${signed5(curY)}\r` +
      `MX:+    0\r` +
      `MY:+    0\r` +
      `PD:******\r\x1a`;

    const out = new Uint8Array(512 + body.length);
    out.fill(0x20, 0, 512);
    for (let i = 0; i < headerStr.length && i < 512; i++) {
      out[i] = headerStr.charCodeAt(i);
    }
    out.set(body, 512);
    return out;
  }

  function pointToSegDist(px, py, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    if (lenSq === 0) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
    return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
  }

  /**
   * Underlay heuristic:
   * Protects the first min(25%, 36) stitches of a long run (>= 24 stitches) when
   * stitches are short (<= 3.5 mm) and either alternate direction or form a base path
   * before top stitching begins. Always protects at least the first 3 lock stitches.
   */
  function detectSafeStart(pts) {
    if (pts.length < 24) return 3;
    const scanLimit = Math.min(Math.floor(pts.length * 0.25), 36);
    let shortCount = 0;
    let reversals = 0;
    for (let i = 3; i < scanLimit; i++) {
      const dx1 = pts[i - 1].x - pts[i - 2].x;
      const dy1 = pts[i - 1].y - pts[i - 2].y;
      const dx2 = pts[i].x - pts[i - 1].x;
      const dy2 = pts[i].y - pts[i - 1].y;
      const l1 = Math.hypot(dx1, dy1);
      const l2 = Math.hypot(dx2, dy2);
      if (l2 <= 35) shortCount++;
      if (l1 >= 5 && l2 >= 5) {
        const dot = (dx1 * dx2 + dy1 * dy2) / (l1 * l2);
        if (dot < -0.35) reversals++;
      }
    }
    if (shortCount >= (scanLimit - 3) * 0.7 && reversals >= 3) {
      return Math.max(3, scanLimit);
    }
    return 3;
  }

  function reduceDst(parsed, targetPercent) {
    const rawPct = targetPercent === undefined || targetPercent === null ? 7 : Number(targetPercent);
    const pct = Math.max(0, Math.min(20, Number.isFinite(rawPct) ? rawPct : 7));
    if (pct <= 0) {
      const rawBytes = encodeDst(parsed.records, parsed.label);
      return { bytes: rawBytes, parsed: decodeDst(rawBytes), achievedPct: 0, removedStitches: [] };
    }

    const origStitches = parsed.stats.stitches;
    let targetDrop = Math.round((origStitches * pct) / 100);
    if (targetDrop <= 0) {
      const rawBytes = encodeDst(parsed.records, parsed.label);
      return { bytes: rawBytes, parsed: decodeDst(rawBytes), achievedPct: 0, removedStitches: [] };
    }

    const blocks = [];
    let curRun = [];
    for (const r of parsed.records) {
      if (r.cmd === 'STITCH') {
        curRun.push({ x: r.x, y: r.y, cmd: 'STITCH', ctrl: r.ctrl });
      } else {
        if (curRun.length > 0) {
          blocks.push({ type: 'RUN', pts: curRun });
          curRun = [];
        }
        blocks.push({ type: 'CTRL', rec: { x: r.x, y: r.y, cmd: r.cmd, ctrl: r.ctrl } });
      }
    }
    if (curRun.length > 0) blocks.push({ type: 'RUN', pts: curRun });

    let totalRunStitches = 0;
    for (const blk of blocks) {
      if (blk.type === 'RUN') totalRunStitches += blk.pts.length;
    }

    for (const blk of blocks) {
      if (blk.type === 'RUN') {
        blk.origLen = blk.pts.length;
        blk.fullQuota = Math.ceil((targetDrop * blk.pts.length) / Math.max(1, totalRunStitches));
        blk.quota = blk.fullQuota;
        blk.dropped = 0;
        blk.safeStart = detectSafeStart(blk.pts);

        // Compute bounding box for repeated motif matching
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of blk.pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        blk.w = maxX - minX;
        blk.h = maxY - minY;
      }
    }

    // Repeated Motif Matching: group RUN blocks with identical stitch count and matching size (±3 units = 0.3 mm)
    // so every copy of the same leaf/flower gets the exact same quota.
    const motifGroups = new Map();
    for (const blk of blocks) {
      if (blk.type !== 'RUN' || blk.origLen < 12) continue;
      const key = `${blk.origLen}_${Math.round(blk.w / 3)}_${Math.round(blk.h / 3)}`;
      if (!motifGroups.has(key)) motifGroups.set(key, []);
      motifGroups.get(key).push(blk);
    }
    for (const group of motifGroups.values()) {
      if (group.length < 2) continue;
      const sharedQuota = Math.round(group.reduce((s, b) => s + b.fullQuota, 0) / group.length);
      for (const blk of group) blk.fullQuota = sharedQuota;
    }

    let dropped = 0;
    const removedStitches = [];

    function runCollinearPass(maxSegUnits, maxDevUnits, minCos, passName, ignoreQuota) {
      // Collect non-overlapping candidates per RUN block, ordered evenly across each block
      const blockCands = [];
      for (const blk of blocks) {
        if (blk.type !== 'RUN' || blk.pts.length < blk.safeStart + 6) continue;
        if (!ignoreQuota && blk.dropped >= blk.quota) continue;

        const pts = blk.pts;
        const startIdx = Math.min(blk.safeStart, pts.length - 3);
        const endIdx = pts.length - 3;
        const raw = [];

        for (let i = startIdx; i < endIdx; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          const c = pts[i + 1];
          const dAC = Math.hypot(c.x - a.x, c.y - a.y);
          const dAB = Math.hypot(b.x - a.x, b.y - a.y);
          const dBC = Math.hypot(c.x - b.x, c.y - b.y);
          if (dAC < 5 || dAC > maxSegUnits) continue;

          let ok = false;
          if (dAB >= 0.1 && dBC >= 0.1) {
            const ux = (b.x - a.x) / dAB;
            const uy = (b.y - a.y) / dAB;
            const vx = (c.x - b.x) / dBC;
            const vy = (c.y - b.y) / dBC;
            const dot = ux * vx + uy * vy;
            const dev = pointToSegDist(b.x, b.y, a.x, a.y, c.x, c.y);
            if ((dAB < 1.5 || dBC < 1.5) && dot >= 0) {
              ok = true;
            } else if (dot >= minCos && dev <= maxDevUnits) {
              ok = true;
            }
          } else {
            ok = true;
          }
          if (ok) {
            raw.push(i);
            i++; // skip adjacent stitch so two neighbours are never both removed
          }
        }

        if (raw.length === 0) continue;
        // Reorder candidates evenly across the block (binary-subdivision / low-discrepancy order)
        const ordered = [];
        const queue = [[0, raw.length - 1]];
        while (queue.length > 0) {
          const [lo, hi] = queue.shift();
          if (lo > hi) continue;
          const mid = (lo + hi) >> 1;
          ordered.push(raw[mid]);
          if (lo <= mid - 1) queue.push([lo, mid - 1]);
          if (mid + 1 <= hi) queue.push([mid + 1, hi]);
        }
        blockCands.push({ blk, ordered, cursor: 0, dropSet: new Set() });
      }

      // Breadth-first rounds: 1 stitch per block per round so all leaves/flowers share load evenly
      let progress = true;
      while (dropped < targetDrop && progress) {
        progress = false;
        for (const entry of blockCands) {
          if (dropped >= targetDrop) break;
          const { blk, ordered } = entry;
          if (!ignoreQuota && blk.dropped >= blk.quota) continue;
          if (entry.cursor >= ordered.length) continue;

          const idx = ordered[entry.cursor++];
          const pts = blk.pts;
          const a = pts[idx - 1];
          const b = pts[idx];
          const c = pts[idx + 1];
          entry.dropSet.add(idx);
          removedStitches.push({ x: b.x, y: b.y, prevX: a.x, prevY: a.y, nextX: c.x, nextY: c.y, pass: passName });
          dropped++;
          blk.dropped++;
          progress = true;
        }
      }

      // Apply removals per block
      for (const entry of blockCands) {
        if (entry.dropSet.size === 0) continue;
        const pts = entry.blk.pts;
        const kept = [];
        for (let i = 0; i < pts.length; i++) {
          if (!entry.dropSet.has(i)) kept.push(pts[i]);
        }
        entry.blk.pts = kept;
      }
    }

    const finalTargetDrop = targetDrop;
    for (let stage = 1; stage <= 3; stage++) {
      targetDrop = stage === 3 ? finalTargetDrop : Math.round((finalTargetDrop * stage) / 3);
      for (const blk of blocks) {
        if (blk.type === 'RUN') blk.quota = Math.round((blk.fullQuota * stage) / 3);
      }

      // Pass 1: Straight running stitches
      if (dropped < targetDrop) {
        runCollinearPass(58, 2.5, 0.94, 'straight', false);
      }

    // Pass 2: Satin zig-zag widening (breadth-first across all blocks, evenly spaced within each block)
    if (dropped < targetDrop) {
      const satinQueue = [];
      for (const blk of blocks) {
        if (blk.type !== 'RUN' || blk.pts.length < blk.safeStart + 9) continue;
        if (blk.dropped >= blk.quota) continue;

        const pts = blk.pts;
        const startIdx = Math.min(blk.safeStart, pts.length - 5);
        const rawPairs = [];
        for (let i = startIdx; i < pts.length - 5; i++) {
          const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2];
          const v01x = p1.x - p0.x, v01y = p1.y - p0.y;
          const v12x = p2.x - p1.x, v12y = p2.y - p1.y;
          const v23x = p3.x - p2.x, v23y = p3.y - p2.y;
          const l01 = Math.hypot(v01x, v01y), l12 = Math.hypot(v12x, v12y), l23 = Math.hypot(v23x, v23y);
          if (l01 >= 10 && l12 >= 10 && l23 >= 10) {
            const dot1 = (v01x * v12x + v01y * v12y) / (l01 * l12);
            const dot2 = (v12x * v23x + v12y * v23y) / (l12 * l23);
            const d02 = Math.hypot(p2.x - p0.x, p2.y - p0.y);
            const d13 = Math.hypot(p3.x - p1.x, p3.y - p1.y);
            const d03 = Math.hypot(p3.x - p0.x, p3.y - p0.y);
            if (dot1 < -0.50 && dot2 < -0.50 && d02 <= 4.5 && d13 <= 4.5 && d03 >= 5 && d03 <= 65) {
              rawPairs.push(i);
              i += 7; // leave at least 3 intact pairs between removed pairs
            }
          }
        }
        if (rawPairs.length === 0) continue;
        const ordered = [];
        const q = [[0, rawPairs.length - 1]];
        while (q.length > 0) {
          const [lo, hi] = q.shift();
          if (lo > hi) continue;
          const mid = (lo + hi) >> 1;
          ordered.push(rawPairs[mid]);
          if (lo <= mid - 1) q.push([lo, mid - 1]);
          if (mid + 1 <= hi) q.push([mid + 1, hi]);
        }
        satinQueue.push({ blk, ordered, cursor: 0, maxSatinDrop: Math.floor(blk.origLen * 0.20), dropSet: new Set() });
      }

      let progress = true;
      while (dropped < targetDrop && progress) {
        progress = false;
        for (const sq of satinQueue) {
          if (dropped >= targetDrop) break;
          const { blk, ordered } = sq;
          if (blk.dropped >= blk.quota || blk.dropped + 2 > sq.maxSatinDrop) continue;
          if (sq.cursor >= ordered.length) continue;

          const i = ordered[sq.cursor++];
          const pts = blk.pts;
          const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2];
          sq.dropSet.add(i);
          sq.dropSet.add(i + 1);
          removedStitches.push({ x: p1.x, y: p1.y, prevX: p0.x, prevY: p0.y, nextX: p2.x, nextY: p2.y, pass: 'satin' });
          removedStitches.push({ x: p2.x, y: p2.y, prevX: p1.x, prevY: p1.y, nextX: p3.x, nextY: p3.y, pass: 'satin' });
          dropped += 2;
          blk.dropped += 2;
          progress = true;
        }
      }

      for (const sq of satinQueue) {
        if (sq.dropSet.size === 0) continue;
        const pts = sq.blk.pts;
        const kept = [];
        for (let i = 0; i < pts.length; i++) {
          if (!sq.dropSet.has(i)) kept.push(pts[i]);
        }
        sq.blk.pts = kept;
      }
    }

    // Pass 2B: Tatami 2-row interior skipping (breadth-first across all blocks, evenly spaced)
    if (dropped < targetDrop) {
      const tatamiQueue = [];
      for (const blk of blocks) {
        if (blk.type !== 'RUN' || blk.pts.length < blk.safeStart + 14) continue;
        if (blk.dropped >= blk.quota) continue;

        const pts = blk.pts;
        const startIdx = Math.min(blk.safeStart, pts.length - 4);
        const rowStarts = [startIdx];
        for (let i = startIdx + 1; i < pts.length - 4; i++) {
          const ax = pts[i].x - pts[i - 1].x, ay = pts[i].y - pts[i - 1].y;
          const bx = pts[i + 1].x - pts[i].x, by = pts[i + 1].y - pts[i].y;
          const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
          if (la >= 6 && lb >= 6) {
            const dot = (ax * bx + ay * by) / (la * lb);
            if (dot < -0.55) rowStarts.push(i);
          }
        }
        rowStarts.push(pts.length - 3);
        if (rowStarts.length < 6) continue;

        const rawGroups = [];
        for (let r = 1; r + 2 < rowStarts.length - 1; r += 2) {
          const sA = rowStarts[r], mid = rowStarts[r + 1], sB = rowStarts[r + 2];
          if (mid - sA < 3 || sB - mid < 3 || sB - sA > 28) continue;
          rawGroups.push([sA, mid, sB]);
        }
        if (rawGroups.length === 0) continue;

        const ordered = [];
        const q = [[0, rawGroups.length - 1]];
        while (q.length > 0) {
          const [lo, hi] = q.shift();
          if (lo > hi) continue;
          const m = (lo + hi) >> 1;
          ordered.push(rawGroups[m]);
          if (lo <= m - 1) q.push([lo, m - 1]);
          if (m + 1 <= hi) q.push([m + 1, hi]);
        }
        tatamiQueue.push({ blk, ordered, cursor: 0, skipMask: new Uint8Array(pts.length), changed: false });
      }

      let progress = true;
      while (dropped < targetDrop && progress) {
        progress = false;
        for (const tq of tatamiQueue) {
          if (dropped >= targetDrop) break;
          const { blk, ordered, skipMask } = tq;
          if (blk.dropped >= blk.quota || tq.cursor >= ordered.length) continue;

          const [sA, mid, sB] = ordered[tq.cursor++];
          const pts = blk.pts;
          for (const [rs, re] of [[sA, mid], [mid, sB]]) {
            for (let k = rs + 1; k < re - 1; k++) {
              if (dropped >= targetDrop || blk.dropped >= blk.quota) break;
              if (!skipMask[k] && Math.hypot(pts[k + 1].x - pts[k - 1].x, pts[k + 1].y - pts[k - 1].y) <= 65) {
                skipMask[k] = 1;
                removedStitches.push({
                  x: pts[k].x, y: pts[k].y,
                  prevX: pts[k - 1].x, prevY: pts[k - 1].y,
                  nextX: pts[k + 1].x, nextY: pts[k + 1].y,
                  pass: 'tatami',
                });
                dropped++;
                blk.dropped++;
                tq.changed = true;
                progress = true;
              }
            }
          }
        }
      }

      for (const tq of tatamiQueue) {
        if (!tq.changed) continue;
        const pts = tq.blk.pts;
        const kept = [];
        for (let i = 0; i < pts.length; i++) {
          if (!tq.skipMask[i]) kept.push(pts[i]);
        }
        tq.blk.pts = kept;
      }
    }

      // Pass 3: Slightly broader running-stitch merge respecting quotas
      if (dropped < targetDrop) {
        runCollinearPass(65, 3.8, 0.86, 'straight', false);
      }
    }

    targetDrop = finalTargetDrop;
    // Pass 4: Final fallback pass (may ignore per-block quotas to reach remaining target)
    if (dropped < targetDrop) {
      runCollinearPass(65, 4.2, 0.80, 'curve', true);
    }

    const outRecords = [];
    for (const blk of blocks) {
      if (blk.type === 'RUN') {
        for (const pt of blk.pts) outRecords.push(pt);
      } else {
        outRecords.push(blk.rec);
      }
    }

    const bytes = encodeDst(outRecords, parsed.label);
    const outParsed = decodeDst(bytes);

    // Safety checks
    const os = parsed.stats;
    const ns = outParsed.stats;
    if (
      ns.endX !== os.endX ||
      ns.endY !== os.endY ||
      Math.abs(ns.widthMm - os.widthMm) > 0.05 ||
      Math.abs(ns.heightMm - os.heightMm) > 0.05
    ) {
      throw new Error('Safety check failed: output dimensions or end coordinate shifted.');
    }
    if (ns.colorChanges !== os.colorChanges || ns.stops !== os.stops || ns.jumps !== os.jumps) {
      throw new Error('Safety check failed: COLOR, STOP, or JUMP count changed.');
    }
    if (ns.maxStitchUnits > 121 && os.maxStitchUnits <= 121) {
      throw new Error('Safety check failed: output contains a stitch longer than 12.1 mm.');
    }

    const achievedPct = origStitches > 0 ? ((origStitches - ns.stitches) / origStitches) * 100 : 0;
    return { bytes, parsed: outParsed, achievedPct, removedStitches };
  }

  return {
    decodeDst,
    encodeDst,
    reduceDst,
  };
});
