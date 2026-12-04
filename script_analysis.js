'use strict';

// Análisis de precisión modelística: guarda predicciones de Open-Meteo y las compara con las observaciones de AEMET.

const AEMET_WORKER_URL = 'https://weatherdashboardv2.abusomfernandez.workers.dev/';
const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const H = 3600000;
const MAX_LEAD_H = 48;
const RAW_DAYS = 14;
const OBS_KEEP_DAYS = 16;
const RAIN_THR = 0.1;
const LAPSE = 0.0065;
const T850_ALT = 1500;
const BATCH = 100;
// Open-Meteo gratuito: ~600 llamadas/min y cada coordenada cuenta como una
const BATCH_DELAY_MS = Math.ceil(BATCH / 600 * 60000) + 500;
const MIN_STATION_N = 6;
const MIN_CAPTURE_GAP_H = 3;

const MODELS = [
  { key: 'ecmwf_ifs', label: 'ECMWF', color: '#4cc9f0', def: true },
  { key: 'dwd_icon_seamless', label: 'ICON', color: '#80ed99', def: true },
  { key: 'meteofrance_seamless', label: 'ARPEGE-AROME', color: '#f9c74f', def: true },
  { key: 'ncep_gfs_seamless', label: 'GFS', color: '#f72585', def: true },
  { key: 'ukmo_seamless', label: 'UKMO', color: '#b388ff', def: false },
  { key: 'cmc_gem_seamless', label: 'GEM', color: '#ff9e00', def: false },
  { key: 'jma_seamless', label: 'JMA', color: '#90a4ae', def: false }
];
const MODEL_BY_KEY = new Map(MODELS.map(m => [m.key, m]));
const modelLabel = k => (MODEL_BY_KEY.get(k) || { label: k }).label;
const modelColor = k => (MODEL_BY_KEY.get(k) || { color: '#999' }).color;

const VARS = [
  { id: 'temp0', tab: 'temp', label: 'Sin corrección', unit: '°C', d: 1 },
  { id: 'temp1', tab: 'temp', label: 'Corrección fija (6,5 °C/km)', unit: '°C', d: 1 },
  { id: 'temp2', tab: 'temp', label: 'Corrección con gradiente de T850', unit: '°C', d: 1 },
  { id: 'precip', tab: 'precip', label: 'Precipitación horaria', unit: 'mm', d: 1 },
  { id: 'wind', tab: 'wind', label: 'Viento medio 10 m', unit: 'km/h', d: 1 },
  { id: 'gust', tab: 'gust', label: 'Rachas de viento', unit: 'km/h', d: 1 },
  { id: 'dir', tab: 'dir', label: 'Dirección del viento', unit: '°', d: 0, circular: true }
];
const VAR_BY_ID = new Map(VARS.map(v => [v.id, v]));
const TAB_TITLES = {
  temp: 'Temperatura a 2 m', precip: 'Precipitación horaria', wind: 'Viento medio a 10 m',
  gust: 'Rachas de viento', dir: 'Dirección del viento (solo con viento real ≥ 5 km/h)'
};

const LEAD_BUCKETS = [
  { id: '0-6', max: 6 }, { id: '6-12', max: 12 }, { id: '12-24', max: 24 },
  { id: '24-36', max: 36 }, { id: '36-48', max: 48 }
];
const ALT_BANDS = [
  { id: '0-200 m', min: 0, max: 200 }, { id: '200-600 m', min: 200, max: 600 },
  { id: '600-1000 m', min: 600, max: 1000 }, { id: '>1000 m', min: 1000, max: Infinity }
];
const ROW_FIELDS = ['n', 'sae', 'se', 'sse', 'w', 'l', 'c', 'tp', 'fp', 'fn', 'tn', 'tp1'];

const state = {
  db: null,
  stations: new Map(),
  obs: new Map(),
  forecasts: new Map(),
  archive: new Map(),
  meta: {},
  rows: [],
  tab: 'summary',
  lb: 'all',
  stationId: null,
  tempVariant: 'temp1',
  busy: false,
  charts: {}
};

/* ---------- Utilidades ---------- */

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d) : '—';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const yieldUI = () => new Promise(r => setTimeout(r, 0));
const fmtTime = t => new Date(t).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtTimeBoth = t => `${fmtTime(t)} hora local (${new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC)`;
const hourFloor = t => Math.floor(t / H) * H;
const angDiff = (f, r) => ((f - r + 540) % 360) - 180;
const blankRow = () => Object.fromEntries(ROW_FIELDS.map(f => [f, 0]));
const rowKey = (id, model, v, lb) => `${id}|${model}|${v}|${lb}`;

function leadBucket(leadH) {
  if (leadH < 1) return null;
  const b = LEAD_BUCKETS.find(x => leadH <= x.max);
  return b ? b.id : null;
}

function bandOf(alt) {
  if (!Number.isFinite(alt)) return null;
  const b = ALT_BANDS.find(x => alt >= x.min && alt < x.max);
  return b ? b.id : null;
}

function setStatus(msg, type = 'info') {
  const el = $('analysis-status');
  el.className = `status-message${type === 'error' ? ' error' : type === 'success' ? ' success' : ''}`;
  el.textContent = msg;
}

function setProgress(value) {
  const p = $('analysis-progress');
  if (value === null) { p.classList.add('hidden'); return; }
  p.classList.remove('hidden');
  p.value = value;
}

function setBusy(b) {
  state.busy = b;
  document.querySelectorAll('.button-row button').forEach(btn => { btn.disabled = b; });
}

/* ---------- IndexedDB ---------- */

const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = tx => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error);
  tx.onabort = () => rej(tx.error);
});

function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('analisis_modelistica', 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('stations', { keyPath: 'id' });
      db.createObjectStore('obs', { keyPath: 'k' }).createIndex('t', 't');
      db.createObjectStore('forecasts', { keyPath: 'k' }).createIndex('issued', 'issued');
      db.createObjectStore('archive', { keyPath: 'k' });
      db.createObjectStore('meta', { keyPath: 'k' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function putMany(store, items, chunk = 2000) {
  for (let i = 0; i < items.length; i += chunk) {
    const tx = state.db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    for (const it of items.slice(i, i + chunk)) os.put(it);
    await txDone(tx);
  }
}

const getAll = store => reqP(state.db.transaction(store).objectStore(store).getAll());

async function deleteBelow(store, index, upper) {
  const tx = state.db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  await new Promise((res, rej) => {
    const c = os.index(index).openKeyCursor(IDBKeyRange.upperBound(upper, true));
    c.onsuccess = () => {
      const cur = c.result;
      if (cur) { os.delete(cur.primaryKey); cur.continue(); } else res();
    };
    c.onerror = () => rej(c.error);
  });
  await txDone(tx);
}

async function setMeta(k, v) {
  state.meta[k] = v;
  await putMany('meta', [{ k, v }]);
}

async function loadAll() {
  const [stations, obs, forecasts, archive, meta] = await Promise.all(
    ['stations', 'obs', 'forecasts', 'archive', 'meta'].map(getAll)
  );
  state.stations = new Map(stations.map(s => [s.id, s]));
  state.obs = new Map(obs.map(o => [o.k, o]));
  state.forecasts = new Map(forecasts.map(f => [f.k, f]));
  state.archive = new Map(archive.map(a => [a.k, a]));
  state.meta = Object.fromEntries(meta.map(m => [m.k, m.v]));
}

/* ---------- Descarga de datos ---------- */

async function fetchJson(url, timeoutMs = 60000, retries = 5) {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (res.ok) return await res.json();
      let reason = '';
      try { reason = (await res.json()).reason || ''; } catch { /* sin cuerpo JSON */ }
      if (/daily/i.test(reason)) throw Object.assign(new Error(reason), { fatal: true });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        setStatus(`Servidor ocupado (${res.status}). Reintentando en 60 s…`);
        await sleep(res.status === 429 ? 60000 : 3000);
        continue;
      }
      throw new Error(reason || `HTTP ${res.status}`);
    } catch (e) {
      if (e.fatal || attempt >= retries) throw e;
      await sleep(2000);
    } finally {
      clearTimeout(timer);
    }
  }
}

function parseAemetDate(s) {
  return Date.parse(String(s).replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
}

const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);

function parseAemet(geo) {
  const stations = new Map();
  const obs = [];
  for (const f of geo.features || []) {
    const p = f.properties || {};
    const c = f.geometry && f.geometry.coordinates;
    const t = parseAemetDate(p.fecha);
    if (!p.id || !c || !Number.isFinite(t)) continue;
    stations.set(p.id, { id: p.id, name: p.nombre || p.id, lat: c[1], lon: c[0], alt: num(p.alt) ?? NaN });
    obs.push({
      k: `${p.id}|${t}`, id: p.id, t,
      temp: num(p.temp), rain: num(p.lluvia), wind: num(p.viento), gust: num(p.racha), dir: num(p.dirViento)
    });
  }
  return { stations, obs };
}

function buildForecastRecord(station, model, loc, issued) {
  const h = loc.hourly || {};
  const times = (h.time || []).map(s => s * 1000);
  const start = times.findIndex(t => t > issued);
  if (start < 0) return null;
  const end = Math.min(times.length, start + MAX_LEAD_H);
  const col = name => {
    const a = new Float32Array(end - start);
    for (let i = start; i < end; i++) {
      const v = h[name] ? h[name][i] : null;
      a[i - start] = v === null || v === undefined ? NaN : v;
    }
    return a;
  };
  return {
    k: `${station.id}|${model}|${issued}`, id: station.id, model, issued,
    elev: Number.isFinite(loc.elevation) ? loc.elevation : NaN,
    t0: times[start], n: end - start,
    t2: col('temperature_2m'), t850: col('temperature_850hPa'), pr: col('precipitation'),
    ws: col('wind_speed_10m'), wg: col('wind_gusts_10m'), wd: col('wind_direction_10m')
  };
}

async function captureModel(model, stations, issued, progressBase, progressSpan) {
  const records = [];
  for (let i = 0; i < stations.length; i += BATCH) {
    const chunk = stations.slice(i, i + BATCH);
    const url = `${OPEN_METEO_URL}?latitude=${chunk.map(s => s.lat.toFixed(4)).join(',')}`
      + `&longitude=${chunk.map(s => s.lon.toFixed(4)).join(',')}`
      + '&hourly=temperature_2m,temperature_850hPa,precipitation,wind_speed_10m,wind_gusts_10m,wind_direction_10m'
      + `&models=${model.key}&cell_selection=nearest&forecast_days=3&timezone=GMT&timeformat=unixtime`;
    const data = await fetchJson(url);
    (Array.isArray(data) ? data : [data]).forEach((loc, j) => {
      const rec = chunk[j] && buildForecastRecord(chunk[j], model.key, loc, issued);
      if (rec) records.push(rec);
    });
    setProgress(progressBase + progressSpan * Math.min(1, (i + BATCH) / stations.length));
    await sleep(BATCH_DELAY_MS);
  }
  return records;
}

/* ---------- Evaluación ---------- */

function realValue(o, id) {
  switch (id) {
    case 'precip': return o.rain;
    case 'wind': return o.wind;
    case 'gust': return o.gust;
    case 'dir': return o.dir !== null && o.wind !== null && o.wind >= 5 ? o.dir : null;
    default: return o.temp;
  }
}

function modelValue(r, j, id, alt) {
  const t2 = r.t2[j];
  switch (id) {
    case 'temp0': return t2;
    case 'temp1':
      return Number.isFinite(alt) && Number.isFinite(r.elev) ? t2 + LAPSE * (r.elev - alt) : t2;
    case 'temp2': {
      if (!Number.isFinite(alt) || !Number.isFinite(r.elev)) return t2;
      const t850 = r.t850[j];
      let gamma = LAPSE;
      if (Number.isFinite(t850) && T850_ALT - r.elev > 300) {
        gamma = Math.min(0.0098, Math.max(0, (t2 - t850) / (T850_ALT - r.elev)));
      }
      return t2 + gamma * (r.elev - alt);
    }
    case 'precip': return r.pr[j];
    case 'wind': return r.ws[j];
    case 'gust': return r.wg[j];
    default: return r.wd[j];
  }
}

function evalGroup(recs, obsMap, stations, acc) {
  const id = recs[0].id;
  const st = stations.get(id);
  const alt = st ? st.alt : NaN;
  const issued = recs[0].issued;
  const base = recs.reduce((a, r) => (r.n > a.n ? r : a), recs[0]);

  for (let i = 0; i < base.n; i++) {
    const t = base.t0 + i * H;
    const o = obsMap.get(`${id}|${t}`);
    if (!o) continue;
    const lb = leadBucket((t - issued) / H);
    if (!lb) continue;

    for (const v of VARS) {
      const real = realValue(o, v.id);
      if (real === null) continue;
      const items = [];
      for (const r of recs) {
        const j = Math.round((t - r.t0) / H);
        if (j < 0 || j >= r.n) continue;
        const f = modelValue(r, j, v.id, alt);
        if (!Number.isFinite(f)) continue;
        items.push({ r, j, f, e: v.circular ? angDiff(f, real) : f - real });
      }
      if (!items.length) continue;

      let min = Infinity, max = -Infinity;
      for (const x of items) {
        const a = Math.abs(x.e);
        if (a < min) min = a;
        if (a > max) max = a;
      }
      const comparable = items.length > 1 && max - min > 1e-9;
      let nMin = 0, nMax = 0;
      if (comparable) {
        for (const x of items) {
          const a = Math.abs(x.e);
          if (a - min < 1e-9) nMin++;
          if (max - a < 1e-9) nMax++;
        }
      }

      for (const x of items) {
        const a = Math.abs(x.e);
        const key = rowKey(id, x.r.model, v.id, lb);
        let row = acc.get(key);
        if (!row) {
          row = Object.assign(blankRow(), { k: key, id, model: x.r.model, v: v.id, lb });
          acc.set(key, row);
        }
        row.n++; row.sae += a; row.se += x.e; row.sse += x.e * x.e;
        if (comparable) {
          row.c++;
          if (nMin === 1 && a - min < 1e-9) row.w++;
          if (nMax === 1 && max - a < 1e-9) row.l++;
        }
        if (v.id === 'precip') {
          const ro = real >= RAIN_THR, fo = x.f >= RAIN_THR;
          if (ro && fo) row.tp++; else if (fo) row.fp++; else if (ro) row.fn++; else row.tn++;
          if (ro) {
            for (let d = -1; d <= 1; d++) {
              const jj = x.j + d;
              if (jj >= 0 && jj < x.r.n && x.r.pr[jj] >= RAIN_THR) { row.tp1++; break; }
            }
          }
        }
      }
    }
  }
}

async function evaluate(forecasts, onProgress) {
  const groups = new Map();
  for (const r of forecasts) {
    const g = `${r.id}|${r.issued}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  const acc = new Map();
  let i = 0;
  for (const recs of groups.values()) {
    evalGroup(recs, state.obs, state.stations, acc);
    if (++i % 400 === 0) {
      if (onProgress) onProgress(i / groups.size);
      await yieldUI();
    }
  }
  return acc;
}

function addRow(dst, src) {
  for (const f of ROW_FIELDS) dst[f] += src[f] || 0;
}

function mergeMaps(a, b) {
  const out = new Map();
  for (const m of [a, b]) {
    for (const [k, r] of m) {
      let d = out.get(k);
      if (!d) { d = Object.assign(blankRow(), { k, id: r.id, model: r.model, v: r.v, lb: r.lb }); out.set(k, d); }
      addRow(d, r);
    }
  }
  return out;
}

async function recompute() {
  setStatus('Evaluando predicciones guardadas…');
  const live = await evaluate([...state.forecasts.values()], p => setProgress(p));
  state.rows = [...mergeMaps(state.archive, live).values()];
  setProgress(null);
  updateStorageInfo();
  renderAll();
}

async function archiveOldForecasts(nowIssued) {
  const cutoff = nowIssued - RAW_DAYS * 24 * H;
  const old = [...state.forecasts.values()].filter(f => f.issued < cutoff);
  if (old.length) {
    const acc = await evaluate(old);
    const merged = mergeMaps(state.archive, acc);
    await putMany('archive', [...merged.values()]);
    state.archive = merged;
    await deleteBelow('forecasts', 'issued', cutoff);
    old.forEach(f => state.forecasts.delete(f.k));
  }
  const obsCut = nowIssued - OBS_KEEP_DAYS * 24 * H;
  await deleteBelow('obs', 't', obsCut);
  for (const [k, o] of state.obs) if (o.t < obsCut) state.obs.delete(k);
  return old.length;
}

/* ---------- Flujo principal ---------- */

function selectedModels() {
  return MODELS.filter(m => { const c = document.querySelector(`input[data-model="${m.key}"]`); return c && c.checked; });
}

async function run(capture) {
  if (state.busy) return;
  const models = selectedModels();
  if (capture && !models.length) { setStatus('Selecciona al menos un modelo.', 'error'); return; }
  const issued = hourFloor(Date.now());
  if (capture && state.meta.lastCapture && Date.now() - state.meta.lastCapture < MIN_CAPTURE_GAP_H * H) {
    if (!confirm('Hace menos de 3 h que capturaste predicciones. Repetirlo gasta cuota de Open-Meteo y aporta poco. ¿Continuar?')) return;
  }

  setBusy(true);
  const warnings = [];
  try {
    setStatus('Descargando observaciones de AEMET…');
    setProgress(0);
    const geo = await fetchJson(AEMET_WORKER_URL, 30000);
    const { stations, obs } = parseAemet(geo);
    if (!obs.length) throw new Error('El worker de AEMET no devolvió observaciones.');

    const newMin = Math.min(...obs.map(o => o.t));
    const newMax = Math.max(...obs.map(o => o.t));
    if (state.meta.lastObsT && newMin > state.meta.lastObsT + H) {
      warnings.push(`Hueco de ${Math.round((newMin - state.meta.lastObsT) / H) - 1} h sin observaciones guardadas.`);
    }
    await putMany('stations', [...stations.values()]);
    await putMany('obs', obs);
    stations.forEach((s, id) => state.stations.set(id, s));
    obs.forEach(o => state.obs.set(o.k, o));
    await setMeta('lastObsT', Math.max(newMax, state.meta.lastObsT || 0));
    updateStorageInfo();
    refreshStationList();

    if (capture) {
      const list = [...stations.values()].filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon));
      let captured = false;
      for (let i = 0; i < models.length; i++) {
        const m = models[i];
        setStatus(`Capturando ${m.label} (${i + 1}/${models.length}) para ${list.length} estaciones…`);
        try {
          const recs = await captureModel(m, list, issued, i / models.length, 1 / models.length);
          await putMany('forecasts', recs);
          recs.forEach(r => state.forecasts.set(r.k, r));
          if (recs.length) captured = true;
        } catch (e) {
          warnings.push(`${m.label}: ${e.message}`);
          if (e.fatal) break;
        }
      }
      if (captured) {
        await setMeta('lastCapture', Date.now());
        await setMeta('lastCaptureApprox', false);
      } else {
        warnings.push('No se guardó ninguna predicción nueva.');
      }
    }

    const archived = await archiveOldForecasts(issued);
    if (archived) warnings.push(`${archived} predicciones antiguas pasaron al archivo de errores.`);
    await recompute();
    setStatus(`Listo.${warnings.length ? ' ' + warnings.join(' ') : ''}`, warnings.length ? 'info' : 'success');
  } catch (e) {
    console.error(e);
    setProgress(null);
    setStatus(`Error: ${e.message}`, 'error');
  } finally {
    setBusy(false);
  }
}

function ageHtml(t, limitH, label) {
  if (!t) return '';
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  const txt = `hace ${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
  return Date.now() - t >= limitH * H
    ? ` <span class="capture-old" title="Han pasado al menos ${limitH} h desde ${label}">⚠️ ${txt}</span>`
    : ` <span class="capture-age">(${txt})</span>`;
}

function updateStorageInfo() {
  const issues = new Set([...state.forecasts.values()].map(f => f.issued));
  const archivedN = [...state.archive.values()].reduce((s, r) => s + (r.v === 'precip' ? r.n : 0), 0);
  const parts = [
    `${state.stations.size} estaciones`,
    `${issues.size} capturas de predicciones guardadas`,
    `${state.obs.size} observaciones horarias`,
    `${state.archive.size} filas de errores archivados (${archivedN} comparaciones de precipitación)`
  ];
  if (state.meta.lastCapture) parts.push(`última captura de predicción${state.meta.lastCaptureApprox ? ' (hora aproximada)' : ''}: ${new Date(state.meta.lastCapture).toLocaleString('es-ES')} (hora local)<span id="capture-age">${ageHtml(state.meta.lastCapture, 36, 'la última captura')}</span>`);
  if (state.meta.lastObsT) parts.push(`última observación de AEMET: ${fmtTimeBoth(state.meta.lastObsT)}<span id="obs-age">${ageHtml(state.meta.lastObsT, 10, 'la última observación de AEMET')}</span>`);
  $('storage-info').innerHTML = parts.join(' · ');
}

setInterval(() => {
  const capture = $('capture-age');
  const obs = $('obs-age');
  if (capture) capture.innerHTML = ageHtml(state.meta.lastCapture, 36, 'la última captura');
  if (obs) obs.innerHTML = ageHtml(state.meta.lastObsT, 10, 'la última observación de AEMET');
}, 30000);

/* ---------- Estadísticas ---------- */

function modelStats(varId, lb = 'all', pred) {
  const m = new Map();
  for (const r of state.rows) {
    if (r.v !== varId) continue;
    if (lb !== 'all' && r.lb !== lb) continue;
    if (pred && !pred(r)) continue;
    let s = m.get(r.model);
    if (!s) { s = blankRow(); m.set(r.model, s); }
    addRow(s, r);
  }
  return m;
}

const mae = s => (s.n ? s.sae / s.n : NaN);

function rankModels(stats) {
  return [...stats.entries()].filter(([, s]) => s.n > 0).sort((a, b) => mae(a[1]) - mae(b[1]));
}

function stationBestCounts(varId, lb) {
  const per = new Map();
  for (const r of state.rows) {
    if (r.v !== varId || (lb !== 'all' && r.lb !== lb)) continue;
    let st = per.get(r.id);
    if (!st) { st = new Map(); per.set(r.id, st); }
    let s = st.get(r.model);
    if (!s) { s = blankRow(); st.set(r.model, s); }
    addRow(s, r);
  }
  const counts = new Map();
  for (const st of per.values()) {
    const ok = [...st.entries()].filter(([, s]) => s.n >= MIN_STATION_N).map(([m, s]) => [m, mae(s)]).sort((a, b) => a[1] - b[1]);
    if (ok.length < 2 || Math.abs(ok[0][1] - ok[1][1]) < 1e-9) continue;
    counts.set(ok[0][0], (counts.get(ok[0][0]) || 0) + 1);
  }
  return counts;
}

function bestByGroup(varId, lb, groupFn, groups) {
  const out = [];
  for (const g of groups) {
    const rank = rankModels(modelStats(varId, lb, r => groupFn(r) === g));
    if (rank.length) out.push({ group: g, model: rank[0][0], mae: mae(rank[0][1]), n: rank[0][1].n });
  }
  return out;
}

const altBandOfRow = r => { const s = state.stations.get(r.id); return s ? bandOf(s.alt) : null; };

/* ---------- Render ---------- */

function destroyCharts(prefix) {
  for (const k of Object.keys(state.charts)) {
    if (k.startsWith(prefix)) { state.charts[k].destroy(); delete state.charts[k]; }
  }
}

function cellClasses(values, lowerIsBetter = true) {
  const finite = values.filter(Number.isFinite);
  if (finite.length < 2) return values.map(() => '');
  const min = Math.min(...finite), max = Math.max(...finite);
  if (max - min < 1e-9) return values.map(() => '');
  return values.map(v => {
    if (!Number.isFinite(v)) return '';
    if (Math.abs(v - (lowerIsBetter ? min : max)) < 1e-9) return 'cell-best';
    if (Math.abs(v - (lowerIsBetter ? max : min)) < 1e-9) return 'cell-worst';
    return '';
  });
}

function leadLabel(lb) {
  return lb === 'all' ? 'todas las antelaciones' : `antelación ${lb} h`;
}

function noDataHtml() {
  const firstValid = Math.min(...[...state.forecasts.values()].map(f => f.t0));
  if (Number.isFinite(firstValid)) {
    const last = state.meta.lastObsT;
    return `<p class="empty-note">Hay predicciones guardadas, pero todavía ninguna se puede comparar: la primera hora predicha es ${fmtTimeBoth(firstValid)} y la última observación de AEMET guardada es ${last ? fmtTimeBoth(last) : 'ninguna'}. `
      + 'Cuando AEMET publique esa hora (suele tardar unos 30–60 min), pulsa «Solo actualizar observaciones y evaluar». Esto no depende de la estación elegida.</p>';
  }
  return '<p class="empty-note">Todavía no hay predicciones guardadas. Pulsa «Capturar predicciones y evaluar»; las comparaciones aparecen cuando llegan observaciones de AEMET posteriores a la captura.</p>';
}

function statsTableHtml(v, stats) {
  const rank = rankModels(stats);
  const models = rank.map(r => r[0]);
  const maeCls = cellClasses(rank.map(r => mae(r[1])));
  const isRain = v.id === 'precip';
  const head = `<th>Modelo</th><th>Muestras</th><th>MAE (${v.unit})</th><th>Sesgo (${v.unit})</th><th>RMSE (${v.unit})</th><th>% victorias</th>`
    + (isRain ? '<th>POD</th><th>FAR</th><th>POD ±1 h</th>' : '');
  const winPct = models.map(m => stats.get(m).c ? stats.get(m).w / stats.get(m).c * 100 : NaN);
  const winCls = cellClasses(winPct, false);
  const pods = models.map(m => { const s = stats.get(m); return s.tp + s.fn ? s.tp / (s.tp + s.fn) * 100 : NaN; });
  const fars = models.map(m => { const s = stats.get(m); return s.tp + s.fp ? s.fp / (s.tp + s.fp) * 100 : NaN; });
  const pods1 = models.map(m => { const s = stats.get(m); return s.tp + s.fn ? s.tp1 / (s.tp + s.fn) * 100 : NaN; });
  const podCls = cellClasses(pods, false), farCls = cellClasses(fars), pod1Cls = cellClasses(pods1, false);
  const body = models.map((m, i) => {
    const s = stats.get(m);
    return `<tr><td><span class="model-dot" style="background:${modelColor(m)}"></span>${esc(modelLabel(m))}</td><td>${s.n}</td>`
      + `<td class="${maeCls[i]}">${fmt(mae(s), 2)}</td><td>${s.se / s.n >= 0 ? '+' : ''}${fmt(s.se / s.n, 2)}</td>`
      + `<td>${fmt(Math.sqrt(s.sse / s.n), 2)}</td><td class="${winCls[i]}">${fmt(winPct[i], 1)}</td>`
      + (isRain ? `<td class="${podCls[i]}">${fmt(pods[i], 0)}%</td><td class="${farCls[i]}">${fmt(fars[i], 0)}%</td><td class="${pod1Cls[i]}">${fmt(pods1[i], 0)}%</td>` : '')
      + '</tr>';
  }).join('');
  return `<div class="table-scroll"><table class="comparison-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function summaryTextHtml(v, stats, lb) {
  const rank = rankModels(stats);
  if (!rank.length) return '';
  const best = rank[0], worst = rank[rank.length - 1];
  const items = [];
  items.push(`<li>Modelo más cercano a la realidad (menor MAE, ${leadLabel(lb)}): <strong class="txt-best">${esc(modelLabel(best[0]))}</strong> (${fmt(mae(best[1]), 2)} ${v.unit}).</li>`);
  if (rank.length > 1) {
    items.push(`<li>Modelo más alejado: <strong class="txt-worst">${esc(modelLabel(worst[0]))}</strong> (${fmt(mae(worst[1]), 2)} ${v.unit}).</li>`);
  }
  const winner = [...stats.entries()].filter(([, s]) => s.c > 0).sort((a, b) => b[1].w / b[1].c - a[1].w / a[1].c)[0];
  if (winner) {
    items.push(`<li>Modelo que más veces queda el primero: <strong>${esc(modelLabel(winner[0]))}</strong> (es el más cercano en el ${fmt(winner[1].w / winner[1].c * 100, 0)} % de las comparaciones horarias).</li>`);
    if (winner[0] !== best[0]) {
      const wb = stats.get(best[0]);
      items.push(`<li class="summary-hint">¿Por qué no coinciden? «Más cercano» usa el error medio (MAE) y «más veces el primero» cuenta en cuántas horas cada modelo queda el más cercano, aunque sea por poco. ${esc(modelLabel(winner[0]))} gana más horas, pero cuando falla se equivoca más (RMSE ${fmt(Math.sqrt(winner[1].sse / winner[1].n), 2)} frente a ${fmt(Math.sqrt(wb.sse / wb.n), 2)} ${v.unit} de ${esc(modelLabel(best[0]))}); ${esc(modelLabel(best[0]))} gana menos horas pero casi nunca tiene errores grandes.</li>`);
    }
  }
  const biased = rank.filter(([, s]) => Math.abs(s.se / s.n) >= 0.3 * (v.id === 'dir' ? 5 : 1)).map(([m, s]) =>
    `${esc(modelLabel(m))} ${s.se / s.n > 0 ? 'sobrestima' : 'subestima'} (${s.se / s.n > 0 ? '+' : ''}${fmt(s.se / s.n, 1)} ${v.unit})`);
  if (biased.length) items.push(`<li>Sesgos notables: ${biased.join('; ')}.</li>`);

  const byAlt = bestByGroup(v.id, lb, altBandOfRow, ALT_BANDS.map(b => b.id));
  if (byAlt.length) items.push(`<li>Mejor modelo por altitud: ${byAlt.map(b => `${b.group}: <strong>${esc(modelLabel(b.model))}</strong>`).join(' · ')}.</li>`);
  const byLead = bestByGroup(v.id, 'all', r => r.lb, LEAD_BUCKETS.map(b => b.id));
  if (byLead.length && lb === 'all') items.push(`<li>Mejor modelo por antelación: ${byLead.map(b => `${b.group} h: <strong>${esc(modelLabel(b.model))}</strong>`).join(' · ')}.</li>`);
  return `<ul class="summary-list">${items.join('')}</ul>`;
}

function altTableHtml(v, lb) {
  const models = rankModels(modelStats(v.id, lb)).map(r => r[0]);
  if (!models.length) return '';
  const rows = ALT_BANDS.map(b => {
    const st = modelStats(v.id, lb, r => altBandOfRow(r) === b.id);
    const vals = models.map(m => (st.get(m) ? mae(st.get(m)) : NaN));
    const cls = cellClasses(vals);
    const n = Math.max(0, ...models.map(m => (st.get(m) ? st.get(m).n : 0)));
    return `<tr><td>${b.id}</td><td>${n}</td>${vals.map((x, i) => `<td class="${cls[i]}">${fmt(x, 2)}</td>`).join('')}</tr>`;
  }).join('');
  return `<h4 class="section-title">Error medio (MAE, ${v.unit}) por tramo de altitud</h4><div class="table-scroll"><table class="comparison-table"><thead><tr><th>Altitud</th><th>Muestras</th>${models.map(m => `<th>${esc(modelLabel(m))}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function stationOf(id) {
  return state.stations.get(id);
}

function stationLabel(s) {
  return `${s.name} (${s.id})`;
}

function hourlyTableHtml(v, lb) {
  const s = stationOf(state.stationId);
  if (!s) return '<p class="empty-note">Elige una estación para ver la tabla horaria.</p>';
  const recsByModel = new Map();
  for (const r of state.forecasts.values()) {
    if (r.id !== s.id) continue;
    if (!recsByModel.has(r.model)) recsByModel.set(r.model, []);
    recsByModel.get(r.model).push(r);
  }
  const models = MODELS.map(m => m.key).filter(k => recsByModel.has(k));
  const times = [...state.obs.values()].filter(o => o.id === s.id).sort((a, b) => a.t - b.t);
  const rows = [];
  for (const o of times) {
    const real = realValue(o, v.id);
    if (real === null) continue;
    const vals = models.map(m => {
      let bestRec = null, bestLead = Infinity;
      for (const r of recsByModel.get(m)) {
        const lead = (o.t - r.issued) / H;
        const bucket = leadBucket(lead);
        if (!bucket || (lb !== 'all' && bucket !== lb)) continue;
        if (lead < bestLead) { bestLead = lead; bestRec = r; }
      }
      if (!bestRec) return { f: NaN };
      const j = Math.round((o.t - bestRec.t0) / H);
      if (j < 0 || j >= bestRec.n) return { f: NaN };
      return { f: modelValue(bestRec, j, v.id, s.alt), lead: bestLead };
    });
    if (vals.some(x => Number.isFinite(x.f))) rows.push({ t: o.t, real, vals });
  }
  if (!rows.length) return `<p class="empty-note">Sin comparaciones para ${esc(s.name)} con ${leadLabel(lb)}.</p>`;

  const errOf = (f, real) => (Number.isFinite(f) ? Math.abs(v.circular ? angDiff(f, real) : f - real) : NaN);
  const body = rows.map(r => {
    const cls = cellClasses(r.vals.map(x => errOf(x.f, r.real)));
    return `<tr><td>${fmtTime(r.t)}</td><td class="cell-real">${fmt(r.real, v.d)}</td>`
      + r.vals.map((x, i) => `<td class="${cls[i]}"${Number.isFinite(x.f) ? ` title="Predicción emitida ${x.lead} h antes"` : ''}>${fmt(x.f, v.d)}</td>`).join('') + '</tr>';
  }).join('');

  let foot = '';
  const maes = models.map((_, i) => {
    const errs = rows.map(r => errOf(r.vals[i].f, r.real)).filter(Number.isFinite);
    return errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : NaN;
  });
  const maeCls = cellClasses(maes);
  foot += `<tr class="foot-row"><td>MAE</td><td></td>${maes.map((x, i) => `<td class="${maeCls[i]}">${fmt(x, 2)}</td>`).join('')}</tr>`;
  if (v.id === 'precip') {
    const both = rows.filter(r => r.vals.every(x => Number.isFinite(x.f)));
    const realTot = both.reduce((a, r) => a + r.real, 0);
    const tots = models.map((_, i) => both.reduce((a, r) => a + r.vals[i].f, 0));
    const totCls = cellClasses(tots.map(t => Math.abs(t - realTot)));
    foot += `<tr class="foot-row"><td>Total acumulado (${both.length} h)</td><td class="cell-real">${fmt(realTot, 1)}</td>${tots.map((t, i) => `<td class="${totCls[i]}">${fmt(t, 1)}</td>`).join('')}</tr>`;
  }
  const issues = [...new Set([...state.forecasts.values()].filter(r => r.id === s.id).map(r => r.issued))].sort((a, b) => a - b);
  const stationNote = `<p class="empty-note">Los valores de los modelos son los <strong>guardados en la captura</strong> de las ${issues.map(fmtTimeBoth).join('; ')}, no los que dan hoy los modelos. Se usa, para cada hora, la captura con menor antelación.</p>`;

  const wins = models.map(() => 0);
  let compared = 0;
  rows.forEach(r => {
    const errs = r.vals.map(x => errOf(x.f, r.real));
    const fin = errs.filter(Number.isFinite);
    if (fin.length < 2) return;
    const min = Math.min(...fin);
    const idxs = errs.map((e, i) => (e - min < 1e-9 ? i : -1)).filter(i => i >= 0);
    compared++;
    if (idxs.length === 1) wins[idxs[0]]++;
  });
  const order = models.map((m, i) => ({ m, mae: maes[i], w: wins[i] })).filter(x => Number.isFinite(x.mae)).sort((a, b) => a.mae - b.mae);
  let summary = '';
  let stationNote2 = '';
  if (order.length) {
    const items = [`<li>Modelo más cercano a la realidad en esta estación (menor MAE): <strong class="txt-best">${esc(modelLabel(order[0].m))}</strong> (${fmt(order[0].mae, 2)} ${v.unit}).</li>`];
    if (order.length > 1) {
      const w = order[order.length - 1];
      items.push(`<li>Modelo más alejado: <strong class="txt-worst">${esc(modelLabel(w.m))}</strong> (${fmt(w.mae, 2)} ${v.unit}).</li>`);
    }
    const topWin = [...order].sort((a, b) => b.w - a.w)[0];
    if (compared && topWin.w > 0) {
      items.push(`<li>Modelo que más veces queda el primero: <strong>${esc(modelLabel(topWin.m))}</strong> (el más cercano en ${topWin.w} de ${compared} horas comparadas).</li>`);
    }
    summary = `<div class="summary-section"><ul class="summary-list">${items.join('')}</ul></div>`;
    const g = rankModels(modelStats(v.id, lb))[0];
    if (g) {
      const differs = g[0] !== order[0].m;
      stationNote2 = `<p class="empty-note">Este resumen es solo de <strong>${esc(s.name)}</strong> (${compared} horas comparadas). El resumen global, con todas las estaciones, dice que el mejor modelo es <strong>${esc(modelLabel(g[0]))}</strong>. `
        + (differs ? 'Que en esta estación sea otro es normal: cada modelo funciona mejor o peor según el terreno, la costa o el viento local, y con pocas horas el resultado depende mucho del azar. Para sacar conclusiones fiables, fíate de la tabla global, que tiene muchas más muestras.' : 'En esta estación coincide con el global.')
        + '</p>';
    }
  }
  return summary + stationNote2 + stationNote +  `<div class="table-scroll tall"><table class="comparison-table"><thead><tr><th>Hora local</th><th>AEMET (${v.unit})</th>${models.map(m => `<th>${esc(modelLabel(m))}</th>`).join('')}</tr></thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div>`;
}

function chartsHtml(tab) {
  return `<div class="charts-row"><div class="chart-box"><h4 class="section-title">Estaciones donde cada modelo es el más preciso</h4><canvas id="${tab}-pie"></canvas></div>`
    + `<div class="chart-box"><h4 class="section-title">Error medio (MAE) según la antelación</h4><canvas id="${tab}-lead"></canvas></div></div>`;
}

function buildCharts(tab, varId, lb) {
  destroyCharts(tab);
  if (typeof Chart === 'undefined') return;
  const counts = stationBestCounts(varId, lb);
  const pie = $(`${tab}-pie`);
  if (pie && counts.size) {
    const keys = [...counts.keys()];
    state.charts[`${tab}-pie`] = new Chart(pie, {
      type: 'pie',
      data: { labels: keys.map(modelLabel), datasets: [{ data: keys.map(k => counts.get(k)), backgroundColor: keys.map(modelColor), borderColor: '#0f0d0b' }] },
      options: { plugins: { legend: { labels: { color: '#cacaca' } } } }
    });
  }
  const line = $(`${tab}-lead`);
  if (line) {
    const stats = LEAD_BUCKETS.map(b => modelStats(varId, b.id));
    const keys = [...new Set(stats.flatMap(m => [...m.keys()]))];
    state.charts[`${tab}-lead`] = new Chart(line, {
      type: 'line',
      data: {
        labels: LEAD_BUCKETS.map(b => `${b.id} h`),
        datasets: keys.map(k => ({
          label: modelLabel(k), borderColor: modelColor(k), backgroundColor: modelColor(k), tension: 0.2,
          data: stats.map(m => (m.get(k) && m.get(k).n ? mae(m.get(k)) : null))
        }))
      },
      options: {
        scales: { x: { ticks: { color: '#cacaca' } }, y: { ticks: { color: '#cacaca' }, beginAtZero: true } },
        plugins: { legend: { labels: { color: '#cacaca' } } }
      }
    });
  }
}

function renderVarTab(tab) {
  const host = $(`${tab}-content`);
  const lb = state.lb;
  const vars = VARS.filter(v => v.tab === tab);
  const v = tab === 'temp' ? VAR_BY_ID.get(state.tempVariant) : vars[0];
  const stats = modelStats(v.id, lb);
  let html = `<div class="tab-info"><h3>${TAB_TITLES[tab]}</h3></div>`;
  if (tab === 'temp') {
    html += '<div class="variant-row"><label>Corrección de altitud aplicada a los modelos (AEMET nunca se corrige): '
      + `<select id="temp-variant">${vars.map(x => `<option value="${x.id}"${x.id === v.id ? ' selected' : ''}>${x.label}</option>`).join('')}</select></label></div>`;
    html += '<p class="empty-note">Open-Meteo ya ajusta por defecto la temperatura a la altitud del terreno que estima para las coordenadas. «Sin corrección» usa ese valor tal cual; las otras opciones aplican un ajuste adicional aproximado por la diferencia entre esa altitud y la de la estación AEMET. No garantiza una mejora: compáralas para valorar su efecto. La observación de AEMET no se modifica. La opción T850 estima el gradiente suponiendo 1500 m para 850 hPa y usa el gradiente fijo si no puede calcularlo.</p>';
  }
  if (!rankModels(stats).length) {
    host.innerHTML = html + noDataHtml();
    wireVariant();
    return;
  }
  html += `<h3 class="part-title">Resultados globales · todas las estaciones · ${leadLabel(lb)}</h3>`;
  html += '<p class="empty-note">Cada predicción de los modelos es la que se guardó al pulsar «Capturar predicciones», no la que dan ahora; se compara con la observación real de AEMET de esa hora.</p>';
  html += `<div class="summary-section">${summaryTextHtml(v, stats, lb)}</div>`;
  html += statsTableHtml(v, stats);
  html += chartsHtml(tab);
  html += altTableHtml(v, lb);
  const st = stationOf(state.stationId);
  html += '<hr class="part-divider">';
  html += '<h3 class="part-title">Detalle de una estación</h3>';
  html += `<div class="variant-row"><label>Estación: <input type="text" id="station-input-${tab}" list="station-list" placeholder="Nombre o indicativo" autocomplete="off" value="${st ? esc(stationLabel(st)) : ''}"></label></div>`;
  html += `<h4 class="section-title">Tabla horaria · ${esc(st ? stationLabel(st) : 'sin estación')} · ${leadLabel(lb)}</h4>`;
  html += hourlyTableHtml(v, lb);
  host.innerHTML = html;
  wireVariant();
  const stIn = $(`station-input-${tab}`);
  if (stIn) stIn.addEventListener('change', e => {
    const s = [...state.stations.values()].find(x => stationLabel(x).toLowerCase() === e.target.value.trim().toLowerCase());
    if (s) { state.stationId = s.id; renderAll(); }
  });
  buildCharts(tab, v.id, lb);
}

function wireVariant() {
  const sel = $('temp-variant');
  if (sel) sel.addEventListener('change', () => { state.tempVariant = sel.value; renderVarTab('temp'); });
}

function renderSummary() {
  const host = $('summary-content');
  const lb = state.lb;
  const shown = ['temp', 'precip', 'wind', 'gust', 'dir'].map(tab => {
    const v = tab === 'temp' ? VAR_BY_ID.get(state.tempVariant) : VARS.find(x => x.tab === tab);
    return { tab, v, rank: rankModels(modelStats(v.id, lb)) };
  });
  const issues = new Set([...state.forecasts.values()].map(f => f.issued));
  let html = `<div class="tab-info"><h3>Resumen global · todas las estaciones · ${leadLabel(lb)}</h3></div>`;
  if (!shown.some(x => x.rank.length)) {
    host.innerHTML = html + noDataHtml();
    return;
  }
  const rows = shown.filter(x => x.rank.length).map(({ tab, v, rank }) => {
    const best = rank[0], worst = rank[rank.length - 1];
    return `<tr><td>${TAB_TITLES[tab].split(' (')[0]}</td><td class="cell-best">${esc(modelLabel(best[0]))} (${fmt(mae(best[1]), 2)} ${v.unit})</td>`
      + `<td class="cell-worst">${rank.length > 1 ? `${esc(modelLabel(worst[0]))} (${fmt(mae(worst[1]), 2)} ${v.unit})` : '—'}</td><td>${best[1].n}</td></tr>`;
  }).join('');
  html += `<div class="table-scroll"><table class="comparison-table"><thead><tr><th>Variable</th><th>Más cercano (MAE)</th><th>Más alejado (MAE)</th><th>Muestras</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  html += `<p class="empty-note">Temperatura mostrada con «${VAR_BY_ID.get(state.tempVariant).label}». Capturas de predicciones guardadas sin archivar: ${issues.size}.</p>`;
  const altRows = shown.map(({ tab, v }) => {
    const cells = ALT_BANDS.map(b => {
      const rank = rankModels(modelStats(v.id, lb, r => altBandOfRow(r) === b.id));
      if (!rank.length) return '<td>—</td>';
      const best = rank[0];
      const tied = rank.filter(([, s]) => Math.abs(mae(s) - mae(best[1])) < 1e-9);
      return `<td>${tied.map(([model, s]) => `${esc(modelLabel(model))} (${fmt(mae(s), 2)} ${v.unit}; n=${s.n})`).join('<br>')}</td>`;
    }).join('');
    return `<tr><td>${TAB_TITLES[tab].split(' (')[0]}</td>${cells}</tr>`;
  }).join('');
  html += '<h4 class="section-title">Resumen global por altitud de las estaciones</h4>';
  html += '<p class="empty-note">Modelo con menor error medio absoluto (MAE) por variable y tramo; n indica sus comparaciones. Se excluyen estaciones sin altitud o por debajo de 0 m. Los modelos pueden tener distinto número de muestras.</p>';
  html += `<div class="table-scroll"><table class="comparison-table"><thead><tr><th>Variable</th>${ALT_BANDS.map(b => `<th>${b.id}</th>`).join('')}</tr></thead><tbody>${altRows}</tbody></table></div>`;
  html += '<div class="charts-row"><div class="chart-box"><h4 class="section-title">Mejor modelo por estación (todas las variables)</h4><canvas id="summary-pie"></canvas></div></div>';
  host.innerHTML = html;

  destroyCharts('summary');
  if (typeof Chart === 'undefined') return;
  const total = new Map();
  for (const x of shown) {
    for (const [m, n] of stationBestCounts(x.v.id, lb)) total.set(m, (total.get(m) || 0) + n);
  }
  if (total.size) {
    const keys = [...total.keys()];
    state.charts['summary-pie'] = new Chart($('summary-pie'), {
      type: 'pie',
      data: { labels: keys.map(modelLabel), datasets: [{ data: keys.map(k => total.get(k)), backgroundColor: keys.map(modelColor), borderColor: '#0f0d0b' }] },
      options: { plugins: { legend: { labels: { color: '#cacaca' } } } }
    });
  }
}

function renderAll() {
  if (state.tab === 'summary') renderSummary();
  else renderVarTab(state.tab);
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `${tab}-tab`));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  renderAll();
}

function refreshStationList() {
  $('station-list').innerHTML = [...state.stations.values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    .map(s => `<option value="${esc(stationLabel(s))}"></option>`).join('');
  if (!state.stationId || !state.stations.has(state.stationId)) {
    const def = state.stations.get('0076') || [...state.stations.values()][0];
    state.stationId = def ? def.id : null;
  }
}

/* ---------- Exportar / importar ---------- */

function download(parts, name, type) {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');

function jsonChunks(arr, mapFn = x => x, size = 2000) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size).map(x => JSON.stringify(mapFn(x))).join(','));
  }
  return out.join(',');
}

const packArr = a => Array.from(a, x => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null));
const unpackArr = a => Float32Array.from(a, x => (x === null ? NaN : x));

function exportJson() {
  const pack = f => ({ ...f, elev: Number.isFinite(f.elev) ? f.elev : null, t2: packArr(f.t2), t850: packArr(f.t850), pr: packArr(f.pr), ws: packArr(f.ws), wg: packArr(f.wg), wd: packArr(f.wd) });
  const parts = [
    '{"version":1,"meta":', JSON.stringify({ lastCapture: state.meta.lastCapture, lastCaptureApprox: !!state.meta.lastCaptureApprox, lastObsT: state.meta.lastObsT }),
    ',"stations":[', jsonChunks([...state.stations.values()], s => ({ ...s, alt: Number.isFinite(s.alt) ? s.alt : null })),
    '],"archive":[', jsonChunks([...state.archive.values()]),
    '],"obs":[', jsonChunks([...state.obs.values()]),
    '],"forecasts":[', jsonChunks([...state.forecasts.values()], pack, 200),
    ']}'
  ];
  download(parts, `analisis_modelistica_${stamp()}.json`, 'application/json');
}

function exportCsv() {
  const lines = [['id', 'nombre', 'lat', 'lon', 'alt', 'modelo', 'variable', 'antelacion', ...ROW_FIELDS].join(',')];
  for (const r of state.rows) {
    const s = stationOf(r.id) || { name: '', lat: '', lon: '', alt: '' };
    lines.push([r.id, `"${String(s.name).replace(/"/g, '""')}"`, s.lat, s.lon, Number.isFinite(s.alt) ? s.alt : '', r.model, r.v, r.lb, ...ROW_FIELDS.map(f => +r[f].toFixed(4))].join(','));
  }
  download(['\ufeff', lines.join('\n')], `analisis_modelistica_estadisticas_${stamp()}.csv`, 'text/csv');
}

function parseCsvLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

async function importCsv(text) {
  if (!confirm('Los valores del CSV se SUMAN al archivo de errores. Si estos datos ya están en este navegador, se duplicarán. ¿Continuar?')) return false;
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean);
  const head = parseCsvLine(lines.shift());
  const idx = Object.fromEntries(head.map((h, i) => [h, i]));
  if (!('modelo' in idx) || !('variable' in idx)) throw new Error('CSV no reconocido.');
  const stations = new Map();
  const incoming = new Map();
  for (const line of lines) {
    const c = parseCsvLine(line);
    const id = c[idx.id];
    if (!stations.has(id) && !state.stations.has(id)) {
      stations.set(id, { id, name: c[idx.nombre], lat: +c[idx.lat], lon: +c[idx.lon], alt: c[idx.alt] === '' ? NaN : +c[idx.alt] });
    }
    const key = rowKey(id, c[idx.modelo], c[idx.variable], c[idx.antelacion]);
    const row = Object.assign(blankRow(), { k: key, id, model: c[idx.modelo], v: c[idx.variable], lb: c[idx.antelacion] });
    for (const f of ROW_FIELDS) row[f] = +c[idx[f]] || 0;
    incoming.set(key, row);
  }
  if (stations.size) { await putMany('stations', [...stations.values()]); stations.forEach((s, id) => state.stations.set(id, s)); }
  const merged = mergeMaps(state.archive, incoming);
  await putMany('archive', [...merged.values()]);
  state.archive = merged;
  return true;
}

async function importJson(text) {
  const d = JSON.parse(text);
  if (!d || !Array.isArray(d.forecasts)) throw new Error('JSON no reconocido.');
  const stations = (d.stations || []).map(s => ({ ...s, alt: s.alt === null ? NaN : s.alt }));
  const forecasts = d.forecasts.map(f => ({
    ...f, elev: f.elev === null ? NaN : f.elev,
    t2: unpackArr(f.t2), t850: unpackArr(f.t850), pr: unpackArr(f.pr), ws: unpackArr(f.ws), wg: unpackArr(f.wg), wd: unpackArr(f.wd)
  }));
  const archive = (d.archive || []).filter(a => {
    const cur = state.archive.get(a.k);
    return !cur || (a.n || 0) > cur.n;
  });
  await putMany('stations', stations);
  await putMany('obs', d.obs || []);
  await putMany('forecasts', forecasts);
  await putMany('archive', archive);
  const meta = d.meta || {};
  let latestCapture = Number.isFinite(state.meta.lastCapture) ? state.meta.lastCapture : 0;
  let approximate = !!state.meta.lastCaptureApprox;
  if (Number.isFinite(meta.lastCapture) && (meta.lastCapture > latestCapture
      || (meta.lastCapture === latestCapture && approximate && !meta.lastCaptureApprox))) {
    latestCapture = meta.lastCapture;
    approximate = !!meta.lastCaptureApprox;
  }
  for (const f of forecasts) {
    if (Number.isFinite(f.issued) && f.issued > latestCapture) {
      latestCapture = f.issued;
      approximate = true;
    }
  }
  let latestObs = Number.isFinite(state.meta.lastObsT) ? state.meta.lastObsT : 0;
  if (Number.isFinite(meta.lastObsT)) latestObs = Math.max(latestObs, meta.lastObsT);
  for (const o of d.obs || []) {
    if (Number.isFinite(o.t)) latestObs = Math.max(latestObs, o.t);
  }
  const importedMeta = [];
  if (latestCapture) importedMeta.push({ k: 'lastCapture', v: latestCapture }, { k: 'lastCaptureApprox', v: approximate });
  if (latestObs) importedMeta.push({ k: 'lastObsT', v: latestObs });
  await putMany('meta', importedMeta);
  await loadAll();
}

async function handleImport(file) {
  if (!file || state.busy) return;
  setBusy(true);
  try {
    setStatus(`Importando ${file.name}…`);
    const text = await file.text();
    const done = /\.csv$/i.test(file.name) ? await importCsv(text) : (await importJson(text), true);
    if (done) {
      refreshStationList();
      await recompute();
      setStatus('Importación completada.', 'success');
    } else setStatus('Importación cancelada.');
  } catch (e) {
    console.error(e);
    setStatus(`Error al importar: ${e.message}`, 'error');
  } finally {
    setBusy(false);
    $('import-file').value = '';
  }
}

/* ---------- Inicialización ---------- */

function initControls() {
  const saved = JSON.parse(localStorage.getItem('analysis.models') || 'null');
  $('models-select').innerHTML = '<span>Modelos a capturar (recomendado seleccionar solo 3 por captura, para no sobrecargar Open-Meteo API, con una pausa de 60 minutos entre capturas):</span>' + MODELS.map(m => {
    const on = saved ? saved.includes(m.key) : m.def;
    return `<label class="model-check"><input type="checkbox" data-model="${m.key}"${on ? ' checked' : ''}><span class="model-dot" style="background:${m.color}"></span>${m.label}</label>`;
  }).join('');
  $('models-select').addEventListener('change', () => {
    localStorage.setItem('analysis.models', JSON.stringify(selectedModels().map(m => m.key)));
  });

  $('lead-select').innerHTML = '<option value="all">Todas</option>' + LEAD_BUCKETS.map(b => `<option value="${b.id}">${b.id} h</option>`).join('');
  $('lead-select').addEventListener('change', e => { state.lb = e.target.value; renderAll(); });

  $('run-analysis-btn').addEventListener('click', () => run(true));
  $('evaluate-only-btn').addEventListener('click', () => run(false));
  $('export-json-btn').addEventListener('click', exportJson);
  $('export-csv-btn').addEventListener('click', exportCsv);
  $('import-btn').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', e => handleImport(e.target.files[0]));
  document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
}

document.addEventListener('DOMContentLoaded', async () => {
  initControls();
  try {
    state.db = await openDB();
    await loadAll();
    refreshStationList();
    await recompute();
    setStatus('Datos locales cargados.');
  } catch (e) {
    console.error(e);
    setStatus(`No se pudo abrir el almacenamiento local: ${e.message}`, 'error');
  }
});
