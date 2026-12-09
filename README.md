# 23CIT73 – AI Edge Computing: Module V Case Study Implementation

Interactive Edge AI demo & Python Edge Server implementing all three Module V clinical telemetry case studies:

1. **Case Study I — Pulse Oximeter to Detect ARDS in Edge Server (`EdgeOx-1DCNN`)**
   - Estimates arterial $PaO_2$ from $SpO_2$ via the Ellis–Severinghaus dissociation inversion, computes the Berlin $PaO_2 / FiO_2$ (P/F) ratio, and fuses respiratory rate, perfusion index, and desaturation slope to classify **No ARDS / Mild / Moderate / Severe ARDS**.
2. **Case Study II — Blood Pressure Monitor to Predict Hypotension in Edge Server (`EdgeHemo-TinyLSTM`)**
   - Computes Mean Arterial Pressure ($\text{MAP} = \text{DBP} + (\text{SBP} - \text{DBP})/3$), Pulse Pressure, Shock Index ($\text{HR}/\text{SBP}$), and a 15-minute predictive MAP slope cone with Time-to-Hypotension ($\text{MAP} < 65\text{ mmHg}$).
3. **Case Study III — Body Composition Scale to Detect Heat Index in Edge Server (`EdgeBIA-ThermalRF`)**
   - Computes NOAA/Rothfusz Heat Index from ambient temperature and relative humidity, then fuses 50 kHz Bioelectrical Impedance Analysis (BIA $\Omega$) and Total Body Water ($\text{TBW}\%$) hydration deficits into an Adjusted Physiological Heat Strain Index.

## Files
- `index.html`, `styles.css`, `edge-models.js`, `app.js` — Sloped editorial clinical UI with live high-DPI `<canvas>` slope charts, scenario presets, and Edge Packet stream.
- `edge_server.py` — Zero-dependency Python Edge Server (`http://127.0.0.1:8090`) exposing `/api/health`, `/api/ards`, `/api/hypotension`, and `/api/heat-index`.

## Quick Start
```bash
python edge_server.py
```
Then open `http://127.0.0.1:8090` in your browser (or open `index.html` directly for standalone Browser Edge Runtime mode).
