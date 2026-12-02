/**
 * Standalone Node.js test suite for dst-engine.js (no external dependencies).
 * Run: node test-dst.js
 */
const assert = require('assert');
const { decodeDst, encodeDst, reduceDst } = require('./dst-engine.js');

function buildSyntheticDesign() {
  const recs = [];
  let x = 0;
  let y = 0;
  const push = (nx, ny, cmd) => {
    recs.push({ dx: nx - x, dy: ny - y, cmd, ctrl: 0, x: nx, y: ny });
    x = nx;
    y = ny;
  };

  // Block 1: Satin column (40 stitches, 30 units wide)
  push(0, 0, 'JUMP');
  for (let i = 0; i < 40; i++) {
    const sx = i % 2 === 0 ? 0 : 30;
    const sy = i * 5;
    push(sx, sy, 'STITCH');
  }

  // Color change 1 + Jump
  push(100, 0, 'COLOR');
  push(100, 0, 'JUMP');

  // Block 2: Tatami fill (8 rows x 8 stitches each = 64 stitches)
  for (let r = 0; r < 8; r++) {
    const ry = r * 6;
    const forward = r % 2 === 0;
    for (let c = 0; c < 8; c++) {
      const rx = 100 + (forward ? c * 15 : (7 - c) * 15);
      push(rx, ry, 'STITCH');
    }
  }

  // Color change 2 + Jump
  push(300, 0, 'COLOR');
  push(300, 0, 'JUMP');

  // Block 3: Running-stitch outline (60 straight/gentle stitches)
  for (let i = 0; i < 60; i++) {
    push(300 + i * 20, Math.round(Math.sin(i * 0.1) * 4), 'STITCH');
  }

  // Return to origin (0, 0)
  push(0, 0, 'JUMP');
  recs.push({ dx: 0, dy: 0, cmd: 'END', ctrl: 0xf3, x: 0, y: 0 });

  const bytes = encodeDst(recs, 'SYNTH_TEST');
  return decodeDst(bytes);
}

function getRunLengths(parsed) {
  const runs = [];
  let cur = 0;
  for (const r of parsed.records) {
    if (r.cmd === 'STITCH') {
      cur++;
    } else if (cur > 0) {
      runs.push(cur);
      cur = 0;
    }
  }
  if (cur > 0) runs.push(cur);
  return runs;
}

const orig = buildSyntheticDesign();
const origRuns = getRunLengths(orig);
const results = [];

for (const pct of [0, 10, 20, 30]) {
  let passed = true;
  let note = 'OK';
  let achieved = 0;

  try {
    const res = reduceDst(orig, pct);
    const out = res.parsed;
    achieved = res.achievedPct;

    // 1. Header is 512 bytes & ST: equals real record count
    assert(res.bytes.length >= 515, 'File too short');
    const hdr = Buffer.from(res.bytes.slice(0, 512)).toString('ascii');
    const stMatch = hdr.match(/ST:\s*(\d+)/);
    assert(stMatch, 'Missing ST: in header');
    assert.strictEqual(parseInt(stMatch[1], 10), out.stats.totalRecords, 'Header ST: mismatch');

    // 2. Ends with 00 00 F3 1A
    const tail = Array.from(res.bytes.slice(-4));
    assert.deepStrictEqual(tail, [0x00, 0x00, 0xf3, 0x1a], 'Missing 00 00 F3 1A trailer');

    // 3. endX/endY and width/height unchanged
    assert.strictEqual(out.stats.endX, orig.stats.endX, 'endX changed');
    assert.strictEqual(out.stats.endY, orig.stats.endY, 'endY changed');
    assert(Math.abs(out.stats.widthMm - orig.stats.widthMm) < 0.05, 'widthMm changed');
    assert(Math.abs(out.stats.heightMm - orig.stats.heightMm) < 0.05, 'heightMm changed');

    // 4. COLOR, STOP, JUMP counts unchanged
    assert.strictEqual(out.stats.colorChanges, orig.stats.colorChanges, 'colorChanges changed');
    assert.strictEqual(out.stats.stops, orig.stats.stops, 'stops changed');
    assert.strictEqual(out.stats.jumps, orig.stats.jumps, 'jumps changed');

    // 5. Per-block reduction within +-40% of requested pct (at pct > 0)
    const outRuns = getRunLengths(out);
    assert.strictEqual(outRuns.length, origRuns.length, 'Run block count changed');
    if (pct > 0) {
      const minPct = pct * 0.6;
      const maxPct = pct * 1.4;
      for (let i = 0; i < origRuns.length; i++) {
        const blkPct = ((origRuns[i] - outRuns[i]) / origRuns[i]) * 100;
        assert(
          blkPct >= minPct - 2 && blkPct <= maxPct + 2,
          `Run ${i} reduced ${blkPct.toFixed(1)}% outside [${minPct.toFixed(1)}, ${maxPct.toFixed(1)}]`
        );
      }
    }
  } catch (err) {
    passed = false;
    note = err.message;
  }

  results.push({
    pct: `${pct}%`,
    achieved: `${achieved.toFixed(1)}%`,
    status: passed ? 'PASS' : 'FAIL',
    note,
  });
}

console.log('\nDST Studio Test Results');
console.log('------------------------------------------------------------');
for (const r of results) {
  console.log(`${r.pct.padEnd(6)} | Achieved: ${r.achieved.padEnd(7)} | ${r.status.padEnd(4)} | ${r.note}`);
}
console.log('------------------------------------------------------------');
if (results.some((r) => r.status === 'FAIL')) {
  process.exit(1);
}
