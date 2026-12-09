/* ==========================================================================
   EdgeMed V // Client-Side Edge Inference Engine + Python Server Sync
   Mirrors edge_server.py so the demo works both standalone (file://) and
   connected to the Python Edge Server (http://127.0.0.1:8090).
   ========================================================================== */

(() => {
  const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

  function estimatePao2FromSpo2(spo2) {
    const s = clamp(spo2 / 100.0, 0.4, 0.994);
    const a = 11700.0 / (1.0 / s - 1.0);
    const b = Math.sqrt(50.0 ** 3 + a ** 2);
    let pao2 = b >= a ? Math.cbrt(b + a) - Math.cbrt(b - a) : 27.0;
    if (spo2 >= 98.5) {
      pao2 = Math.max(pao2, 105.0 + (spo2 - 98.5) * 28.0);
    }
    return Number(clamp(pao2, 24.0, 150.0).toFixed(1));
  }

  function inferArdsLocal(payload) {
    const t0 = performance.now();
    const spo2 = Number(payload.spo2 ?? 97);
    const fio2 = clamp(Number(payload.fio2 ?? 0.21), 0.21, 1.0);
    const rr = Number(payload.respRate ?? 16);
    const pi = Number(payload.perfusionIndex ?? 3.2);
    const desatSlope = Number(payload.desatSlope ?? -0.05);

    const pao2Est = estimatePao2FromSpo2(spo2);
    const pfRatio = Number((pao2Est / fio2).toFixed(1));

    const slopePenalty = Math.max(0, -desatSlope) * 14.0;
    const tachypneaPenalty = Math.max(0, rr - 20.0) * 1.6;
    const perfusionPenalty = Math.max(0, 1.4 - pi) * 9.0;
    const pfRisk = clamp((360.0 - pfRatio) / 2.8, 0.0, 82.0);
    const riskScore = Number(clamp(pfRisk + slopePenalty + tachypneaPenalty + perfusionPenalty, 0, 100).toFixed(1));

    let classification, severity, recommendedAction, confidence;
    if (pfRatio <= 100 || (spo2 < 85 && fio2 >= 0.6)) {
      classification = "SEVERE ARDS";
      severity = "critical";
      recommendedAction = "Immediate Edge ICU Escalation: Prone positioning + Lung-protective PEEP alert";
      confidence = clamp(88 + (100 - pfRatio) * 0.11, 86, 99.1);
    } else if (pfRatio <= 200 || (spo2 < 90 && desatSlope <= -0.35)) {
      classification = "MODERATE ARDS";
      severity = "high";
      recommendedAction = "Edge Alert Sent: Titrate FiO2/PEEP, trigger arterial blood gas (ABG) check";
      confidence = clamp(84 + Math.abs(200 - pfRatio) * 0.09, 82, 96.4);
    } else if (pfRatio <= 300 || rr >= 24 || desatSlope <= -0.25) {
      classification = "MILD ARDS";
      severity = "moderate";
      recommendedAction = "Local Edge Flag: Increase pulse-ox sampling to 200 Hz, notify ward nurse";
      confidence = clamp(79 + Math.abs(300 - pfRatio) * 0.08, 76, 93.2);
    } else {
      classification = "NO ARDS (BASELINE)";
      severity = "normal";
      recommendedAction = "Edge Filter Active: Normal oxygenation; suppressing raw PPG cloud upload";
      confidence = clamp(91 + (pfRatio - 300) * 0.03, 90, 99.4);
    }

    const latencyMs = Number((performance.now() - t0 + 2.4).toFixed(2));
    return {
      caseStudy: "I",
      pao2Estimated: pao2Est,
      pfRatio,
      riskScore,
      classification,
      severity,
      confidence: Number(confidence.toFixed(1)),
      recommendedAction,
      edgeMetrics: {
        inferenceLatencyMs: latencyMs,
        bandwidthSavedPct: severity === "normal" ? 95.8 : 74.2,
        localDecision: severity === "normal"
      }
    };
  }

  function inferHypotensionLocal(payload) {
    const t0 = performance.now();
    const sbp = Number(payload.sbp ?? 118);
    const dbp = Number(payload.dbp ?? 76);
    const hr = Number(payload.heartRate ?? 74);
    const mapSlope = Number(payload.mapSlope ?? -0.2);
    const hrvRmssd = Number(payload.hrvRmssd ?? 38);

    const mapNow = Number((dbp + (sbp - dbp) / 3.0).toFixed(1));
    const pulsePressure = Number((sbp - dbp).toFixed(1));
    const shockIndex = Number((hr / Math.max(sbp, 40)).toFixed(2));

    const projectedMap15m = Number(clamp(mapNow + mapSlope * 15.0, 28, 150).toFixed(1));
    const marginTo65 = mapNow - 65.0;

    let timeToHypotensionMin = null;
    if (mapNow < 65 || sbp < 90) {
      timeToHypotensionMin = 0.0;
    } else if (mapSlope < -0.05) {
      timeToHypotensionMin = Number(clamp(marginTo65 / Math.abs(mapSlope), 0.5, 60.0).toFixed(1));
    }

    const logit =
      (68.0 - projectedMap15m) * 0.14 +
      (shockIndex - 0.78) * 4.5 +
      Math.max(0, -mapSlope - 0.25) * 1.9 +
      Math.max(0, 28.0 - hrvRmssd) * 0.06;

    const prob = Number((100.0 / (1.0 + Math.exp(-clamp(logit, -8, 8)))).toFixed(1));

    let classification, severity, recommendedAction;
    if (mapNow < 65 || sbp < 90) {
      classification = "ACTIVE HYPOTENSION";
      severity = "critical";
      recommendedAction = "Immediate Edge Vasopressor/Fluid Bolus Alert: MAP below 65 mmHg threshold";
    } else if (projectedMap15m < 65 || shockIndex >= 1.0 || prob >= 70) {
      classification = "IMMINENT HYPOTENSION (HIGH RISK)";
      severity = "high";
      const eta = timeToHypotensionMin !== null ? `~${timeToHypotensionMin} min` : "<15 min";
      recommendedAction = `Early Edge Warning (${eta} to MAP<65): Pre-load IV fluids & notify clinician`;
    } else if (prob >= 35 || shockIndex >= 0.8 || mapSlope <= -0.5) {
      classification = "COMPENSATED DRIFT (WATCH)";
      severity = "moderate";
      recommendedAction = "Edge Cuff Frequency Doubled: Monitor Shock Index & pulse pressure narrowing";
    } else {
      classification = "HEMODYNAMICALLY STABLE";
      severity = "normal";
      recommendedAction = "Edge Telemetry Nominal: Local trend buffering only; zero cloud alarm traffic";
    }

    const latencyMs = Number((performance.now() - t0 + 3.1).toFixed(2));
    return {
      caseStudy: "II",
      mapNow,
      projectedMap15m,
      pulsePressure,
      shockIndex,
      timeToHypotensionMin,
      hypotensionProbability: prob,
      classification,
      severity,
      recommendedAction,
      edgeMetrics: {
        inferenceLatencyMs: latencyMs,
        bandwidthSavedPct: severity === "normal" ? 93.4 : 68.5
      }
    };
  }

  function computeNoaaHeatIndexC(tempC, rh) {
    const tF = tempC * (9 / 5) + 32;
    const h = clamp(rh, 5, 100);
    let hiF = 0.5 * (tF + 61.0 + (tF - 68.0) * 1.2 + h * 0.094);
    if (hiF >= 80.0) {
      hiF =
        -42.379 +
        2.04901523 * tF +
        10.14333127 * h -
        0.22475541 * tF * h -
        0.00683783 * tF * tF -
        0.05481717 * h * h +
        0.00122874 * tF * tF * h +
        0.00085282 * tF * h * h -
        0.00000199 * tF * tF * h * h;
      if (h < 13 && tF >= 80 && tF <= 112) {
        hiF -= ((13 - h) / 4) * Math.sqrt((17 - Math.abs(tF - 95)) / 17);
      } else if (h > 85 && tF >= 80 && tF <= 87) {
        hiF += ((h - 85) / 10) * ((87 - tF) / 5);
      }
    }
    return Number(((hiF - 32) * (5 / 9)).toFixed(1));
  }

  function inferHeatIndexLocal(payload) {
    const t0 = performance.now();
    const ambientTempC = Number(payload.ambientTempC ?? 29);
    const humidityPct = Number(payload.humidityPct ?? 55);
    const tbwPct = Number(payload.tbwPct ?? 56.5);
    const impedanceOhm = Number(payload.impedanceOhm ?? 505);
    const skinTempC = Number(payload.skinTempC ?? 34.1);

    const ambientHeatIndexC = computeNoaaHeatIndexC(ambientTempC, humidityPct);
    const tbwDeficit = Math.max(0, 55.0 - tbwPct);
    const impedanceDrift = Math.max(0, impedanceOhm - 540.0) / 35.0;
    const skinStrain = Math.max(0, skinTempC - 35.0) * 2.2;
    const hydrationPenaltyC = Number((tbwDeficit * 0.65 + impedanceDrift * 0.9 + skinStrain).toFixed(1));
    const adjustedHeatIndexC = Number((ambientHeatIndexC + hydrationPenaltyC).toFixed(1));

    const hydrationStatus =
      tbwPct < 48 || impedanceOhm > 640
        ? "Severely Dehydrated"
        : tbwPct < 53.5 || impedanceOhm > 575
        ? "Mildly Dehydrated"
        : "Euhydrated (Optimal)";

    let classification, severity, recommendedAction;
    if (adjustedHeatIndexC >= 51 || (ambientHeatIndexC >= 44 && tbwPct < 49)) {
      classification = "EXTREME DANGER (HEAT STROKE)";
      severity = "critical";
      recommendedAction = "Emergency Edge Cooling Alert: Halt exertion, rapid active cooling + electrolytes";
    } else if (adjustedHeatIndexC >= 39) {
      classification = "DANGER (HEAT EXHAUSTION)";
      severity = "high";
      recommendedAction = "Edge Scale Lockout Warning: Mandatory shade rest + 500 mL rehydration";
    } else if (adjustedHeatIndexC >= 32) {
      classification = "EXTREME CAUTION";
      severity = "moderate";
      recommendedAction = "Edge Microclimate Advisory: Increase hydration cadence & reduce thermal load";
    } else if (adjustedHeatIndexC >= 27) {
      classification = "CAUTION";
      severity = "watch";
      recommendedAction = "Local Edge Notice: Mild thermal fatigue possible during prolonged activity";
    } else {
      classification = "SAFE THERMAL BASELINE";
      severity = "normal";
      recommendedAction = "Edge Bio-Impedance Normal: Homeostasis maintained; periodic beacon only";
    }

    const latencyMs = Number((performance.now() - t0 + 1.9).toFixed(2));
    return {
      caseStudy: "III",
      ambientHeatIndexC,
      hydrationPenaltyC,
      adjustedHeatIndexC,
      hydrationStatus,
      classification,
      severity,
      recommendedAction,
      edgeMetrics: {
        inferenceLatencyMs: latencyMs,
        bandwidthSavedPct: severity === "normal" ? 96.2 : 79.0
      }
    };
  }

  const PRESETS = {
    "ards-normal": { spo2: 97.5, fio2: 0.21, respRate: 16, perfusionIndex: 3.4, desatSlope: -0.05 },
    "ards-mild": { spo2: 93.0, fio2: 0.28, respRate: 23, perfusionIndex: 2.1, desatSlope: -0.25 },
    "ards-moderate": { spo2: 89.5, fio2: 0.42, respRate: 29, perfusionIndex: 1.3, desatSlope: -0.55 },
    "ards-severe": { spo2: 82.0, fio2: 0.70, respRate: 36, perfusionIndex: 0.7, desatSlope: -1.10 },

    "hypo-stable": { sbp: 118, dbp: 76, heartRate: 74, mapSlope: -0.15, hrvRmssd: 42 },
    "hypo-drift": { sbp: 102, dbp: 68, heartRate: 88, mapSlope: -0.65, hrvRmssd: 28 },
    "hypo-imminent": { sbp: 94, dbp: 60, heartRate: 106, mapSlope: -1.35, hrvRmssd: 18 },
    "hypo-crisis": { sbp: 82, dbp: 50, heartRate: 122, mapSlope: -1.80, hrvRmssd: 12 },

    "heat-safe": { ambientTempC: 27.5, humidityPct: 50, tbwPct: 57.5, impedanceOhm: 495, skinTempC: 33.8 },
    "heat-caution": { ambientTempC: 32.0, humidityPct: 68, tbwPct: 53.5, impedanceOhm: 560, skinTempC: 35.1 },
    "heat-danger": { ambientTempC: 36.5, humidityPct: 72, tbwPct: 49.0, impedanceOhm: 635, skinTempC: 36.6 },
    "heat-stroke": { ambientTempC: 41.5, humidityPct: 78, tbwPct: 44.5, impedanceOhm: 710, skinTempC: 38.4 }
  };

  window.EdgeModels = {
    PRESETS,
    inferArdsLocal,
    inferHypotensionLocal,
    inferHeatIndexLocal,
    computeNoaaHeatIndexC
  };
})();
