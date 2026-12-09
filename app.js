/* ==========================================================================
   EdgeMed V // Interactive Workbench & Graphic Slope Telemetry Engine
   ========================================================================== */

(() => {
  const { PRESETS, inferArdsLocal, inferHypotensionLocal, inferHeatIndexLocal, computeNoaaHeatIndexC } = window.EdgeModels;

  const tabs = Array.from(document.querySelectorAll('.case-tab'));
  const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));
  const tabByPanelId = new Map(panels.map((p) => [p.id, document.getElementById(p.getAttribute('aria-labelledby'))]));

  const announcer = document.getElementById('live-announcer');
  const runtimeDot = document.getElementById('runtime-dot');
  const runtimeLabel = document.getElementById('runtime-label');
  const streamBtn = document.getElementById('btn-toggle-stream');
  const streamBtnText = document.getElementById('stream-btn-text');
  const packetLog = document.getElementById('packet-log');
  const clearLogBtn = document.getElementById('btn-clear-log');

  let activeCase = 'ards';
  let streamEnabled = true;
  let serverOnline = false;
  let tick = 0;
  let lastAnnounceAt = 0;
  let lastLoggedState = {};

  function announce(msg) {
    const now = Date.now();
    if (now - lastAnnounceAt < 650) return;
    lastAnnounceAt = now;
    announcer.textContent = msg;
  }

  /* ------------------------------------------------------------------------
     Accessible Tab Controller (focusgroup + beforematch + hidden=until-found)
     ------------------------------------------------------------------------ */
  function selectTab(targetTab, { moveFocus = false } = {}) {
    if (!targetTab) return;
    const panelId = targetTab.id.replace('tab-', 'panel-');
    activeCase = targetTab.id.replace('tab-', '');

    for (const tab of tabs) {
      const isSelected = tab === targetTab;
      tab.setAttribute('aria-selected', String(isSelected));
      tab.toggleAttribute('focusgroupstart', isSelected);
      if (isSelected) {
        tab.removeAttribute('focusgroup');
      } else {
        tab.setAttribute('focusgroup', 'none');
      }
    }

    for (const panel of panels) {
      const show = panel.id === panelId;
      if (show) {
        panel.removeAttribute('hidden');
      } else {
        panel.hidden = 'until-found';
      }
    }

    targetTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (moveFocus) targetTab.focus();
    renderAll();
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', (e) => {
      const idx = tabs.indexOf(tab);
      let next = null;
      if (e.key === 'ArrowRight') next = tabs[(idx + 1) % tabs.length];
      else if (e.key === 'ArrowLeft') next = tabs[(idx - 1 + tabs.length) % tabs.length];
      else if (e.key === 'Home') next = tabs[0];
      else if (e.key === 'End') next = tabs[tabs.length - 1];
      if (next) {
        e.preventDefault();
        selectTab(next, { moveFocus: true });
      }
    });
  }

  for (const panel of panels) {
    panel.addEventListener('beforematch', () => {
      const matchingTab = tabByPanelId.get(panel.id);
      if (matchingTab) selectTab(matchingTab);
    });
  }

  // Hero triage cards jump to their respective case study tab
  document.querySelectorAll('.triage-node').forEach((card) => {
    card.addEventListener('click', () => {
      const cs = card.dataset.case;
      const tab = document.getElementById(`tab-${cs}`);
      if (tab) {
        selectTab(tab);
        document.querySelector('.workbench-band').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  /* ------------------------------------------------------------------------
     Inputs & Scenario Presets
     ------------------------------------------------------------------------ */
  const el = (id) => document.getElementById(id);

  function readArdsInputs() {
    return {
      spo2: Number(el('ards-spo2').value),
      fio2: Number(el('ards-fio2').value),
      respRate: Number(el('ards-rr').value),
      perfusionIndex: Number(el('ards-pi').value),
      desatSlope: Number(el('ards-slope').value)
    };
  }

  function readHypoInputs() {
    const sbp = Number(el('hypo-sbp').value);
    const dbp = Math.min(Number(el('hypo-dbp').value), sbp - 10);
    return {
      sbp,
      dbp,
      heartRate: Number(el('hypo-hr').value),
      mapSlope: Number(el('hypo-slope').value),
      hrvRmssd: Number(el('hypo-hrv').value)
    };
  }

  function readHeatInputs() {
    return {
      ambientTempC: Number(el('heat-temp').value),
      humidityPct: Number(el('heat-rh').value),
      tbwPct: Number(el('heat-tbw').value),
      impedanceOhm: Number(el('heat-bia').value),
      skinTempC: Number(el('heat-skin').value)
    };
  }

  function applyPreset(key) {
    const p = PRESETS[key];
    if (!p) return;

    if (key.startsWith('ards-')) {
      el('ards-spo2').value = p.spo2;
      el('ards-fio2').value = p.fio2;
      el('ards-rr').value = p.respRate;
      el('ards-pi').value = p.perfusionIndex;
      el('ards-slope').value = p.desatSlope;
    } else if (key.startsWith('hypo-')) {
      el('hypo-sbp').value = p.sbp;
      el('hypo-dbp').value = p.dbp;
      el('hypo-hr').value = p.heartRate;
      el('hypo-slope').value = p.mapSlope;
      el('hypo-hrv').value = p.hrvRmssd;
    } else if (key.startsWith('heat-')) {
      el('heat-temp').value = p.ambientTempC;
      el('heat-rh').value = p.humidityPct;
      el('heat-tbw').value = p.tbwPct;
      el('heat-bia').value = p.impedanceOhm;
      el('heat-skin').value = p.skinTempC;
    }
  }

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const group = btn.closest('.preset-bar');
      group.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      applyPreset(btn.dataset.preset);
      renderAll(true);
      announce(`Applied scenario ${btn.textContent.trim()}`);
    });
  });

  document.querySelectorAll('input[type="range"]').forEach((slider) => {
    slider.addEventListener('input', () => {
      const panel = slider.closest('.case-panel');
      panel.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      renderAll(true);
    });
  });

  streamBtn.addEventListener('click', () => {
    streamEnabled = !streamEnabled;
    streamBtn.setAttribute('aria-pressed', String(streamEnabled));
    streamBtnText.textContent = streamEnabled ? 'LIVE STREAM: ON' : 'LIVE STREAM: PAUSED';
  });

  clearLogBtn.addEventListener('click', () => {
    packetLog.innerHTML = '';
  });

  /* ------------------------------------------------------------------------
     Packet Log Helper
     ------------------------------------------------------------------------ */
  function appendPacket(caseCode, result, summaryText) {
    const key = `${caseCode}:${result.classification}`;
    if (lastLoggedState[caseCode] === key && packetLog.children.length > 0 && tick % 4 !== 0) {
      return;
    }
    lastLoggedState[caseCode] = key;

    const li = document.createElement('li');
    li.className = `sev-${result.severity}`;
    const ts = new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const flag = result.severity === 'normal' ? 'LOCAL_DROP' : 'ALERT_TX';
    li.innerHTML = `<span>[${ts}] ${caseCode} · ${summaryText}</span><span class="pkt-tag">${flag}</span>`;
    packetLog.prepend(li);
    while (packetLog.children.length > 14) {
      packetLog.removeChild(packetLog.lastChild);
    }
  }

  /* ------------------------------------------------------------------------
     Canvas Graphic Slope Plotters (High-DPI Aware)
     ------------------------------------------------------------------------ */
  function prepCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || 760));
    const h = Math.max(200, Math.round(rect.height || 310));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function drawGrid(ctx, pad, w, h, yLabels, xLabels) {
    const plotW = w - pad.l - pad.r;
    const plotH = h - pad.t - pad.b;

    ctx.strokeStyle = 'rgba(244, 241, 234, 0.09)';
    ctx.lineWidth = 1;
    ctx.font = '11px "Spline Sans Mono", monospace';
    ctx.fillStyle = 'rgba(244, 241, 234, 0.58)';

    yLabels.forEach((lbl, idx) => {
      const y = pad.t + (plotH * idx) / (yLabels.length - 1);
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + plotW, y);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, pad.l - 8, y);
    });

    xLabels.forEach((lbl, idx) => {
      const x = pad.l + (plotW * idx) / (xLabels.length - 1);
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + plotH);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(lbl, x, pad.t + plotH + 8);
    });

    return { plotW, plotH };
  }

  function drawArdsCanvas(inputs, res) {
    const { ctx, w, h } = prepCanvas(el('canvas-ards'));
    const pad = { l: 48, r: 22, t: 22, b: 32 };
    const { plotW, plotH } = drawGrid(ctx, pad, w, h, ['500', '375', '250', '125', '0'], ['-10m', '-7.5m', '-5m', '-2.5m', 'NOW']);

    const yForPf = (pf) => pad.t + plotH * (1 - Math.max(0, Math.min(500, pf)) / 500);

    // Berlin severity sloped bands
    ctx.fillStyle = 'rgba(255, 51, 85, 0.14)';
    ctx.fillRect(pad.l, yForPf(100), plotW, yForPf(0) - yForPf(100));
    ctx.fillStyle = 'rgba(245, 158, 11, 0.10)';
    ctx.fillRect(pad.l, yForPf(300), plotW, yForPf(100) - yForPf(300));

    // Threshold dashed lines (300 Mild, 200 Moderate, 100 Severe)
    [
      { val: 300, color: '#f59e0b', label: 'MILD <=300' },
      { val: 200, color: '#fb923c', label: 'MOD <=200' },
      { val: 100, color: '#ff3355', label: 'SEVERE <=100' }
    ].forEach((t) => {
      const y = yForPf(t.val);
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + plotW, y);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = t.color;
      ctx.textAlign = 'left';
      ctx.font = '10px "Spline Sans Mono", monospace';
      ctx.fillText(t.label, pad.l + 6, y - 9);
    });

    // Build P/F trajectory slope backwards from current P/F using desatSlope
    const pts = [];
    const steps = 28;
    const slopePerStep = inputs.desatSlope * 2.8;
    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const tBack = (1 - frac) * 10;
      const jitter = streamEnabled ? Math.sin(tick * 0.45 + i * 0.8) * 3.5 : 0;
      const pfHist = Math.max(35, Math.min(490, res.pfRatio - slopePerStep * tBack + jitter));
      pts.push({
        x: pad.l + frac * plotW,
        y: yForPf(pfHist)
      });
    }

    // Sloped area fill under trajectory
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pad.t + plotH);
    pts.forEach((pt) => ctx.lineTo(pt.x, pt.y));
    ctx.lineTo(pts[pts.length - 1].x, pad.t + plotH);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + plotH);
    grad.addColorStop(0, 'rgba(0, 200, 248, 0.32)');
    grad.addColorStop(1, 'rgba(0, 200, 248, 0.02)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Main P/F trajectory stroke
    ctx.beginPath();
    pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.strokeStyle = '#00c8f8';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Current point beacon
    const last = pts[pts.length - 1];
    ctx.fillStyle = '#faf8f3';
    ctx.beginPath();
    ctx.arc(last.x, last.y, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Inset Live PPG Optical Waveform (top-right strip)
    const ppgX = pad.l + plotW - 190;
    const ppgY = pad.t + 10;
    const ppgW = 180;
    const ppgH = 44;
    ctx.fillStyle = 'rgba(10, 14, 19, 0.82)';
    ctx.fillRect(ppgX, ppgY, ppgW, ppgH);
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.2)';
    ctx.strokeRect(ppgX, ppgY, ppgW, ppgH);

    ctx.beginPath();
    for (let px = 0; px <= ppgW - 12; px += 2) {
      const phase = ((px / 32) + tick * 0.12) % 1;
      // PPG systolic peak + dicrotic notch
      const amp = (inputs.perfusionIndex / 4.0) * 14 + 5;
      const sys = Math.exp(-Math.pow((phase - 0.25) / 0.1, 2));
      const dic = 0.42 * Math.exp(-Math.pow((phase - 0.52) / 0.13, 2));
      const y = ppgY + ppgH - 8 - (sys + dic) * Math.min(24, amp);
      if (px === 0) ctx.moveTo(ppgX + 6 + px, y);
      else ctx.lineTo(ppgX + 6 + px, y);
    }
    ctx.strokeStyle = '#10e89a';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = 'rgba(244, 241, 234, 0.72)';
    ctx.font = '9px "Spline Sans Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`PPG 100Hz · PI ${inputs.perfusionIndex.toFixed(1)}%`, ppgX + 6, ppgY + 10);
  }

  function drawHypoCanvas(inputs, res) {
    const { ctx, w, h } = prepCanvas(el('canvas-hypo'));
    const pad = { l: 48, r: 22, t: 22, b: 32 };
    const { plotW, plotH } = drawGrid(ctx, pad, w, h, ['130', '105', '80', '55', '30'], ['-10m', '-5m', 'NOW', '+7.5m', '+15m']);

    const yForMap = (m) => pad.t + plotH * (1 - (Math.max(30, Math.min(130, m)) - 30) / 100);
    const nowX = pad.l + plotW * 0.4;

    // Danger zone below MAP 65
    const y65 = yForMap(65);
    ctx.fillStyle = 'rgba(255, 51, 85, 0.16)';
    ctx.fillRect(pad.l, y65, plotW, pad.t + plotH - y65);

    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#ff3355';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad.l, y65);
    ctx.lineTo(pad.l + plotW, y65);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#ff6b81';
    ctx.font = '10px "Spline Sans Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('HYPOTENSION THRESHOLD (MAP 65 mmHg)', pad.l + 8, y65 + 12);

    // Vertical NOW divider
    ctx.strokeStyle = 'rgba(244, 241, 234, 0.25)';
    ctx.beginPath();
    ctx.moveTo(nowX, pad.t);
    ctx.lineTo(nowX, pad.t + plotH);
    ctx.stroke();

    // Historical MAP (-10m to NOW)
    const histPts = [];
    for (let i = 0; i <= 16; i++) {
      const frac = i / 16;
      const minsAgo = (1 - frac) * 10;
      const jitter = streamEnabled ? Math.sin(tick * 0.5 + i) * 1.1 : 0;
      const m = res.mapNow - inputs.mapSlope * minsAgo + jitter;
      histPts.push({ x: pad.l + frac * (nowX - pad.l), y: yForMap(m) });
    }

    ctx.beginPath();
    histPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = '#00c8f8';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 15-minute Predictive Cone (NOW to +15m)
    const futEndX = pad.l + plotW;
    const upper15 = yForMap(res.projectedMap15m + 5.5);
    const lower15 = yForMap(res.projectedMap15m - 5.5);
    const mid15 = yForMap(res.projectedMap15m);
    const nowY = histPts[histPts.length - 1].y;

    ctx.beginPath();
    ctx.moveTo(nowX, nowY);
    ctx.lineTo(futEndX, upper15);
    ctx.lineTo(futEndX, lower15);
    ctx.closePath();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
    ctx.fill();

    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(nowX, nowY);
    ctx.lineTo(futEndX, mid15);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#faf8f3';
    ctx.beginPath();
    ctx.arc(nowX, nowY, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawHeatCanvas(inputs, res) {
    const { ctx, w, h } = prepCanvas(el('canvas-heat'));
    const pad = { l: 48, r: 22, t: 22, b: 32 };
    const { plotW, plotH } = drawGrid(ctx, pad, w, h, ['65°C', '50°C', '35°C', '20°C'], ['20% RH', '40%', '60%', '80%', '95%']);

    const yForC = (c) => pad.t + plotH * (1 - (Math.max(20, Math.min(65, c)) - 20) / 45);
    const xForRh = (rh) => pad.l + plotW * ((Math.max(20, Math.min(95, rh)) - 20) / 75);

    // Danger >= 39°C & Extreme >= 51°C zones
    ctx.fillStyle = 'rgba(255, 51, 85, 0.14)';
    ctx.fillRect(pad.l, pad.t, plotW, yForC(39) - pad.t);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
    ctx.fillRect(pad.l, yForC(39), plotW, yForC(32) - yForC(39));

    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = '#ff3355';
    ctx.beginPath();
    ctx.moveTo(pad.l, yForC(39));
    ctx.lineTo(pad.l + plotW, yForC(39));
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#ff6b81';
    ctx.font = '10px "Spline Sans Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('DANGER ZONE >= 39°C', pad.l + 8, yForC(39) - 10);

    // Plot Ambient HI Slope vs BIA-Adjusted Strain Slope across RH 20..95%
    const ambPts = [];
    const adjPts = [];
    for (let rh = 20; rh <= 95; rh += 3) {
      const hi = computeNoaaHeatIndexC(inputs.ambientTempC, rh);
      const x = xForRh(rh);
      ambPts.push({ x, y: yForC(hi) });
      adjPts.push({ x, y: yForC(hi + res.hydrationPenaltyC) });
    }

    ctx.beginPath();
    ambPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = '#00c8f8';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.beginPath();
    adjPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Shaded gap showing BIA Hydration Penalty
    ctx.beginPath();
    adjPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    for (let i = ambPts.length - 1; i >= 0; i--) ctx.lineTo(ambPts[i].x, ambPts[i].y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
    ctx.fill();

    // Live operating point marker
    const curX = xForRh(inputs.humidityPct);
    const curY = yForC(res.adjustedHeatIndexC);
    ctx.strokeStyle = 'rgba(250, 248, 243, 0.45)';
    ctx.beginPath();
    ctx.moveTo(curX, pad.t);
    ctx.lineTo(curX, pad.t + plotH);
    ctx.stroke();

    ctx.fillStyle = '#faf8f3';
    ctx.beginPath();
    ctx.arc(curX, curY, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  /* ------------------------------------------------------------------------
     Render All Case Studies + Summary Strip
     ------------------------------------------------------------------------ */
  function updateBadge(elm, label, severity) {
    elm.textContent = label;
    elm.className = `node-badge sev-${severity}`;
  }

  function renderAll(forceLog = false) {
    // 1. ARDS
    const ardsIn = readArdsInputs();
    el('ards-spo2-out').textContent = `${ardsIn.spo2.toFixed(1)}%`;
    el('ards-fio2-out').textContent = ardsIn.fio2.toFixed(2);
    el('ards-rr-out').textContent = `${ardsIn.respRate}`;
    el('ards-pi-out').textContent = `${ardsIn.perfusionIndex.toFixed(1)}%`;
    el('ards-slope-out').textContent = ardsIn.desatSlope.toFixed(2);

    const ardsRes = inferArdsLocal(ardsIn);
    el('ards-verdict').dataset.severity = ardsRes.severity;
    el('ards-stage').textContent = ardsRes.classification;
    el('ards-action').textContent = ardsRes.recommendedAction;
    el('ards-pf').textContent = Math.round(ardsRes.pfRatio);
    el('ards-pao2').textContent = ardsRes.pao2Estimated.toFixed(1);
    el('ards-conf').textContent = `${ardsRes.confidence.toFixed(1)}%`;
    el('ards-latency').textContent = `${ardsRes.edgeMetrics.inferenceLatencyMs} ms`;
    el('ards-bw').textContent = `${ardsRes.edgeMetrics.bandwidthSavedPct}%`;
    el('ards-risk').textContent = `${ardsRes.riskScore} / 100`;
    el('ards-offload').textContent = ardsRes.edgeMetrics.localDecision ? 'LOCAL ONLY' : 'ALERT SENT';

    updateBadge(el('summary-ards-badge'), ardsRes.severity.toUpperCase(), ardsRes.severity);
    el('summary-ards-val').textContent = `P/F ${Math.round(ardsRes.pfRatio)}`;
    el('summary-ards-sub').textContent = `SpO2 ${ardsIn.spo2.toFixed(0)}% · ${ardsRes.edgeMetrics.inferenceLatencyMs} ms`;

    // 2. Hypotension
    const hypoIn = readHypoInputs();
    el('hypo-sbp-out').textContent = `${hypoIn.sbp}`;
    el('hypo-dbp-out').textContent = `${hypoIn.dbp}`;
    el('hypo-hr-out').textContent = `${hypoIn.heartRate}`;
    el('hypo-slope-out').textContent = hypoIn.mapSlope.toFixed(2);
    el('hypo-hrv-out').textContent = `${hypoIn.hrvRmssd}`;

    const hypoRes = inferHypotensionLocal(hypoIn);
    el('hypo-verdict').dataset.severity = hypoRes.severity;
    el('hypo-stage').textContent = hypoRes.classification;
    el('hypo-action').textContent = hypoRes.recommendedAction;
    el('hypo-map').textContent = hypoRes.mapNow.toFixed(1);
    el('hypo-proj').textContent = hypoRes.projectedMap15m.toFixed(1);
    el('hypo-prob').textContent = `${hypoRes.hypotensionProbability.toFixed(0)}%`;
    el('hypo-si').textContent = hypoRes.shockIndex.toFixed(2);
    el('hypo-pp').textContent = `${hypoRes.pulsePressure} mmHg`;
    el('hypo-eta').textContent =
      hypoRes.timeToHypotensionMin === 0
        ? 'ACTIVE'
        : hypoRes.timeToHypotensionMin !== null
        ? `${hypoRes.timeToHypotensionMin} min`
        : 'SAFE';
    el('hypo-latency').textContent = `${hypoRes.edgeMetrics.inferenceLatencyMs} ms`;

    updateBadge(el('summary-hypo-badge'), hypoRes.severity.toUpperCase(), hypoRes.severity);
    el('summary-hypo-val').textContent = `MAP ${Math.round(hypoRes.mapNow)}`;
    el('summary-hypo-sub').textContent = `Risk ${hypoRes.hypotensionProbability.toFixed(0)}% · SI ${hypoRes.shockIndex.toFixed(2)}`;

    // 3. Heat Index
    const heatIn = readHeatInputs();
    el('heat-temp-out').textContent = `${heatIn.ambientTempC.toFixed(1)}°C`;
    el('heat-rh-out').textContent = `${heatIn.humidityPct}%`;
    el('heat-tbw-out').textContent = `${heatIn.tbwPct.toFixed(1)}%`;
    el('heat-bia-out').textContent = `${heatIn.impedanceOhm} Ω`;
    el('heat-skin-out').textContent = `${heatIn.skinTempC.toFixed(1)}°C`;

    const heatRes = inferHeatIndexLocal(heatIn);
    el('heat-verdict').dataset.severity = heatRes.severity;
    el('heat-stage').textContent = heatRes.classification;
    el('heat-action').textContent = heatRes.recommendedAction;
    el('heat-hi').textContent = `${heatRes.ambientHeatIndexC.toFixed(1)}°C`;
    el('heat-pen').textContent = `+${heatRes.hydrationPenaltyC.toFixed(1)}°C`;
    el('heat-adj').textContent = `${heatRes.adjustedHeatIndexC.toFixed(1)}°C`;
    el('heat-hydro').textContent = heatRes.hydrationStatus.split(' ')[0];
    el('heat-ohm').textContent = `${heatIn.impedanceOhm} Ω`;
    el('heat-bw').textContent = `${heatRes.edgeMetrics.bandwidthSavedPct}%`;
    el('heat-latency').textContent = `${heatRes.edgeMetrics.inferenceLatencyMs} ms`;

    updateBadge(el('summary-heat-badge'), heatRes.severity.toUpperCase(), heatRes.severity);
    el('summary-heat-val').textContent = `HI ${heatRes.adjustedHeatIndexC.toFixed(1)}°C`;
    el('summary-heat-sub').textContent = `TBW ${heatIn.tbwPct.toFixed(0)}% · ${heatIn.impedanceOhm} Ω`;

    // Draw visible canvas (and keep all 3 fresh)
    if (activeCase === 'ards') drawArdsCanvas(ardsIn, ardsRes);
    else if (activeCase === 'hypotension') drawHypoCanvas(hypoIn, hypoRes);
    else drawHeatCanvas(heatIn, heatRes);

    if (forceLog || tick % 4 === 0) {
      appendPacket('CS-01 ARDS', ardsRes, `P/F=${Math.round(ardsRes.pfRatio)} (${ardsRes.classification})`);
      appendPacket('CS-02 HYPO', hypoRes, `MAP=${hypoRes.mapNow}→${hypoRes.projectedMap15m} (${hypoRes.hypotensionProbability}%)`);
      appendPacket('CS-03 HEAT', heatRes, `AdjHI=${heatRes.adjustedHeatIndexC}°C TBW=${heatIn.tbwPct}%`);
    }
  }

  /* ------------------------------------------------------------------------
     Optional Python Edge Server Detection (/api/health)
     ------------------------------------------------------------------------ */
  async function probeEdgeServer() {
    if (window.location.protocol === 'file:') return;
    try {
      const resp = await fetch('/api/health', { cache: 'no-store' });
      if (resp.ok) {
        serverOnline = true;
        runtimeDot.classList.add('server-online');
        runtimeLabel.textContent = 'PYTHON EDGE SERVER: ONLINE';
      }
    } catch {
      serverOnline = false;
    }
  }

  window.addEventListener('resize', () => renderAll(false));

  setInterval(() => {
    if (!streamEnabled) return;
    tick += 1;
    renderAll(false);
  }, 550);

  probeEdgeServer();
  renderAll(true);
})();
