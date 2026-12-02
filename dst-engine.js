(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DstEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Balanced-ternary encoding lookup for dx/dy in [-121, 121]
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
      throw new Error('Invalid .DST file (file is too short or corrupted).');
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
    let colorCount = 0;
    let stopCount = 0;
    let tinyCount = 0;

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
        if (Math.hypot(dx, dy) < 5) tinyCount++;
      } else if (ctrl === 0x83) {
        cmd = 'JUMP';
        jumpCount++;
      } else if (ctrl === 0xc3) {
        cmd = 'COLOR';
        colorCount++;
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
        colors: colorCount,
        stops: stopCount,
        tinyStitches: tinyCount,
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
    let colorCount = 0;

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
      if (cmd === 'COLOR') colorCount++;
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
        const midCmd = r.cmd === 'JUMP' ? 'JUMP' : 'STITCH';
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

    // END record + DOS/Tajima EOF byte (0x1A) matching factory .DST files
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
      `CO:${padNum(colorCount, 3)}\r` +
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
   * Smart Stitch Reducer (0% - 30%):
   * - Never deletes COLOR, STOP (sequin/cording), JUMP, END, or tie-in/tie-off lock stitches.
   * - Pass 1: Merge collinear running stitches & safe micro-stitches (max resulting stitch <= 5.8 mm).
   * - Pass 2: Widen satin zig-zags (drop full left-right zig-zag pairs) and tatami fills (drop even 2-row back-and-forth passes) cleanly without breaking borders or causing long cross-fill jumps.
   * - Pass 3: Slightly looser running-stitch merge (<= 6.5 mm) if needed to hit target %.
   */
  function reduceDst(parsed, targetPercent) {
    const pct = Math.max(0, Math.min(30, Number(targetPercent) || 0));
    if (pct <= 0) {
      const rawBytes = encodeDst(parsed.records, parsed.label);
      const outParsed = decodeDst(rawBytes);
      return { bytes: rawBytes, parsed: outParsed, achievedPct: 0, removedStitches: [] };
    }

    const origStitches = parsed.stats.stitches;
    const targetDrop = Math.round((origStitches * pct) / 100);
    if (targetDrop <= 0) {
      const rawBytes = encodeDst(parsed.records, parsed.label);
      return { bytes: rawBytes, parsed: decodeDst(rawBytes), achievedPct: 0, removedStitches: [] };
    }

    // Break records into continuous STITCH runs separated by non-STITCH commands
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
    if (curRun.length > 0) {
      blocks.push({ type: 'RUN', pts: curRun });
    }

    let dropped = 0;
    const removedStitches = [];

    // Pass 1: Collinear & near-duplicate merge (zero visible shape change, never cuts corners!)
    function runCollinearPass(maxSegUnits, maxDevUnits, minCos, passName) {
      for (const blk of blocks) {
        if (dropped >= targetDrop) break;
        if (blk.type !== 'RUN' || blk.pts.length < 9) continue;
        const pts = blk.pts;
        // Preserve first 3 tie-in lock stitches
        const kept = [pts[0], pts[1], pts[2]];
        let i = 3;
        while (i < pts.length - 3) {
          if (dropped >= targetDrop) {
            kept.push(pts[i++]);
            continue;
          }
          const a = kept[kept.length - 1];
          const b = pts[i];
          const c = pts[i + 1];

          const dAC = Math.hypot(c.x - a.x, c.y - a.y);
          const dAB = Math.hypot(b.x - a.x, b.y - a.y);
          const dBC = Math.hypot(c.x - b.x, c.y - b.y);

          if (dAC >= 5 && dAC <= maxSegUnits) {
            if (dAB < 1.5 || dBC < 1.5) {
              removedStitches.push({ x: b.x, y: b.y, prevX: a.x, prevY: a.y, nextX: c.x, nextY: c.y, pass: passName });
              dropped++;
              i++;
              continue;
            }
            const ux = (b.x - a.x) / dAB;
            const uy = (b.y - a.y) / dAB;
            const vx = (c.x - b.x) / dBC;
            const vy = (c.y - b.y) / dBC;
            const dot = ux * vx + uy * vy;
            const dev = pointToSegDist(b.x, b.y, a.x, a.y, c.x, c.y);
            if (dot >= minCos && dev <= maxDevUnits) {
              removedStitches.push({ x: b.x, y: b.y, prevX: a.x, prevY: a.y, nextX: c.x, nextY: c.y, pass: passName });
              dropped++;
              i++;
              continue;
            }
          }
          kept.push(b);
          i++;
        }
        while (i < pts.length) kept.push(pts[i++]);
        blk.pts = kept;
      }
    }

    runCollinearPass(58, 2.5, 0.94, 'straight');

    // Pass 2: True Satin zig-zag pair widening (verifies opposite edges are parallel & close!)
    if (dropped < targetDrop) {
      const satinStride = pct >= 22 ? 3 : pct >= 14 ? 4 : 6;

      for (const blk of blocks) {
        if (dropped >= targetDrop) break;
        if (blk.type !== 'RUN' || blk.pts.length < 12) continue;

        const pts = blk.pts;
        const kept = [pts[0], pts[1], pts[2]];
        let cycle = 0;
        let i = 3;

        while (i < pts.length - 5) {
          if (dropped >= targetDrop) {
            kept.push(pts[i++]);
            continue;
          }

          const p0 = kept[kept.length - 1];
          const p1 = pts[i];
          const p2 = pts[i + 1];
          const p3 = pts[i + 2];

          const v01x = p1.x - p0.x, v01y = p1.y - p0.y;
          const v12x = p2.x - p1.x, v12y = p2.y - p1.y;
          const v23x = p3.x - p2.x, v23y = p3.y - p2.y;

          const l01 = Math.hypot(v01x, v01y);
          const l12 = Math.hypot(v12x, v12y);
          const l23 = Math.hypot(v23x, v23y);

          if (l01 >= 10 && l12 >= 10 && l23 >= 10) {
            const dot1 = (v01x * v12x + v01y * v12y) / (l01 * l12);
            const dot2 = (v12x * v23x + v12y * v23y) / (l12 * l23);
            const d02 = Math.hypot(p2.x - p0.x, p2.y - p0.y);
            const d13 = Math.hypot(p3.x - p1.x, p3.y - p1.y);
            const d03 = Math.hypot(p3.x - p0.x, p3.y - p0.y);

            if (dot1 < -0.50 && dot2 < -0.50 && d02 <= 22 && d13 <= 22 && d03 >= 5 && d03 <= 65) {
              cycle++;
              if (cycle % satinStride === 0) {
                removedStitches.push({ x: p1.x, y: p1.y, prevX: p0.x, prevY: p0.y, nextX: p2.x, nextY: p2.y, pass: 'satin' });
                removedStitches.push({ x: p2.x, y: p2.y, prevX: p1.x, prevY: p1.y, nextX: p3.x, nextY: p3.y, pass: 'satin' });
                dropped += 2;
                i += 2;
                continue;
              }
            }
          }

          kept.push(p1);
          i++;
        }

        while (i < pts.length) kept.push(pts[i++]);
        blk.pts = kept;
      }
    }

    // Pass 2B: Multi-stitch tatami 2-row back-and-forth pass skipping
    if (dropped < targetDrop) {
      const rowStride = pct >= 22 ? 3 : pct >= 12 ? 4 : 6;
      for (const blk of blocks) {
        if (dropped >= targetDrop) break;
        if (blk.type !== 'RUN' || blk.pts.length < 20) continue;

        const pts = blk.pts;
        const rowStarts = [3];
        for (let i = 4; i < pts.length - 4; i++) {
          const ax = pts[i].x - pts[i - 1].x, ay = pts[i].y - pts[i - 1].y;
          const bx = pts[i + 1].x - pts[i].x, by = pts[i + 1].y - pts[i].y;
          const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
          if (la >= 6 && lb >= 6) {
            const dot = (ax * bx + ay * by) / (la * lb);
            if (dot < -0.55) {
              rowStarts.push(i);
            }
          }
        }
        rowStarts.push(pts.length - 3);

        if (rowStarts.length < 6) continue;

        const skipMask = new Uint8Array(pts.length);
        let pairCount = 0;
        for (let r = 1; r + 2 < rowStarts.length - 1; r += 2) {
          if (dropped >= targetDrop) break;
          const sA = rowStarts[r];
          const sB = rowStarts[r + 2];
          const lenA = sB - sA;
          if (lenA < 3 || lenA > 24) continue;
          const prevPt = pts[sA - 1];
          const nextPt = pts[sB];
          if (Math.hypot(nextPt.x - prevPt.x, nextPt.y - prevPt.y) <= 22) {
            pairCount++;
            if (pairCount % rowStride === 0) {
              for (let k = sA; k < sB; k++) {
                if (!skipMask[k]) {
                  skipMask[k] = 1;
                  removedStitches.push({
                    x: pts[k].x,
                    y: pts[k].y,
                    prevX: pts[k - 1].x,
                    prevY: pts[k - 1].y,
                    nextX: pts[k + 1].x,
                    nextY: pts[k + 1].y,
                    pass: 'tatami',
                  });
                  dropped++;
                }
              }
            }
          }
        }

        if (pairCount > 0) {
          const kept = [];
          for (let i = 0; i < pts.length; i++) {
            if (!skipMask[i]) kept.push(pts[i]);
          }
          blk.pts = kept;
        }
      }
    }

    // Pass 3: Slightly broader running-stitch merge (still preserves corners!)
    if (dropped < targetDrop) {
      runCollinearPass(65, 3.8, 0.86, 'straight');
    }

    // Pass 4: Gentle curve thinning (only if still below target, still protects corners!)
    if (dropped < targetDrop) {
      const ratioNeeded = Math.max(2, Math.floor((origStitches - dropped) / Math.max(1, targetDrop - dropped)));
      for (const blk of blocks) {
        if (dropped >= targetDrop) break;
        if (blk.type !== 'RUN' || blk.pts.length < 10) continue;
        const pts = blk.pts;
        const kept = [pts[0], pts[1], pts[2]];
        let step = 0;
        let i = 3;
        while (i < pts.length - 3) {
          if (dropped >= targetDrop) {
            kept.push(pts[i++]);
            continue;
          }
          const a = kept[kept.length - 1];
          const b = pts[i];
          const c = pts[i + 1];
          const dAC = Math.hypot(c.x - a.x, c.y - a.y);
          const dAB = Math.hypot(b.x - a.x, b.y - a.y);
          const dBC = Math.hypot(c.x - b.x, c.y - b.y);
          step++;
          if (step % ratioNeeded === 0 && dAC >= 5 && dAC <= 62 && dAB > 0 && dBC > 0) {
            const dot = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (dAB * dBC);
            const dev = pointToSegDist(b.x, b.y, a.x, a.y, c.x, c.y);
            if (dot >= 0.78 && dev <= 4.0) {
              removedStitches.push({ x: b.x, y: b.y, prevX: a.x, prevY: a.y, nextX: c.x, nextY: c.y, pass: 'curve' });
              dropped++;
              i++;
              continue;
            }
          }
          kept.push(b);
          i++;
        }
        while (i < pts.length) kept.push(pts[i++]);
        blk.pts = kept;
      }
    }

    // Rebuild flat record stream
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
    const achievedPct = origStitches > 0
      ? ((origStitches - outParsed.stats.stitches) / origStitches) * 100
      : 0;

    return { bytes, parsed: outParsed, achievedPct, removedStitches };
  }

  return {
    decodeDst,
    encodeDst,
    reduceDst,
  };
});
