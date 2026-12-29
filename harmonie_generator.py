import os
import re
import ast
import sys
import json
import glob
import shutil
import tarfile
import requests
import tifffile
import matplotlib.pyplot as plt
import matplotlib.colors as mcolors
import matplotlib.patheffects as path_effects
import cartopy.crs as ccrs
import cartopy.feature as cfeature
import numpy as np
from scipy.ndimage import median_filter, gaussian_filter, maximum_filter
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
from cartopy.io import shapereader
from shapely.prepared import prep
from shapely.geometry import Point
import time

# ==========================================
# 1. PALETAS DE COLORES PERSONALIZADAS
# ==========================================

def create_colormap(stops, name):
    """Interpolación lineal entre puntos definidos en unidades físicas."""
    low, high = stops[0][0], stops[-1][0]
    return mcolors.LinearSegmentedColormap.from_list(
        name, [((value - low) / (high - low), color) for value, color in stops], N=4096
    )

def create_nonlinear_legend(cmap, vmin, vmax, values, positions):
    """
    Crea una paleta para una leyenda no lineal.

    cmap: paleta original del mapa.
    vmin, vmax: límites originales de la paleta.
    values: valores meteorológicos de referencia.
    positions: posiciones relativas entre 0 y 1.

    Los colores originales se conservan exactamente.
    Solo cambia su distribución visual en la leyenda.
    """

    values = np.asarray(values, dtype=float)
    positions = np.asarray(positions, dtype=float)

    visual_positions = np.linspace(0, 1, 4096)

    physical_values = np.interp(
        visual_positions,
        positions,
        values
    )

    original_norm = mcolors.Normalize(
        vmin=vmin,
        vmax=vmax,
        clip=True
    )

    colors = cmap(original_norm(physical_values))

    legend_cmap = mcolors.ListedColormap(colors)

    return legend_cmap

raw_wind_stops_kmh = [
    (0, '#d2eaf3'), (5, '#9ddff6'), (10, '#64d3fa'), (15, '#15c2ff'),
    (20, '#00bcc9'), (25, '#27a937'), (30, '#39e317'), (35, '#daef00'),
    (40, '#dbcc00'), (45, '#daaa00'), (50, '#d58600'), (55, '#d06900'),
    (60, '#c84a00'), (70, '#b62000'), (80, '#9d0000'), (90, '#740000'),
    (100, '#34001c'), (125, '#740090'), (150, '#af14e5'), (175, '#e363ff'),
    (200, '#fb30b8'), (225, '#ff045d'), (250, '#d521d4'), (275, '#7167ff'),
    (300, '#5246f7'), (350, '#2818ea')
]
custom_wind_cmap = create_colormap(raw_wind_stops_kmh, 'wind_kmh')
wind_levels_kmh = [v for v, _ in raw_wind_stops_kmh]

raw_temp_stops = [
    (-60, '#8e0042'), (-50, '#880055'), (-40, '#780072'), (-30, '#a800b5'),
    (-28, '#a004a3'), (-26, '#9b0795'), (-24, '#950a88'), (-22, '#8e0d7d'),
    (-20, '#871169'), (-18, '#900d71'), (-16, '#980a79'), (-14, '#a00780'),
    (-12, '#a90489'), (-10, '#af0b91'), (-8, '#b7339f'), (-6, '#ba5daa'),
    (-4, '#c699c4'), (-2, '#cfb8d5'), (0, '#dce4ed'), (2, '#92d3f5'),
    (4, '#58c5fb'), (6, '#2ea7fe'), (8, '#3b88f8'), (10, '#4c67eb'),
    (12, '#3e5ae6'), (14, '#2246d4'), (16, '#0080b0'), (18, '#21b730'),
    (20, '#1aa125'), (22, '#158b17'), (24, '#97d800'), (26, '#dec100'),
    (28, '#ec6500'), (30, '#e32e00'), (32, '#d80800'), (34, '#b80100'),
    (36, '#a80000'), (38, '#880000'), (40, '#680000'), (42, '#480000')
]
custom_temp_cmap = create_colormap(raw_temp_stops, 'temp_celsius')
temp_levels = np.arange(-60, 43, 2)

raw_precip_stops = [
    (0, '#ffffff'), (0.5, '#93afe4'), (1.5, '#7898f7'),
    (3, '#4644fc'), (5, '#12c503'), (8, '#ecc900'),
    (10, '#d98714'), (15, '#d61515'), (30, '#7d0223'),
    (60, '#dfb4de'), (100, '#ffffff')
]
custom_precip_cmap = create_colormap(raw_precip_stops, 'precip_mmh')
precip_levels = [v for v, _ in raw_precip_stops]

# La paleta de precipitación acumulada se conserva sin cambios.
raw_precip_acc_stops = [
    (0.0, '#ffffff'),
    (1.0, '#85a2e4'),
    (3.0, '#5a87f7'),
    (5.0, '#06ba71'),
    (10.0, '#09c002'),
    (15.0, '#2ccf00'),
    (20.0, '#6bda00'),
    (30.0, '#a9df00'),
    (40.0, '#a5df00'),
    (50.0, '#e1e400'),
    (60.0, '#f8e600'),
    (80.0, '#ec7e00'),
    (100.0, '#c51718'),
    (120.0, '#e03b61'),
    (150.0, "#ff87bb"),
    (200.0, '#b83361'),
    (250.0, '#800040'),
    (300.0, '#a5369a'),
    (400.0, '#dfb4de'),
    (500.0, '#ffffff')
]

custom_precip_acc_cmap = create_colormap(raw_precip_acc_stops, 'precip_acc_mm')
precip_acc_levels = [0, 1, 3, 5, 10, 15, 20, 30, 40, 50, 60, 80, 100, 125, 150, 200, 250, 300, 400, 500]

# Paleta exclusiva para la barra de temperatura: recorta los colores < -30 C.
# La capa del mapa sigue representando desde -60 C.
temp_legend_min, temp_legend_max = -30, 42
_temp_full_norm = mcolors.Normalize(vmin=-60, vmax=42)
temp_legend_cmap = mcolors.LinearSegmentedColormap.from_list(
    'temp_legend',
    custom_temp_cmap(_temp_full_norm(np.linspace(temp_legend_min, temp_legend_max, 4096))),
    N=4096
)

# ==========================================
# 2. CONFIGURACIÓN DE PRODUCTOS Y REGIONES
# ==========================================
# 'tif' = sufijo del fichero de AEMET del que se decodifican los valores
# 'smooth' = sigma (en píxeles de 0.025°) del suavizado que elimina el efecto escalón de la leyenda
PRODUCTS = {
    'TEMP2m': {
        'name': 'Temperatura (°C) 2m',
        'levels': temp_levels,
        'cmap': custom_temp_cmap,
        'tif': '11',
        'smooth': 2.0,
    },
    'PRECIP': {
        'name': 'Precipitación (mm/h)',
        'levels': precip_levels,
        'cmap': custom_precip_cmap,
        'tif': '61_1HH',
        'smooth': 0.8,
    },
    'PRECIP_ACC': {
        'name': 'Precipitación Acumulada Total (mm)',
        'levels': precip_acc_levels,
        'cmap': custom_precip_acc_cmap,
        'tif': '61_1HH',
        'smooth': 0.8,
    },
    'VIENTO10': {
        'name': 'Viento (km/h) 10m',
        'levels': wind_levels_kmh,
        'cmap': custom_wind_cmap,
        'tif': '32',
        'smooth': 1.5,
    }
}

# label_px = separación (en píxeles) de los valores numéricos de precipitación
# barb_step = salto sobre la rejilla de 0.4° de direcciones de viento
REGIONS = {
    'iberia': {
        'display_name': 'PENÍNSULA IBÉRICA',
        'extent': [-10.5, 4.5, 35.5, 44.5],
        'scale': '50m',
        'label_px': 20,
        'barb_step': 2,
        'products': ['PRECIP', 'PRECIP_ACC', 'TEMP2m', 'VIENTO10']
    },
    'mediterraneo': {
        'display_name': 'CATALUÑA, VALÉNCIA Y BALEARES',
        'extent': [-1.5, 5.0, 37.8, 43.0],
        'scale': '10m',
        'label_px': 10,
        'barb_step': 1,
        'products': ['PRECIP', 'PRECIP_ACC', 'TEMP2m', 'VIENTO10']
    }
}

# ==========================================
# AEROPUERTOS PARA ETIQUETAS DE TEMPERATURA
# Formato: ICAO: (latitud, longitud)
# ==========================================

AIRPORTS = {
    'LEBL': (41.296, 2.082),
    'LERS': (41.147, 1.1684),
    'LEGE': (41.904, 2.762),
    'LEZG': (41.662, -1.0487),
    'LFBO': (43.587164, 1.499272),
    'LEDA': (41.728, 0.535),
    'LFMP': (42.742769, 2.871185),

    'LEPA': (39.5532, 2.73778),
    'LEIB': (38.874, 1.3728),
    'LEMH': (39.864, 4.2226),

    'LECH': (40.2127, 0.0716),
    'LEVC': (39.488, -0.4835),
    'LEAL': (38.284, -0.5635),
    'LEMI': (37.805602, -1.127347),

    'LEMD': (40.495, -3.561),
    'LESA': (40.951, -5.501),
    'PuenteCongosto': (40.489407, -5.526178),
    'CiudadReal': (38.98395, -3.929968),
    'Mulhacen': (37.053333, -3.311389),
    'Aneto': (42.631111, 0.656667),
    'VallNuria': (42.397071, 2.153502),
    'Soria': (41.764223, -2.464277),
    'LEVD': (41.706, -4.851),
    'LELN': (42.59, -5.64),
    'LEBG': (42.357607, -3.616997),
    'LEBZ': (38.89125, -6.82133),
    'LEAB': (38.945093, -1.879584),
    'LEBA': (37.843339, -4.846625),
    'LEAM': (36.843994, -2.372),
    'LEMG': (36.678545, -4.499955),
    'LEGR': (37.186792, -3.777312),
    'LEZL': (37.417703, -5.894929),
    'LXGB': (36.154017, -5.346184),

    'LPPT': (38.780998, -9.131861),
    'LPPR': (41.248962, -8.68028),
    'LPFR': (37.01746, -7.973934),

    'LEST': (42.897642, -8.418913),
    'LECO': (43.30026, -8.379608),
    'LEVX': (42.232923, -8.626166),
    'LEAS': (43.561619, -6.03091),
    'LEXJ': (43.426929, -3.824272),
    'LEBB': (43.30176, -2.918994),
    'LEVT': (42.88316, -2.727949),
    'LEPP': (42.768244, -1.639449)
}

# Exclusivos de la región Mediterráneo
AIRPORTS_MEDITERRANEO = {
    'Figueres': (42.266631, 2.963843),
    'Vic': (41.930202, 2.254594),
    'LEIG': (41.579018, 1.617346),
    'Tremp': (42.166978, 0.895014),
    'Amposta': (40.707991, 0.582764),
    'Solsona': (41.994576, 1.518404),
    'Tarrega': (41.652055, 1.138622),
    'PalamosStAntoni': (41.849125, 3.103206)
}

# ==========================================
# ETIQUETAS DE ALTITUD EN MONTAÑA
# ==========================================

MOUNTAIN_LABELS = {
    'Aneto': '▲ 3404m',
    'Mulhacen': '▲ 3478m'
}

# ==========================================
# MÁSCARA GEOGRÁFICA PARA EXTREMOS TÉRMICOS
# ==========================================

def create_land_mask(lons, lats, reg_key):

    # Países permitidos según región
    if reg_key == 'iberia':
        allowed_countries = {'Spain', 'Portugal', 'Andorra'}
    else:
        allowed_countries = {'Spain'}

    # Polígonos nacionales de Natural Earth
    shp_path = shapereader.natural_earth(
        resolution='10m',
        category='cultural',
        name='admin_0_countries'
    )

    reader = shapereader.Reader(shp_path)

    geometries = []

    for record in reader.records():
        if record.attributes.get('ADMIN') in allowed_countries:
            geometries.append(prep(record.geometry))

    # Crear máscara sobre la rejilla
    mask = np.zeros((len(lats), len(lons)), dtype=bool)

    for iy, lat in enumerate(lats):
        for ix, lon in enumerate(lons):

            point = Point(lon, lat)

            if any(geom.covers(point) for geom in geometries):
                mask[iy, ix] = True

    return mask

# ==========================================
# 3. DESCARGA DE DATOS (AEMET) Y LECTURA DE GEOTIFF
# ==========================================
DOWNLOAD_URL = "https://www.aemet.es/es/api-eltiempo/modelos/download/harmonie/PB"
WIND_DIR_SUFFIX = 'direcc_viento_33'
GRID_STEP = 0.025   # resolución del ráster en grados
MAX_STEP = 48       # alcance del modelo en horas

output_dir = "HARMONIE"
os.makedirs(output_dir, exist_ok=True)
work_dir = os.path.join(output_dir, "_tmp")
# Si se pasa una carpeta como argumento se usan sus ficheros en lugar de descargar
local_source = sys.argv[1] if len(sys.argv) > 1 else None


def download_with_retries(url, target, attempts=4, timeout=(10, 120)):
    """Descarga el paquete en streaming con reintentos y espera creciente."""
    for attempt in range(attempts):
        try:
            with requests.get(url, stream=True, timeout=timeout) as r:
                if r.status_code == 200:
                    with open(target, "wb") as f:
                        for chunk in r.iter_content(chunk_size=1 << 20):
                            f.write(chunk)
                    if os.path.getsize(target) > 100000:
                        return True
                print(f"    intento {attempt + 1}/{attempts}: HTTP {r.status_code}")
        except requests.exceptions.RequestException as e:
            print(f"    intento {attempt + 1}/{attempts}: {type(e).__name__}")
        if attempt < attempts - 1:
            time.sleep(5 * (attempt + 1))
    return False


def parse_scale(tif_path):
    """Lee la leyenda (tramos y colores) que AEMET incrusta en los metadatos del GeoTIFF."""
    with tifffile.TiffFile(tif_path) as t:
        xml = t.pages[0].tags[42112].value
    raw = re.search(r'<Item name="ESCALA">(.*?)</Item>', xml, re.S).group(1)
    bins = ast.literal_eval(raw)['Lista RGBA']
    colors = np.array([[int(c) for c in b['RGBA'][:3]] for b in bins], dtype=int)
    n = len(bins)
    mids = np.zeros(n)
    for i, b in enumerate(bins):
        lo, hi = b['Valores']
        if lo != '' and hi != '':
            mids[i] = (float(lo) + float(hi)) / 2
    # Tramos abiertos (sin límite inferior o superior): se extrapola con la anchura del vecino
    for i, b in enumerate(bins):
        lo, hi = b['Valores']
        if hi == '' and lo != '':
            width = abs(mids[i + 1] - float(lo)) * 2 if i + 1 < n else 0
            mids[i] = float(lo) + width / 2
        elif lo == '' and hi != '':
            width = abs(float(hi) - mids[i - 1]) * 2 if i > 0 else 0
            mids[i] = float(hi) - width / 2
    return bins, colors, mids


def decode_raster(tif_path, zero_when_transparent=False):
    """Convierte el GeoTIFF RGBA de AEMET en una matriz de valores físicos.

    Cada píxel se asigna al color de leyenda más cercano (el JPEG introduce ruido) y
    se le da el valor central de su tramo. Con zero_when_transparent los píxeles
    transparentes (precipitación inferior a 0.5 mm) valen 0.
    """
    with tifffile.TiffFile(tif_path) as t:
        rgba = t.pages[0].asarray()
    bins, colors, mids = parse_scale(tif_path)
    rgb = rgba[..., :3].astype(int)

    if zero_when_transparent:
        # El último tramo es el transparente: no participa en la clasificación por color
        colors, mids = colors[:-1], mids[:-1]

    dist = np.abs(rgb[..., None, :] - colors[None, None, :, :]).sum(-1)
    idx = dist.argmin(-1)
    idx = median_filter(idx, size=3)
    values = mids[idx]
    if zero_when_transparent:
        values = np.where(rgba[..., 3] < 128, 0.0, values)
    return values.astype(float)


def crop_to_extent(arr, extent, lons_full, lats_full, margin=0.5):
    """Recorta un ráster (lats descendentes) a la región con un pequeño margen."""
    li = np.where((lons_full >= extent[0] - margin) & (lons_full <= extent[1] + margin))[0]
    la = np.where((lats_full >= extent[2] - margin) & (lats_full <= extent[3] + margin))[0]
    sl_lat, sl_lon = slice(la[0], la[-1] + 1), slice(li[0], li[-1] + 1)
    return lons_full[sl_lon], lats_full[sl_lat], arr[sl_lat, sl_lon]


def prepare_files():
    """Descarga y extrae (o localiza) los ficheros y devuelve {(fecha_valida, sufijo): ruta}."""
    if local_source:
        src_dir = local_source
        print(f"-> Usando ficheros locales de: {src_dir}")
    else:
        shutil.rmtree(work_dir, ignore_errors=True)
        os.makedirs(work_dir, exist_ok=True)
        tar_path = os.path.join(work_dir, "harmonie.tar.gz")
        print(f"-> Descargando HARMONIE-AROME (AEMET): {DOWNLOAD_URL}")
        if not download_with_retries(DOWNLOAD_URL, tar_path):
            return None
        print("-> Descomprimiendo...")
        src_dir = os.path.join(work_dir, "extracted")
        os.makedirs(src_dir, exist_ok=True)
        with tarfile.open(tar_path, "r:*") as tar:
            for member in tar.getmembers():
                if member.isfile():
                    clean_name = os.path.basename(member.name).replace(":", "_")
                    member.name = clean_name
                    tar.extract(member, path=src_dir, filter='fully_trusted')
        os.remove(tar_path)

    
    files = {}
    pattern = re.compile(
        r'down_(\d{4}-\d{2}-\d{2}T\d{2}[:_]\d{2}[:_]\d{2}\+00[:_]00)_(.+)\.(?:tif|geojson)$'
    )

    for path in glob.glob(os.path.join(src_dir, "**", "down_*"), recursive=True):
        m = pattern.search(os.path.basename(path))
        if m:
            date_str = m.group(1).replace("_", ":")
            valid = datetime.fromisoformat(date_str)
            files[(valid, m.group(2))] = path

    return files



metric_times = {}


def record_time(phase, start):
    elapsed = time.perf_counter() - start
    total, count = metric_times.get(phase, (0.0, 0))
    metric_times[phase] = (total + elapsed, count + 1)


prepare_start = time.perf_counter()
files = prepare_files()
record_time('Preparación de archivos', prepare_start)
if not files:
    print("Error: no se pudieron obtener los ficheros de HARMONIE-AROME.")
    sys.exit(1)

# El primer plazo disponible es +1h respecto a la salida del modelo
valid_times = sorted({k[0] for k in files if k[1] == '11'})
run_datetime = valid_times[0] - timedelta(hours=1)
year_str, month_str, day_str = run_datetime.strftime("%Y"), run_datetime.strftime("%m"), run_datetime.strftime("%d")
run_str = run_datetime.strftime("%H")
date_key = f"{year_str}{month_str}{day_str}"
print(f"-> Run detectado: {date_key} {run_str}Z | Plazos disponibles: {len(valid_times)}")

expected_run = os.environ.get("HARMONIE_EXPECTED_RUN")
if expected_run and date_key + run_str < expected_run:
    print(f"AEMET ofrece {date_key}{run_str}, pero se esperaba {expected_run}; "
          "se conserva la publicación anterior y se volverá a intentar.")
    sys.exit(75)

# Rejilla de los GeoTIFF: esquina superior izquierda de pixel en (-11.0125, 44.4875)
sample_tif = files[(valid_times[0], '11')]
with tifffile.TiffFile(sample_tif) as t:
    page = t.pages[0]
    ny, nx = page.shape[:2]
    tie = page.tags[33922].value
lons_full = tie[3] + GRID_STEP * (np.arange(nx) + 0.5)
lats_full = tie[4] - GRID_STEP * (np.arange(ny) + 0.5)

# ==========================================
# 4. BUCLE DE PROCESAMIENTO Y GENERACIÓN DE MAPAS
# ==========================================
image_counters = {reg: {prod: 0 for prod in REGIONS[reg]['products']} for reg in REGIONS}
total_images = 0
start_time_global = time.perf_counter()
madrid_tz = ZoneInfo("Europe/Madrid")

cumulative_precip = None   # mm acumulados (rejilla completa)
precip_chain_ok = True     # se rompe si falta alguna hora de precipitación
land_mask_cache = {}

for valid_dt in valid_times:
    f_hour = int((valid_dt - run_datetime).total_seconds() // 3600)
    if f_hour > MAX_STEP:
        continue
    f_str = f"{f_hour:03d}"
    valid_local_str = valid_dt.astimezone(madrid_tz).strftime("%d/%m %H:00")
    print(f"Procesando plazo +{f_str}h...")

    smoothing_cache = {}
    rasters = {}
    for suffix in ('11', '32', '61_1HH'):
        path = files.get((valid_dt, suffix))
        if path is None:
            print(f" -> Aviso: falta el fichero '{suffix}' en +{f_str}h")
            continue
        decode_start = time.perf_counter()
        try:
            rasters[suffix] = decode_raster(path, zero_when_transparent=(suffix == '61_1HH'))
        except Exception as e:
            print(f" -> Error decodificando '{suffix}' en +{f_str}h: {e}")
        finally:
            record_time('Decodificación', decode_start)

    if '61_1HH' in rasters and precip_chain_ok:
        cumulative_precip = rasters['61_1HH'].copy() if cumulative_precip is None else cumulative_precip + rasters['61_1HH']
    else:
        precip_chain_ok = False

    wind_points = None
    wind_path = files.get((valid_dt, WIND_DIR_SUFFIX))
    if wind_path:
        try:
            with open(wind_path) as f:
                feats = json.load(f)['features']
            wind_points = np.array([[*ft['geometry']['coordinates'], ft['properties']['ang_viento']] for ft in feats])
        except Exception as e:
            print(f" -> Aviso: no se pudo leer la dirección del viento en +{f_str}h: {e}")

    for reg_key, reg_config in REGIONS.items():
        extent = reg_config['extent']
        for prod_key in reg_config['products']:
            config = PRODUCTS[prod_key]
            fig = None
            try:
                if prod_key == 'PRECIP_ACC':
                    full = cumulative_precip if precip_chain_ok else None
                elif prod_key == 'PRECIP':
                    full = rasters.get('61_1HH')
                else:
                    full = rasters.get(config['tif'])
                if full is None:
                    print(f" -> Aviso: sin datos para {prod_key} ({reg_key}) en +{f_str}h")
                    continue

                smooth_start = time.perf_counter()
                # La precipitación horaria y la acumulada comparten TIFF, pero no datos.
                cache_key = (prod_key, config['smooth'])
                if cache_key not in smoothing_cache:
                    smoothing_cache[cache_key] = gaussian_filter(full, config['smooth']) if config['smooth'] else full
                    record_time('Suavizado calculado', smooth_start)
                else:
                    record_time('Suavizado reutilizado', smooth_start)
                data = smoothing_cache[cache_key]

                crop_start = time.perf_counter()
                lons_sub, lats_sub, data_sub = crop_to_extent(data, extent, lons_full, lats_full)
                record_time('Recorte', crop_start)

                filepath = os.path.join(output_dir, f"HARMONIE-{reg_key}-{prod_key}-{date_key}{run_str}-{f_str}.png")

                draw_start = time.perf_counter()
                fig = plt.figure(figsize=(10, 7.5), facecolor='white')
                ax = plt.axes(projection=ccrs.PlateCarree(), facecolor='white')
                ax.set_extent(extent, crs=ccrs.PlateCarree())

                ax.add_feature(cfeature.LAND.with_scale(reg_config['scale']), facecolor='#f0f0f0')
                ax.add_feature(cfeature.OCEAN.with_scale(reg_config['scale']), facecolor='#e8f4f8')
                ax.add_feature(cfeature.COASTLINE.with_scale(reg_config['scale']), edgecolor='#333333', linewidth=1.1)
                ax.add_feature(cfeature.BORDERS.with_scale(reg_config['scale']), edgecolor='#666666', linestyle=':', linewidth=0.8)

                # Colores continuos con normalización física; sin mezcla con el fondo.
                stops = {
                    'TEMP2m': raw_temp_stops,
                    'VIENTO10': raw_wind_stops_kmh,
                    'PRECIP': raw_precip_stops,
                    'PRECIP_ACC': raw_precip_acc_stops,
                }[prod_key]
                norm = mcolors.Normalize(vmin=stops[0][0], vmax=stops[-1][0], clip=True)
                contour = ax.pcolormesh(
                    lons_sub, lats_sub, data_sub, cmap=config['cmap'], norm=norm,
                    shading='auto', transform=ccrs.PlateCarree(), alpha=1.0,
                    rasterized=True
                )

                if prod_key == 'VIENTO10' and wind_points is not None:
                    try:
                        lon_p, lat_p, ang = wind_points[:, 0], wind_points[:, 1], wind_points[:, 2]
                        ix = np.round((lon_p - lon_p.min()) / 0.4).astype(int)
                        iy = np.round((lat_p - lat_p.min()) / 0.4).astype(int)
                        step = reg_config['barb_step']
                        keep = (ix % step == 0) & (iy % step == 0) \
                            & (lon_p >= extent[0]) & (lon_p <= extent[1]) & (lat_p >= extent[2]) & (lat_p <= extent[3])
                        lon_p, lat_p, ang = lon_p[keep], lat_p[keep], ang[keep]
                        # Velocidad (km/h) de la rejilla fina en cada punto y dirección meteorológica (de donde sopla)
                        ci = np.clip(np.round((lon_p - lons_full[0]) / GRID_STEP).astype(int), 0, nx - 1)
                        cj = np.clip(np.round((lats_full[0] - lat_p) / GRID_STEP).astype(int), 0, ny - 1)
                        speed = data[cj, ci]
                        rad = np.radians(ang)
                        barbs = ax.barbs(
                            lon_p, lat_p, speed * np.sin(rad), speed * np.cos(rad),
                            transform=ccrs.PlateCarree(),
                            length=5, color='black', alpha=1.0, linewidth=0.5
                        )
                        barbs.set_path_effects([
                            path_effects.Stroke(linewidth=1.5, foreground='white'),
                            path_effects.Normal()
                        ])
                    except Exception as wind_err:
                        print(f" -> Aviso: No se pudieron pintar las barbas de viento: {wind_err}")

                # ==========================================
                # ETIQUETAS DE PRECIPITACIÓN EN MÁXIMOS LOCALES
                # ==========================================

                if prod_key in ('PRECIP', 'PRECIP_ACC'):

                    # Configuración según región
                    if reg_key == 'iberia':
                        min_distance = 55
                        max_labels = 35
                    else:
                        min_distance = 45
                        max_labels = 25

                    # Umbral mínimo de precipitación
                    min_value = 1.0

                    # Detectar máximos locales
                    local_max = maximum_filter(
                        data_sub,
                        size=21,
                        mode='nearest'
                    )

                    # Candidatos que coinciden con un máximo local
                    candidates = (
                        (data_sub == local_max) &
                        (data_sub >= min_value) &
                        np.isfinite(data_sub)
                    )

                    # Excluir puntos fuera de la región visible
                    visible = (
                        (lons_sub >= extent[0]) &
                        (lons_sub <= extent[1])
                    )

                    visible_lat = (
                        (lats_sub >= extent[2]) &
                        (lats_sub <= extent[3])
                    )

                    candidates &= visible_lat[:, None] & visible[None, :]

                    # Coordenadas de los máximos candidatos
                    ys, xs = np.where(candidates)

                    values = data_sub[ys, xs]

                    # Ordenar de mayor a menor precipitación
                    order = np.argsort(values)[::-1]

                    selected = []

                    for idx in order:

                        y = ys[idx]
                        x = xs[idx]

                        # Separación mínima entre etiquetas
                        too_close = any(
                            (x - sx)**2 + (y - sy)**2 < min_distance**2
                            for sy, sx in selected
                        )

                        if too_close:
                            continue

                        selected.append((y, x))

                        if len(selected) >= max_labels:
                            break

                    # Dibujar etiquetas
                    for i, (y, x) in enumerate(selected):

                        value = data_sub[y, x]

                        lon_val = lons_sub[x]
                        lat_val = lats_sub[y]

                        # El primer valor es el máximo seleccionado
                        is_maximum = (i == 0)

                        fontsize = 10 if is_maximum else 7

                        txt = ax.text(
                        lon_val,
                            lat_val,
                            f"{value:.0f}",
                            color='black',
                            fontsize=fontsize,
                            fontweight='bold',
                            ha='center',
                            va='center',
                            transform=ccrs.PlateCarree(),
                            zorder=20
                        )

                        txt.set_path_effects([
                            path_effects.withStroke(
                                linewidth=2.5 if is_maximum else 2,
                                foreground='white'
                            )
                        ])

                if 'TEMP' in prod_key:

                    # ==========================================
                    # ISOTERMA DE 0 °C DESTACADA
                    # ==========================================

                    zero_contour = ax.contour(
                        lons_sub, lats_sub, data_sub,
                        levels=[0],
                        colors='black',
                        linewidths=0.75,
                        transform=ccrs.PlateCarree(),
                        alpha=1.0
                    )

                    # ==========================================
                    # ETIQUETAS DE ISOTERMAS
                    # ==========================================

                    # Aeropuertos disponibles para esta región
                    region_airports = AIRPORTS.copy()

                    if reg_key == 'mediterraneo':
                        region_airports.update(AIRPORTS_MEDITERRANEO)

                    # Filtrar aeropuertos dentro de los límites del mapa
                    visible_airports = {
                        icao: (lat, lon)
                        for icao, (lat, lon) in region_airports.items()
                        if (
                            extent[0] <= lon <= extent[1]
                            and extent[2] <= lat <= extent[3]
                        )
                    }

                    # ==========================================
                    # TEMPERATURAS EN AEROPUERTOS
                    # ==========================================

                    for icao, (lat, lon) in visible_airports.items():

                        # Buscar el píxel más cercano del modelo
                        ix = np.abs(lons_sub - lon).argmin()
                        iy = np.abs(lats_sub - lat).argmin()

                        temp_value = data_sub[iy, ix]

                        if not np.isfinite(temp_value):
                            continue

                        txt = ax.text(
                            lon,
                            lat,
                            f"{temp_value:.0f}°",
                            transform=ccrs.PlateCarree(),
                            fontsize=8,
                            fontweight='bold',
                            color='black',
                            ha='center',
                            va='center',
                            zorder=26
                        )

                        txt.set_path_effects([
                            path_effects.withStroke(
                                linewidth=2.5,
                                foreground='white'
                            )
                        ])

                        # ==========================================
                        # ETIQUETAS DE ALTITUD EN MONTAÑA
                        # ==========================================

                        if icao in MOUNTAIN_LABELS:

                            altitude_txt = ax.annotate(
                                MOUNTAIN_LABELS[icao],
                                xy=(lon, lat),
                                xycoords=ccrs.PlateCarree()._as_mpl_transform(ax),
                                xytext=(0, -9),
                                textcoords='offset points',
                                fontsize=6,
                                fontweight='normal',
                                color='black',
                                ha='center',
                                va='top',
                                zorder=27
                            )

                            altitude_txt.set_path_effects([
                                path_effects.withStroke(
                                    linewidth=1.5,
                                    foreground='white'
                                )
                            ])

                    # ==========================================
                    # TEMPERATURAS MÍNIMA Y MÁXIMA DEL MAPA
                    # ==========================================

                    # Seleccionar únicamente las celdas visibles
                    visible_lon = (
                        (lons_sub >= extent[0]) &
                        (lons_sub <= extent[1])
                    )

                    visible_lat = (
                        (lats_sub >= extent[2]) &
                        (lats_sub <= extent[3])
                    )

                    visible_data = data_sub[np.ix_(visible_lat, visible_lon)]
                    visible_lons = lons_sub[visible_lon]
                    visible_lats = lats_sub[visible_lat]

                    # Aplicar máscara terrestre según la región
                    if reg_key not in land_mask_cache:
                        land_mask_cache[reg_key] = create_land_mask(
                            visible_lons,
                            visible_lats,
                            reg_key
                        )

                    land_mask = land_mask_cache[reg_key]

                    # Excluir mar y territorios no permitidos
                    visible_data = np.where(
                        land_mask,
                        visible_data,
                        np.nan
                    )

                    # Ignorar valores no válidos
                    if visible_data.size > 0 and np.isfinite(visible_data).any():

                        # Localizar mínimo y máximo absolutos
                        min_idx = np.unravel_index(
                            np.nanargmin(visible_data),
                            visible_data.shape
                        )

                        max_idx = np.unravel_index(
                            np.nanargmax(visible_data),
                            visible_data.shape
                        )

                        extremes = [
                            ('min', min_idx),
                            ('max', max_idx)
                        ]

                        for extreme_type, (iy, ix) in extremes:

                            lon_ext = visible_lons[ix]
                            lat_ext = visible_lats[iy]
                            temp_ext = visible_data[iy, ix]

                            # Marcador según el tipo de extremo
                            if extreme_type == 'min':
                                symbol = 'MIN'
                            else:
                                symbol = 'MAX'

                            txt = ax.text(
                                lon_ext,
                                lat_ext,
                                f"{symbol} {temp_ext:.0f}°",
                                transform=ccrs.PlateCarree(),
                                fontsize=9,
                                fontweight='bold',
                                color='black',
                                ha='center',
                                va='center',
                                zorder=30
                            )

                            txt.set_path_effects([
                                path_effects.withStroke(
                                    linewidth=2.5,
                                    foreground='white'
                                )
                            ])

                # ==========================================
                # LEYENDAS PERSONALIZADAS
                # ==========================================

                legend_mappable = contour

                if prod_key == 'TEMP2m':

                    # Temperatura: mantener leyenda actual
                    legend_mappable = plt.cm.ScalarMappable(
                        norm=mcolors.Normalize(
                            vmin=temp_legend_min,
                            vmax=temp_legend_max
                        ),
                        cmap=temp_legend_cmap
                    )

                    legend_ticks = np.arange(-30, 43, 2)
                    legend_positions = legend_ticks

                else:

                    # ==========================================
                    # VIENTO
                    # ==========================================

                    if prod_key == 'VIENTO10':

                        values = [
                            0, 20, 40, 60,
                            100, 150, 250, 350
                        ]

                        positions = [
                            0.00, 0.12, 0.25, 0.40,
                            0.62, 0.76, 0.90, 1.00
                        ]

                        legend_ticks = [
                            0, 5, 10, 15, 20, 25, 30, 35, 40, 50,
                            60, 70, 80, 90, 100, 125, 150,
                            200, 230, 300, 350
                        ]

                    # ==========================================
                    # PRECIPITACIÓN HORARIA
                    # ==========================================

                    elif prod_key == 'PRECIP':

                        values = [
                            0, 1, 3, 5, 10,
                            15, 30, 60, 100
                        ]

                        positions = [
                            0.00, 0.08, 0.20, 0.32,
                            0.48, 0.60, 0.76, 0.90, 1.00
                        ]

                        legend_ticks = [
                            0, 0.5, 1.5, 3, 5, 8, 10,
                            15, 30, 60, 100
                        ]

                    # ==========================================
                    # PRECIPITACIÓN ACUMULADA
                    # ==========================================

                    elif prod_key == 'PRECIP_ACC':

                        values = [
                            0, 10, 25, 50,
                            100, 150, 250, 350, 500
                        ]

                        positions = [
                            0.00, 0.13, 0.26, 0.40,
                            0.58, 0.70, 0.82, 0.92, 1.00
                        ]

                        legend_ticks = [
                            0, 2.5, 5, 10, 25, 50,
                            100, 150, 250, 350, 500
                        ]

                    # ==========================================
                    # CONSTRUIR LEYENDA NO LINEAL
                    # ==========================================

                    legend_cmap = create_nonlinear_legend(
                        config['cmap'],
                        stops[0][0],
                        stops[-1][0],
                        values,
                        positions
                    )

                    legend_mappable = plt.cm.ScalarMappable(
                        norm=mcolors.Normalize(vmin=0, vmax=1),
                        cmap=legend_cmap
                    )

                    # Transformar valores reales a posiciones visuales
                    legend_positions = np.interp(
                        legend_ticks,
                        values,
                        positions
                    )

                # ==========================================
                # DIBUJAR BARRA DE COLORES
                # ==========================================

                cbar = plt.colorbar(
                    legend_mappable,
                    ax=ax,
                    orientation='horizontal',
                    pad=0.03,
                    shrink=0.85
                )

                cbar.set_label(
                    config['name'],
                    color='black',
                    fontsize=10
                )

                cbar.ax.tick_params(
                    labelsize=7,
                    labelcolor='black'
                )

                cbar.set_ticks(legend_positions)

                cbar.set_ticklabels([
                    f"{t:g}" for t in legend_ticks
                ])

                # Día de la semana en español
                dias_semana = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]

                # Fecha y hora de validez en horario local (España)
                valid_local = valid_dt.astimezone(madrid_tz)

                dia_semana = dias_semana[valid_local.weekday()]
                fecha_valida = valid_local.strftime("%d/%m")
                hora_valida = valid_local.strftime("%H:%M")

                valid_formatted = f"{dia_semana} {fecha_valida} · {hora_valida} local"

                # Fecha de salida del modelo en UTC
                salida_formatted = run_datetime.strftime("%d/%m %H:%M UTC")

                # Título específico para cada producto
                if prod_key == "PRECIP_ACC":
                    titulo_detalle = (
                        f"Acumulación hasta: {valid_formatted} | "
                        f"Desde: {salida_formatted} (+{f_str}h)"
                  )
                else:
                    titulo_detalle = (
                        f"{valid_formatted} | "
                        f"Salida {salida_formatted}"
                    )

                plt.title(
                    f"HARMONIE-AROME 2.5 km [{reg_config['display_name']}]\n"
                    f"{titulo_detalle}",
                    color='black',
                    fontsize=10.5,
                    fontweight='bold',
                    loc='left',
                    pad=12
                )

                fig.text(
                    0.98, 0.02, "Fuente: AEMET - Elaboración: Andreu Busom",
                    color='white', fontsize=10, alpha=1,
                    ha='right', va='bottom', transform=ax.transAxes,
                    fontweight='bold',
                    path_effects=[path_effects.withStroke(linewidth=2, foreground='black')]
                )

                record_time('Preparación de imagen', draw_start)
                save_start = time.perf_counter()
                plt.savefig(filepath, dpi=150, bbox_inches='tight', facecolor=fig.get_facecolor())
                record_time('Renderizado y guardado', save_start)
                image_counters[reg_key][prod_key] += 1
                total_images += 1
                print(f" -> Guardado [{reg_key} | {prod_key}]: {filepath}")

            except Exception as sub_e:
                print(f" -> Error en producto {prod_key} ({reg_key}): {sub_e}")
            finally:
                plt.close('all')

if not local_source:
    shutil.rmtree(work_dir, ignore_errors=True)

elapsed_time = time.perf_counter() - start_time_global
avg_time = (elapsed_time / total_images) if total_images > 0 else 0

print("\n¡Proceso completado con éxito!")
print(f"Total de imágenes generadas: {total_images}")
print(f"Tiempo total: {elapsed_time:.2f} segundos (~{elapsed_time/60:.1f} minutos)")
print(f"Tiempo medio por imagen: {avg_time:.2f} segundos")
for reg_key, prods in image_counters.items():
    print(f"  - Región [{reg_key.upper()}]:")
    for prod_key, count in prods.items():
        print(f"      {prod_key}: {count} imágenes")

print("\nTiempos por fase (la preparación de archivos queda fuera del tiempo total anterior):")
for phase, (total, count) in metric_times.items():
    print(f"  {phase}: {total:.2f} s ({count} veces; media {total / count:.3f} s)")
