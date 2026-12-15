// Estaciones AEMET y aeropuertos sobre el mapa Leaflet creado en script_index.js (window.realtimeMap)
document.addEventListener('DOMContentLoaded', () => {
  const map = window.realtimeMap;
  if (!map) return;

  const AEMET_WORKER_URL = 'https://weatherdashboardv2.abusomfernandez.workers.dev/';
  const STATION_RETRY_INTERVAL = 30 * 1000;
  const STATION_REQUEST_TIMEOUT = 20 * 1000;
  const WIND_ARROWS = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];

  const AIRPORT_ICAOS = [
    'GCRR', 'GCFV', 'GCLP', 'GCTS', 'GCXO', 'GCGM', 'GCLA', 'GCHI',
    'LEBL', 'LELL', 'LEGE', 'LEDA', 'LERS', 'LESU', 'LEMH', 'LEPA', 'LEIB',
    'LECH', 'LEVC', 'LEAL', 'LEMI', 'LELC', 'GEML', 'LEAM', 'LEMG', 'LEJR',
    'LERT', 'LEGA', 'LEGR', 'LEMO', 'LEZL', 'LEBA', 'LEAB', 'LEBZ',
    'LEZG', 'LEHC', 'LETO', 'LEMD', 'LESA', 'LEVD', 'LESO', 'LEPP',
    'LEVT', 'LEBB', 'LEBG', 'LEXJ', 'LEAS', 'LELN', 'LECO', 'LEST',
    'LEVX', 'LPFR', 'LPPT', 'LPPR', 'LFMP', 'LFMK', 'LFBZ', 'LFBP', 'LFBT',
    'LFBO', 'LXGB'
  ];
  const AIRPORT_ICAO_SET = new Set(AIRPORT_ICAOS);
  const AIRPORT_PROXY_URL = 'https://metar-proxy.abusomfernandez.workers.dev/?url=';
  const AIRPORT_REFRESH_INTERVAL = 5 * 60 * 1000;
  const AIRPORT_REQUEST_TIMEOUT = 20 * 1000;
  const AIRPORT_COVER_NAMES = {
    FEW: 'Pocas nubes', SCT: 'Nubes dispersas', BKN: 'Muy nuboso',
    OVC: 'Cubierto', OVX: 'Cielo oscurecido', NSC: 'Sin nubes significativas',
    NCD: 'Sin nubes detectadas', SKC: 'Cielo despejado', CLR: 'Despejado',
    CAVOK: 'CAVOK'
  };

  const stationModeSelect = document.getElementById('station-mode-select');
  const stationStatus = document.getElementById('station-status');
  const stationStatusMessage = document.getElementById('station-status-message');
  const stationRetryBtn = document.getElementById('station-retry-btn');
  const airportsVisible = document.getElementById('airports-visible');
  const airportStatus = document.getElementById('airport-status');
  const airportStatusMessage = document.getElementById('airport-status-message');
  const airportRetryBtn = document.getElementById('airport-retry-btn');

  map.createPane('stationsPane').style.zIndex = 450;
  map.createPane('stationLabelsPane').style.zIndex = 460;
  map.createPane('airportsPane').style.zIndex = 470;

  // ---------- Utilidades ----------
  function escapeText(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  function isNum(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function getWindArrow(deg) {
    if (deg === null || deg === undefined || Number.isNaN(Number(deg))) return '';
    const normalized = ((Number(deg) % 360) + 360) % 360;
    return WIND_ARROWS[Math.round(normalized / 45) % 8];
  }

  function formatRainfall(value) {
    return isNum(value) ? String(Number(value.toFixed(2))) : String(value);
  }

  function formatLocalDate(isoString, timeZone, year = 'numeric') {
    if (!isoString) return 'Sin fecha';
    const parsed = new Date(isoString);
    if (Number.isNaN(parsed.getTime())) return isoString;
    return parsed.toLocaleString('es-ES', {
      timeZone, day: '2-digit', month: '2-digit', year,
      hour: '2-digit', minute: '2-digit', timeZoneName: 'short'
    });
  }

  function stationTimeZone(coordinates) {
    const [lon, lat] = coordinates;
    return lon >= -19 && lon <= -13 && lat >= 27 && lat <= 30 ? 'Atlantic/Canary' : 'Europe/Madrid';
  }

  // ---------- Estaciones AEMET ----------
  let currentStationMode = stationModeSelect ? stationModeSelect.value : 'none';
  let stationLoading = false;
  let stationRetryTimer = null;
  let stationLayer = null;
  let stationLatest = [];
  const stationHistory = new Map();

  function formatAge(ms) {
    const mins = Math.max(0, Math.round(ms / 60000));
    return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
  }

  function formatHoverPopup(props) {
    const altText = props.alt !== null && props.alt !== undefined ? `${Math.round(props.alt)} m` : 'Altitud N/D';
    const time = props.fecha ? new Date(props.fecha).getTime() : NaN;
    const ageText = Number.isNaN(time) ? '' : ` · actualizado hace ${formatAge(Date.now() - time)}`;
    return `<div class="station-hover-title">${escapeText(props.nombre)}</div>
      <div class="station-hover-alt">${altText}${ageText}</div>`;
  }

  function stationObservationFields(props, coordinates) {
    const has = value => value !== null && value !== undefined;
    const altText = has(props.alt) ? `${Math.round(props.alt)} m` : 'N/D';
    const tempText = has(props.temp) ? `${props.temp} °C` : 'N/D';
    const rainText = has(props.lluvia) ? `${formatRainfall(props.lluvia)} mm` : 'N/D';
    const windText = has(props.viento) ? `${props.viento} km/h` : 'N/D';
    const arrow = has(props.viento) ? getWindArrow(props.dirViento) : '';
    const fields = [
      ['Altitud', altText],
      ['Temp', tempText],
      ['Precipitación (1h)', rainText],
      ['Viento', windText, arrow]
    ];
    if (has(props.racha)) fields.push(['Racha máx', `${props.racha} km/h`]);
    if (has(props.humedad)) fields.push(['Humedad', `${Math.round(props.humedad)} %`]);
    if (has(props.presion)) fields.push(['Presión', `${props.presion} hPa`]);
    return { fields, dateText: formatLocalDate(props.fecha, stationTimeZone(coordinates)) };
  }

  function formatStationPopup(props, coordinates) {
    const { fields, dateText } = stationObservationFields(props, coordinates);

    return `
      <div class="station-popup-header">${escapeText(props.nombre)}</div>
      ${fields.map(([label, value, arrow]) => `<div class="station-popup-row">${label}: <strong>${escapeText(value)}</strong>${arrow ? ` <span class="station-wind-arrow">${arrow}</span>` : ''}</div>`).join('')}
      <div class="station-popup-date">${escapeText(dateText)} (hora local)</div>
      <button type="button" class="station-history-btn" data-station-key="${escapeText(props.stationKey)}">Ver 12 horas anteriores</button>
    `;
  }

  function stationRainTotal(records) {
    const rainRecords = records.filter(record => isNum(record.lluvia));
    return rainRecords.length ? rainRecords.reduce((sum, record) => sum + record.lluvia, 0) : null;
  }

  // Agrupa los registros del worker por estación: último dato + histórico ordenado
  function processStations(geojson) {
    stationHistory.clear();
    const latestByStation = new Map();

    for (const feat of geojson.features) {
      const coords = feat.geometry && feat.geometry.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const p = feat.properties || {};
      const stationKey = p.id || `${Number(coords[0]).toFixed(4)},${Number(coords[1]).toFixed(4)}`;
      const record = { ...p, time: Date.parse(p.fecha) || 0 };

      if (!stationHistory.has(stationKey)) stationHistory.set(stationKey, []);
      stationHistory.get(stationKey).push(record);

      const existing = latestByStation.get(stationKey);
      if (existing && record.time < existing.props.time) continue;
      latestByStation.set(stationKey, { coords, props: { ...p, time: record.time, stationKey } });
    }
    for (const records of stationHistory.values()) records.sort((a, b) => a.time - b.time);

    stationLatest = Array.from(latestByStation.values()).map(({ coords, props }) => {
      const rainTotal = stationRainTotal(stationHistory.get(props.stationKey));
      return {
        lat: coords[1],
        lon: coords[0],
        props: {
          ...props,
          tempLabel: props.temp !== null && props.temp !== undefined ? `${props.temp}°` : '',
          lluviaLabel: props.lluvia !== null && props.lluvia !== undefined ? formatRainfall(props.lluvia) : '',
          lluviaTotalLabel: rainTotal !== null ? formatRainfall(rainTotal) : '',
          vientoLabel: props.viento !== null && props.viento !== undefined ? `${props.viento}` : ''
        }
      };
    });
  }

  const stationCanvas = L.canvas({ pane: 'stationsPane' });

  function getLabelProperty(mode) {
    if (mode === 'temp') return 'tempLabel';
    if (mode === 'lluvia') return 'lluviaLabel';
    if (mode === 'lluvia-toda') return 'lluviaTotalLabel';
    if (mode === 'viento') return 'vientoLabel';
    return '';
  }

  function getLabelColor(mode) {
    if (mode === 'temp') return '#fbbf24';
    if (mode === 'lluvia' || mode === 'lluvia-toda') return '#38bdf8';
    if (mode === 'viento') return '#4ade80';
    return '#f4f4f5';
  }

  function bindStationPopups(layer, station) {
    layer.bindTooltip(() => formatHoverPopup(station.props), { direction: 'top', offset: [0, -6] });
    layer.bindPopup(() => formatStationPopup(station.props, [station.lon, station.lat]), { offset: [0, -2] });
  }

  function applyStationDisplayMode(mode) {
    currentStationMode = mode;
    if (stationLayer) {
      map.removeLayer(stationLayer);
      stationLayer = null;
    }
    if (mode === 'none' || !stationLatest.length) return;

    const layers = [];
    const labelProperty = getLabelProperty(mode);

    for (const station of stationLatest) {
      let layer;
      if (mode === 'dots') {
        layer = L.circleMarker([station.lat, station.lon], {
          renderer: stationCanvas, pane: 'stationsPane', radius: 5,
          fillColor: '#38bdf8', fillOpacity: 1, color: '#0f172a', weight: 1.5
        });
      } else {
        const label = station.props[labelProperty];
        if (!label) continue;
        const size = Math.round(2 * (7 + 1.8 * label.length));
        layer = L.marker([station.lat, station.lon], {
          pane: 'stationLabelsPane',
          icon: L.divIcon({
            className: 'station-dot-label',
            html: `<span style="color:${getLabelColor(mode)}">${escapeText(label)}</span>`,
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2]
          })
        });
      }
      bindStationPopups(layer, station);
      layers.push(layer);
    }
    stationLayer = L.layerGroup(layers).addTo(map);
  }

  async function loadAemetStations() {
    if (stationLoading) return;
    stationLoading = true;
    if (stationRetryTimer !== null) {
      clearTimeout(stationRetryTimer);
      stationRetryTimer = null;
    }
    stationStatus.hidden = false;
    stationStatusMessage.textContent = 'Cargando estaciones AEMET…';
    stationRetryBtn.disabled = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), STATION_REQUEST_TIMEOUT);
    try {
      const res = await fetch(AEMET_WORKER_URL, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const geojson = await res.json();
      if (!geojson || geojson.type !== 'FeatureCollection' || !Array.isArray(geojson.features) || !geojson.features.length) {
        throw new Error('No hay estaciones válidas en la respuesta');
      }
      processStations(geojson);
      applyStationDisplayMode(currentStationMode);
      stationStatus.hidden = true;
    } catch (err) {
      console.error('Error cargando estaciones AEMET:', err);
      stationStatusMessage.textContent = 'No se pudieron cargar las estaciones AEMET. Reintentando…';
      stationRetryTimer = setTimeout(loadAemetStations, STATION_RETRY_INTERVAL);
    } finally {
      clearTimeout(timeout);
      stationLoading = false;
      stationRetryBtn.disabled = false;
    }
  }

  stationRetryBtn.addEventListener('click', loadAemetStations);
  stationModeSelect.addEventListener('change', event => applyStationDisplayMode(event.target.value));

  // ---------- Modal histórico de la estación ----------
  let historyOverlay = null;

  function closeStationHistory() {
    if (historyOverlay) {
      historyOverlay.remove();
      historyOverlay = null;
    }
  }

  function formatClock(time, timeZone) {
    return new Date(time).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone });
  }

  function formatTick(value, range) {
    return range >= 10 ? value.toFixed(0) : value.toFixed(1);
  }

  function buildChart({ title, unit, records, timeZone, series, zeroBase }) {
    const values = series.flatMap(item => records.map(record => record[item.key])).filter(isNum);
    if (!values.length) {
      return `<div class="station-history-chart"><h3>${title}</h3><div class="station-history-empty">Sin datos</div></div>`;
    }

    const width = 800, height = 240;
    const margin = { left: 52, right: 16, top: 14, bottom: 32 };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const hasBars = series.some(item => item.kind === 'bar');
    const count = records.length;

    let min = Math.min(...values);
    let max = Math.max(...values);
    if (zeroBase) {
      min = 0;
      if (max <= 0) max = 1;
    } else {
      const pad = (max - min) * 0.1 || 1;
      min -= pad;
      max += pad;
    }
    const range = max - min;

    const xAt = index => hasBars
      ? margin.left + (index + 0.5) * plotWidth / count
      : margin.left + (count === 1 ? plotWidth / 2 : index * plotWidth / (count - 1));
    const yAt = value => margin.top + plotHeight - (value - min) / range * plotHeight;

    let svg = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeText(title)}">`;
    for (let tick = 0; tick <= 4; tick++) {
      const value = min + range * tick / 4;
      const y = yAt(value);
      svg += `<line x1="${margin.left}" x2="${width - margin.right}" y1="${y}" y2="${y}" stroke="#3d3808" stroke-width="1"/>`;
      svg += `<text x="${margin.left - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="#cacaca">${formatTick(value, range)}</text>`;
    }
    const labelStep = count > 13 ? 2 : 1;
    records.forEach((record, index) => {
      if (index % labelStep) return;
      svg += `<text x="${xAt(index)}" y="${height - 10}" text-anchor="middle" font-size="11" fill="#cacaca">${formatClock(record.time, timeZone)}</text>`;
    });

    for (const item of series) {
      if (item.kind === 'bar') {
        const barWidth = Math.max(4, plotWidth / count * 0.6);
        records.forEach((record, index) => {
          const value = record[item.key];
          if (!isNum(value)) return;
          const y = yAt(value);
          svg += `<rect x="${xAt(index) - barWidth / 2}" y="${y}" width="${barWidth}" height="${Math.max(0, yAt(0) - y)}" fill="${item.color}"><title>${formatClock(record.time, timeZone)}: ${value} ${unit}</title></rect>`;
        });
        continue;
      }
      let path = '';
      let drawing = false;
      records.forEach((record, index) => {
        const value = record[item.key];
        if (!isNum(value)) {
          drawing = false;
          return;
        }
        path += `${drawing ? 'L' : 'M'}${xAt(index).toFixed(1)},${yAt(value).toFixed(1)} `;
        drawing = true;
      });
      svg += `<path d="${path}" fill="none" stroke="${item.color}" stroke-width="2"/>`;
      records.forEach((record, index) => {
        const value = record[item.key];
        if (!isNum(value)) return;
        svg += `<circle cx="${xAt(index)}" cy="${yAt(value)}" r="3" fill="${item.color}"><title>${item.label} ${formatClock(record.time, timeZone)}: ${value} ${unit}</title></circle>`;
      });
    }
    svg += '</svg>';

    const legend = series.length > 1
      ? ' ' + series.map(item => `<span style="color:${item.color}">● ${item.label}</span>`).join(' ')
      : '';
    return `<div class="station-history-chart"><h3>${title} (${unit})${legend}</h3>${svg}</div>`;
  }

  function extreme(records, key, pick) {
    let best = null;
    for (const record of records) {
      if (!isNum(record[key])) continue;
      if (best === null || pick(record[key], best[key])) best = record;
    }
    return best;
  }

  function summaryCard(label, value, detail) {
    return `<div class="station-history-card"><span>${label}</span><strong>${value}</strong><small>${detail || '&nbsp;'}</small></div>`;
  }

  function openStationHistory(stationKey) {
    const records = stationHistory.get(stationKey);
    const station = stationLatest.find(item => item.props.stationKey === stationKey);
    if (!records || !records.length || !station) return;
    closeStationHistory();

    const timeZone = stationTimeZone([station.lon, station.lat]);
    const minTemp = extreme(records, 'temp', (a, b) => a < b);
    const maxTemp = extreme(records, 'temp', (a, b) => a > b);
    const maxGust = extreme(records, 'racha', (a, b) => a > b);
    const rainRecords = records.filter(record => isNum(record.lluvia));
    const rainTotal = stationRainTotal(records);
    const timeOf = record => (record ? `a las ${formatClock(record.time, timeZone)}` : '');

    const first = records[0];
    const last = records[records.length - 1];
    const summary = [
      summaryCard('Temperatura mínima', minTemp ? `${minTemp.temp} °C` : 'N/D', timeOf(minTemp)),
      summaryCard('Temperatura máxima', maxTemp ? `${maxTemp.temp} °C` : 'N/D', timeOf(maxTemp)),
      summaryCard('Racha de viento más fuerte', maxGust ? `${maxGust.racha} km/h` : 'N/D', timeOf(maxGust)),
      summaryCard('Precipitación acumulada', rainTotal !== null ? `${formatRainfall(rainTotal)} mm` : 'N/D',
        rainRecords.length ? `suma de ${rainRecords.length} observaciones` : '')
    ].join('');
    const { fields, dateText } = stationObservationFields(station.props, [station.lon, station.lat]);
    const latestCards = fields.map(([label, value, arrow]) => summaryCard(label, escapeText(`${value}${arrow ? ` ${arrow}` : ''}`), '')).join('')
      + summaryCard('Observación (hora local)', escapeText(dateText), '');

    const charts = [
      buildChart({ title: 'Temperatura', unit: '°C', records, timeZone,
        series: [{ key: 'temp', label: 'Temperatura', color: '#fbbf24' }] }),
      buildChart({ title: 'Precipitación', unit: 'mm', records, timeZone, zeroBase: true,
        series: [{ key: 'lluvia', label: 'Lluvia', color: '#38bdf8', kind: 'bar' }] }),
      buildChart({ title: 'Viento', unit: 'km/h', records, timeZone, zeroBase: true,
        series: [
          { key: 'viento', label: 'Viento medio', color: '#4ade80' },
          { key: 'racha', label: 'Racha máx.', color: '#ef7f1a' }
        ] }),
      buildChart({ title: 'Humedad', unit: '%', records, timeZone,
        series: [{ key: 'humedad', label: 'Humedad', color: '#a78bfa' }] }),
      buildChart({ title: 'Presión', unit: 'hPa', records, timeZone,
        series: [{ key: 'presion', label: 'Presión', color: '#f472b6' }] })
    ].join('');

    historyOverlay = document.createElement('div');
    historyOverlay.className = 'station-history-overlay';
    historyOverlay.innerHTML = `
      <div class="station-history-modal" role="dialog" aria-modal="true" aria-label="Histórico de ${escapeText(station.props.nombre)}">
        <div class="station-history-header">
          <h2>${escapeText(station.props.nombre)}</h2>
          <button type="button" class="station-history-close" aria-label="Cerrar">✕</button>
        </div>
        <div class="station-history-body">
          <div class="station-history-summary">${latestCards}</div>
          <hr class="station-history-separator">
          <h3 class="station-history-title">Historial desde ${escapeText(formatLocalDate(first.fecha, timeZone, '2-digit'))} hasta ${escapeText(formatLocalDate(last.fecha, timeZone))} · ${records.length} observaciones</h3>
          <div class="station-history-summary">${summary}</div>
          ${charts}
        </div>
      </div>`;
    historyOverlay.addEventListener('click', event => {
      if (event.target === historyOverlay) closeStationHistory();
    });
    historyOverlay.querySelector('.station-history-close').addEventListener('click', closeStationHistory);
    document.body.appendChild(historyOverlay);
  }

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeStationHistory();
  });

  map.on('popupopen', event => {
    const button = event.popup.getElement().querySelector('.station-history-btn');
    if (button) {
      button.addEventListener('click', () => openStationHistory(button.dataset.stationKey));
    }
  });

  // ---------- Aeropuertos ----------
  let airportRecords = null;
  let metarRecords = null;
  let airportDataLoading = false;
  let airportFeatures = new Map();
  const airportMarkers = new Map();
  const airportLayer = L.layerGroup();
  if (airportsVisible.checked) airportLayer.addTo(map);

  function airportTimeZone(icao) {
    if (icao.startsWith('GC')) return 'Atlantic/Canary';
    if (icao.startsWith('LP')) return 'Europe/Lisbon';
    if (icao.startsWith('LF')) return 'Europe/Paris';
    if (icao === 'LXGB') return 'Europe/Gibraltar';
    return 'Europe/Madrid';
  }

  function airportRow(label, value) {
    return `<div class="airport-popup-row">${escapeText(label)}: <strong>${escapeText(value)}</strong></div>`;
  }

  function decodeAirportWeather(rawWeather) {
    const descriptors = {
      FZ: 'congelante', TS: 'tormenta', SH: 'chubascos', BL: 'levantado por el viento',
      DR: 'ventisca baja', PR: 'parcial', BC: 'bancos de', MI: 'baja'
    };
    const phenomena = {
      DZ: 'llovizna', RA: 'lluvia', SN: 'nieve', SG: 'cinarra', PL: 'hielo granulado',
      GR: 'granizo', GS: 'granizo pequeño', BR: 'neblina', FG: 'niebla', FU: 'humo',
      VA: 'ceniza volcánica', DU: 'polvo', SA: 'arena', HZ: 'calima', PO: 'remolinos de polvo',
      SQ: 'turbonada', FC: 'tromba/tornado', SS: 'tormenta de arena', DS: 'tormenta de polvo'
    };
    return rawWeather.trim().split(/\s+/).map(token => {
      let remaining = token.toUpperCase();
      if (remaining === 'NSW') return `${token} (sin fenómenos significativos)`;
      const parts = [];
      if (remaining.startsWith('-') || remaining.startsWith('+')) {
        parts.push(remaining[0] === '-' ? 'ligera' : 'fuerte');
        remaining = remaining.slice(1);
      }
      if (remaining.startsWith('VC') || remaining.startsWith('RE')) {
        parts.push(remaining.startsWith('VC') ? 'en las proximidades' : 'reciente');
        remaining = remaining.slice(2);
      }
      while (remaining.length >= 2 && descriptors[remaining.slice(0, 2)]) {
        parts.push(descriptors[remaining.slice(0, 2)]);
        remaining = remaining.slice(2);
      }
      while (remaining.length >= 2 && phenomena[remaining.slice(0, 2)]) {
        parts.push(phenomena[remaining.slice(0, 2)]);
        remaining = remaining.slice(2);
      }
      if (remaining) parts.push(remaining);
      return parts.length ? `${token} (${parts.join(' ')})` : token;
    }).join(', ');
  }

  function airportVisibility(report, observation) {
    if (/\bCAVOK\b/.test(observation)) return '10 km o más (CAVOK)';
    const token = observation.split(/\s+/).find(part => /^\d{4}$/.test(part));
    if (token === '9999') return '10 km o más (9999)';
    if (token === '0000') return 'menos de 50 m (0000)';
    if (token) return `${Number(token)} m`;
    if (report.visib === null || report.visib === undefined || report.visib === '') return 'N/D';
    const value = String(report.visib);
    const miles = Number(value.replace('+', ''));
    if (!Number.isFinite(miles)) return `${value} SM`;
    const prefix = value.endsWith('+') ? 'más de ' : '';
    return `${prefix}${miles} SM (aprox. ${prefix}${(miles * 1.609344).toFixed(1)} km)`;
  }

  function formatAirportPopup(airport, report) {
    const name = airport.name || 'Aeropuerto';
    let html = `<div class="airport-popup-header">${escapeText(airport.icaoId)} · ${escapeText(name)}</div>`;
    html += airportRow('Elevación', Number.isFinite(airport.elev) ? `${airport.elev} m` : 'N/D');
    if (airport.iataId && airport.iataId !== '-') html += airportRow('IATA', airport.iataId);

    if (!report) {
      html += airportRow('METAR', 'No disponible');
    } else {
      const raw = typeof report.rawOb === 'string' ? report.rawOb.toUpperCase() : '';
      const observation = raw.split(/\b(?:TEMPO|BECMG|NOSIG|RMK)\b/)[0];
      const time = Number.isFinite(report.obsTime)
        ? new Date(report.obsTime * 1000)
        : report.reportTime ? new Date(report.reportTime) : null;
      const validTime = time && !Number.isNaN(time.getTime());
      html += airportRow('Observación local', validTime ? formatLocalDate(time.toISOString(), airportTimeZone(airport.icaoId)) : 'N/D');
      if (validTime) {
        html += airportRow('Observación UTC', `${time.toISOString().slice(0, 16).replace('T', ' ')} UTC`);
        if (Date.now() - time.getTime() > 2 * 60 * 60 * 1000) {
          html += '<div class="airport-popup-note">Aviso: observación de más de 2 horas.</div>';
        }
      }
      if (report.rawOb) html += `<div class="airport-popup-raw">${escapeText(report.rawOb)}</div>`;
      if (report.fltCat) html += airportRow('Categoría', report.fltCat);
      html += airportRow('Temperatura', Number.isFinite(report.temp) ? `${report.temp} °C` : 'N/D');
      html += airportRow('Punto de rocío', Number.isFinite(report.dewp) ? `${report.dewp} °C` : 'N/D');

      let wind = 'N/D';
      if (Number.isFinite(report.wspd)) {
        const direction = report.wdir === 'VRB' ? 'variable'
          : Number.isFinite(report.wdir) ? `${String(report.wdir).padStart(3, '0')}°` : 'dirección N/D';
        const arrow = Number.isFinite(report.wdir) && report.wspd > 0 ? `${getWindArrow(report.wdir)} ` : '';
        wind = `${arrow}${direction}, ${report.wspd} kt (${Math.round(report.wspd * 1.852)} km/h)`;
        if (Number.isFinite(report.wgst)) wind += `, rachas ${report.wgst} kt (${Math.round(report.wgst * 1.852)} km/h)`;
        const variation = observation.match(/\b(\d{3})V(\d{3})\b/);
        if (variation) wind += `, variable entre ${variation[1]}° y ${variation[2]}°`;
      }
      html += airportRow('Viento', wind);
      html += airportRow('Visibilidad', airportVisibility(report, observation));
      html += airportRow('Altímetro', Number.isFinite(report.altim) ? `${report.altim} hPa` : 'N/D');

      if (Array.isArray(report.clouds) && report.clouds.length) {
        for (const cloud of report.clouds) {
          const cover = typeof cloud.cover === 'string' ? cloud.cover : 'N/D';
          let description = `${cover}${AIRPORT_COVER_NAMES[cover] ? ` (${AIRPORT_COVER_NAMES[cover]})` : ''}`;
          if (Number.isFinite(cloud.base)) {
            description += ` · base ${cloud.base} ft AGL (${Math.round(cloud.base * 0.3048)} m AGL)`;
            const height = String(Math.round(cloud.base / 100)).padStart(3, '0');
            const type = observation.match(new RegExp(`\\b${cover}${height}(CB|TCU)\\b`));
            if (type) description += type[1] === 'CB' ? ' · cumulonimbos' : ' · torrecúmulos';
          }
          html += airportRow('Nubes', description);
        }
      } else {
        const sky = observation.match(/\b(CAVOK|NSC|NCD|SKC|CLR)\b/);
        if (sky) html += airportRow('Nubes', `${sky[1]} (${AIRPORT_COVER_NAMES[sky[1]]})`);
      }
      if (Number.isFinite(Number(report.vertVis)) && report.vertVis !== null && report.vertVis !== '') {
        const vvFt = Number(report.vertVis) * 100;
        html += airportRow('Visibilidad vertical', `${vvFt} ft (${Math.round(vvFt * 0.3048)} m)`);
      }
      if (report.wxString) html += airportRow('Fenómenos', decodeAirportWeather(report.wxString));

      const rvrPattern = /\bR(\d{2}[LCR]?)\/([MP]?)(\d{4})(?:V([MP]?)(\d{4}))?(FT)?([UDN])?\b/g;
      const limit = value => value === 'M' ? 'menos de ' : value === 'P' ? 'más de ' : '';
      const tendency = { U: 'mejora', D: 'empeora', N: 'sin cambios' };
      for (const match of observation.matchAll(rvrPattern)) {
        const [, runway, firstLimit, first, secondLimit, second, feet, trend] = match;
        const unit = feet ? 'ft' : 'm';
        let value = `${limit(firstLimit)}${Number(first)} ${unit}`;
        if (second) value += ` a ${limit(secondLimit)}${Number(second)} ${unit}`;
        if (trend) value += ` (${tendency[trend]})`;
        html += airportRow(`RVR ${runway}`, value);
      }
      const trend = raw.match(/\b(TEMPO|BECMG|NOSIG)\b[^]*?(?=\s+RMK\b|$)/);
      if (trend) html += airportRow('Tendencia METAR (sin descodificar)', trend[0].trim());
    }

    if (airport.freqs || (Array.isArray(airport.runways) && airport.runways.length)) html += '<hr>';
    if (airport.freqs) html += airportRow('Frecuencias publicadas por AviationWeather', airport.freqs);
    if (Array.isArray(airport.runways) && airport.runways.length) {
      const runways = airport.runways.map(runway => `${runway.id || 'N/D'}${runway.dimension ? ` (${runway.dimension} ft)` : ''}`);
      html += airportRow('Pistas', runways.join(', '));
    }
    html += '<div class="airport-popup-note">Consulta fuentes aeronáuticas oficiales para operar.</div>';
    return html;
  }

  async function fetchAirportProduct(item) {
    const target = new URL(`https://aviationweather.gov/api/data/${item}`);
    target.searchParams.set('ids', AIRPORT_ICAOS.join(','));
    target.searchParams.set('format', 'json');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), AIRPORT_REQUEST_TIMEOUT);
    try {
      const response = await fetch(`${AIRPORT_PROXY_URL}${encodeURIComponent(target.href)}`, { signal: controller.signal });
      if (response.status === 204) return [];
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('La respuesta no contiene una lista');
      return data.filter(record => record && AIRPORT_ICAO_SET.has(record.icaoId));
    } finally {
      clearTimeout(timeout);
    }
  }

  function hasAirportPosition(record) {
    return record && Number.isFinite(record.lat) && Number.isFinite(record.lon)
      && Math.abs(record.lat) <= 90 && Math.abs(record.lon) <= 180;
  }

  function updateAirportMarkers() {
    const airports = new Map((airportRecords || []).map(airport => [airport.icaoId, airport]));
    const reports = new Map();
    for (const report of metarRecords || []) {
      const previous = reports.get(report.icaoId);
      if (!previous || (report.obsTime || 0) > (previous.obsTime || 0)) reports.set(report.icaoId, report);
    }
    airportFeatures = new Map();
    for (const icao of AIRPORT_ICAOS) {
      const airport = airports.get(icao);
      const report = reports.get(icao);
      const position = hasAirportPosition(airport) ? airport : hasAirportPosition(report) ? report : null;
      if (!position) continue;
      const details = airport || { icaoId: icao, name: report.name, elev: report.elev };
      airportFeatures.set(icao, { airport: details, report });

      let marker = airportMarkers.get(icao);
      if (marker) {
        marker.setLatLng([position.lat, position.lon]);
      } else {
        marker = L.marker([position.lat, position.lon], {
          pane: 'airportsPane',
          icon: L.divIcon({ className: 'airport-marker', iconSize: [14, 14], iconAnchor: [7, 7] })
        });
        marker.bindTooltip(() => {
          const current = airportFeatures.get(icao);
          const elev = current.airport.elev ?? (current.report && current.report.elev);
          const altText = Number.isFinite(Number(elev)) && elev !== null ? `${Math.round(elev)} m` : 'Altitud N/D';
          const obs = current.report && Number(current.report.obsTime);
          let ageText = '';
          if (obs) {
            const mins = Math.max(0, Math.round((Date.now() / 1000 - obs) / 60));
            ageText = mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
            ageText = ` · actualizado hace ${ageText}`;
          }
          return `<div class="station-hover-title">${escapeText(icao)} · ${escapeText(current.airport.name || 'Aeropuerto')}</div>
            <div class="station-hover-alt">${altText}${ageText}</div>`;
        }, { direction: 'top', offset: [0, -8] });
        marker.bindPopup(() => {
          const current = airportFeatures.get(icao);
          return formatAirportPopup(current.airport, current.report);
        }, { className: 'airport-popup', maxWidth: 360 });
        airportMarkers.set(icao, marker);
        airportLayer.addLayer(marker);
      }
    }
    return AIRPORT_ICAOS.filter(icao => !airportFeatures.has(icao));
  }

  async function loadAirportData(refreshAirports = false) {
    if (airportDataLoading) return;
    airportDataLoading = true;
    airportRetryBtn.disabled = true;
    airportStatus.hidden = false;
    airportStatusMessage.textContent = 'Cargando aeropuertos y METAR…';
    const requests = [
      airportRecords === null || refreshAirports === true ? fetchAirportProduct('airport') : Promise.resolve(airportRecords),
      fetchAirportProduct('metar')
    ];
    const [airportsResult, metarsResult] = await Promise.allSettled(requests);
    const errors = [];
    if (airportsResult.status === 'fulfilled') {
      const airports = new Map((airportRecords || []).map(airport => [airport.icaoId, airport]));
      for (const airport of airportsResult.value) airports.set(airport.icaoId, airport);
      airportRecords = [...airports.values()];
    } else {
      console.error('Error cargando aeropuertos AviationWeather:', airportsResult.reason);
      errors.push(airportRecords ? 'Error al actualizar aeropuertos; se conservan los anteriores' : 'Error al cargar aeropuertos');
    }
    if (metarsResult.status === 'fulfilled') {
      metarRecords = metarsResult.value;
    } else {
      console.error('Error cargando METAR AviationWeather:', metarsResult.reason);
      errors.push(metarRecords ? 'Error al actualizar METAR; se conservan los anteriores' : 'Error al cargar METAR');
    }
    if (airportRecords !== null || metarRecords !== null) {
      try {
        const missing = updateAirportMarkers();
        if (missing.length) errors.push(`Sin ubicación: ${missing.join(', ')}`);
        if (metarsResult.status === 'fulfilled') {
          const available = new Set(metarRecords.map(report => report.icaoId));
          const withoutMetar = AIRPORT_ICAOS.filter(icao => airportFeatures.has(icao) && !available.has(icao));
          if (withoutMetar.length) errors.push(`Sin METAR: ${withoutMetar.join(', ')}`);
        }
      } catch (error) {
        console.error('Error al mostrar aeropuertos en el mapa:', error);
        errors.push('Error al mostrar aeropuertos en el mapa');
      }
    }
    airportStatusMessage.textContent = errors.join(' · ');
    airportStatus.hidden = !errors.length;
    airportRetryBtn.disabled = false;
    airportDataLoading = false;
  }

  airportsVisible.addEventListener('change', () => {
    if (airportsVisible.checked) airportLayer.addTo(map);
    else map.removeLayer(airportLayer);
  });
  airportRetryBtn.addEventListener('click', () => loadAirportData(true));

  loadAemetStations();
  loadAirportData();
  setInterval(() => loadAirportData(), AIRPORT_REFRESH_INTERVAL);
});
