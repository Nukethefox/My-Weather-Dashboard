// Selector radar / satélite Meteosat. El radar vive en script_index.js (window.realtimeRadar).
document.addEventListener('DOMContentLoaded', () => {
  const map = window.realtimeMap;
  const radar = window.realtimeRadar;
  if (!map || !radar) return;

  const WMS_URL = 'https://view.eumetsat.int/geoserver/wms';
  const FRAME_COUNT = 13; // 2 horas con pasos de 10 min
  const DEFAULT_STEP_MS = 10 * 60 * 1000;
  const REFRESH_INTERVAL = 5 * 60 * 1000;
  const SATELLITE_OPACITY = 0.85;

  const PRODUCTS = {
    satellite: { product: 'mtg_fd:ir105_hrfi', style: '' },
    'satellite-ir-colour': { product: 'mtg_fd:ir105_hrfi', style: 'mtg_fd:mtg_fd_ir105_hrfi_style_02' },
    'satellite-geocolour': { product: 'mtg_fd:rgb_geocolour', style: '' }
  };

  const overlaySelect = document.getElementById('overlay-mode-select');
  const speedSelect = document.getElementById('radar-animation-speed-select');
  const timestampEl = document.getElementById('radar-timestamp');
  const playBtn = document.getElementById('radar-play-btn');
  const prevBtn = document.getElementById('radar-prev-btn');
  const nextBtn = document.getElementById('radar-next-btn');
  const legendEl = document.querySelector('.realtime-map-legend');

  let session = 0;
  let frames = [];
  let position = 0;
  let timer = false;
  let loading = false;
  let cache = {};
  let current = null;
  let pending = null;
  let refreshTimer = null;

  function formatTime(ms) {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function delayFor(pos) {
    return pos === frames.length - 1 ? 2000 : Number(speedSelect.value) || 400;
  }

  function stopAnimation() {
    if (!timer) return false;
    clearTimeout(timer);
    timer = false;
    playBtn.innerHTML = '▶';
    return true;
  }

  function clearLayers(keepCurrent) {
    for (const pos in cache) {
      if (keepCurrent && cache[pos] === current) continue;
      map.removeLayer(cache[pos]);
      delete cache[pos];
    }
    if (!keepCurrent) {
      if (pending) map.removeLayer(pending);
      pending = null;
      current = null;
      loading = false;
    }
  }

  function createLayer(config, time) {
    return L.tileLayer.wms(WMS_URL, {
      layers: config.product,
      styles: config.style,
      format: 'image/png',
      transparent: true,
      version: '1.1.1',
      TIME: new Date(time).toISOString(),
      opacity: 0.001,
      maxZoom: 12,
      attribution: '<a href="https://www.eumetsat.int/" target="_blank" rel="noopener noreferrer">EUMETSAT</a>'
    });
  }

  function showFrame(pos, config) {
    if (loading || !frames.length) return;
    pos = ((pos % frames.length) + frames.length) % frames.length;
    timestampEl.textContent = formatTime(frames[pos]);
    const old = current;
    const mySession = session;

    if (cache[pos]) {
      if (old) old.setOpacity(0);
      cache[pos].setOpacity(SATELLITE_OPACITY);
      current = cache[pos];
      position = pos;
      if (timer) timer = setTimeout(playAnimation, delayFor(pos));
      return;
    }

    loading = true;
    const layer = createLayer(config, frames[pos]);
    pending = layer;
    layer.on('load', () => {
      if (mySession !== session) return;
      pending = null;
      layer.setOpacity(SATELLITE_OPACITY);
      if (old) old.setOpacity(0);
      cache[pos] = layer;
      current = layer;
      position = pos;
      loading = false;
      if (timer) timer = setTimeout(playAnimation, delayFor(pos));
    });
    layer.addTo(map);
  }

  let activeConfig = null;

  // Costas y fronteras (Natural Earth 50m) sobre el satélite
  const LINES_BASE = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/';
  const LINE_COLOR = '#e0d9ce';
  map.createPane('satelliteLinesPane').style.zIndex = 250;
  const linesRenderer = L.canvas({ pane: 'satelliteLinesPane' });
  const linesGroup = L.layerGroup();
  let linesRequested = false;

  async function loadLines() {
    if (linesRequested) return;
    linesRequested = true;
    const sources = [
      ['ne_50m_admin_0_boundary_lines_land.geojson', 0.8],
      ['ne_50m_coastline.geojson', 1.2]
    ];
    try {
      for (const [file, weight] of sources) {
        const response = await fetch(LINES_BASE + file);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        linesGroup.addLayer(L.geoJSON(await response.json(), {
          renderer: linesRenderer, pane: 'satelliteLinesPane', interactive: false,
          style: { color: LINE_COLOR, weight, opacity: 0.9, fill: false }
        }));
      }
    } catch (error) {
      console.error('Error cargando costas y fronteras:', error);
      linesRequested = false;
    }
  }

  function setLinesVisible(visible) {
    if (visible) {
      linesGroup.addTo(map);
      loadLines();
    } else {
      map.removeLayer(linesGroup);
    }
  }

  function playAnimation() {
    timer = true;
    playBtn.innerHTML = '⏸';
    showFrame(position + 1, activeConfig);
  }

  const satelliteController = {
    playPause() {
      if (!stopAnimation()) playAnimation();
    },
    step(direction) {
      stopAnimation();
      showFrame(position + direction, activeConfig);
    }
  };

  const idleController = { playPause() {}, step() {} };

  async function fetchFrames(config) {
    const response = await fetch(`${WMS_URL}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error('Respuesta WMS inválida');
    const layer = Array.from(xml.getElementsByTagNameNS('*', 'Layer')).find(element =>
      Array.from(element.children).some(child => child.localName === 'Name' && child.textContent === config.product)
    );
    const dimension = layer && Array.from(layer.children).find(child =>
      child.localName === 'Dimension' && child.getAttribute('name') === 'time'
    );
    if (!dimension) throw new Error('Sin dimensión temporal');
    const latest = Date.parse(dimension.getAttribute('default'));
    if (Number.isNaN(latest)) throw new Error('Sin fecha del último fotograma');
    const periodMatch = /\/PT(\d+)M\s*$/.exec(dimension.textContent.trim());
    const step = periodMatch ? Number(periodMatch[1]) * 60000 : DEFAULT_STEP_MS;
    return Array.from({ length: FRAME_COUNT }, (_, index) => latest - (FRAME_COUNT - 1 - index) * step);
  }

  async function loadSatellite(config, isRefresh) {
    const mySession = session;
    try {
      const newFrames = await fetchFrames(config);
      if (mySession !== session) return;
      if (isRefresh && frames.length && newFrames[newFrames.length - 1] === frames[frames.length - 1]) return;
      stopAnimation();
      clearLayers(false);
      frames = newFrames;
      position = frames.length - 1;
      showFrame(position, config);
    } catch (error) {
      console.error('Error cargando el satélite Meteosat:', error);
      if (mySession === session && !isRefresh) timestampEl.textContent = 'Error al cargar';
    }
  }

  function setControlsEnabled(enabled) {
    for (const button of [prevBtn, playBtn, nextBtn]) button.disabled = !enabled;
  }

  function applyMode() {
    const mode = overlaySelect.value;
    session++;
    stopAnimation();
    clearLayers(false);
    frames = [];
    clearInterval(refreshTimer);
    refreshTimer = null;
    const config = PRODUCTS[mode] || null;
    activeConfig = config;
    setLinesVisible(!!config);

    if (legendEl) legendEl.style.display = mode === 'radar' ? '' : 'none';

    if (mode === 'radar') {
      radar.setController(null);
      setControlsEnabled(true);
      radar.setEnabled(true);
    } else {
      radar.setEnabled(false);
      setControlsEnabled(!!config);
      if (config) {
        radar.setController(satelliteController);
        timestampEl.textContent = 'Cargando...';
        loadSatellite(config, false);
        refreshTimer = setInterval(() => loadSatellite(config, true), REFRESH_INTERVAL);
      } else {
        radar.setController(idleController);
        timestampEl.textContent = '--:--';
      }
    }
  }

  overlaySelect.addEventListener('change', applyMode);
  map.on('movestart', () => {
    if (!activeConfig) return;
    stopAnimation();
    clearLayers(true);
  });
});
