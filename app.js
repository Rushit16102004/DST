/* DST Studio — UI Controller, Interactive Canvas Previewer & PWA Installer */
(function () {
  'use strict';

  const { decodeDst, reduceDst } = window.DstEngine;

  const state = {
    fileName: '',
    origParsed: null,
    reducedBytes: null,
    reducedParsed: null,
    removedStitches: [],
    reducedPct: 7,
    previewParsed: null,
    previewSource: 'original',
    previewTitle: '',
    clothBg: '#12151e',
    showJumps: false,
    showNodes: false,
    zoom: 1,
    panX: 0,
    panY: 0,
    deferredPrompt: null,
  };

  const $ = (id) => document.getElementById(id);
  const tabReducer = $('tabReducer');
  const tabPreview = $('tabPreview');
  const panelReducer = $('panelReducer');
  const panelPreview = $('panelPreview');

  const errorBanner = $('errorBanner');
  const errorText = $('errorText');
  const closeErrorBtn = $('closeErrorBtn');

  const dropZone = $('dropZone');
  const dstFileInput = $('dstFileInput');
  const uploadTitle = $('uploadTitle');
  const uploadSub = $('uploadSub');
  const fileStatsCard = $('fileStatsCard');
  const fileNameDisplay = $('fileNameDisplay');
  const origStitchesVal = $('origStitchesVal');
  const origSizeMmVal = $('origSizeMmVal');
  const origSizeInVal = $('origSizeInVal');
  const origColorsVal = $('origColorsVal');
  const openInPreviewBtn = $('openInPreviewBtn');

  const reduceSlider = $('reduceSlider');
  const pctDisplay = $('pctDisplay');
  const presetBtns = Array.from(document.querySelectorAll('.preset-btn'));
  const estimateBar = $('estimateBar');
  const estStitchesText = $('estStitchesText');
  const generateBtn = $('generateBtn');

  const resultCard = $('resultCard');
  const achievedBadge = $('achievedBadge');
  const reduceWarning = $('reduceWarning');
  const resOrigStitches = $('resOrigStitches');
  const resNewStitches = $('resNewStitches');
  const resSavedVal = $('resSavedVal');
  const resMaxLenVal = $('resMaxLenVal');
  const resStopsVal = $('resStopsVal');
  const resSizeCheckVal = $('resSizeCheckVal');
  const downloadBtn = $('downloadBtn');
  const comparePreviewBtn = $('comparePreviewBtn');

  const previewFileInput = $('previewFileInput');
  const viewModeSwitch = $('viewModeSwitch');
  const viewOrigBtn = $('viewOrigBtn');
  const viewReducedBtn = $('viewReducedBtn');
  const viewDiffBtn = $('viewDiffBtn');
  const diffLegend = $('diffLegend');
  const diffLegendText = $('diffLegendText');
  const exportPngBtn = $('exportPngBtn');
  const swatches = Array.from(document.querySelectorAll('.swatch'));
  const toggleJumps = $('toggleJumps');
  const toggleNodes = $('toggleNodes');
  const dstCanvas = $('dstCanvas');
  const canvasEmpty = $('canvasEmpty');
  const zoomControls = $('zoomControls');
  const zoomInBtn = $('zoomInBtn');
  const zoomOutBtn = $('zoomOutBtn');
  const zoomFitBtn = $('zoomFitBtn');
  const previewMetaCard = $('previewMetaCard');
  const previewTitle = $('previewTitle');
  const previewBadge = $('previewBadge');
  const pvStitches = $('pvStitches');
  const pvSizeMm = $('pvSizeMm');
  const pvSizeIn = $('pvSizeIn');
  const pvJumpsColors = $('pvJumpsColors');

  const installAppBtn = $('installAppBtn');
  const installModal = $('installModal');
  const closeInstallModal = $('closeInstallModal');

  const fmtNum = (n) => Number(n || 0).toLocaleString();

  function showError(msg) {
    errorText.textContent = msg;
    errorBanner.classList.remove('hidden');
  }

  function clearError() {
    errorBanner.classList.add('hidden');
    errorText.textContent = '';
  }

  closeErrorBtn.addEventListener('click', clearError);

  function switchTab(tab) {
    const isReducer = tab === 'reducer';
    tabReducer.classList.toggle('active', isReducer);
    tabPreview.classList.toggle('active', !isReducer);
    tabReducer.setAttribute('aria-selected', String(isReducer));
    tabPreview.setAttribute('aria-selected', String(!isReducer));
    panelReducer.classList.toggle('active', isReducer);
    panelPreview.classList.toggle('active', !isReducer);
    if (!isReducer) {
      resizeCanvas();
      renderPreview();
    }
  }

  tabReducer.addEventListener('click', () => switchTab('reducer'));
  tabPreview.addEventListener('click', () => switchTab('preview'));

  function loadMainDstFile(file) {
    if (!file) return;
    clearError();
    if (!/\.dst$/i.test(file.name)) {
      showError('Not a .DST file. Please choose a Tajima .DST embroidery file.');
      return;
    }
    if (file.size < 515) {
      showError('File too small to be a valid .DST file (minimum 515 bytes).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const bytes = new Uint8Array(reader.result);
        const parsed = decodeDst(bytes);
        state.fileName = file.name;
        state.origParsed = parsed;
        state.reducedBytes = null;
        state.reducedParsed = null;
        state.removedStitches = [];

        uploadTitle.textContent = file.name;
        uploadSub.textContent = `${fmtNum(parsed.stats.stitches)} stitches • Ready to reduce`;

        fileNameDisplay.textContent = file.name;
        origStitchesVal.textContent = fmtNum(parsed.stats.stitches);
        origSizeMmVal.textContent = `${parsed.stats.widthMm.toFixed(1)} × ${parsed.stats.heightMm.toFixed(1)}`;
        origSizeInVal.textContent = `${(parsed.stats.widthMm / 25.4).toFixed(1)} × ${(parsed.stats.heightMm / 25.4).toFixed(1)}`;
        origColorsVal.textContent = `${parsed.stats.colorCount} (${parsed.stats.colorChanges} chg)`;

        fileStatsCard.classList.remove('hidden');
        resultCard.classList.add('hidden');
        reduceWarning.classList.add('hidden');
        generateBtn.disabled = false;
        updateEstimate();

        setPreviewData(parsed, 'original', file.name, true);
      } catch (err) {
        showError(err.message || 'Not a valid .DST file.');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  dropZone.addEventListener('click', () => dstFileInput.click());
  dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      dstFileInput.click();
    }
  });
  dstFileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      loadMainDstFile(e.target.files[0]);
      e.target.value = '';
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
    });
  });
  dropZone.addEventListener('drop', (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) loadMainDstFile(file);
  });

  function setSliderPct(val) {
    const parsedPct = parseInt(val, 10);
    const pct = Math.max(0, Math.min(20, Number.isNaN(parsedPct) ? 7 : parsedPct));
    state.reducedPct = pct;
    reduceSlider.value = String(pct);
    pctDisplay.textContent = String(pct);
    presetBtns.forEach((b) => {
      b.classList.toggle('active', parseInt(b.dataset.pct, 10) === pct);
    });
    updateEstimate();
  }

  function updateEstimate() {
    if (!state.origParsed) {
      estimateBar.classList.add('hidden');
      return;
    }
    const orig = state.origParsed.stats.stitches;
    const estNew = Math.round(orig * (1 - state.reducedPct / 100));
    const saved = orig - estNew;
    estimateBar.classList.remove('hidden');
    estStitchesText.textContent = `~${fmtNum(estNew)} stitches (${fmtNum(saved)} fewer)`;
  }

  reduceSlider.addEventListener('input', (e) => setSliderPct(e.target.value));
  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => setSliderPct(btn.dataset.pct));
  });

  generateBtn.addEventListener('click', () => {
    if (!state.origParsed) return;
    clearError();
    generateBtn.disabled = true;
    generateBtn.textContent = 'Generating...';

    requestAnimationFrame(() => {
      try {
        const res = reduceDst(state.origParsed, state.reducedPct);
        state.reducedBytes = res.bytes;
        state.reducedParsed = res.parsed;
        state.removedStitches = res.removedStitches || [];

        const origSt = state.origParsed.stats.stitches;
        const newSt = res.parsed.stats.stitches;
        const saved = origSt - newSt;

        let maxMm = 0;
        for (const r of res.parsed.records) {
          if (r.cmd === 'STITCH') {
            const d = Math.hypot(r.dx, r.dy) * 0.1;
            if (d > maxMm) maxMm = d;
          }
        }

        resOrigStitches.textContent = fmtNum(origSt);
        resNewStitches.textContent = fmtNum(newSt);
        resSavedVal.textContent = `-${fmtNum(saved)} (${res.achievedPct.toFixed(1)}%)`;
        achievedBadge.textContent = `Reduced ${res.achievedPct.toFixed(1)}%`;
        resMaxLenVal.textContent = `${maxMm.toFixed(1)} mm`;
        resStopsVal.textContent = `${res.parsed.stats.colorCount} col / ${res.parsed.stats.stops} stop`;
        resSizeCheckVal.textContent = `${res.parsed.stats.widthMm.toFixed(1)}×${res.parsed.stats.heightMm.toFixed(1)} mm`;

        if (state.reducedPct > 0 && res.achievedPct < state.reducedPct - 3) {
          reduceWarning.textContent = `Only ${res.achievedPct.toFixed(1)}% could be removed safely without altering corners, underlay, or satin edges.`;
          reduceWarning.classList.remove('hidden');
        } else {
          reduceWarning.classList.add('hidden');
        }

        resultCard.classList.remove('hidden');
        resultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

        setPreviewData(res.parsed, 'reduced', state.fileName, true);
      } catch (err) {
        showError(`Reduction failed: ${err.message || 'Unknown error'}`);
      } finally {
        generateBtn.disabled = false;
        generateBtn.textContent = 'Generate Reduced .DST';
      }
    });
  });

  downloadBtn.addEventListener('click', () => {
    if (!state.reducedBytes) return;
    const base = state.fileName.replace(/\.dst$/i, '') || 'design';
    const outName = `${base}_reduced_${state.reducedPct}pct.dst`;
    const blob = new Blob([state.reducedBytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = outName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });

  openInPreviewBtn.addEventListener('click', () => {
    if (!state.origParsed) return;
    setPreviewData(state.origParsed, 'original', state.fileName, true);
    switchTab('preview');
  });

  comparePreviewBtn.addEventListener('click', () => {
    if (!state.reducedParsed) return;
    setPreviewData(state.reducedParsed, 'diff', state.fileName, true);
    switchTab('preview');
  });

  function setPreviewData(parsed, source, title, resetFit) {
    state.previewParsed = parsed;
    state.previewSource = source;
    state.previewTitle = title;

    canvasEmpty.classList.add('hidden');
    zoomControls.classList.remove('hidden');
    previewMetaCard.classList.remove('hidden');
    exportPngBtn.disabled = false;

    const hasBoth = Boolean(state.origParsed && state.reducedParsed && source !== 'standalone');
    viewModeSwitch.classList.toggle('hidden', !hasBoth);
    viewOrigBtn.classList.toggle('active', source === 'original');
    viewReducedBtn.classList.toggle('active', source === 'reduced');
    viewDiffBtn.classList.toggle('active', source === 'diff');

    const isDiff = source === 'diff' && hasBoth;
    diffLegend.classList.toggle('hidden', !isDiff);
    if (isDiff) {
      diffLegendText.textContent = `${fmtNum(state.removedStitches.length)} removed stitches highlighted in red (zoom in to inspect)`;
    }

    previewTitle.textContent = title || 'Design Preview';
    previewBadge.textContent = source === 'diff'
      ? `Diff (${fmtNum(state.removedStitches.length)} removed)`
      : source === 'reduced'
        ? `Reduced (${state.reducedPct}%)`
        : source === 'original' ? 'Original' : 'Viewer';

    const st = parsed.stats;
    pvStitches.textContent = fmtNum(st.stitches);
    pvSizeMm.textContent = `${st.widthMm.toFixed(1)} × ${st.heightMm.toFixed(1)}`;
    pvSizeIn.textContent = `${(st.widthMm / 25.4).toFixed(1)} × ${(st.heightMm / 25.4).toFixed(1)}`;
    pvJumpsColors.textContent = `${st.jumps} / ${st.colorCount} (${st.colorChanges} chg)`;

    if (resetFit) fitCanvasToDesign();
    renderPreview();
  }

  previewFileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    clearError();
    if (!/\.dst$/i.test(file.name)) {
      showError('Not a .DST file. Please choose a Tajima .DST file.');
      e.target.value = '';
      return;
    }
    if (file.size < 515) {
      showError('File too small to be a valid .DST file.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = decodeDst(new Uint8Array(reader.result));
        setPreviewData(parsed, 'standalone', file.name, true);
      } catch (err) {
        showError(err.message || 'Could not open .DST preview.');
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  });

  viewOrigBtn.addEventListener('click', () => {
    if (state.origParsed) setPreviewData(state.origParsed, 'original', state.fileName, false);
  });
  viewReducedBtn.addEventListener('click', () => {
    if (state.reducedParsed) setPreviewData(state.reducedParsed, 'reduced', state.fileName, false);
  });
  viewDiffBtn.addEventListener('click', () => {
    if (state.reducedParsed) setPreviewData(state.reducedParsed, 'diff', state.fileName, false);
  });

  swatches.forEach((sw) => {
    sw.addEventListener('click', () => {
      swatches.forEach((s) => s.classList.remove('active'));
      sw.classList.add('active');
      state.clothBg = sw.dataset.bg;
      dstCanvas.parentElement.style.background = state.clothBg;
      renderPreview();
    });
  });

  toggleJumps.addEventListener('change', (e) => {
    state.showJumps = e.target.checked;
    renderPreview();
  });
  toggleNodes.addEventListener('change', (e) => {
    state.showNodes = e.target.checked;
    renderPreview();
  });

  function resizeCanvas() {
    const rect = dstCanvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    dstCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
    dstCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
  }

  function fitCanvasToDesign() {
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
  }

  // Zoom centered on a specific canvas pixel (px, py)
  function zoomAtCanvasPoint(factor, px, py) {
    const oldZoom = state.zoom;
    const newZoom = Math.max(0.4, Math.min(5000, oldZoom * factor));
    const ratio = newZoom / oldZoom;
    const cx = dstCanvas.width * 0.5;
    const cy = dstCanvas.height * 0.5;
    state.panX = (px - cx) - (px - cx - state.panX) * ratio;
    state.panY = (py - cy) - (py - cy - state.panY) * ratio;
    state.zoom = newZoom;
    scheduleRender();
  }

  function getPaletteForBg(bgHex) {
    const isLight = bgHex.toLowerCase() === '#f4efe4';
    return isLight
      ? ['#6b1d2f', '#1d4ed8', '#047857', '#b45309', '#7e22ce', '#0f766e']
      : ['#f5e8c8', '#fbbf24', '#f87171', '#34d399', '#60a5fa', '#e879f9'];
  }

  function drawRecordsOnContext(ctx, w, h, parsed, zoom, panX, panY, bgColor, showJumps, showNodes, removedList) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, w, h);

    if (!parsed) return;
    const st = parsed.stats;
    const spanX = Math.max(1, st.maxX - st.minX);
    const spanY = Math.max(1, st.maxY - st.minY);
    const pad = 28 * (window.devicePixelRatio || 1);
    const baseScale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
    const scale = baseScale * zoom;

    const midX = (st.minX + st.maxX) * 0.5;
    const midY = (st.minY + st.maxY) * 0.5;
    const cx = w * 0.5 + panX;
    const cy = h * 0.5 + panY;

    const toPx = (x, y) => [cx + (x - midX) * scale, cy - (y - midY) * scale];
    const palette = getPaletteForBg(bgColor);
    const isDiff = Array.isArray(removedList) && removedList.length > 0;

    let colorIdx = 0;
    let prev = null;
    ctx.save();
    if (isDiff) ctx.globalAlpha = 0.45;
    ctx.lineWidth = Math.max(1, Math.min(2.2, 0.9 * (window.devicePixelRatio || 1)));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.strokeStyle = palette[colorIdx];

    for (const r of parsed.records) {
      const [px, py] = toPx(r.x, r.y);
      if (r.cmd === 'COLOR') {
        ctx.stroke();
        colorIdx = (colorIdx + 1) % palette.length;
        ctx.beginPath();
        ctx.strokeStyle = palette[colorIdx];
        prev = [px, py];
      } else if (r.cmd === 'JUMP') {
        if (showJumps && prev) {
          ctx.stroke();
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.restore();
          ctx.beginPath();
          ctx.strokeStyle = palette[colorIdx];
        }
        prev = [px, py];
      } else if (r.cmd === 'STITCH') {
        if (prev) {
          ctx.moveTo(prev[0], prev[1]);
          ctx.lineTo(px, py);
        }
        prev = [px, py];
      }
    }
    ctx.stroke();
    ctx.restore();

    if (isDiff) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 59, 59, 0.92)';
      ctx.fillStyle = '#ff3b3b';
      ctx.lineWidth = Math.max(1.3, 1.3 * (window.devicePixelRatio || 1));
      ctx.beginPath();
      for (const rm of removedList) {
        const [rx, ry] = toPx(rm.x, rm.y);
        if (rx < -20 || rx > w + 20 || ry < -20 || ry > h + 20) continue;
        const [px0, py0] = toPx(rm.prevX, rm.prevY);
        const [nx0, ny0] = toPx(rm.nextX, rm.nextY);
        ctx.moveTo(px0, py0);
        ctx.lineTo(rx, ry);
        ctx.lineTo(nx0, ny0);
      }
      ctx.stroke();

      const dotSz = Math.max(2.2, Math.min(5.0, 2.2 * (window.devicePixelRatio || 1) * Math.sqrt(zoom)));
      for (const rm of removedList) {
        const [rx, ry] = toPx(rm.x, rm.y);
        if (rx >= -10 && rx <= w + 10 && ry >= -10 && ry <= h + 10) {
          ctx.fillRect(rx - dotSz * 0.5, ry - dotSz * 0.5, dotSz, dotSz);
        }
      }
      ctx.restore();
    }

    if (showNodes) {
      ctx.fillStyle = bgColor === '#f4efe4' ? '#dc2626' : '#fb7185';
      const dotR = Math.max(1.4, 1.5 * (window.devicePixelRatio || 1));
      for (const r of parsed.records) {
        if (r.cmd === 'STITCH') {
          const [px, py] = toPx(r.x, r.y);
          if (px >= -5 && px <= w + 5 && py >= -5 && py <= h + 5) {
            ctx.fillRect(px - dotR * 0.5, py - dotR * 0.5, dotR, dotR);
          }
        }
      }
    }
  }

  let renderRafId = null;
  function scheduleRender() {
    if (renderRafId !== null) return;
    renderRafId = requestAnimationFrame(() => {
      renderRafId = null;
      renderPreview();
    });
  }

  function renderPreview() {
    if (!dstCanvas.width) resizeCanvas();
    const ctx = dstCanvas.getContext('2d');
    const diffList = state.previewSource === 'diff' ? state.removedStitches : null;
    drawRecordsOnContext(
      ctx,
      dstCanvas.width,
      dstCanvas.height,
      state.previewParsed,
      state.zoom,
      state.panX,
      state.panY,
      state.clothBg,
      state.showJumps,
      state.showNodes,
      diffList
    );
  }

  zoomInBtn.addEventListener('click', () => zoomAtCanvasPoint(1.4, dstCanvas.width * 0.5, dstCanvas.height * 0.5));
  zoomOutBtn.addEventListener('click', () => zoomAtCanvasPoint(1 / 1.4, dstCanvas.width * 0.5, dstCanvas.height * 0.5));
  zoomFitBtn.addEventListener('click', () => {
    fitCanvasToDesign();
    renderPreview();
  });

  const pointers = new Map();
  let lastDist = null;
  let lastMid = null;

  dstCanvas.addEventListener('pointerdown', (e) => {
    dstCanvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    lastDist = null;
    lastMid = null;
  });

  dstCanvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !state.previewParsed) return;
    const prev = pointers.get(e.pointerId);
    const cur = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, cur);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    if (pointers.size === 1) {
      state.panX += (cur.x - prev.x) * dpr;
      state.panY += (cur.y - prev.y) * dpr;
      renderPreview();
    } else if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
      if (lastDist && lastMid) {
        const rect = dstCanvas.getBoundingClientRect();
        const midCanvasX = (mid.x - rect.left) * dpr;
        const midCanvasY = (mid.y - rect.top) * dpr;
        state.panX += (mid.x - lastMid.x) * dpr;
        state.panY += (mid.y - lastMid.y) * dpr;
        zoomAtCanvasPoint(dist / lastDist, midCanvasX, midCanvasY);
      }
      lastDist = dist;
      lastMid = mid;
    }
  });

  function clearPointer(e) {
    pointers.delete(e.pointerId);
    lastDist = null;
    lastMid = null;
  }
  dstCanvas.addEventListener('pointerup', clearPointer);
  dstCanvas.addEventListener('pointercancel', clearPointer);

  dstCanvas.addEventListener('wheel', (e) => {
    if (!state.previewParsed) return;
    e.preventDefault();
    const rect = dstCanvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const px = (e.clientX - rect.left) * dpr;
    const py = (e.clientY - rect.top) * dpr;
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    zoomAtCanvasPoint(factor, px, py);
  }, { passive: false });

  window.addEventListener('resize', () => {
    if (panelPreview.classList.contains('active')) {
      resizeCanvas();
      renderPreview();
    }
  });

  exportPngBtn.addEventListener('click', () => {
    if (!state.previewParsed) return;
    const expCanvas = document.createElement('canvas');
    expCanvas.width = 1600;
    expCanvas.height = 1600;
    const ctx = expCanvas.getContext('2d');
    const diffList = state.previewSource === 'diff' ? state.removedStitches : null;
    drawRecordsOnContext(
      ctx,
      1600,
      1600,
      state.previewParsed,
      1,
      0,
      0,
      state.clothBg,
      state.showJumps,
      false,
      diffList
    );
    expCanvas.toBlob((blob) => {
      if (!blob) return;
      const base = (state.previewTitle || 'design').replace(/\.dst$/i, '');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${base}_${state.previewSource}_preview.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }, 'image/png');
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
  });

  installAppBtn.addEventListener('click', async () => {
    if (state.deferredPrompt) {
      state.deferredPrompt.prompt();
      await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
    } else {
      installModal.classList.remove('hidden');
    }
  });

  closeInstallModal.addEventListener('click', () => installModal.classList.add('hidden'));
  installModal.addEventListener('click', (e) => {
    if (e.target === installModal) installModal.classList.add('hidden');
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
