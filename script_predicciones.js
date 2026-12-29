const GEOLOCATION_OPTIONS = {
  enableHighAccuracy: false,
  maximumAge: 300000,
  timeout: 10000
};

function trimPastHours(data) {
  const hourly = data && data.hourly;
  if (!hourly || !Array.isArray(hourly.time)) return data;
  const offsetMs = (data.utc_offset_seconds || 0) * 1000;
  const now = Date.now();
  const first = hourly.time.findIndex(t => Date.parse(`${t}:00Z`) - offsetMs > now);
  if (first <= 0) return data;
  for (const key of Object.keys(hourly)) {
    if (Array.isArray(hourly[key])) hourly[key] = hourly[key].slice(first);
  }
  return data;
}

document.addEventListener('DOMContentLoaded', () => {
  const regionSelect = document.getElementById('region-select');
  const modelAvailabilityStatus = document.getElementById('model-availability-status');
  const modelsContainer = document.getElementById('models-container');
  const productSelect = document.getElementById('product-select');
  const prevTimeBtn = document.getElementById('prev-time-btn');
  const nextTimeBtn = document.getElementById('next-time-btn');
  const minus6TimeBtn = document.getElementById('minus6-time-btn');
  const plus6TimeBtn = document.getElementById('plus6-time-btn');
  const animateModelBtn = document.getElementById('animate-model-btn');
  const animationSpeedSelect = document.getElementById('animation-speed-select');
  const imageZoomToggle = document.getElementById('image-zoom-toggle');
  const IMAGE_ZOOM_FACTOR = 2.5;
  const forecastHourLabel = document.getElementById('forecast-hour-label');
  const imagesDisplayContainer = document.getElementById('images-display-container');
  const modelSelectorButtons = document.getElementById('model-selector-buttons');
  let activeModelId = null;
  const datePickerSelect = document.getElementById('date-picker-select');
  const hourPickerSlider = document.getElementById('hour-picker-slider');
  const sliderTicksLabels = document.getElementById('slider-ticks-labels');

  const modeSelect = document.getElementById('mode-select');

  let offsetFromNow = 1;
  let animationTimer = null;

  const MODE_DEFINITIONS = {
    europa: [
      { id: 'single', label: 'Modelo único' },
      { id: 'two', label: 'Dos modelos', count: 2 },
      { id: 'four', label: 'Cuatro modelos', count: 4 }
    ],
    peninsula: [
      { id: 'single', label: 'Modelo único' },
      { id: 'meso', label: 'Modelos mesoescala', count: 2 },
      { id: 'two-global', label: 'Dos modelos globales', count: 2 },
      { id: 'four-global', label: 'Cuatro modelos globales', count: 4 }
    ]
  };

  const COMPARE_SLOT_OPTIONS = {
    europa: [
      ['ecmwf_eu', 'ECMWF'], ['ecmwf_eu@aifs', 'ECMWF-AIFS'], ['gfs_eu', 'GFS'], ['ukmo_eu', 'UKMO'],
      ['arpege_eu', 'ARPEGE'], ['wrf_eu', 'WRF'], ['icon_eu_eu', 'ICON-EU']
    ],
    peninsula: [
      ['ecmwf', 'ECMWF'], ['ecmwf@aifs', 'ECMWF-AIFS'], ['gfs', 'GFS'], ['ukmo_hd', 'UKMO'],
      ['arpege', 'ARPEGE'], ['icon_eu', 'ICON-EU']
    ]
  };

  const COMPARE_DEFAULTS = {
    'europa:two': ['ecmwf_eu', 'gfs_eu'],
    'europa:four': ['ecmwf_eu', 'gfs_eu', 'arpege_eu', 'ukmo_eu'],
    'peninsula:meso': ['classic'],
    'peninsula:two-global': ['ecmwf', 'gfs'],
    'peninsula:four-global': ['ecmwf', 'gfs', 'ukmo_hd', 'arpege']
  };

  const MAP_PRESETS = {
    geop500: { region: 'europa', mode: 'two', product: 'geop500', slots: ['ecmwf_eu', 'gfs_eu'], variants: { ecmwf_eu: 'classic' } },
    t850: { region: 'europa', mode: 'two', product: 't850', slots: ['ecmwf_eu', 'gfs_eu'], variants: { ecmwf_eu: 'classic' } },
    'precip-meso': { region: 'peninsula', mode: 'meso', product: 'precip', slots: ['classic'], variants: { harmonie: 'iberia', aromeIFS: 'classic' } },
    'precip-global': { region: 'peninsula', mode: 'two-global', product: 'precip_acc', slots: ['ecmwf', 'arpege'], variants: { ecmwf: 'classic' } },
    harmonie: { region: 'peninsula', mode: 'single', product: 'precip', model: 'harmonie', variants: { harmonie: 'iberia' } }
  };

  const presetButtons = document.querySelectorAll('.preset-btn');

  const COMPARE_SLOT_LABELS = {
    2: ['Izquierda', 'Derecha'],
    4: ['Arriba izquierda', 'Arriba derecha', 'Abajo izquierda', 'Abajo derecha']
  };

  let compareMode = 'single';
  let compareSlots = [];
  const savedCompareSlots = {};
  let compareCardOffsets = [0, 0, 0, 0];

  function getCompareModeDefinition() {
    return (MODE_DEFINITIONS[regionSelect.value] || []).find(mode => mode.id === compareMode);
  }

  function resolveCompareModels(productKey) {
    const models = MODELS_CONFIG[regionSelect.value] || [];
    if (compareMode === 'meso') {
      const aromeId = getProductCode('aromeIFS', productKey) !== undefined ? 'aromeIFS' : 'arome25';
      return ['harmonie', aromeId].map(id => models.find(model => model.id === id)).filter(Boolean);
    }
    return compareSlots.map(token => models.find(model => model.id === token.split('@')[0])).filter(Boolean);
  }

  function getDisplayedModels() {
    const models = MODELS_CONFIG[regionSelect.value] || [];
    if (compareMode === 'single') {
      const model = models.find(item => item.id === activeModelId);
      return model ? [model] : [];
    }
    return resolveCompareModels(productSelect.value);
  }

  function getSelectedRun(model) {
    const runSelect = document.getElementById(`run-${model.id}`);
    return runSelect ? runSelect.value : getLatestAvailableRun(model);
  }

  function setModelVariant(modelId, variant) {
    const select = document.getElementById(`variant-${modelId}`);
    if (select && select.value !== variant) {
      select.value = variant;
      select.dispatchEvent(new Event('change'));
    }
  }

  function syncCompareVariants() {
    if (compareMode === 'single') return;
    if (compareMode === 'meso') {
      setModelVariant('aromeIFS', compareSlots[0]);
      return;
    }
    ['ecmwf', 'ecmwf_eu'].forEach(baseId => {
      if (compareSlots.includes(`${baseId}@aifs`)) setModelVariant(baseId, 'aifs');
      else if (compareSlots.includes(baseId)) setModelVariant(baseId, 'classic');
    });
  }

  function loadCompareSlots() {
    const key = `${regionSelect.value}:${compareMode}`;
    compareSlots = compareMode === 'single' ? [] : [...(savedCompareSlots[key] || COMPARE_DEFAULTS[key] || [])];
    compareCardOffsets = [0, 0, 0, 0];
  }

  function populateModeOptions(presetSlots) {
    const modes = MODE_DEFINITIONS[regionSelect.value] || [];
    if (!modes.some(mode => mode.id === compareMode)) compareMode = 'single';
    modeSelect.replaceChildren(...modes.map(mode => new Option(mode.label, mode.id)));
    modeSelect.value = compareMode;
    loadCompareSlots();
    if (presetSlots) compareSlots = [...presetSlots];
  }

  function updatePresetSelection() {
    presetButtons.forEach(button => {
      const preset = MAP_PRESETS[button.dataset.preset];
      const matches = preset.region === regionSelect.value &&
        preset.mode === compareMode &&
        preset.product === productSelect.value &&
        (preset.model ? activeModelId === preset.model :
          preset.slots.length === compareSlots.length && preset.slots.every((slot, index) => slot === compareSlots[index])) &&
        Object.entries(preset.variants).every(([modelId, variant]) => getModelVariant(modelId) === variant);
      button.setAttribute('aria-pressed', String(matches));
    });
  }

  function applyMapPreset(preset) {
    stopModelAnimation();
    const rebuildModels = regionSelect.value !== preset.region || !modelsContainer.children.length;
    regionSelect.value = preset.region;
    productSelect.value = preset.product;
    compareMode = preset.mode;
    if (preset.model) activeModelId = preset.model;
    modelSelectorButtons.replaceChildren();

    if (rebuildModels) {
      renderModelCheckboxes(preset.slots, preset.variants);
    } else {
      modeSelect.value = compareMode;
      loadCompareSlots();
      if (preset.slots) compareSlots = [...preset.slots];
      Object.entries(preset.variants).forEach(([modelId, variant]) => setModelVariant(modelId, variant));
      syncCompareVariants();
      renderModelButtons();
      updateImages();
    }
    detectRegionRuns(true);
  }

  function refreshCompareSlotOptions(wrap) {
    const selects = [...wrap.querySelectorAll('select')];
    selects.forEach((select, index) => {
      const usedElsewhere = new Set(
        selects.filter((_, other) => other !== index).map(other => other.value.split('@')[0])
      );
      [...select.options].forEach(option => {
        option.disabled = usedElsewhere.has(option.value.split('@')[0]);
      });
    });
  }

  function renderCompareSlots() {
    const key = `${regionSelect.value}:${compareMode}`;
    let wrap = modelSelectorButtons.querySelector('.compare-slots');
    if (wrap && wrap.dataset.key === key) return;

    modelSelectorButtons.innerHTML = '';
    wrap = document.createElement('div');
    wrap.className = 'compare-slots';
    wrap.dataset.key = key;

    const modeDefinition = getCompareModeDefinition();
    const labels = COMPARE_SLOT_LABELS[modeDefinition.count];
    const saveSlots = () => { savedCompareSlots[key] = [...compareSlots]; };

    labels.forEach((labelText, index) => {
      const slot = document.createElement('label');
      slot.className = 'compare-slot';
      const caption = document.createElement('span');
      caption.textContent = labelText;
      slot.appendChild(caption);

      if (compareMode === 'meso' && index === 0) {
        const fixed = document.createElement('strong');
        fixed.textContent = 'HARMONIE 2.5km';
        slot.appendChild(fixed);
        wrap.appendChild(slot);
        return;
      }

      const select = document.createElement('select');
      select.setAttribute('aria-label', labelText);
      const options = compareMode === 'meso'
        ? [['classic', 'AROME clásico 1.3km'], ['ifs', 'AROME-IFS 2.5km']]
        : COMPARE_SLOT_OPTIONS[regionSelect.value];
      options.forEach(([value, text]) => select.appendChild(new Option(text, value)));
      const slotIndex = compareMode === 'meso' ? 0 : index;
      select.value = compareSlots[slotIndex];
      select.addEventListener('change', () => {
        stopModelAnimation();
        compareSlots[slotIndex] = select.value;
        saveSlots();
        refreshCompareSlotOptions(wrap);
        syncCompareVariants();
        updatePresetSelection();
        updateImages();
      });
      slot.appendChild(select);
      wrap.appendChild(slot);
    });

    refreshCompareSlotOptions(wrap);
    modelSelectorButtons.appendChild(wrap);
  }

  const MODELS_CONFIG = {
    peninsula: [
      { id: 'ecmwf', name: 'ECMWF', defaultVariant: 'classic', variantOptions: { classic: '9 km', aifs: 'AIFS 25 km' }, variantLabel: 'Variante ECMWF', variantNames: { aifs: 'ECMWF AIFS 25km' }, variants: { classic: {}, aifs: {} }, runInterval: 6, delayHours: 7.25, delayHoursByRun: { 0: 7.25, 6: 7.25, 12: 7.25, 18: 7.25 }, maxHour: 360, step: 1 },
      { id: 'icon_eu', name: 'ICON-EU 7km', runInterval: 3, delayHours: 3, delayHoursByRun: { 0: 3, 3: 3, 6: 3, 9: 3, 12: 3, 15: 3, 18: 3, 21: 3 }, maxHour: 120, maxHoursByRun: { 0: 120, 3: 30, 6: 120, 9: 30, 12: 120, 15: 30, 18: 120, 21: 30 }, step: 1 },
      { id: 'ukmo_hd', name: 'UKMO HD 10km', runInterval: 6, delayHours: 5, delayHoursByRun: { 0: 5, 6: 5, 12: 4.5, 18: 5 }, maxHour: 168, maxHoursByRun: { 0: 168, 6: 66, 12: 168, 18: 66 }, step: 1 },
      { id: 'aromeIFS', name: 'AROME', defaultVariant: 'classic', runHoursByVariant: { classic: [0, 3, 6, 9, 12, 15, 18, 21] }, variants: { classic: { delayHours: 3.75, delayHoursByRun: { 0: 5.083, 6: 6.25, 12: 5.083, 18: 4.5 } }, ifs: { delayHours: 7.5 } }, maxHour: 51, runInterval: 6, step: 1 },
      { id: 'arome25', name: 'AROME 2.5km', runInterval: 6, delayHours: 5.083, delayHoursByRun: { 0: 5.083, 6: 6.25, 12: 5.083, 18: 6.25 }, maxHour: 51, step: 1 },
      { id: 'harmonie', name: 'HARMONIE 2.5km', defaultVariant: 'iberia', variantOptions: { iberia: 'Península', mediterraneo: 'Mediterráneo' }, variantLabel: 'Variante HARMONIE', variantNames: { mediterraneo: 'HARMONIE 2.5km Mediterráneo' }, variants: { iberia: {}, mediterraneo: {} }, runInterval: 6, delayHours: 4.5, maxHour: 48, step: 1 },
      { id: 'gfs', name: 'GFS 25km', runInterval: 6, delayHours: 5.5, maxHour: 384, step: 3 },
      { id: 'arpege', name: 'ARPEGE 10km', runInterval: 6, delayHours: 5, delayHoursByRun: { 0: 5, 6: 6.083, 12: 4.5, 18: 5 }, maxHour: 114, maxHoursByRun: { 0: 102, 6: 102, 12: 114, 18: 102 }, step: 1 }
    ],
    europa: [
      { id: 'ecmwf_eu', name: 'ECMWF 25km', defaultVariant: 'classic', variantOptions: { classic: 'Clásico 25 km', aifs: 'AIFS 25 km' }, variantLabel: 'Variante ECMWF', variantNames: { aifs: 'ECMWF AIFS 25km' }, variants: { classic: {}, aifs: {} }, runInterval: 6, delayHours: 7.25, delayHoursByRun: { 0: 7.25, 6: 7.25, 12: 7.25, 18: 7.25 }, maxHour: 360, step: 3 },
      { id: 'gfs_eu', name: 'GFS 25km', runInterval: 6, delayHours: 5.5, maxHour: 384, step: 6 },
      { id: 'ukmo_eu', name: 'UKMO 10km', runInterval: 6, delayHours: 5, maxHour: 168, maxHoursByRun: { 0: 168, 6: 60, 12: 168, 18: 60 }, step: 12 },
      { id: 'arpege_eu', name: 'ARPEGE 25km', runInterval: 6, delayHours: 6, maxHour: 114, maxHoursByRun: { 0: 102, 6: 102, 12: 114, 18: 102 }, step: 3 },
      { id: 'wrf_eu', name: 'WRF 10km', runInterval: 6, delayHours: 5, delayHoursByRun: { 0: 5, 6: 5, 12: 5, 18: 5 }, maxHour: 120, step: 1 },
      { id: 'icon_eu_eu', name: 'ICON-EU 7km', runInterval: 3, delayHours: 3.5, delayHoursByRun: { 0: 3.5, 3: 3.5, 6: 3.5, 9: 3.5, 12: 3.5, 15: 3.5, 18: 3.5, 21: 3.5 }, maxHour: 120, maxHoursByRun: { 0: 120, 3: 30, 6: 120, 9: 30, 12: 120, 15: 30, 18: 120, 21: 30 }, step: 1 }
    ]
  };

  const RUN_RANK_COLORS = [
    { background: '#339128', accent: '#198c11' },
    { background: '#811a08', accent: '#c6170e' },
    { background: '#b01a9e', accent: '#b40eae' },
    { background: '#0e346d', accent: '#1d2992' }
  ];
  const RUN_AGE_LIMITS_HOURS = [12, 18, 24];

  function getModelVariant(modelId) {
    const model = [...MODELS_CONFIG.peninsula, ...MODELS_CONFIG.europa].find(item => item.id === modelId);
    return document.getElementById(`variant-${modelId}`)?.value ?? model?.defaultVariant;
  }

  function getModelDisplayName(model) {
    if (model.id === 'aromeIFS') {
      return getModelVariant(model.id) === 'ifs' ? 'AROME-IFS 2.5km' : 'AROME clásico 1.3km';
    }
    return model.variantNames?.[getModelVariant(model.id)] ?? model.name;
  }

  function getModelDelayHours(model, runHourUtc) {
    const variantConfig = model.variants?.[getModelVariant(model.id)];
    return variantConfig?.delayHoursByRun?.[runHourUtc]
      ?? variantConfig?.delayHours
      ?? model.delayHoursByRun?.[runHourUtc]
      ?? model.delayHours;
  }

  function getModelRunHours(model) {
    return model.runHoursByVariant?.[getModelVariant(model.id)] ?? null;
  }

  function getPreviousModelRunDate(model, runDate) {
    const previousDate = new Date(runDate);
    const runHours = getModelRunHours(model);
    if (!runHours) {
      previousDate.setUTCHours(previousDate.getUTCHours() - model.runInterval);
      return previousDate;
    }

    const previousHour = runHours.filter(hour => hour < runDate.getUTCHours()).at(-1);
    if (previousHour === undefined) {
      previousDate.setUTCDate(previousDate.getUTCDate() - 1);
      previousDate.setUTCHours(runHours[runHours.length - 1]);
    } else {
      previousDate.setUTCHours(previousHour);
    }
    return previousDate;
  }

  function getNextModelRunDate(model, runDate) {
    const nextDate = new Date(runDate);
    const runHours = getModelRunHours(model);
    if (!runHours) {
      nextDate.setUTCHours(nextDate.getUTCHours() + model.runInterval);
      return nextDate;
    }

    const nextHour = runHours.find(hour => hour > runDate.getUTCHours());
    if (nextHour === undefined) {
      nextDate.setUTCDate(nextDate.getUTCDate() + 1);
      nextDate.setUTCHours(runHours[0]);
    } else {
      nextDate.setUTCHours(nextHour);
    }
    return nextDate;
  }

  function updateModelFreshnessInfo(model) {
    const runSelect = document.getElementById(`run-${model.id}`);
    const info = runSelect?.parentElement?.querySelector('.model-update-info');
    if (!runSelect || !info || !runSelect.value) return;

    const runStr = runSelect.value;
    const runDate = new Date(Date.UTC(
      Number(runStr.slice(0, 4)),
      Number(runStr.slice(4, 6)) - 1,
      Number(runStr.slice(6, 8)),
      Number(runStr.slice(8, 10))
    ));
    const now = new Date();
    const ageMinutes = Math.max(0, Math.floor((now.getTime() - runDate.getTime()) / 60000));
    const ageHours = Math.floor(ageMinutes / 60);
    const remainingMinutes = ageMinutes % 60;
    const productKey = productSelect.value;
    const cachedVerification = modelRunVerification.get(getVerificationCacheKey(model, productKey));
    const supportsProduct = getProductCode(model.id, productKey) !== undefined;
    const verification = !supportsProduct
      ? { state: 'unsupported' }
      : cachedVerification || { state: 'unchecked' };

    const ageLabel = document.createElement('span');
    ageLabel.textContent = `Salida con los datos de hace ${ageHours} h ${remainingMinutes} min`;
    const freshnessLabel = document.createElement('span');
    freshnessLabel.className = `model-freshness-${verification.state}`;
    const preparingRunHour = verification.preparingRun?.slice(8, 10);
    const verifiedRunHour = verification.verifiedRun?.slice(8, 10) ?? '';
    const completeLimit = verification.verifiedRun
      ? getModelLimitDate(getModelMaxHour(model, Number(verifiedRunHour)), verification.verifiedRun)
      : '';
    const statusLabels = {
      checking: 'Comprobando ciclo...',
      current: model.id === 'harmonie'
        ? `Ciclo ${verifiedRunHour}Z publicado (hasta ${completeLimit})`
        : `Ciclo ${verifiedRunHour}Z completo (hasta ${completeLimit})`,
      processing: `Último ciclo disponible ${verifiedRunHour}Z; procesando ciclo ${preparingRunHour ?? ''}Z`,
      partial: `Ciclo ${verifiedRunHour}Z parcialmente disponible (hasta ${verification.verifiedRun ? getModelLimitDate(getEffectiveMaxHour(model, verification.verifiedRun), verification.verifiedRun) : ''}), anterior no disponible`,
      unavailable: 'No se pudo verificar el ciclo',
      unchecked: 'Ciclo sin comprobar',
      unsupported: 'Producto no disponible para este modelo'
    };
    freshnessLabel.textContent = statusLabels[verification.state] || statusLabels.checking;
    if (verification.state === 'current') {
      const nextRun = getNextModelRunDate(model, new Date(Date.UTC(
        Number(verification.verifiedRun.slice(0, 4)),
        Number(verification.verifiedRun.slice(4, 6)) - 1,
        Number(verification.verifiedRun.slice(6, 8)),
        Number(verification.verifiedRun.slice(8, 10))
      )));
      const delayMs = getModelDelayHours(model, nextRun.getUTCHours()) * 3600000;
      const remainingMin = Math.ceil((nextRun.getTime() + delayMs - now.getTime()) / 60000);
      if (model.id === 'harmonie') {
        freshnessLabel.textContent += remainingMin > 0
          ? `. Primera comprobación del siguiente ciclo a las ${formatUtcTime(new Date(nextRun.getTime() + delayMs))}`
          : '. Siguiente ciclo aún no publicado';
      } else {
        freshnessLabel.textContent += remainingMin > 0
          ? `. Siguiente disponible en ~${Math.floor(remainingMin / 60)}h ${remainingMin % 60}min`
          : '. Siguiente disponible en breve';
      }
    }
    if (model.id === 'harmonie' && verification.state !== 'unsupported') {
      const nextCheck = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 1, 30));
      while (nextCheck <= now) nextCheck.setUTCHours(nextCheck.getUTCHours() + 3);
      const remainingMin = Math.ceil((nextCheck.getTime() - now.getTime()) / 60000);
      freshnessLabel.textContent += `. Próxima comprobación programada en ~${Math.floor(remainingMin / 60)}h ${String(remainingMin % 60).padStart(2, '0')}min`;
    }
    info.replaceChildren(ageLabel, document.createElement('br'), freshnessLabel);
  }

  function formatUtcTime(date) {
    return `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}Z`;
  }

  function getModelMaxHour(model, runHourUtc) {
    return model.maxHoursByRun?.[runHourUtc] ?? model.maxHour;
  }

  function getRunAgeColors(runStr) {
    const runTime = Date.UTC(
      Number(runStr.slice(0, 4)),
      Number(runStr.slice(4, 6)) - 1,
      Number(runStr.slice(6, 8)),
      Number(runStr.slice(8, 10))
    );
    const ageHours = (Date.now() - runTime) / 3600000;
    const index = RUN_AGE_LIMITS_HOURS.findIndex(limit => ageHours < limit);
    return RUN_RANK_COLORS[index === -1 ? RUN_RANK_COLORS.length - 1 : index];
  }

  function updateModelOptionRunColor() {
    (MODELS_CONFIG[regionSelect.value] || []).forEach(model => {
      const runSelect = document.getElementById(`run-${model.id}`);
      const wrapper = runSelect?.closest('.model-option');
      if (wrapper && runSelect.value) {
        wrapper.style.setProperty('--model-run-background', getRunAgeColors(runSelect.value).background);
      }
    });
    updateForecastSliderRange();
  }

  function updateForecastSliderRange() {
    if (!hourPickerSlider) return;

    const displayed = getDisplayedModels().filter(model =>
      compareMode === 'single' || getProductCode(model.id, productSelect.value) !== undefined
    );

    let limiting = null;
    displayed.forEach(model => {
      const runStr = getSelectedRun(model);
      if (!runStr) return;
      const remainingForecastHours = getEffectiveMaxHour(model, runStr) - Math.floor(getRunElapsedHours(runStr));
      const maxSliderValue = Math.max(0, Math.min(239, remainingForecastHours - 1));
      if (!limiting || maxSliderValue < limiting.maxSliderValue) limiting = { maxSliderValue, runStr };
    });

    if (!limiting) {
      hourPickerSlider.style.setProperty('--forecast-limit-percent', '100%');
      hourPickerSlider.style.setProperty('--forecast-limit-color', '#38bdf8');
      return;
    }

    const { maxSliderValue, runStr } = limiting;
    const limitPercent = (maxSliderValue / 239) * 100;
    const colors = getRunAgeColors(runStr);

    hourPickerSlider.dataset.runHour = runStr.slice(8, 10);
    hourPickerSlider.style.setProperty('--forecast-limit-percent', `${limitPercent}%`);
    hourPickerSlider.style.setProperty('--forecast-limit-color', colors?.accent || '#38bdf8');
  }

  let runDetectionGeneration = 0;
  let lastRunDetectionAt = 0;
  const modelRunVerification = new Map();
  const modelRunVerificationInFlight = new Map();
  const RUN_DETECTION_INTERVAL_MS = 15 * 60 * 1000;
  const INACTIVITY_RECHECK_MS = 10 * 60 * 1000;

  function formatRunString(date) {
    return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}${String(date.getUTCHours()).padStart(2, '0')}`;
  }

  let harmonieRun = null;

  async function loadHarmonieManifest() {
    try {
      const response = await fetch(`harmonie-index.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const manifest = await response.json();
      if (manifest.model !== 'HARMONIE' || !/^\d{10}$/.test(manifest.run)) throw new Error('Manifiesto no válido');
      harmonieRun = manifest.run;
      return true;
    } catch (error) {
      console.warn('No se pudo leer el manifiesto de HARMONIE:', error);
      return false;
    }
  }

  function getRunCandidates(model, count = 5) {
    if (model.id === 'harmonie' && harmonieRun) return [harmonieRun];
    const now = new Date();
    const candidate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const runHours = getModelRunHours(model);
    if (runHours) {
      const currentRunHour = runHours.filter(hour => hour <= now.getUTCHours()).at(-1);
      if (currentRunHour === undefined) {
        candidate.setUTCDate(candidate.getUTCDate() - 1);
        candidate.setUTCHours(runHours[runHours.length - 1]);
      } else {
        candidate.setUTCHours(currentRunHour);
      }
    } else {
      candidate.setUTCHours(Math.floor(now.getUTCHours() / model.runInterval) * model.runInterval);
    }

    return Array.from({ length: count }, () => {
      const runStr = formatRunString(candidate);
      candidate.setTime(getPreviousModelRunDate(model, candidate).getTime());
      return runStr;
    });
  }

  function getVerificationCacheKey(model, productKey) {
    if (model.id === 'harmonie') return model.id;
    const latestCandidate = getRunCandidates(model, 1)[0] || '';
    return `${model.id}:${getModelVariant(model.id) || ''}:${productKey}:${latestCandidate}`;
  }

  function probeImageOnce(url) {
    return new Promise(resolve => {
      const image = new Image();
      const timeout = setTimeout(() => finish('error'), 5000);
      const finish = result => {
        clearTimeout(timeout);
        image.onload = null;
        image.onerror = null;
        resolve(result);
      };

      image.onload = () => finish('ok');
      image.onerror = () => finish('missing');
      image.src = `${url}${url.includes('?') ? '&' : '?'}run-check=${Date.now()}`;
    });
  }

  async function probeImage(url) {
    const result = await probeImageOnce(url);
    return result === 'error' ? probeImageOnce(url) : result;
  }

  function refreshRunOptions(model, verifiedRun) {
    const runSelect = document.getElementById(`run-${model.id}`);
    if (!runSelect) return;

    const manuallySelectedRun = runSelect.dataset.userSelected === 'true' ? runSelect.value : null;
    const runDate = new Date(Date.UTC(
      Number(verifiedRun.slice(0, 4)),
      Number(verifiedRun.slice(4, 6)) - 1,
      Number(verifiedRun.slice(6, 8)),
      Number(verifiedRun.slice(8, 10))
    ));
    const runs = [];

    for (let index = 0; index < (model.id === 'harmonie' ? 1 : 4); index++) {
      const value = formatRunString(runDate);
      runs.push({ value, label: `${value.slice(6, 8)}/${value.slice(4, 6)} ${value.slice(8, 10)}Z` });
      runDate.setTime(getPreviousModelRunDate(model, runDate).getTime());
    }

    if (manuallySelectedRun && !runs.some(run => run.value === manuallySelectedRun)) {
      runs.push({
        value: manuallySelectedRun,
        label: `${manuallySelectedRun.slice(6, 8)}/${manuallySelectedRun.slice(4, 6)} ${manuallySelectedRun.slice(8, 10)}Z`
      });
    }

    runSelect.replaceChildren(...runs.map(run => new Option(run.label, run.value)));
    runSelect.value = manuallySelectedRun || verifiedRun;
    updateModelOptionRunColor(model);
  }

  function getRunElapsedHoursFloor(runStr) {
    const runDate = Date.UTC(
      Number(runStr.slice(0, 4)),
      Number(runStr.slice(4, 6)) - 1,
      Number(runStr.slice(6, 8)),
      Number(runStr.slice(8, 10))
    );
    return Math.floor((Date.now() - runDate) / 3600000);
  }

  function getVerificationHours(model, productKey, runStr) {
    const runHourUtc = Number(runStr.slice(8, 10));
    const verificationMaxHour = (model.id === 'ecmwf' || model.id === 'ecmwf_eu') &&
      getModelVariant(model.id) !== 'aifs' &&
      (runHourUtc === 6 || runHourUtc === 18)
      ? 144
      : getModelMaxHour(model, runHourUtc);
    const hours = getValidForecastHours(model, productKey, runHourUtc, verificationMaxHour);
    if (!hours.length) return null;

    const firstUseful = hours.findIndex(hour => hour >= getRunElapsedHoursFloor(runStr) + 1);
    if (firstUseful === -1) return null;
    return hours.slice(firstUseful);
  }

  function probeRunHour(model, runStr, productKey, forecastHour) {
    const url = buildImageUrl(model.id, runStr, productKey, model, forecastHour);
    return url ? probeImage(url) : Promise.resolve('error');
  }

  async function findLastAvailableHour(model, runStr, productKey, hours) {
    let low = 0;
    let high = hours.length - 1;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      const result = await probeRunHour(model, runStr, productKey, hours[middle]);
      if (result === 'ok') low = middle;
      else if (result === 'missing') high = middle;
      else break;
    }
    return hours[low];
  }

  async function runModelVerification(model, productKey) {
    if (model.id === 'harmonie') {
      const loaded = await loadHarmonieManifest();
      return loaded
        ? { state: 'current', verifiedRun: harmonieRun, checkedAt: Date.now() }
        : { state: 'unavailable', checkedAt: Date.now() };
    }
    const candidates = getRunCandidates(model, 3);
    for (let index = 0; index < candidates.length; index++) {
      const runStr = candidates[index];
      const hours = getVerificationHours(model, productKey, runStr);
      if (!hours) continue;

      const first = hours[0];
      const last = hours.at(-1);
      const [firstResult, lastResult] = first === last
        ? await probeRunHour(model, runStr, productKey, first).then(result => [result, result])
        : await Promise.all([
          probeRunHour(model, runStr, productKey, first),
          probeRunHour(model, runStr, productKey, last)
        ]);

      if (firstResult === 'error' || lastResult === 'error') {
        return { state: 'unavailable', checkedAt: Date.now() };
      }
      if (lastResult === 'ok') {
        return { state: 'current', verifiedRun: runStr, checkedAt: Date.now() };
      }
      if (firstResult === 'missing') continue;

      const previousRun = candidates[index + 1];
      const previousHours = previousRun ? getVerificationHours(model, productKey, previousRun) : null;
      if (previousHours) {
        const previousResult = await probeRunHour(model, previousRun, productKey, previousHours[0]);
        if (previousResult === 'ok') {
          return { state: 'processing', verifiedRun: previousRun, preparingRun: runStr, checkedAt: Date.now() };
        }
        if (previousResult === 'error') {
          return { state: 'unavailable', checkedAt: Date.now() };
        }
      }

      return {
        state: 'partial',
        verifiedRun: runStr,
        lastAvailableHour: await findLastAvailableHour(model, runStr, productKey, hours),
        checkedAt: Date.now()
      };
    }

    return { state: 'unavailable', checkedAt: Date.now() };
  }

  async function verifyModelRun(model, generation, productKey, force = false) {
    if (generation !== runDetectionGeneration) return;
    if (!getProductCode(model.id, productKey)) return;

    const checkedVariant = getModelVariant(model.id);
    const cacheKey = getVerificationCacheKey(model, productKey);
    const cachedResult = modelRunVerification.get(cacheKey);
    if (!force && cachedResult?.checkedAt && cachedResult.state !== 'unavailable' && Date.now() - cachedResult.checkedAt < RUN_DETECTION_INTERVAL_MS) {
      applyModelRunVerification(model, productKey, generation, cachedResult);
      return;
    }

    let verificationPromise = modelRunVerificationInFlight.get(cacheKey);
    if (!verificationPromise) {
      if (!cachedResult) modelRunVerification.set(cacheKey, { state: 'checking', checkedAt: 0 });
      updateModelFreshnessInfo(model);
      verificationPromise = runModelVerification(model, productKey);
      modelRunVerificationInFlight.set(cacheKey, verificationPromise);
    }

    try {
      const verification = await verificationPromise;
      modelRunVerification.set(cacheKey, verification);
      if (getModelVariant(model.id) !== checkedVariant) return;
      applyModelRunVerification(model, productKey, generation, verification);
    } finally {
      if (modelRunVerificationInFlight.get(cacheKey) === verificationPromise) {
        modelRunVerificationInFlight.delete(cacheKey);
      }
    }
  }

  function applyModelRunVerification(model, productKey, generation, verification) {
    if (generation !== runDetectionGeneration || productKey !== productSelect.value) return;

    const runSelect = document.getElementById(`run-${model.id}`);
    const previousRun = runSelect?.value;
    if (verification.verifiedRun) {
      refreshRunOptions(model, verification.verifiedRun);
    }
    updateModelFreshnessInfo(model);
    renderModelButtons();
    if (getDisplayedModels().some(item => item.id === model.id)) {
      updateForecastSliderRange();
      if (runSelect?.value !== previousRun || verification.state === 'partial') updateImages();
    }
  }

  function verifyAllModels(force = false) {
    const models = MODELS_CONFIG[regionSelect.value] || [];
    const productKey = productSelect.value;
    const productName = productSelect.options[productSelect.selectedIndex]?.textContent?.trim() || 'producto';
    const generation = ++runDetectionGeneration;
    lastRunDetectionAt = Date.now();

    const displayedIds = new Set(getDisplayedModels().map(item => item.id));
    const queue = [...models].sort((a, b) => displayedIds.has(b.id) - displayedIds.has(a.id));
    models.forEach(updateModelFreshnessInfo);
    if (modelAvailabilityStatus) {
      modelAvailabilityStatus.textContent = `Comprobando ${productName.toLowerCase()} en todos los modelos...`;
    }

    const worker = async () => {
      while (queue.length && generation === runDetectionGeneration) {
        await verifyModelRun(queue.shift(), generation, productKey, force);
      }
    };
    Promise.all([worker(), worker(), worker()]).then(() => {
      if (generation === runDetectionGeneration && modelAvailabilityStatus) {
        modelAvailabilityStatus.textContent = `Disponibilidad comprobada a las ${formatUtcTime(new Date())}`;
      }
    });
  }

  function getEffectiveMaxHour(model, runStr) {
    const entry = modelRunVerification.get(getVerificationCacheKey(model, productSelect.value));
    if (entry?.state === 'partial' && entry.verifiedRun === runStr && entry.lastAvailableHour) {
      return entry.lastAvailableHour;
    }
    return getModelMaxHour(model, Number(runStr.slice(8, 10)));
  }

  function detectRegionRuns(force = false) {
    verifyAllModels(force);
  }

  function recheckIfInactive() {
    if (!document.hidden && Date.now() - lastRunDetectionAt >= INACTIVITY_RECHECK_MS) verifyAllModels(true);
  }

  const PRODUCTS_MAP = {
    aromeIFS: { precip: '1', precip_acc: '25', snow_acc: '45', snow_depth: '58', clouds: '55', t2m: '0', wind10m: '3', gust10m: '11', cape: '28' },
    arome25: { t850: '16', t500: '21', agua_precip: '46', geop500: '2', wind700_850: '35', wind900: '8', velocidad_vertical: '15' },
    harmonie: { precip: 'PRECIP', precip_acc: 'PRECIP_ACC', t2m: 'TEMP2m', wind10m: 'VIENTO10' },
    ukmo_hd: { precip: '1', precip_type: '42', precip_acc: '25', snow_acc: '45', snow_depth: '46', clouds: '4', t2m: '40', t850: '16', t500: '21', wind10m: '3', gust10m: '11', geop500: '2' },
    arpege: { precip: '1', precip_type: '42', precip_acc: '25', snow_acc: '45', agua_precip: '46', clouds: '4', t2m: '0', t850: '16', t500: '21', wind10m: '3', gust10m: '11', wind700_850: '35', wind900: '8', geop500: '2', cape: '28', velocidad_vertical: '15' },
    gfs: { precip: '574', precip_acc: '777', snow_depth: '780', clouds: '562', t2m: '580', t850: '7', t500: '21', wind10m: '602', gust10m: '289', wind700_850: '314', wind900: '104', geop500: '21', cape: '109', velocidad_vertical: '107' },
    ecmwf: { precip: '2', precip_type: '28', precip_acc: '25', snow_acc: '33', snow_depth: '34', agua_precip: '26', clouds: '35', t2m: '19', t850: '1', t500: '13', wind10m: '14', gust10m: '27', wind700_850: '6', wind900: '10', geop500: '0', cape: '11' },
    icon_eu: { precip: '1', precip_type: '42', precip_acc: '25', snow_acc: '45', snow_depth: '46', clouds: '4', t2m: '0', t850: '16', t500: '21', wind10m: '3', gust10m: '11', wind700_850: '34', wind900: '33', geop500: '2', cape: '28' },

    ecmwf_eu: { anom850: '15', precip: '2', t2m: '9', t850: '1', clouds: '35', precip_acc: '25', snow_acc: '33', agua_precip: '26', t500: '13', wind10m: '14', wind700_850: '6', jetstream: '5', geop500: '0' },
    gfs_eu: { anom850: '15', precip: '2', t2m: '9', t850: '1', t500: '13', precip_acc: '25', snow_depth: '16', wind10m: '14', jetstream: '5', geop500: '0', cape: '11' },
    ukmo_eu: { precip: '2', t850: '1', t500: '13', geop500: '0' },
    arpege_eu: { jetstream: '5', cape: '11', precip_acc: '25', wind10m: '14', geop500: '13', anom850: '15', t850: '1', t2m: '9', precip: '2'},
    icon_eu_eu: { precip: '1', precip_type: '42', t2m: '0', t850: '16', clouds: '4', t500: '21', precip_acc: '25', snow_acc: '45', snow_depth: '46', wind10m: '3', gust10m: '11', wind700_850: '34', geop500: '2', cape: '28' },
    wrf_eu: { precip: '2', precip_type: '42', t2m: '0', t850: '16', clouds: '4', t500: '21', precip_acc: '25', snow_acc: '45', snow_depth: '26', agua_precip: '46', wind10m: '14', jetstream: '9', geop500: '2', cape: '28', wind700_850: '35', gust10m: '11', wind10m: '3', precip: '1',}
  };

  const AIFS_PRODUCTS_MAP = {
    ecmwf: { precip: '2', precip_acc: '25', snow_acc: '45', agua_precip: '26', t2m: '19', t850: '1', t500: '13', wind10m: '14', wind700_850: '6', geop500: '0' },
    ecmwf_eu: { anom850: '15', precip: '2', t2m: '19', t850: '1', t500: '13', precip_acc: '25', snow_acc: '45', agua_precip: '26', wind10m: '14', wind700_850: '6', jetstream: '5', geop500: '0' }
  };

  const PRODUCT_NOTES = {
    snow_acc: 'Por norma general, estos mapas no representan el espesor final de la capa de nieve en el suelo, sino la acumulación de nieve precipitada, y no tiene en cuenta la capacidad de la nieve para cuajar o la nieve preexistente. Algunos mapas suelen usar una relación 10:1 (1 mm de precipitación equivale a 1 cm de nieve), aunque dicha relación es variable según si la nieve es más o menos pesada/húmeda.',
    snow_depth: 'Algunos mapas usan relación 10:1, que significa 1 mm de precipitación equivale a 1 cm de nieve, aunque dicha relación es variable según si la nieve es más o menos pesada/húmeda.'
  };

  function getProductCode(modelId, productKey) {
    if (modelId === 'aromeIFS' && productKey === 'snow_depth' && getModelVariant(modelId) !== 'classic') return undefined;
    if ((modelId === 'ecmwf' || modelId === 'ecmwf_eu') && getModelVariant(modelId) === 'aifs') {
      return AIFS_PRODUCTS_MAP[modelId][productKey];
    }
    return PRODUCTS_MAP[modelId]?.[productKey];
  }

  function getMeteocielModelUrl(model, productKey) {
    const productCode = getProductCode(model.id, productKey);
    if (productCode === undefined) return null;

    const isAifs = (model.id === 'ecmwf' || model.id === 'ecmwf_eu') && getModelVariant(model.id) === 'aifs';
    if (model.id === 'aromeIFS' && getModelVariant(model.id) === 'classic') {
      const mode = String(productCode).length === 1 ? `10${productCode}` : `1${productCode}`;
      return `https://www.meteociel.fr/modeles/arome.php?&mode=${mode}&map=10`;
    }
    if (model.id === 'arome25') {
      return `https://www.meteociel.fr/modeles/arome.php?&mode=${productCode}&map=10`;
    }
    if (model.id === 'aromeIFS') {
      return `https://www.meteociel.fr/modeles/aromeifs.php?&mode=${productCode}&map=1010`;
    }
    if (model.id === 'wrf_eu') {
      return `https://www.meteociel.fr/modeles/wrfnmm.php?&mode=${productCode}&map=20`;
    }

    const productModeUrls = {
      ecmwf: `https://www.meteociel.fr/modeles/ecmwf_ctrl.php?&mode=${productCode}&carte=9&type=`,
      ecmwf_aifs: `https://www.meteociel.fr/modeles/ecmwf_aifs.php?&mode=${productCode}&carte=9&aifs=2`,
      icon_eu: `https://www.meteociel.fr/modeles/icon-eu.php?&mode=${productCode}&map=520`,
      ukmo_hd: `https://www.meteociel.fr/modeles/ukmohd.php?&mode=${productCode}&map=20`,
      arpege: `https://www.meteociel.fr/modeles/arpege.php?&mode=${productCode}&map=310`,
      icon_eu_eu: `https://www.meteociel.fr/modeles/icon-eu.php?&mode=${productCode}&map=580`,
      arpege_eu: `https://www.meteociel.fr/modeles/arpegee_cartes.php?&code=0&mode=${productCode}`,
      ukmo_eu: `https://www.meteociel.fr/modeles/ukmoeu.php?&mode=${productCode}&carte=0&type=&`,
      ecmwf_eu: `https://www.meteociel.fr/modeles/ecmwf_ctrl.php?&mode=${productCode}&carte=0`,
      ecmwf_eu_aifs: `https://www.meteociel.fr/modeles/ecmwf_aifs.php?&mode=${productCode}&carte=0&aifs=2`
    };
    if (model.id === 'gfs') return 'https://www.meteociel.fr/modeles/gfs/espagne/precipitations/3h.htm';
    if (model.id === 'gfs_eu') return 'https://www.meteociel.fr/modeles/gfse_cartes.php';

    const key = isAifs ? `${model.id}_aifs` : model.id;
    return productModeUrls[key] || null;
  }

  function syncMeteocielLink(card, model, productKey) {
    let link = card.querySelector('.meteociel-model-link');
    const url = getMeteocielModelUrl(model, productKey);
    if (!url) {
      link?.remove();
      return;
    }
    if (!link) {
      link = document.createElement('a');
      link.className = 'meteociel-model-link';
      link.textContent = 'Abre el mapa en Meteociel';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      card.appendChild(link);
    }
    link.href = url;
  }

  function syncHarmonieNote(container, model) {
    let note = container.querySelector('.harmonie-note');
    if (model.id !== 'harmonie') {
      note?.remove();
      return;
    }
    if (!note) {
      note = document.createElement('small');
      note.className = 'harmonie-note';
      note.textContent = 'La actualización de los mapas de HARMONIE puede sufrir retrasos debido a GitHub Actions.';
      container.appendChild(note);
    }
  }

  function syncProductNote(card, productKey) {
    let note = card.querySelector('.product-note');
    const text = PRODUCT_NOTES[productKey];
    if (!text) {
      note?.remove();
      return;
    }
    if (!note) {
      note = document.createElement('small');
      note.className = 'product-note';
      card.prepend(note);
    }
    note.textContent = text;
  }

  function getRunElapsedHours(runStr, now = new Date()) {
    const runDate = new Date(Date.UTC(
      Number(runStr.substring(0, 4)),
      Number(runStr.substring(4, 6)) - 1,
      Number(runStr.substring(6, 8)),
      Number(runStr.substring(8, 10))
    ));
    return (now.getTime() - runDate.getTime()) / 3600000;
  }

  function getModelLimitDate(modelLimitHours, runStr) {
    const runDate = Date.UTC(
      Number(runStr.slice(0, 4)),
      Number(runStr.slice(4, 6)) - 1,
      Number(runStr.slice(6, 8)),
      Number(runStr.slice(8, 10))
    );
    const limitDate = new Date(runDate + modelLimitHours * 3600000);

    const day = String(limitDate.getDate()).padStart(2, '0');
    const month = String(limitDate.getMonth() + 1).padStart(2, '0');
    const hours = String(limitDate.getHours()).padStart(2, '0');

    return `${day}/${month} ${hours}:00`;
  }

  function getLatestAvailableRun(model) {
    if (model.id === 'harmonie' && harmonieRun) return harmonieRun;
    const now = new Date();
    if (getModelRunHours(model)) {
      for (const runStr of getRunCandidates(model, 10)) {
        const runDate = new Date(Date.UTC(
          Number(runStr.slice(0, 4)),
          Number(runStr.slice(4, 6)) - 1,
          Number(runStr.slice(6, 8)),
          Number(runStr.slice(8, 10))
        ));
        const availableAt = runDate.getTime() + getModelDelayHours(model, runDate.getUTCHours()) * 3600000;
        if (now.getTime() >= availableAt) return runStr;
      }
      return getRunCandidates(model, 1)[0];
    }

    const candidate = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      Math.floor(now.getUTCHours() / model.runInterval) * model.runInterval
    ));

    while (true) {
      const runHourUtc = candidate.getUTCHours();
      const availableAt = candidate.getTime() + getModelDelayHours(model, runHourUtc) * 3600000;
      if (now.getTime() >= availableAt) {
        return `${candidate.getUTCFullYear()}${String(candidate.getUTCMonth() + 1).padStart(2, '0')}${String(candidate.getUTCDate()).padStart(2, '0')}${String(runHourUtc).padStart(2, '0')}`;
      }
      candidate.setUTCHours(candidate.getUTCHours() - model.runInterval);
    }
  }

  function generateAvailableRuns(model) {
    const runs = [];
    const latestRunStr = getLatestAvailableRun(model);
    const currentDate = new Date(Date.UTC(
      Number(latestRunStr.slice(0, 4)),
      Number(latestRunStr.slice(4, 6)) - 1,
      Number(latestRunStr.slice(6, 8)),
      Number(latestRunStr.slice(8, 10))
    ));

    for (let i = 0; i < (model.id === 'harmonie' ? 1 : 4); i++) {
      let y = currentDate.getUTCFullYear();
      let m = String(currentDate.getUTCMonth() + 1).padStart(2, '0');
      let d = String(currentDate.getUTCDate()).padStart(2, '0');
      let h = String(currentDate.getUTCHours()).padStart(2, '0');

      runs.push({
        value: `${y}${m}${d}${h}`,
        label: `${d}/${m} ${h}Z`
      });

      currentDate.setTime(getPreviousModelRunDate(model, currentDate).getTime());
    }

    return runs;
  }

  function renderModelCheckboxes(presetSlots, presetVariants) {
    modelsContainer.innerHTML = '';
    const region = regionSelect.value;
    const models = MODELS_CONFIG[region] || [];

    const optWind900 = document.getElementById('opt-wind900');
    const optJetstream = document.getElementById('opt-jetstream');
    const optVerticalVelocity = document.getElementById('opt-vertical-velocity');
    const optAnom850 = document.getElementById('opt-anom850');

    if (region === 'europa') {
      if (optWind900) optWind900.style.display = 'none';
      if (optJetstream) optJetstream.style.display = 'block';
      if (optVerticalVelocity) optVerticalVelocity.style.display = 'none';
      if (optAnom850) optAnom850.style.display = 'block';
      if (productSelect.value === 'wind900') productSelect.value = 'precip';
      if (productSelect.value === 'velocidad_vertical') productSelect.value = 'precip';
    } else {
      if (optWind900) optWind900.style.display = 'block';
      if (optJetstream) optJetstream.style.display = 'none';
      if (optVerticalVelocity) optVerticalVelocity.style.display = 'block';
      if (optAnom850) optAnom850.style.display = 'none';
      if (productSelect.value === 'jetstream') productSelect.value = 'precip';
      if (productSelect.value === 'anom850') productSelect.value = 'precip';
    }

    if (!activeModelId || !models.some(m => m.id === activeModelId)) {
      activeModelId = models[0] ? models[0].id : null;
    }

    models.forEach(model => {
      const runs = generateAvailableRuns(model);

      const wrapper = document.createElement('div');
      wrapper.className = model.variants ? 'model-option model-option-arome' : 'model-option';

      const label = document.createElement('label');
      label.textContent = model.name;
      label.style.minWidth = 'auto';

      if (model.variants) {
        const variantSelect = document.createElement('select');
        variantSelect.id = `variant-${model.id}`;
        variantSelect.setAttribute('aria-label', model.variantLabel || 'Variante AROME');
        const variantOptions = model.variantOptions || { classic: '1,3 km', ifs: 'IFS 2,5 km' };
        Object.entries(variantOptions).forEach(([value, text]) => variantSelect.appendChild(new Option(text, value)));
        variantSelect.value = model.defaultVariant;
        wrapper.appendChild(label);
        wrapper.appendChild(variantSelect);

        variantSelect.addEventListener('change', () => {
          const runSelect = document.getElementById(`run-${model.id}`);
          if (runSelect) {
            runSelect.dataset.userSelected = 'false';
            runSelect.replaceChildren(...generateAvailableRuns(model).map(run => new Option(run.label, run.value)));
          }
          updateModelOptionRunColor(model);
          updateModelFreshnessInfo(model);
          renderModelButtons();
          updateImages();
          detectRegionRuns();
        });
      } else {
        wrapper.appendChild(label);
      }

      const runSelect = document.createElement('select');
      runSelect.id = `run-${model.id}`;

      runs.forEach(r => {
        const opt = document.createElement('option');
        opt.value = r.value;
        opt.textContent = r.label;
        runSelect.appendChild(opt);
      });

      const updateInfo = document.createElement('small');
      updateInfo.className = 'model-update-info';
      updateInfo.textContent = 'Comprobando último run...';

      if (model.id === 'harmonie') runSelect.style.display = 'none';

      wrapper.appendChild(runSelect);
      wrapper.appendChild(updateInfo);
      modelsContainer.appendChild(wrapper);
      updateModelOptionRunColor(model);
      updateModelFreshnessInfo(model);

      runSelect.addEventListener('change', () => {
        runSelect.dataset.userSelected = 'true';
        updateModelOptionRunColor(model);
        updateModelFreshnessInfo(model);
        stopModelAnimation();
        renderModelButtons();
        updateImages();
      });
    });

    populateModeOptions(presetSlots);
    if (presetVariants) {
      Object.entries(presetVariants).forEach(([modelId, variant]) => setModelVariant(modelId, variant));
    }
    syncCompareVariants();
    renderModelButtons();
    updateImages();
  }

  function renderModelButtons() {
    if (compareMode !== 'single') {
      renderCompareSlots();
      updatePresetSelection();
      return;
    }
    modelSelectorButtons.innerHTML = '';
    const region = regionSelect.value;
    const models = MODELS_CONFIG[region] || [];
    const selectedProduct = productSelect.value;

    const availableModels = models.filter(model => {
      return getProductCode(model.id, selectedProduct) !== undefined;
    });

    if (!activeModelId || !availableModels.some(m => m.id === activeModelId)) {
      activeModelId = availableModels[0] ? availableModels[0].id : null;
    }

    availableModels.forEach((model, index) => {
      if (index > 0) {
        const prevId = availableModels[index - 1].id;
        const currId = model.id;

        const isUkmoToArome = prevId.startsWith('ukmo') && currId.startsWith('arome');
        const isHarmonieToGfs = prevId === 'harmonie' && currId === 'gfs';
        const isArpegeToIcon = prevId === 'arpege_eu' && currId === 'icon_eu_eu';

        if (isUkmoToArome || isHarmonieToGfs || isArpegeToIcon) {
          const separator = document.createElement('span');
          separator.className = 'model-separator';
          modelSelectorButtons.appendChild(separator);
        }
      }

      const btn = document.createElement('button');
      btn.className = 'model-select-btn';
      btn.setAttribute('data-model-id', model.id);
      if (model.id === activeModelId) {
        btn.classList.add('active');
      }

      const runSelect = document.getElementById(`run-${model.id}`);
      const selectedRunStr = runSelect ? runSelect.value : getLatestAvailableRun(model);
      const runHourUtc = parseInt(selectedRunStr.substring(8, 10), 10);

      btn.textContent = getModelDisplayName(model);

      btn.addEventListener('click', () => {
        stopModelAnimation();
        activeModelId = model.id;
        document.querySelectorAll('.model-select-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        updatePresetSelection();
        updateImages();
      });

      modelSelectorButtons.appendChild(btn);
    });

    updateModelButtonsState();
    updatePresetSelection();
  }

  function snapToValidHour(targetHour, step) {
    if (targetHour < 1) targetHour = 1;
    let remainder = targetHour % step;
    if (remainder === 0) return targetHour;
    return remainder >= step / 2 ? targetHour + (step - remainder) : targetHour - remainder;
  }

  function getForecastStep(modelId, productKey, targetForecastHour, modelConfig) {
    let currentStep = modelConfig.step || 1;

    if ((modelId === 'ecmwf' || modelId === 'ecmwf_eu') && getModelVariant(modelId) === 'aifs') {
      return 6;
    }

    if (modelId === 'ukmo_hd') {
      if (targetForecastHour > 48) currentStep = 3;
    } else if (modelId === 'arpege') {
      const is3hVars = ['t850', 't500', 'cape', 'geop500', 'wind700_850', 'wind900'].includes(productKey);
      if (is3hVars && targetForecastHour > 12) currentStep = 3;
    } else if (modelId === 'gfs') {
      currentStep = targetForecastHour > 84 ? 6 : 3;
    } else if (modelId === 'ecmwf') {
      if (targetForecastHour > 144) currentStep = 6;
      else if (targetForecastHour > 90) currentStep = 3;
      else currentStep = 1;
    } else if (modelId === 'icon_eu') {
      if (targetForecastHour > 78) currentStep = 3;
    } else if (modelId === 'ecmwf_eu') {
      if (productKey === 'anom850') currentStep = 6;
      else if (targetForecastHour > 144) currentStep = 6;
      else if (targetForecastHour > 90) currentStep = 3;
      else currentStep = 3;
    } else if (modelId === 'icon_eu_eu') {
      if (targetForecastHour > 78) currentStep = 3;
      else currentStep = 1;
    } else if (modelId === 'gfs_eu') {
      currentStep = 6;
    } else if (modelId === 'ukmo_eu') {
      currentStep = 12;
    }

    return currentStep;
  }

  function getValidForecastHours(model, productKey, runHourUtc, maxHourOverride = null) {
    const forecastHours = new Set();
    const maxHour = maxHourOverride ?? getModelMaxHour(model, runHourUtc);
    for (let targetHour = 1; targetHour <= maxHour; targetHour++) {
      const step = getForecastStep(model.id, productKey, targetHour, model);
      const validHour = snapToValidHour(targetHour, step);
      if (validHour > 0 && validHour <= maxHour) forecastHours.add(validHour);
    }
    return [...forecastHours].sort((a, b) => a - b);
  }

  function stopModelAnimation() {
    if (animationTimer !== null) {
      clearInterval(animationTimer);
      animationTimer = null;
    }
    if (animateModelBtn) {
      animateModelBtn.textContent = '▶';
      animateModelBtn.setAttribute('aria-label', 'Animar modelo');
      animateModelBtn.setAttribute('aria-pressed', 'false');
      animateModelBtn.title = 'Animar modelo';
    }
  }

  function advanceCompareAnimationFrame() {
    const productKey = productSelect.value;
    const displayed = getDisplayedModels().filter(model => getProductCode(model.id, productKey) !== undefined);
    if (displayed.length === 0) {
      stopModelAnimation();
      return;
    }

    const offsets = new Set();
    let limit = Infinity;
    displayed.forEach(model => {
      const runStr = getSelectedRun(model);
      const runHourUtc = parseInt(runStr.substring(8, 10), 10);
      const elapsedHours = Math.floor(getRunElapsedHours(runStr));
      const maxHour = getEffectiveMaxHour(model, runStr);
      limit = Math.min(limit, maxHour - elapsedHours);
      getValidForecastHours(model, productKey, runHourUtc, maxHour).forEach(hour => offsets.add(hour - elapsedHours));
    });

    const sortedOffsets = [...offsets].filter(offset => offset >= 1 && offset <= limit).sort((a, b) => a - b);
    if (sortedOffsets.length === 0) {
      stopModelAnimation();
      return;
    }
    offsetFromNow = sortedOffsets.find(offset => offset > offsetFromNow) ?? sortedOffsets[0];
    updateImages();
  }

  function advanceAnimationFrame() {
    if (compareMode !== 'single') {
      advanceCompareAnimationFrame();
      return;
    }
    const models = MODELS_CONFIG[regionSelect.value] || [];
    const model = models.find(item => item.id === activeModelId);
    if (!model) {
      stopModelAnimation();
      return;
    }

    const runSelect = document.getElementById(`run-${model.id}`);
    const runStr = runSelect ? runSelect.value : getLatestAvailableRun(model);
    const runHourUtc = parseInt(runStr.substring(8, 10), 10);
    const forecastHours = getValidForecastHours(model, productSelect.value, runHourUtc);
    if (forecastHours.length === 0) {
      stopModelAnimation();
      return;
    }
    const runDate = new Date(Date.UTC(
      Number(runStr.slice(0, 4)),
      Number(runStr.slice(4, 6)) - 1,
      Number(runStr.slice(6, 8)),
      Number(runStr.slice(8, 10))
    ));
    const elapsedHours = Math.floor((Date.now() - runDate.getTime()) / (60 * 60 * 1000));
    const currentForecastHour = elapsedHours + offsetFromNow;
    const currentStep = getForecastStep(model.id, productSelect.value, currentForecastHour, model);
    const displayedForecastHour = snapToValidHour(currentForecastHour, currentStep);
    const nextForecastHour = forecastHours.find(hour => hour > displayedForecastHour) || forecastHours[0];

    offsetFromNow = nextForecastHour - elapsedHours;
    updateImages();
  }

  function toggleModelAnimation() {
    if (!animateModelBtn) return;
    if (animationTimer !== null) {
      stopModelAnimation();
      return;
    }
    const canAnimate = compareMode === 'single'
      ? activeModelId && getProductCode(activeModelId, productSelect.value)
      : getDisplayedModels().some(model => getProductCode(model.id, productSelect.value) !== undefined);
    if (!canAnimate) return;

    animateModelBtn.textContent = '⏸';
    animateModelBtn.setAttribute('aria-label', 'Pausar animación');
    animateModelBtn.setAttribute('aria-pressed', 'true');
    animateModelBtn.title = 'Pausar animación';
    animationTimer = setInterval(advanceAnimationFrame, Number(animationSpeedSelect?.value) || 600);
  }

  if (animateModelBtn) {
    animateModelBtn.addEventListener('click', toggleModelAnimation);
  }

  if (animationSpeedSelect) {
    animationSpeedSelect.addEventListener('change', () => {
      if (animationTimer !== null) {
        clearInterval(animationTimer);
        animationTimer = setInterval(advanceAnimationFrame, Number(animationSpeedSelect.value) || 600);
      }
    });
  }

  function buildImageUrl(modelId, runStr, productKey, modelConfig, forecastHourOverride = null) {
    const productCode = getProductCode(modelId, productKey);
    if (!productCode) return null;

    const runYear = parseInt(runStr.substring(0, 4));
    const runMonth = parseInt(runStr.substring(4, 6)) - 1;
    const runDay = parseInt(runStr.substring(6, 8));
    const runHour = parseInt(runStr.substring(8, 10));

    const runDate = new Date(Date.UTC(runYear, runMonth, runDay, runHour));
    const now = new Date();

    const diffMs = now.getTime() - runDate.getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));

    let targetForecastHour = forecastHourOverride ?? diffHours + offsetFromNow;

    const currentStep = getForecastStep(modelId, productKey, targetForecastHour, modelConfig);
    targetForecastHour = snapToValidHour(targetForecastHour, currentStep);

    const maxHour = getModelMaxHour(modelConfig, runHour);
    if (targetForecastHour > maxHour) return null;

    let sourceRunStr = runStr;
    const isAifs = (modelId === 'ecmwf' || modelId === 'ecmwf_eu') && getModelVariant(modelId) === 'aifs';
    if (isAifs) {
      const prefix = modelId === 'ecmwf' ? 'ecmwfsp' : 'ecmwf';
      return `https://modeles3.meteociel.fr/modeles/ecmwfaifsv1/runs/${runStr}/${prefix}-${productCode}-${targetForecastHour}.png`;
    }

    if ((modelId === 'ecmwf' || modelId === 'ecmwf_eu') && targetForecastHour > 144 && (runHour === 6 || runHour === 18)) {
      const sourceRunDate = new Date(runDate);
      sourceRunDate.setUTCHours(sourceRunDate.getUTCHours() - 6);
      sourceRunStr = formatRunString(sourceRunDate);
    }

    if (modelId === 'aromeIFS') {
      if (getModelVariant(modelId) === 'classic') {
        const intermediateRun = [3, 9, 15, 21].includes(runHour);
        const modelDirectory = intermediateRun ? `arome${runHour}z_sp1` : 'arome_sp1';
        return `https://modeles7.meteociel.fr/modeles/${modelDirectory}/runs/${runStr}/aromehd-${productCode}-${targetForecastHour}-0.png`;
      }
      return `https://modeles7.meteociel.fr/modeles/aromeifs_sp1/runs/${runStr}/aromeifs-${productCode}-${targetForecastHour}-0.png`;
    }
    if (modelId === 'arome25') {
      return `https://modeles7.meteociel.fr/modeles/arome_sp1/runs/${runStr}/arome-${productCode}-${targetForecastHour}-0.png`;
    }
    if (modelId === 'harmonie') {
      return `HARMONIE/HARMONIE-${getModelVariant(modelId)}-${productCode}-${runStr}-${String(targetForecastHour).padStart(3, '0')}.png`;
    }
    if (modelId === 'ukmo_hd') {
      return `https://modeles14.meteociel.fr/modeles/ukmo/runs/${runStr}/ukmohd_sp1-${productCode}-${targetForecastHour}-0.png`;
    }
    if (modelId === 'arpege') {
      return `https://modeles7.meteociel.fr/modeles/arpege/runs/${runStr}/arpegesp-${productCode}-${targetForecastHour}-0.png`;
    }
    if (modelId === 'gfs') {
      return `https://modeles2.meteociel.fr/modeles_gfs/runs/${runStr}/${targetForecastHour}-${productCode}SP.GIF`;
    }
    if (modelId === 'ecmwf') {
      return `https://modeles3.meteociel.fr/modeles/ecmwf2/runs/${sourceRunStr}/ecmwfsp-${productCode}-${targetForecastHour}.png`;
    }
    if (modelId === 'icon_eu') {
      return `https://modeles12.meteociel.fr/modeles/icon/runs/${runStr}/iconeu_sp1-${productCode}-${targetForecastHour}-0.png`;
    }

    if (modelId === 'ecmwf_eu') {
      return `https://modeles3.meteociel.fr/modeles/ecmwf2/runs/${sourceRunStr}/ecmwf-${productCode}-${targetForecastHour}.png`;
    }
    if (modelId === 'icon_eu_eu') {
      return `https://modeles12.meteociel.fr/modeles/icon/runs/${runStr}/iconeu_euw-${productCode}-${targetForecastHour}-0.png`;
    }
    if (modelId === 'gfs_eu') {
      return `https://modeles16.meteociel.fr/modeles/gfs/runs/${runStr}/gfs-${productCode}-${targetForecastHour}.png`;
    }
    if (modelId === 'wrf_eu') {
      return `https://modeles16.meteociel.fr/modeles/wrfnmm-eur/runs/${runStr}/nmm-${productCode}-${targetForecastHour}-0.png`;
    }
    if (modelId === 'arpege_eu') {
      return `https://modeles7.meteociel.fr/modeles/arpege/run/${runStr}/arpegeeur-${productCode}-${targetForecastHour}.png`;
    }
    if (modelId === 'ukmo_eu') {
      return `https://modeles14.meteociel.fr/modeles/ukmo/runs/${runStr}/ukmo-${productCode}-${targetForecastHour}.png`;
    }

    return null;
  }

  function syncControlInputs() {
    if (hourPickerSlider) {
      const sliderVal = Math.max(0, Math.min(239, offsetFromNow - 1));
      hourPickerSlider.value = sliderVal;
    }

    if (datePickerSelect) {
      const targetDate = new Date();
      targetDate.setHours(targetDate.getHours() + offsetFromNow);
      targetDate.setMinutes(0, 0, 0);

      const year = targetDate.getFullYear();
      const month = String(targetDate.getMonth() + 1).padStart(2, '0');
      const day = String(targetDate.getDate()).padStart(2, '0');
      const hours = String(targetDate.getHours()).padStart(2, '0');

      datePickerSelect.value = `${year}-${month}-${day}T${hours}:00`;
    }
  }

  function loadImageWithRunFallback(img, fallbackMessage, model, productKey, selectedRun, effectiveOffset = offsetFromNow) {
    const requestId = Number(img.dataset.requestId || 0) + 1;
    img.dataset.requestId = String(requestId);

    const runDate = new Date(Date.UTC(
      Number(selectedRun.slice(0, 4)),
      Number(selectedRun.slice(4, 6)) - 1,
      Number(selectedRun.slice(6, 8)),
      Number(selectedRun.slice(8, 10))
    ));
    const candidateRuns = [selectedRun];
    for (let index = 0; index < (model.id === 'harmonie' ? 0 : 1); index++) {
      runDate.setTime(getPreviousModelRunDate(model, runDate).getTime());
      candidateRuns.push(formatRunString(runDate));
    }

    let candidateIndex = 0;
    const tryNextRun = () => {
      if (Number(img.dataset.requestId) !== requestId) return;
      while (candidateIndex < candidateRuns.length) {
        const candidateRun = candidateRuns[candidateIndex++];
        const runD = new Date(Date.UTC(
          Number(candidateRun.slice(0, 4)),
          Number(candidateRun.slice(4, 6)) - 1,
          Number(candidateRun.slice(6, 8)),
          Number(candidateRun.slice(8, 10))
        ));
        const diffH = Math.floor((Date.now() - runD.getTime()) / (1000 * 60 * 60));
        const targetHour = diffH + effectiveOffset;
        const imageUrl = buildImageUrl(model.id, candidateRun, productKey, model, targetHour);
        if (!imageUrl) continue;

        img.hidden = false;
        img.alt = `${model.name} - ${productKey} - ciclo ${candidateRun.slice(8, 10)}Z`;
        img.onload = () => {
          if (Number(img.dataset.requestId) !== requestId) return;
          imagesDisplayContainer.style.minHeight = '';
          fallbackMessage.textContent = candidateRun === selectedRun
            ? ''
            : `Imagen del ciclo ${selectedRun.slice(8, 10)}Z no disponible; mostrando ${candidateRun.slice(8, 10)}Z.`;
        };
        img.onerror = () => {
          if (Number(img.dataset.requestId) !== requestId) return;
          tryNextRun();
        };
        img.src = imageUrl;
        return;
      }

      img.onload = null;
      img.onerror = null;
      img.hidden = true;
      fallbackMessage.textContent = `No hay imagen disponible para este plazo en los últimos ${candidateRuns.length} ciclos.`;
      imagesDisplayContainer.style.minHeight = '';
    };

    fallbackMessage.textContent = '';
    tryNextRun();
  }

  function updateCompareImages(selectedProduct) {
    const models = resolveCompareModels(selectedProduct);
    const cardKeys = models.map(model => `${model.id}|${getProductCode(model.id, selectedProduct) !== undefined}`);
    let cards = [...imagesDisplayContainer.querySelectorAll('.model-card-img')];
    const sameStructure = cards.length === cardKeys.length && cards.every((card, i) => card.dataset.cardKey === cardKeys[i]);

    if (!sameStructure) {
      const currentHeight = imagesDisplayContainer.offsetHeight;
      if (currentHeight > 0) imagesDisplayContainer.style.minHeight = `${currentHeight}px`;
      imagesDisplayContainer.innerHTML = '';

      models.forEach((model, i) => {
        const card = document.createElement('div');
        card.className = 'model-card-img';
        card.dataset.cardKey = cardKeys[i];

        const title = document.createElement('strong');
        title.className = 'model-card-title';
        card.appendChild(title);

        const fallbackMessage = document.createElement('p');
        fallbackMessage.className = 'image-run-fallback';
        if (getProductCode(model.id, selectedProduct) !== undefined) {
          card.appendChild(document.createElement('img'));
        } else {
          fallbackMessage.textContent = 'No disponible: este producto no existe en este modelo.';
        }
        card.appendChild(fallbackMessage);

        const footerContainer = document.createElement('div');
        footerContainer.className = 'card-footer-container';

        const offsetWrap = document.createElement('div');
        offsetWrap.className = 'card-offset-container';
        const offsetLbl = document.createElement('span');
        offsetLbl.className = 'card-offset-label';
        offsetLbl.textContent = 'Offset: 0h';
        const minusBtn = document.createElement('button');
        minusBtn.className = 'card-offset-btn';
        minusBtn.textContent = '-1h';
        const plusBtn = document.createElement('button');
        plusBtn.className = 'card-offset-btn';
        plusBtn.textContent = '+1h';

        minusBtn.addEventListener('click', () => {
          compareCardOffsets[i] = (compareCardOffsets[i] || 0) - 1;
          updateImages();
        });

        plusBtn.addEventListener('click', () => {
          compareCardOffsets[i] = (compareCardOffsets[i] || 0) + 1;
          updateImages();
        });

        offsetWrap.append(offsetLbl, minusBtn, plusBtn);
        footerContainer.appendChild(offsetWrap);

        const link = document.createElement('a');
        link.className = 'meteociel-model-link';
        link.textContent = 'Abre el mapa en MeteoCiel';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        footerContainer.appendChild(link);

        card.appendChild(footerContainer);
        imagesDisplayContainer.appendChild(card);
      });
      cards = [...imagesDisplayContainer.querySelectorAll('.model-card-img')];
      if (!cards.some(card => card.querySelector('img'))) imagesDisplayContainer.style.minHeight = '';
    }

    models.forEach((model, i) => {
      const card = cards[i];
      card.querySelector('.model-card-title').textContent = getModelDisplayName(model);
      const offsetVal = compareCardOffsets[i] || 0;
      const offsetLbl = card.querySelector('.card-offset-label');
      if (offsetLbl) offsetLbl.textContent = `Offset: ${offsetVal >= 0 ? '+' : ''}${offsetVal}h`;

      const img = card.querySelector('img');
      if (img) {
        const effectiveOffset = offsetFromNow + offsetVal;
        loadImageWithRunFallback(img, card.querySelector('.image-run-fallback'), model, selectedProduct, getSelectedRun(model), effectiveOffset);
      }
      const link = card.querySelector('.meteociel-model-link');
      const url = getMeteocielModelUrl(model, selectedProduct);
      if (model.id === 'harmonie') link?.remove();
      else if (link && url) link.href = url;
      syncHarmonieNote(card.querySelector('.card-footer-container'), model);
    });
    syncProductNote(imagesDisplayContainer, selectedProduct);
  }

  function updateImages() {
    const region = regionSelect.value;
    const models = MODELS_CONFIG[region] || [];
    const selectedProduct = productSelect.value;

    const sign = offsetFromNow >= 0 ? '+' : '';
    const targetDate = new Date();
    targetDate.setHours(targetDate.getHours() + offsetFromNow);
    const day = targetDate.getDate();
    const month = targetDate.getMonth() + 1;
    const localHours = String(targetDate.getHours()).padStart(2, '0');
    forecastHourLabel.textContent = `AHORA ${sign}${offsetFromNow}h (${day}/${month} ${localHours}h)`;

    syncControlInputs();
    updateForecastSliderRange();
    updateModelButtonsState();

    const layout = compareMode === 'single' ? 'single' : 'compare';
    if (imagesDisplayContainer.dataset.layout !== layout) {
      imagesDisplayContainer.innerHTML = '';
      imagesDisplayContainer.dataset.layout = layout;
      imagesDisplayContainer.classList.toggle('images-container--compare', layout === 'compare');
    }
    if (layout === 'compare') {
      updateCompareImages(selectedProduct);
      return;
    }

    if (!activeModelId) {
      imagesDisplayContainer.innerHTML = '';
      return;
    }

    const model = models.find(m => m.id === activeModelId);
    if (!model) {
      imagesDisplayContainer.innerHTML = '';
      return;
    }

    const runSelect = document.getElementById(`run-${model.id}`);
    const selectedRun = runSelect ? runSelect.value : getLatestAvailableRun(model);

    const imgUrl = buildImageUrl(model.id, selectedRun, selectedProduct, model);

    if (!imgUrl) {
      imagesDisplayContainer.innerHTML = '';
      return;
    }

    const existingImg = imagesDisplayContainer.querySelector('img');

    if (existingImg) {
      const fallbackMessage = imagesDisplayContainer.querySelector('.image-run-fallback');
      syncProductNote(existingImg.closest('.model-card-img'), selectedProduct);
      syncMeteocielLink(existingImg.closest('.model-card-img'), model, selectedProduct);
      syncHarmonieNote(existingImg.closest('.model-card-img'), model);
      loadImageWithRunFallback(existingImg, fallbackMessage, model, selectedProduct, selectedRun);
    } else {
      const currentHeight = imagesDisplayContainer.offsetHeight;
      if (currentHeight > 0) {
        imagesDisplayContainer.style.minHeight = `${currentHeight}px`;
      }

      imagesDisplayContainer.innerHTML = '';

      const card = document.createElement('div');
      card.className = 'model-card-img';

      const img = document.createElement('img');
      const fallbackMessage = document.createElement('p');
      fallbackMessage.className = 'image-run-fallback';

      card.appendChild(img);
      card.appendChild(fallbackMessage);
      syncProductNote(card, selectedProduct);
      syncMeteocielLink(card, model, selectedProduct);
      syncHarmonieNote(card, model);
      imagesDisplayContainer.appendChild(card);
      loadImageWithRunFallback(img, fallbackMessage, model, selectedProduct, selectedRun);
    }
  }

  regionSelect.addEventListener('change', () => {
    stopModelAnimation();
    renderModelCheckboxes();
    detectRegionRuns(true);
  });
  modeSelect.addEventListener('change', () => {
    stopModelAnimation();
    const previousMode = compareMode;
    compareMode = modeSelect.value;
    if (previousMode === 'single' && compareMode !== 'single') {
      productSelect.value = regionSelect.value === 'europa' ? 'geop500' : 'precip_acc';
    }
    loadCompareSlots();
    syncCompareVariants();
    renderModelButtons();
    updateImages();
    detectRegionRuns();
  });
  window.addEventListener('focus', recheckIfInactive);
  document.addEventListener('visibilitychange', recheckIfInactive);
  setInterval(() => {
    if (!document.hidden) verifyAllModels(true);
  }, RUN_DETECTION_INTERVAL_MS);
  setInterval(() => {
    (MODELS_CONFIG[regionSelect.value] || []).forEach(updateModelFreshnessInfo);
    updateModelOptionRunColor();
  }, 60 * 1000);
  productSelect.addEventListener('change', () => {
    stopModelAnimation();
    renderModelButtons();
    updateImages();
    detectRegionRuns();
  });

  function buildSliderTicks() {
    if (!sliderTicksLabels) return;
    sliderTicksLabels.innerHTML = '';

    const baseDate = new Date();
    baseDate.setHours(baseDate.getHours() + 1, 0, 0, 0);

    for (let step = 0; step < 240; step++) {
      const tickDate = new Date(baseDate.getTime() + step * 60 * 60 * 1000);

      if (tickDate.getHours() === 0) {
        const percent = (step / 239) * 100;
        const label = document.createElement('span');
        label.className = 'tick-label';
        label.style.left = `${percent}%`;
        label.textContent = `${tickDate.getDate()}/${tickDate.getMonth() + 1}`;
        sliderTicksLabels.appendChild(label);
      }
    }
  }

  prevTimeBtn.addEventListener('click', () => {
    stopModelAnimation();
    offsetFromNow -= 1;
    updateImages();
  });

  nextTimeBtn.addEventListener('click', () => {
    stopModelAnimation();
    offsetFromNow += 1;
    updateImages();
  });

  document.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    const target = event.target;
    if (target instanceof HTMLElement && (
      target.isContentEditable || target.closest('input, textarea, select, button, a')
    )) return;

    if (event.code === 'Space') {
      if (event.repeat) return;
      event.preventDefault();
      toggleModelAnimation();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      prevTimeBtn.click();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      nextTimeBtn.click();
    } else if (event.key.toLowerCase() === 'z' && imageZoomToggle) {
      imageZoomToggle.checked = !imageZoomToggle.checked;
      applyImageZoomState();
    }
  });

  function getZoomImages() {
    return [...imagesDisplayContainer.querySelectorAll('.model-card-img img')];
  }

  function applyImageZoomState() {
    const enabled = imageZoomToggle.checked;
    imagesDisplayContainer.classList.toggle('images-container--zoom', enabled);
    if (!enabled) resetImageZoom();
  }

  function resetImageZoom() {
    getZoomImages().forEach(img => { img.style.transform = ''; });
  }

  if (imageZoomToggle) {
    imageZoomToggle.addEventListener('change', () => {
      imageZoomToggle.blur();
      applyImageZoomState();
    });

    imagesDisplayContainer.addEventListener('mousemove', (event) => {
      if (!imageZoomToggle.checked) return;
      const source = event.target;
      if (!(source instanceof HTMLImageElement) || !source.closest('.model-card-img')) return;

      const card = source.parentElement;
      const cardRect = card.getBoundingClientRect();
      const x = ((event.clientX - cardRect.left - card.clientLeft - source.offsetLeft) / source.offsetWidth) * 100;
      const y = ((event.clientY - cardRect.top - card.clientTop - source.offsetTop) / source.offsetHeight) * 100;
      const origin = `${Math.min(100, Math.max(0, x))}% ${Math.min(100, Math.max(0, y))}%`;

      getZoomImages().forEach(img => {
        img.style.transformOrigin = origin;
        img.style.transform = `scale(${IMAGE_ZOOM_FACTOR})`;
      });
    });

    imagesDisplayContainer.addEventListener('mouseleave', resetImageZoom);
  }

  if (minus6TimeBtn) {
    minus6TimeBtn.addEventListener('click', () => {
      stopModelAnimation();
      offsetFromNow -= 6;
      updateImages();
    });
  }

  if (plus6TimeBtn) {
    plus6TimeBtn.addEventListener('click', () => {
      stopModelAnimation();
      offsetFromNow += 6;
      updateImages();
    });
  }

  if (hourPickerSlider) {
    hourPickerSlider.addEventListener('input', (e) => {
      stopModelAnimation();
      const stepVal = parseInt(e.target.value, 10);
      offsetFromNow = stepVal + 1;
      updateImages();
    });
  }

  if (datePickerSelect) {
    datePickerSelect.addEventListener('change', () => {
      if (!datePickerSelect.value) return;
      stopModelAnimation();

      const selectedDate = new Date(datePickerSelect.value);
      selectedDate.setMinutes(0, 0, 0);

      const now = new Date();
      now.setMinutes(0, 0, 0);

      const diffMs = selectedDate.getTime() - now.getTime();
      offsetFromNow = Math.round(diffMs / (1000 * 60 * 60));

      updateImages();
    });
  }

  buildSliderTicks();

  presetButtons.forEach(button => {
    button.addEventListener('click', () => applyMapPreset(MAP_PRESETS[button.dataset.preset]));
  });
  applyMapPreset(MAP_PRESETS.harmonie);

  let lastMeteogramData = null;
  let meteogramChartInstance = null;
  let lastMeteogramLocation = null;
  let meteogramRequest = 0;
  let locationRequest = 0;


const wmoIconMap = {
  0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️',
  45: '🌫️', 48: '🌫️',
  51: '🌧️', 53: '🌧️', 55: '🌧️',
  61: '🌧️', 63: '🌧️', 65: '🌧️',
  71: '❄️', 73: '❄️', 75: '❄️',
  80: '🌦️', 81: '🌦️', 82: '🌧️',
  95: '⛈️', 96: '⛈️', 99: '⛈️'
};

document.getElementById('searchLocationBtn').addEventListener('click', () => {
  document.getElementById('unifiedLocationModal').classList.remove('hidden');
});

document.getElementById('closeUnifiedModalBtn').addEventListener('click', () => {
  document.getElementById('unifiedLocationModal').classList.add('hidden');
});

async function fetchMeteogramForCoords(latitude, longitude, locationName = '') {
  const request = ++meteogramRequest;
  lastMeteogramLocation = { latitude, longitude, locationName };
  const modelParam = document.getElementById('meteogramModelSelect').value;
  const loadingEl = document.getElementById('meteogramLoading');
  loadingEl.classList.remove('hidden');

  try {
const [modelName, extraParams] = modelParam.split('&');
    let url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&hourly=uv_index,temperature_2m,dew_point_2m,apparent_temperature,rain,showers,relative_humidity_2m,visibility,snowfall,snow_depth,wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_850hPa,cloud_cover,weather_code&models=${modelName}&cell_selection=nearest&timezone=auto`;
    if (extraParams) url += `&${extraParams}`;

    const weatherRes = await fetch(url);
    const weatherData = await weatherRes.json();
    if (!weatherRes.ok || weatherData.error) throw new Error(weatherData.reason || 'Error de Open-Meteo');
    if (request !== meteogramRequest) return;
    weatherData.locationName = locationName;
    trimPastHours(weatherData);

    renderMeteogram(weatherData);
  } catch (err) {
    if (request === meteogramRequest) {
      console.error(err);
      alert('Error al obtener datos de predicción');
    }
  } finally {
    if (request === meteogramRequest) loadingEl.classList.add('hidden');
  }
}

function loadLocation(latitude, longitude, locationName) {
  fetchMeteogramForCoords(latitude, longitude, locationName);
  fetchCompareData(latitude, longitude, locationName);
  fetchfourDaySummary(latitude, longitude);
  if (typeof syncNearestMeteoblueLocation === 'function') {
    syncNearestMeteoblueLocation(latitude, longitude);
  }
}

document.getElementById('meteogramModelSelect').addEventListener('change', () => {
  if (lastMeteogramLocation) {
    const { latitude, longitude, locationName } = lastMeteogramLocation;
    fetchMeteogramForCoords(latitude, longitude, locationName);
  }
});

document.getElementById('fetchMeteogramBtn').addEventListener('click', async () => {
  const query = document.getElementById('citySearchInput').value.trim();
  if (!query) {
    alert('Introduce una ciudad o coordenadas.');
    return;
  }
  const request = ++locationRequest;

  const coordMatch = query.match(/^([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = parseFloat(coordMatch[1]);
    const lon = parseFloat(coordMatch[2]);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      alert('Las coordenadas no son válidas.');
      return;
    }
    loadLocation(lat, lon, `Coordenadas manuales (${lat}, ${lon})`);
    return;
  }

  const loadingEl = document.getElementById('meteogramLoading');
  loadingEl.classList.remove('hidden');

  try {
    const normalize = (str = '') =>
      str.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

    const parts = query.split(',');
    const cityQuery = parts[0].trim();
    const regionQuery = normalize(parts.slice(1).join(','));

    const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityQuery)}&count=10&language=es&format=json`);
    const geoData = await geoRes.json();
    if (!geoRes.ok) throw new Error('Error de geocodificación');
    if (request !== locationRequest) return;

    if (!geoData.results || geoData.results.length === 0) {
      alert('Población no encontrada');
      loadingEl.classList.add('hidden');
      return;
    }

    const esResults = geoData.results.filter(r => r.country_code === 'ES');
    const candidates = geoData.results;

    let place = candidates[0];
    if (regionQuery) {
      const matchedRegion = candidates.find(r =>
        normalize(r.admin1).includes(regionQuery) ||
        normalize(r.admin2).includes(regionQuery) ||
        normalize(r.admin3).includes(regionQuery)
      );
      if (matchedRegion) {
        place = matchedRegion;
      }
    } else if (normalize(cityQuery) === 'piedrahita') {
      const avilaMatch = (esResults.length > 0 ? esResults : candidates).find(r =>
        normalize(r.admin1).includes('avila') || normalize(r.admin2).includes('avila')
      );
      if (avilaMatch) {
        place = avilaMatch;
      }
    } else if (normalize(cityQuery) === 'andorra') {
      const andorraCountryMatch = candidates.find(r =>
        r.country_code === 'AD' && r.feature_code === 'PCLI'
      ) || candidates.find(r => r.country_code === 'AD');
      if (andorraCountryMatch) {
        place = andorraCountryMatch;
      }
    } else if (esResults.length > 0) {
      place = esResults[0];
    }

    const placeName = [place.name, place.admin2, place.admin1, place.country]
      .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
      .join(', ');

    loadLocation(place.latitude, place.longitude, placeName);
  } catch (err) {
    if (request === locationRequest) {
      console.error(err);
      alert('Error en la búsqueda geográfica');
      loadingEl.classList.add('hidden');
    }
  }
});

document.getElementById('useLocationBtn').addEventListener('click', () => {
  if (!navigator.geolocation) {
    alert('La geolocalización no está soportada por tu navegador.');
    return;
  }
  const loadingEl = document.getElementById('meteogramLoading');
  const request = ++locationRequest;
  loadingEl.classList.remove('hidden');
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      if (request !== locationRequest) return;
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      document.getElementById('citySearchInput').value = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
      loadLocation(lat, lon, 'Ubicación GPS actual');
    },
    () => {
      if (request !== locationRequest) return;
      loadingEl.classList.add('hidden');
      alert('No se pudo obtener la ubicación GPS.');
    },
    GEOLOCATION_OPTIONS
  );
});


function renderMeteogramChart(data) {
  const ctx = document.getElementById('meteogramChart')?.getContext('2d');
  if (!ctx) return;

  if (meteogramChartInstance) {
    meteogramChartInstance.destroy();
  }

  const hourly = data.hourly;
  const labels = hourly.time.map(t => {
    const d = new Date(t);
    const day = d.getDate();
    const month = d.getMonth() + 1;
    const hours = String(d.getHours()).padStart(2, '0');
    const timeStr = `${hours}:00`;

    if (timeStr === '00:00') {
      return `${day}/${month} 00:00`;
    }
    return `${day}/${month} ${timeStr}`;
  });

  const weatherIconsPlugin = {
    id: 'weatherIcons',
    afterDraw: (chart) => {
      const { ctx, chartArea: { left, right }, scales: { x } } = chart;
      ctx.save();
      ctx.font = '16px sans-serif';
      ctx.textAlign = 'center';
      
      hourly.weather_code.forEach((code, index) => {
        const xPos = x.getPixelForValue(index);
        if (xPos >= left && xPos <= right) {
          const icon = wmoIconMap[code] || '❓';
          ctx.fillText(icon, xPos, 20);
        }
      });
      ctx.restore();
    }
  };

  const totalHours = data.hourly.time.length;
  const chartContainer = document.getElementById('meteogramChartWrapper');
  const canvas = document.getElementById('meteogramChart');

  if (chartContainer && canvas) {
    const pxPerHour = 20;
    const fixedHeight = 500;
    const computedWidth = totalHours * pxPerHour;

    chartContainer.style.width = `${computedWidth}px`;
    chartContainer.style.height = `${fixedHeight}px`;

    canvas.removeAttribute('width');
    canvas.removeAttribute('height');

    canvas.style.width = `${computedWidth}px`;
    canvas.style.height = `${fixedHeight}px`;
    canvas.width = computedWidth;
    canvas.height = fixedHeight;
  }

  const datasets = [
    {
      label: 'Lluvia (mm)',
      data: hourly.time.map((_, idx) => {
        const rain = hourly.rain?.[idx] ?? 0;
        const showers = hourly.showers?.[idx] ?? 0;
        return rain + showers;
      }),
      backgroundColor: 'rgba(56, 117, 248, 0.68)',
      borderColor: '#387ef8',
      borderWidth: 1,
      yAxisID: 'yRain',
      type: 'bar'
    },
    {
      label: 'Nieve nueva (cm)',
      data: hourly.snowfall || [],
      backgroundColor: 'rgba(101, 214, 255, 0.71)',
      borderColor: 'rgb(92, 202, 242)',
      borderWidth: 1,
      yAxisID: 'ySnow',
      type: 'bar'
    },
    {
      label: 'Temperatura 2m (°C)',
      data: hourly.temperature_2m,
      borderColor: '#ef4444',
      backgroundColor: '#ef4444',
      borderWidth: 2,
      pointRadius: 2,
      tension: 0.3,
      yAxisID: 'yTemp',
      type: 'line'
    },
    {
      label: 'Temperatura sensación (°C)',
      data: hourly.apparent_temperature,
      borderColor: '#efb044',
      backgroundColor: '#efb044',
      borderWidth: 2,
      pointRadius: 2,
      tension: 0.3,
      yAxisID: 'yTemp',
      type: 'line'
    }
  ];

  if (hourly.temperature_850hPa && hourly.temperature_850hPa.length > 0) {
    datasets.push({
      label: 'Temperatura 850hPa (°C)',
      data: hourly.temperature_850hPa,
      borderColor: '#8b5cf6',
      backgroundColor: '#8b5cf6',
      borderWidth: 2,
      pointRadius: 2,
      tension: 0.3,
      yAxisID: 'yTemp',
      type: 'line'
    });
  }

  meteogramChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: datasets
    },
    options: {
      responsive: false,
      maintainAspectRatio: false,
      layout: {
        padding: { top: 30, left: 60 }
      },
      scales: {
        x: {
          ticks: { 
            color: '#94a3b8',
            autoSkip: false
          },
          grid: {
            color: (context) => {
              const label = context.chart.data.labels[context.index];
              if (label && label.includes('00:00')) {
                return 'rgba(0, 212, 255, 0.6)';
              }
              return 'rgba(255, 255, 255, 0.05)';
            },
            lineWidth: (context) => {
              const label = context.chart.data.labels[context.index];
              return label && label.includes('00:00') ? 1.5 : 1;
            }
          }
        },
        yTemp: {
          type: 'linear',
          position: 'left',
          title: { display: true, text: 'Temperatura (°C)', color: '#ef4444' },
          ticks: { color: '#ef4444' },
          grid: { color: '#334155' }
        },
        yRain: {
          type: 'linear',
          position: 'left',
          beginAtZero: true,
          title: { display: true, text: 'Lluvia (mm)', color: '#38bdf8' },
          ticks: { color: '#38bdf8' },
          grid: { drawOnChartArea: false }
        },
        ySnow: {
          type: 'linear',
          position: 'left',
          beginAtZero: true,
          title: { display: true, text: 'Nieve nueva (cm)', color: 'rgba(200, 240, 255, 0.8)' },
          ticks: { color: 'rgba(200, 240, 255, 0.8)' },
          grid: { drawOnChartArea: false }
        }
      },
      plugins: {
        legend: {
          labels: { color: '#f8fafc' }
        }
      }
    },
    plugins: [weatherIconsPlugin]
  });
}

function updateMeteogramView() {
  const mode = document.getElementById('meteogram-mode').value;
  const chartWrapper = document.getElementById('meteogramChartWrapper');
  const table = document.getElementById('meteogramTable');

  if (mode === 'MeteoGraph') {
    chartWrapper.classList.remove('hidden');
    table.classList.add('hidden');
    if (lastMeteogramData) renderMeteogramChart(lastMeteogramData);
  } else {
    chartWrapper.classList.add('hidden');
    table.classList.remove('hidden');
  }
}

document.getElementById('meteogram-mode').addEventListener('change', updateMeteogramView);

function renderMeteogram(data) {
  lastMeteogramData = data;
  const hourly = data.hourly;
  const daily = data.daily;

  const tHead = document.getElementById('meteogramTableHead');
  const tBody = document.getElementById('meteogramTableBody');
  tHead.innerHTML = '';
  tBody.innerHTML = '';

  const totalCols = hourly.time.length + 1;
  const lat = data.latitude !== undefined ? data.latitude.toFixed(4) : '--';
  const lon = data.longitude !== undefined ? data.longitude.toFixed(4) : '--';
  const ele = data.elevation !== undefined ? `${data.elevation}m` : '--';
  const tz = data.timezone || 'UTC';

  const locTitle = data.locationName ? ` 🏢 ${data.locationName} |` : '';
  const metaRow = document.createElement('tr');
  metaRow.innerHTML = `<td colspan="${totalCols}" style="text-align: left; background-color: #0f172a; color: #38bdf8; font-weight: 600; padding: 8px 12px; border-bottom: 1px solid #334155;">📍${locTitle} Lat ${lat}°, Lon ${lon}° | Altitud: ${ele} | Zona: ${tz}</td>`;
  tHead.appendChild(metaRow);
  const dayGroups = [];
  let currentDayStr = null;
  let currentGroup = null;

  hourly.time.forEach((tStr, idx) => {
    const dayStr = tStr.split('T')[0];
    if (dayStr !== currentDayStr) {
      currentDayStr = dayStr;
      currentGroup = { dayStr, count: 0, startIndex: idx };
      dayGroups.push(currentGroup);
    }
    currentGroup.count++;
  });

  const row1 = document.createElement('tr');
  row1.innerHTML = `<td class="sticky-col">Día</td>`;
  dayGroups.forEach((g, idx) => {
    const d = new Date(g.dayStr);
    const cell = document.createElement('td');
    cell.colSpan = g.count;
    if (idx > 0) cell.className = 'day-border';
    cell.textContent = `${d.getDate()}/${d.getMonth()+1}`;
    row1.appendChild(cell);
  });
  tHead.appendChild(row1);

  const row2 = document.createElement('tr');
  row2.innerHTML = `<td class="sticky-col">Temp Min / Max</td>`;
  dayGroups.forEach((g, idx) => {
    const dayIdx = daily ? daily.time.indexOf(g.dayStr) : -1;
    const cell = document.createElement('td');
    cell.colSpan = g.count;
    if (idx > 0) cell.className = 'day-border';
    if (dayIdx !== -1) {
      cell.textContent = `${daily.temperature_2m_min[dayIdx]}°C / ${daily.temperature_2m_max[dayIdx]}°C`;
    } else {
      cell.textContent = '--';
    }
    row2.appendChild(cell);
  });
  tHead.appendChild(row2);

  const row3 = document.createElement('tr');
  row3.innerHTML = `<td class="sticky-col">Salida / Puesta del sol</td>`;
  dayGroups.forEach((g, idx) => {
    const dayIdx = daily ? daily.time.indexOf(g.dayStr) : -1;
    const cell = document.createElement('td');
    cell.colSpan = g.count;
    if (idx > 0) cell.className = 'day-border';
    if (dayIdx !== -1 && daily.sunrise[dayIdx] && daily.sunset[dayIdx]) {
      const sunrise = daily.sunrise[dayIdx].split('T')[1];
      const sunset = daily.sunset[dayIdx].split('T')[1];
      cell.textContent = `☀️ ${sunrise} - 🌙 ${sunset}`;
    } else {
      cell.textContent = '--';
    }
    row3.appendChild(cell);
  });
  tHead.appendChild(row3);

  const getWindArrow = (deg) => {
    const arrows = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];
    return arrows[Math.round(deg / 45) % 8];
  };
  const formatValue = (value, unit) => value == null ? '--' : `${value}${unit}`;

  const isNightHour = (tStr) => {
    const dayStr = tStr.split('T')[0];
    const hour = new Date(tStr).getHours();
    const dayIdx = daily ? daily.time.indexOf(dayStr) : -1;
    if (dayIdx !== -1 && daily.sunrise[dayIdx] && daily.sunset[dayIdx]) {
      const sunriseHour = new Date(daily.sunrise[dayIdx]).getHours();
      const sunsetHour = new Date(daily.sunset[dayIdx]).getHours();
      return hour < sunriseHour || hour >= sunsetHour;
    }
    return false;
  };

  const rowsData = [
    { label: 'Hora', values: hourly.time.map(t => `${String(new Date(t).getHours()).padStart(2, '0')}:00`) },
    { label: 'General', values: hourly.weather_code.map(code => code == null ? '--' : `<span class="weather-icon">${wmoIconMap[code] || '❓'}</span>`) },
    { label: 'ºC a 2m', values: hourly.temperature_2m.map(v => formatValue(v, '°')) },
    { label: 'ºC sensación', values: hourly.apparent_temperature.map(v => formatValue(v, '°')) },
    { label: 'ºC a 850 hPa', values: hourly.temperature_850hPa.map(v => formatValue(v, '°')) },
    { label: 'ºC punto de rocío', values: hourly.dew_point_2m.map(v => formatValue(v, '°')) },
    { label: '% Humedad', values: hourly.relative_humidity_2m.map(v => formatValue(v, '%')) },
    { label: 'Índice UV', values: hourly.time.map((_, idx) => {const uv = hourly.uv_index?.[idx]; return Number.isFinite(uv) ? uv.toFixed(1) : '--';}) },
    { label: 'Dirección media del viento', values: hourly.wind_direction_10m.map(v => v == null ? '--' : `${v}° ${getWindArrow(v)}`) },
    { label: 'Velocidad media del viento', values: hourly.wind_speed_10m.map(v => formatValue(v, ' km/h')) },
    { label: 'Ráfagas de viento medias', values: hourly.wind_gusts_10m.map(v => formatValue(v, ' km/h')) },
    { label: '% Cobertura nubes', values: hourly.cloud_cover.map(v => formatValue(v, '%')) },
    { label: 'Visibilidad', values: hourly.visibility.map(v => formatVisibility(v)) },
    { label: 'Lluvia esperada', values: hourly.time.map((_, idx) => {
      const rain = hourly.rain?.[idx] ?? 0;
      const showers = hourly.showers?.[idx] ?? 0;
      return formatValue(rain + showers, ' mm');
    }) },
    { label: 'Nieve nueva', values: hourly.snowfall.map(v => formatValue(v, ' cm')) },
    { label: 'Profundidad de nieve', values: hourly.snow_depth.map(v => formatValue(v == null ? null : v * 100, ' cm')) }
  ];

  rowsData.forEach(r => {
    const tr = document.createElement('tr');
    let html = `<td class="sticky-col">${r.label}</td>`;
    r.values.forEach((val, idx) => {
      const tStr = hourly.time[idx];
      const dateObj = new Date(tStr);
      
      const classes = [];
      if (dateObj.getHours() === 0) classes.push('day-border');
      if (isNightHour(tStr)) classes.push('night-cell');

      const classAttr = classes.length ? ` class="${classes.join(' ')}"` : '';
      html += `<td${classAttr}>${val}</td>`;
    });
    tr.innerHTML = html;
    tBody.appendChild(tr);
  });

  updateMeteogramView();
}

  function updateModelButtonsState() {
  const modelButtons = document.querySelectorAll('.model-select-btn');
  const region = regionSelect.value;
  const models = MODELS_CONFIG[region] || [];

  const targetDate = new Date();
  targetDate.setHours(targetDate.getHours() + offsetFromNow);

  modelButtons.forEach(btn => {
    const modelId = btn.getAttribute('data-model-id');
    const model = models.find(m => m.id === modelId);

    if (model) {
      const runSelect = document.getElementById(`run-${model.id}`);
      const selectedRunStr = runSelect ? runSelect.value : getLatestAvailableRun(model);
      const runHourUtc = parseInt(selectedRunStr.substring(8, 10), 10);

      const now = new Date();
      const remainingHours = getEffectiveMaxHour(model, selectedRunStr) - getRunElapsedHours(selectedRunStr, now);
      const limitDate = new Date(now.getTime() + remainingHours * 60 * 60 * 1000);

      const warningThresholdMs = 3 * 60 * 60 * 1000;

      btn.classList.remove('disabled-model', 'warning-model');

      if (targetDate > limitDate) {
        btn.classList.add('disabled-model');
      } else if (limitDate.getTime() - targetDate.getTime() <= warningThresholdMs) {
        btn.classList.add('warning-model');
      }
    }
  });
}

});

  const compareVariableSelect = document.getElementById('compareVariableSelect');
  const compareLoading = document.getElementById('compareLoading');
  const fourDaySummaryContainer = document.getElementById('fourDaySummary');

  const COMPARE_MODELS = [
    { key: 'ecmwf_ifs', label: 'ECMWF IFS' },
    { key: 'dwd_icon_seamless', label: 'ICON' },
    { key: 'meteofrance_seamless', label: 'ARPEGE-AROME' },
    { key: 'ncep_gfs_seamless', label: 'GFS' },
    { key: 'ukmo_seamless', label: 'UKMO' },
    { key: 'cmc_gem_seamless', label: 'GEM' },
    { key: 'jma_seamless', label: 'JMA GSM' }
  ];

  let lastCompareCoords = null;
  let compareChartInstance = null;
  let compareRequest = 0;
  let summaryRequest = 0;

  async function fetchCompareData(lat, lon, locationName = '') {
    const request = ++compareRequest;
    lastCompareCoords = { lat, lon, locationName };
    compareLoading.classList.remove('hidden');

    const variable = compareVariableSelect.value;
    const modelKeys = COMPARE_MODELS.map(m => m.key).join(',');
    let urlVariable = variable;
    if (variable === 'rain') {
      urlVariable = 'rain,showers';
    }
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${urlVariable}&models=${modelKeys}&timezone=auto`;

    try {
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.reason || 'Error de Open-Meteo');
      if (request !== compareRequest) return;
      data.locationName = locationName;
      trimPastHours(data);
      renderCompareChart(data, variable);
    } catch (err) {
      if (request === compareRequest) {
        console.error(err);
        alert('Error al obtener datos del comparador de modelos');
      }
    } finally {
      if (request === compareRequest) compareLoading.classList.add('hidden');
    }
  }

  function renderCompareChart(data, variable) {
    const hourly = data.hourly;
    if (!hourly || !hourly.time) return;

    const chartWrapper = document.getElementById('compareChartWrapper');
    const canvas = document.getElementById('compareChart');
    const ctx = canvas?.getContext('2d');
    if (!chartWrapper || !canvas || !ctx) return;

    if (compareChartInstance) compareChartInstance.destroy();

    const labels = hourly.time.map(time => {
      const date = new Date(time);
      const hour = String(date.getHours()).padStart(2, '0');
      return hour === '00'
        ? `${date.getDate()}/${date.getMonth() + 1} ${hour}:00`
        : `${hour}:00`;
    });
    const colors = ['#38bdf8', '#fb546d', '#faeb15', '#1aed67', '#cf6edb', '#fb923c', '#14b8a6'];
    let modelValues;
    if (variable === 'rain') {
      modelValues = COMPARE_MODELS.map(model => 
        hourly.time.map((_, idx) => {
          const rain = hourly[`rain_${model.key}`]?.[idx];
          const showers = hourly[`showers_${model.key}`]?.[idx];
          if (!Number.isFinite(rain) && !Number.isFinite(showers)) {
            return null;
          }
          return (Number.isFinite(rain) ? rain : 0) +
            (Number.isFinite(showers) ? showers : 0);
        })
      );
    } else if (variable === 'snow_depth') {
      modelValues = COMPARE_MODELS.map(model =>
        (hourly[`snow_depth_${model.key}`] || []).map(v => Number.isFinite(v) ? v * 100 : v)
      );
    } else {
      modelValues = COMPARE_MODELS.map(model => hourly[`${variable}_${model.key}`] || []);
    }
    const meanValues = labels.map((_, index) => {
      const mean = hourlyModelMean(hourly, variable, index);
      return variable === 'snow_depth' && Number.isFinite(mean) ? mean * 100 : mean;
    });

    const totalHours = labels.length;
    const chartWidth = Math.max(800, totalHours * 20);
    chartWrapper.style.width = `${chartWidth}px`;
    chartWrapper.style.height = '500px';
    canvas.width = chartWidth;
    canvas.height = 500;
    canvas.style.width = `${chartWidth}px`;
    canvas.style.height = '500px';

    const variableLabels = {
      temperature_2m: 'Temperatura 2m (°C)',
      apparent_temperature: 'Sensación térmica (°C)',
      temperature_850hPa: 'Temperatura 850hpa (°C)',
      uv_index: 'Índice UV',
      dew_point_2m: 'Punto de rocío (°C)',
      relative_humidity_2m: '% Humedad relativa',
      wind_speed_10m: 'Viento (km/h)',
      wind_gusts_10m: 'Ráfagas viento (km/h)',
      cloud_cover: 'Cobertura de nubes (%)',
      visibility: 'Visibilidad (m)',
      rain: 'Lluvia (mm)',
      snowfall: 'Nieve nueva (cm)',
      snow_depth: 'Profundidad de nieve (cm)'
    };

    const datasets = COMPARE_MODELS.map((model, index) => ({
      label: modelValues[index].some(Number.isFinite) ? model.label : `${model.label} (sin datos)`,
      data: modelValues[index].map(value => value ?? null),
      borderColor: colors[index],
      backgroundColor: colors[index],
      borderWidth: 1,
      pointRadius: 0,
      pointHitRadius: 8,
      tension: 0.2,
      spanGaps: false
    }));
    datasets.push({
      label: 'Media',
      data: meanValues,
      borderColor: '#ffffff',
      backgroundColor: '#ffffff',
      borderWidth: 6,
      pointRadius: 0,
      pointHitRadius: 9,
      tension: 0.2,
      spanGaps: false
    });

    compareChartInstance = new Chart(ctx, {
      type: 'line',
      data: { labels, datasets },
      options: {
        responsive: false,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        layout: { padding: { top: 12, right: 18, bottom: 8 } },
        scales: {
          x: {
            ticks: { color: '#94a3b8', autoSkip: false },
            grid: {
              color: context => labels[context.index]?.includes('00:00')
                ? 'rgba(56, 189, 248, 0.5)'
                : 'rgba(255, 255, 255, 0.05)',
              lineWidth: context => labels[context.index]?.includes('00:00') ? 1.5 : 1
            }
          },
          y: {
            title: {
              display: true,
              text: variableLabels[variable] || variable,
              color: '#cbd5e1'
            },
            ticks: { color: '#cbd5e1' },
            grid: { color: 'rgba(255, 255, 255, 0.1)' },
            ...(variable === 'rain' ? { beginAtZero: true } : {}),
            ...(variable === 'uv_index' ? { beginAtZero: true } : {}),
            ...(variable === 'snowfall' ? { beginAtZero: true } : {}),
            ...(variable === 'snow_depth' ? { beginAtZero: true } : {}),
            ...(variable === 'relative_humidity_2m' ? { min: 0, max: 100 } : {}),
            ...(variable === 'cloud_cover' ? { min: 0, max: 100 } : {})
          }
        },
        plugins: {
          legend: { labels: { color: '#f8fafc', usePointStyle: true, pointStyle: 'line' } },
          tooltip: { mode: 'index', intersect: false },
          title: {
            display: Boolean(data.locationName),
            text: data.locationName || '',
            color: '#cbd5e1',
            align: 'start'
          }
        }
      }
    });
  }

  compareVariableSelect.addEventListener('change', () => {
    if (lastCompareCoords) {
      fetchCompareData(lastCompareCoords.lat, lastCompareCoords.lon, lastCompareCoords.locationName);
    }
  });

  function average(values) {
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  }

  function hourlyModelMean(hourly, variable, index) {
    if (variable === 'rain') {
      return average(COMPARE_MODELS
        .map(({ key }) => {
          const rain = hourly[`rain_${key}`]?.[index];
          const showers = hourly[`showers_${key}`]?.[index];
          if (!Number.isFinite(rain) && !Number.isFinite(showers)) {
            return NaN;
          }
          return (Number.isFinite(rain) ? rain : 0) +
            (Number.isFinite(showers) ? showers : 0);
        })
                     .filter(Number.isFinite));
    }
    return average(COMPARE_MODELS
      .map(({ key }) => hourly[`${variable}_${key}`]?.[index])
      .filter(Number.isFinite));
  }

  function formatVisibility(meters) {
    if (meters == null || !Number.isFinite(meters)) return '--';
    if (meters > 999) return `${(meters / 1000).toFixed(1)} km`;
    return `${Math.round(meters)} m`;
  }

  function summarizePeriod(hourly, day, startHour, offsetMs, now) {
    const indices = hourly.time.reduce((result, time, index) => {
      const hour = Number(time.slice(11, 13));
      if (time.slice(0, 10) === day && hour >= startHour && hour < startHour + 8) result.push(index);
      return result;
    }, []);
    const endHourIndex = hourly.time.findIndex(time => {
      const timeDay = time.slice(0, 10);
      const hour = Number(time.slice(11, 13));
      const targetHour = startHour + 8;
      if (targetHour === 24) {
        return false;
      }
      if (timeDay === day && hour === targetHour) return true;
      return false;
    });
    const rainTotals = [];
    const winds = [];
    const gusts = [];
    const directions = [];
    const clouds = [];
    const visibilities = [];
    const snowfalls = [];
    const snowDepths = [];
    let snowfallModels = 0;
    let snowyModels = 0;
    const thunderstormCodes = new Set([95, 96, 99, 97]);
    const thunderstormModels = [];
    const peak = variable => {
      let result = null;
        for (const index of indices) {
            const time = hourly.time[index];
            const value = hourlyModelMean(hourly, variable, index);
            if (
                Number.isFinite(value) &&
                (result === null || value > result.value)
            ) {
                result = {
                    value,
                    time: time.slice(11, 16)
                };
            }
        }
        return result;
    };

    COMPARE_MODELS.forEach(({ key }) => {
      const values = variable => indices.map(index => hourly[`${variable}_${key}`]?.[index]);
      
      const rain = values('rain');
      const showers = values('showers');
      const rainTotal = rain.map((r, i) => {
        const rainValid = Number.isFinite(r);
        const showersValid = Number.isFinite(showers[i]);
        if (!rainValid && !showersValid) {
          return null;
        }
        return (rainValid ? r : 0) +
          (showersValid ? showers[i] : 0);
      });
      if (
        rainTotal.length > 0 &&
        rainTotal.every(Number.isFinite)
      ) {
        rainTotals.push(
          rainTotal.reduce((sum, value) => sum + value, 0)
        );
      }
      const wind = values('wind_speed_10m').filter(Number.isFinite);
      const gust = values('wind_gusts_10m').filter(Number.isFinite);
      const direction = values('wind_direction_10m').filter(Number.isFinite);
      const cloud = values('cloud_cover').filter(Number.isFinite);
      const visibility = values('visibility').filter(Number.isFinite);
      const snowfallValues = values('snowfall');
      if (
        snowfallValues.length > 0 &&
        snowfallValues.every(Number.isFinite)
      ) {
        snowfallModels++;
        const totalSnowfall = snowfallValues.reduce(
          (sum, value) => sum + value, 0);
        if (totalSnowfall > 0) {
          snowyModels++;
        }
      }
      const snowDepth = values('snow_depth').filter(Number.isFinite);
      
      if (wind.length) winds.push(average(wind));
      if (gust.length) gusts.push(average(gust));
      if (cloud.length) clouds.push(average(cloud));
      if (visibility.length) visibilities.push(average(visibility));
      if (snowfallValues.length > 0 && snowfallValues.every(Number.isFinite)) {snowfalls.push(snowfallValues.reduce((sum, value) => sum + value, 0));}
      const endSnowDepth = endHourIndex !== -1 ? hourly[`snow_depth_${key}`]?.[endHourIndex]: null;
      if (Number.isFinite(endSnowDepth)) {
        snowDepths.push(endSnowDepth);
      } else if (snowDepth.length) {
        snowDepths.push(snowDepth[snowDepth.length - 1]);
      }
      
      if (direction.length) {
        const x = average(direction.map(value => Math.cos(value * Math.PI / 180)));
        const y = average(direction.map(value => Math.sin(value * Math.PI / 180)));
        if (Math.hypot(x, y) > 1e-6) directions.push(Math.atan2(y, x));
      }
      
      const weatherCodes = values('weather_code');
      const hasThunderstorm = weatherCodes.some(code => thunderstormCodes.has(code));
      if (hasThunderstorm) thunderstormModels.push(key);
    });

    const rainHourlyPeak = indices.reduce((peak, index) => {
      const rainyValues = COMPARE_MODELS.map(({ key }) => {
        const rain = hourly[`rain_${key}`]?.[index];
        const showers = hourly[`showers_${key}`]?.[index];
        if (!Number.isFinite(rain) && !Number.isFinite(showers)) {
          return null;
        }
        return (Number.isFinite(rain) ? rain : 0) +
          (Number.isFinite(showers) ? showers : 0);
      }).filter(value => Number.isFinite(value) && value > 0);
      if (!rainyValues.length) {
        return peak;
      }
      const mean = average(rainyValues);
      if (peak === null || mean > peak.value) {
        return {
          value: mean,
          time: hourly.time[index].slice(11, 16)
        };
      }
      return peak;
    }, null);

    const rainyModels = rainTotals.filter(value => value > 0);
    let direction = '—';
    if (directions.length) {
      const x = average(directions.map(Math.cos));
      const y = average(directions.map(Math.sin));
      if (Math.hypot(x, y) > 1e-6) {
        const degrees = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
        direction = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'][Math.round(degrees / 22.5) % 16];
      }
    }
    
    const thunderstormPercent = COMPARE_MODELS.length > 0 ? Math.round(100 * thunderstormModels.length / COMPARE_MODELS.length) : 0;
    
    const visibilityWithHour = indices.map(index => {
      const time = hourly.time[index];
      const values = variable => COMPARE_MODELS.map(model => hourly[`${variable}_${model.key}`]?.[index]).filter(Number.isFinite);
      const visibility = values('visibility');
      return { value: visibility.length ? average(visibility) : null, time: time.slice(11, 16) };
    });
    const visibility_min = visibilityWithHour.reduce((min, current) => {
      if (!Number.isFinite(current.value)) {
        return min;
      }
      if (min === null || current.value < min.value) {
        return current;
      }
      return min;
    }, null);
    
    const snowfall_avg = snowfalls.length > 0 ? average(snowfalls) : null;
    const snowfallRatio = snowfallModels > 0
      ? snowyModels / snowfallModels: 0;
    const hasSnowfall = snowfallRatio >= 0.3;
    const snow_depth_avg = snowDepths.length > 0 ? average(snowDepths) : null;
    const snowfallPeak = peak('snowfall');
    const uvPeak = peak('uv_index');
    
    return {
      rainPercent: rainTotals.length ? Math.round(100 * rainyModels.length / rainTotals.length) : null,
      rainAmount: rainTotals.length ? (rainyModels.length ? average(rainyModels) : 0) : null,
      rainModels: rainTotals.length,
      rainHourlyPeak: rainHourlyPeak,
      rainyModels: rainyModels.length,
      direction,
      wind: average(winds),
      gust: average(gusts),
      windPeak: peak('wind_speed_10m'),
      gustPeak: peak('wind_gusts_10m'),
      cloud: average(clouds),
      visibility: average(visibilities),
      visibility_min: visibility_min,
      snowfall_avg: snowfall_avg,
      hasSnowfall: hasSnowfall,
      snowfallModels: snowfallModels,
      snowyModels: snowyModels,
      snowfallPercent: snowfallModels > 0 ? Math.round(100 * snowyModels / snowfallModels) : null,
      snow_depth_avg: snow_depth_avg,
      snowfallPeak: snowfallPeak,
      uvPeak: uvPeak,
      thunderstormPercent: thunderstormPercent >= 5 ? thunderstormPercent : 0,
      thunderstormModels: thunderstormModels.length
    };
  }

  function getSummaryWeatherEmoji(half) {
    if (!Number.isFinite(half.cloud) || !half.rainModels || !Number.isFinite(half.rainAmount)) {
      return { emoji: '❔', label: 'Datos insuficientes de nubosidad o lluvia' };
    }

    const rainRatio = half.rainyModels / half.rainModels;
    const hasRain = rainRatio >= 0.3;

    if (hasRain) {      
      return half.cloud < 70
        ? { emoji: '🌦️', label: 'Precipitación con claros' }
        : { emoji: '🌧️', label: 'Precipitación con nubosidad' };
    }
    if (half.cloud <= 10) return { emoji: '☀️', label: 'Despejado' };
    if (half.cloud <= 25) return { emoji: '🌤️', label: 'Poco nuboso' };
    if (half.cloud <= 50) return { emoji: '⛅', label: 'Nubes y claros' };
    if (half.cloud < 90) return { emoji: '🌥️', label: 'Muy nuboso' };
    return { emoji: '☁️', label: 'Cubierto' };
  }

  function getThunderstormEmoji(half) {
    if (half.thunderstormPercent >= 5) {
      return { emoji: '⚡', label: 'Posible tormenta' };
    }
    return null;
  }

  function getSummaryWindEmoji(half) {
    if (half.wind >= 30 || half.gust >= 40) return { emoji: '💨', label: 'Viento fuerte' };
    if (half.wind >= 15 || half.gust >= 30) return { emoji: '🍃', label: 'Viento apreciable' };
    return null;
  }

  function getSummarySnowfallEmoji(half) {
    if (half.hasSnowfall) return { emoji: '❄️', label: 'Nieve nueva' };
    return null;
  }

  function renderfourDaySummary(data) {
    const RAIN_8H_WARNING = 15;
    const RAIN_8H_ALERT = 25;
    const RAIN_PEAK_WARNING = 4;
    const RAIN_PEAK_ALERT = 7;
    if (!data.daily?.time || !data.hourly?.time) throw new Error('Datos de resumen incompletos');
    const format = (value, unit) => value === null ? '—' : `${value.toFixed(1)} ${unit}`;
    const formatPeak = peak => peak ? `(${format(peak.value, 'km/h,')} ${peak.time})` : '';
    const now = Date.now();
    const offsetMs = (data.utc_offset_seconds || 0) * 1000;
    const cards = data.daily.time.slice(0, 4).map((day, index) => {
      const date = new Date(`${day}T12:00:00`);
      const title = date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' });
      const temperatures = variable => COMPARE_MODELS
        .map(model => data.daily[`${variable}_${model.key}`]?.[index])
        .filter(Number.isFinite);
      const min = average(temperatures('temperature_2m_min'));
      const max = average(temperatures('temperature_2m_max'));
      const periods = ['00–08', '08–16', '16–24'];
      const summaries = [0, 8, 16].map(start => summarizePeriod(data.hourly, day, start, offsetMs, now));
      const coverage = summaries.every(summary => summary.rainModels === summaries[0].rainModels)
        ? `${summaries[0].rainModels} de ${COMPARE_MODELS.length} modelos con datos disponibles`
        : `Modelos con datos: ${summaries.map((summary, i) => `${periods[i]}= ${summary.rainModels} de ${COMPARE_MODELS.length}`).join(' · ')}`;
      const periodCards = summaries.map((half, index) => {
        const rainAmountClass = half.rainAmount >= RAIN_8H_ALERT? 'rain-alert': half.rainAmount >= RAIN_8H_WARNING? 'rain-warning': '';
        const rainPeakClass = half.rainHourlyPeak?.value >= RAIN_PEAK_ALERT? 'rain-alert': half.rainHourlyPeak?.value >= RAIN_PEAK_WARNING? 'rain-warning': '';
        const rainAmountText = `<span class="${rainAmountClass}">${format(half.rainAmount, 'mm en 8h')}</span>`;
        const rainPeakText = half.rainHourlyPeak?.value >= 0.05? ` (<span class="${rainPeakClass}">${format(half.rainHourlyPeak.value, 'mm/h')}</span>, ${half.rainHourlyPeak.time})`: '';
        const rain = half.rainPercent === null? '—': `${half.rainPercent}% de consenso · ${rainAmountText}${rainPeakText}`;
        const rainCount = half.rainModels
          ? `indicada por ${half.rainyModels} de ${half.rainModels} modelos`
          : 'Sin datos de lluvia';
        const visibility = half.visibility == null ? '—' : formatVisibility(half.visibility);
        const visibility_min = half.visibility_min == null || half.visibility_min.value == null ? '' : ` (${formatVisibility(half.visibility_min.value)}, ${half.visibility_min.time})`;
        const weatherEmoji = getSummaryWeatherEmoji(half);
        const windEmoji = getSummaryWindEmoji(half);
        const snowfallEmoji = getSummarySnowfallEmoji(half);
        const thunderstormEmoji = getThunderstormEmoji(half);
        const thunderstormLine = half.thunderstormPercent >= 5 ? `<div>Tormenta: <strong>${half.thunderstormPercent}% de los modelos</strong></div>` : '';
        const snowfallPeakStr = half.snowfallPeak ? `(${half.snowfallPeak.value.toFixed(1)} cm, ${half.snowfallPeak.time})` : '';
        const snowfallLine = half.hasSnowfall ? `<div>Nieve nueva: <strong>${half.snowfall_avg.toFixed(1)} cm en 8h</strong> ${snowfallPeakStr}</div>` : '';
        const snowDepthLine = half.snow_depth_avg !== null && half.snow_depth_avg > 0.01 ? `<div>Profundidad de nieve: <strong>${(half.snow_depth_avg * 100).toFixed(1)} cm</strong></div>` : '';
        const uvValue = half.uvPeak?.value;
        const uvClass = Number.isFinite(uvValue) && uvValue > 8 ? 'uv-alert' : '';
        const uvLine = Number.isFinite(uvValue) && uvValue > 6 ? `<div>Índice UV: <strong class="${uvClass}">${uvValue.toFixed(1)}</strong> (${half.uvPeak.time})</div>` : '';
        return `<div class="summary-half">
          <div>
            <div class="wind-half-label">${periods[index].replace('–', ':00–')}:00</div>
            <div>Lluvia: <strong class="rain-percentage">${rain}</strong></div>
            <div class="summary-coverage">${rainCount}</div>
            ${thunderstormLine}
            <div>Nubosidad: <strong>${format(half.cloud, '%')}</strong></div>
            ${uvLine}
            <div>Visibilidad: <strong>${visibility}</strong>${visibility_min}</div>
            <div>Viento: <strong>${half.direction} ${format(half.wind, 'km/h')}</strong> ${formatPeak(half.windPeak)}</div>
            <div>Rachas: <strong>${format(half.gust, 'km/h')}</strong> ${formatPeak(half.gustPeak)}</div>
            ${snowfallLine}
            ${snowDepthLine}
          </div>
          <div class="summary-emoji">
            <span role="img" aria-label="${weatherEmoji.label}" title="${weatherEmoji.label}">${weatherEmoji.emoji}</span>
            ${windEmoji ? `<span role="img" aria-label="${windEmoji.label}" title="${windEmoji.label}">${windEmoji.emoji}</span>` : ''}
            ${snowfallEmoji ? `<span role="img" aria-label="${snowfallEmoji.label}" title="${snowfallEmoji.label}">${snowfallEmoji.emoji}</span>` : ''}
            ${thunderstormEmoji ? `<span role="img" aria-label="${thunderstormEmoji.label}" title="${thunderstormEmoji.label}">${thunderstormEmoji.emoji}</span>` : ''}
          </div>
        </div>`;
      }).join('');
      return `<article class="daily-summary-card">
        <h3 class="daily-card-day">${title}</h3>
        <div class="summary-coverage">${coverage}</div>
        <div class="daily-info-row"><span>Mín / máx</span><strong><span class="temp-min">${format(min, '°C')}</span> / <span class="temp-max">${format(max, '°C')}</span></strong></div>
        ${periodCards}
      </article>`;
    });
    fourDaySummaryContainer.innerHTML = cards.join('');
    if (!cards.length) throw new Error('No hay días disponibles');
  }

  async function fetchfourDaySummary(lat, lon) {
    const request = ++summaryRequest;
    fourDaySummaryContainer.textContent = 'Cargando resumen de 4 días...';
    const modelKeys = COMPARE_MODELS.map(model => model.key).join(',');
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_min,temperature_2m_max&hourly=uv_index,rain,showers,relative_humidity_2m,visibility,snowfall,snow_depth,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,weather_code&models=${modelKeys}&timezone=auto&forecast_days=4`;
    try {
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.reason || 'Error de Open-Meteo');
      if (request === summaryRequest) renderfourDaySummary(data);
    } catch (err) {
      if (request === summaryRequest) {
        console.error('Error al obtener el resumen de 4 días:', err);
        fourDaySummaryContainer.textContent = 'No se pudo cargar el resumen de 4 días. Vuelve a intentarlo.';
      }
    }
  }

