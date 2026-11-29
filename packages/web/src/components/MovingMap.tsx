import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import {
  computeBra,
  formatDmsCoords,
  formatDurationMs,
  formatF16DedCoords,
  metersToFeet,
  mpsToKnots,
  normalizeHeading,
  type AirfieldInfo,
  type BoundingBox,
  type BullseyePoint,
  type DcsConnectionState,
  type OfflineLockState,
  type OwnshipTelemetry,
  type TacticalEntityMarker,
  type TheaterInfo,
  type TileSourceId,
  type WaypointItem
} from '@dcs-efb/shared';
import {
  Check,
  Compass,
  Copy,
  Crosshair,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Target,
  Trash2,
  X
} from 'lucide-react';

type MapLayerMode = 'hsd' | TileSourceId;

interface InspectedPoint {
  kind: 'airfield' | 'marker' | 'point';
  title: string;
  lat: number;
  lon: number;
  airfield?: AirfieldInfo;
  marker?: TacticalEntityMarker;
}

interface MovingMapProps {
  theater: TheaterInfo;
  connection: DcsConnectionState;
  offlineLock: OfflineLockState;
  backendOnline: boolean;
  ownship: OwnshipTelemetry | null;
  route: WaypointItem[];
  bullseye: BullseyePoint | null;
  markers: TacticalEntityMarker[];
  pmtilesUrl: string | null;
  onAddMarker: (marker: Omit<TacticalEntityMarker, 'id' | 'updatedAt'>) => void;
  onRemoveMarker: (id: string) => void;
  onSetBullseye: (lat: number, lon: number) => void;
  onViewportChange: (bbox: BoundingBox) => void;
}

let pmtilesRegistered = false;
function ensurePmtilesProtocol() {
  if (pmtilesRegistered) return;
  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  pmtilesRegistered = true;
}

function buildGraticuleGeoJson(bbox: BoundingBox): {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: { kind: 'lon' | 'lat'; deg: number };
    geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
  }>;
} {
  const features: Array<{
    type: 'Feature';
    properties: { kind: 'lon' | 'lat'; deg: number };
    geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
  }> = [];
  const minLon = Math.floor(bbox.west) - 4;
  const maxLon = Math.ceil(bbox.east) + 4;
  const minLat = Math.floor(bbox.south) - 4;
  const maxLat = Math.ceil(bbox.north) + 4;

  for (let lon = minLon; lon <= maxLon; lon += 1) {
    features.push({
      type: 'Feature',
      properties: { kind: 'lon', deg: lon },
      geometry: {
        type: 'LineString',
        coordinates: [
          [lon, minLat],
          [lon, maxLat]
        ]
      }
    });
  }
  for (let lat = minLat; lat <= maxLat; lat += 1) {
    features.push({
      type: 'Feature',
      properties: { kind: 'lat', deg: lat },
      geometry: {
        type: 'LineString',
        coordinates: [
          [minLon, lat],
          [maxLon, lat]
        ]
      }
    });
  }
  return { type: 'FeatureCollection', features };
}

function buildMapStyle(
  layerMode: MapLayerMode,
  bbox: BoundingBox,
  pmtilesUrl: string | null
): StyleSpecification {
  const sources: StyleSpecification['sources'] = {
    graticule: {
      type: 'geojson',
      data: buildGraticuleGeoJson(bbox)
    },
    'theater-bounds': {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [bbox.west, bbox.south],
              [bbox.east, bbox.south],
              [bbox.east, bbox.north],
              [bbox.west, bbox.north],
              [bbox.west, bbox.south]
            ]
          ]
        }
      }
    },
    'mission-route': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    },
    'heading-vector': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    }
  };

  const layers: StyleSpecification['layers'] = [
    {
      id: 'bg-slate',
      type: 'background',
      paint: { 'background-color': '#0c1219' }
    }
  ];

  if (layerMode !== 'hsd') {
    sources['efb-raster'] = {
      type: 'raster',
      tiles: [`${window.location.origin}/api/tiles/${layerMode}/{z}/{x}/{y}`],
      tileSize: 256,
      maxzoom: 15
    };
    layers.push({
      id: 'efb-raster-layer',
      type: 'raster',
      source: 'efb-raster',
      paint: {
        'raster-opacity': layerMode === 'satellite' ? 0.92 : 0.88,
        'raster-brightness-max': layerMode === 'topo' ? 0.86 : 1.0
      }
    });
  } else if (pmtilesUrl) {
    sources['local-pmtiles'] = {
      type: 'vector',
      url: `pmtiles://${window.location.origin}${pmtilesUrl}`
    };
    layers.push(
      {
        id: 'pm-water',
        type: 'fill',
        source: 'local-pmtiles',
        'source-layer': 'water',
        paint: { 'fill-color': '#0b1929' }
      },
      {
        id: 'pm-earth',
        type: 'fill',
        source: 'local-pmtiles',
        'source-layer': 'earth',
        paint: { 'fill-color': '#131b24' }
      },
      {
        id: 'pm-roads',
        type: 'line',
        source: 'local-pmtiles',
        'source-layer': 'roads',
        paint: { 'line-color': '#273545', 'line-width': 1 }
      }
    );
  }

  layers.push(
    {
      id: 'graticule-lines',
      type: 'line',
      source: 'graticule',
      paint: {
        'line-color': layerMode === 'hsd' ? '#1e2c3c' : 'rgba(148, 163, 184, 0.22)',
        'line-width': 1,
        'line-dasharray': [3, 3]
      }
    },
    {
      id: 'theater-frame',
      type: 'line',
      source: 'theater-bounds',
      paint: {
        'line-color': 'rgba(56, 189, 248, 0.42)',
        'line-width': 1.5,
        'line-dasharray': [6, 4]
      }
    },
    {
      id: 'route-line',
      type: 'line',
      source: 'mission-route',
      paint: {
        'line-color': '#38bdf8',
        'line-width': 2.2,
        'line-dasharray': [5, 3]
      }
    },
    {
      id: 'ownship-vector-line',
      type: 'line',
      source: 'heading-vector',
      paint: {
        'line-color': '#38bdf8',
        'line-width': 1.6,
        'line-opacity': 0.78
      }
    }
  );

  return {
    version: 8,
    sources,
    layers
  };
}

function projectPoint(lat: number, lon: number, bearingDeg: number, distanceNm: number): [number, number] {
  const rad = Math.PI / 180;
  const angDist = distanceNm / 3440.065;
  const brng = bearingDeg * rad;
  const phi1 = lat * rad;
  const lam1 = lon * rad;
  const phi2 = Math.asin(
    Math.sin(phi1) * Math.cos(angDist) + Math.cos(phi1) * Math.sin(angDist) * Math.cos(brng)
  );
  const lam2 =
    lam1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angDist) * Math.cos(phi1),
      Math.cos(angDist) - Math.sin(phi1) * Math.sin(phi2)
    );
  return [lam2 / rad, phi2 / rad];
}

export function MovingMap({
  theater,
  connection,
  offlineLock,
  backendOnline,
  ownship,
  route,
  bullseye,
  markers,
  pmtilesUrl,
  onAddMarker,
  onRemoveMarker,
  onSetBullseye,
  onViewportChange
}: MovingMapProps) {
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ownshipMarkerRef = useRef<maplibregl.Marker | null>(null);
  const ownshipSvgRef = useRef<SVGSVGElement | null>(null);
  const airfieldMarkersRef = useRef<maplibregl.Marker[]>([]);
  const routeMarkersRef = useRef<maplibregl.Marker[]>([]);
  const customMarkersRef = useRef<maplibregl.Marker[]>([]);
  const bullseyeMarkerRef = useRef<maplibregl.Marker | null>(null);

  const [layerMode, setLayerMode] = useState<MapLayerMode>(() => (backendOnline ? 'satellite' : 'hsd'));
  const [followMode, setFollowMode] = useState<'north-up' | 'track-up' | 'free'>('north-up');
  const [showAirfields, setShowAirfields] = useState(true);
  const [inspected, setInspected] = useState<InspectedPoint | null>(null);
  const [copiedDed, setCopiedDed] = useState(false);

  const followModeRef = useRef(followMode);
  followModeRef.current = followMode;

  // Initialize MapLibre instance
  useEffect(() => {
    if (!mapDivRef.current) return;
    ensurePmtilesProtocol();

    const map = new maplibregl.Map({
      container: mapDivRef.current,
      style: buildMapStyle(layerMode, theater.bbox, pmtilesUrl),
      center: theater.center,
      zoom: theater.defaultZoom,
      attributionControl: false
    });
    mapRef.current = map;

    const emitBounds = () => {
      const b = map.getBounds();
      onViewportChange({
        west: b.getWest(),
        south: b.getSouth(),
        east: b.getEast(),
        north: b.getNorth()
      });
    };

    map.on('load', emitBounds);
    map.on('moveend', emitBounds);
    map.on('dragstart', () => {
      if (followModeRef.current !== 'free') {
        setFollowMode('free');
      }
    });

    map.on('click', (e) => {
      setInspected({
        kind: 'point',
        title: '临时航点 / 测距点',
        lat: e.lngLat.lat,
        lon: e.lngLat.lng
      });
    });

    // Ownship marker element
    const ownEl = document.createElement('div');
    ownEl.className = 'ownship-marker';
    ownEl.innerHTML = `
      <svg viewBox="0 0 36 36" width="32" height="32" style="filter: drop-shadow(0 2px 4px rgba(0,0,0,0.8));">
        <path d="M18 3 L21.5 14 L32 22 L32 25 L21 21 L20.5 29 L25 32 L25 34 L18 32 L11 34 L11 32 L15.5 29 L15 21 L4 25 L4 22 L14.5 14 Z"
              fill="#38bdf8" stroke="#08121c" stroke-width="1.5" />
      </svg>
    `;
    ownshipSvgRef.current = ownEl.querySelector('svg');
    ownshipMarkerRef.current = new maplibregl.Marker({ element: ownEl, anchor: 'center' })
      .setLngLat(theater.center)
      .addTo(map);

    return () => {
      ownshipMarkerRef.current?.remove();
      airfieldMarkersRef.current.forEach((m) => m.remove());
      routeMarkersRef.current.forEach((m) => m.remove());
      customMarkersRef.current.forEach((m) => m.remove());
      bullseyeMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
    // Rebuild only on theater or style mode change handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch style when layerMode / theater / pmtiles changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(buildMapStyle(layerMode, theater.bbox, pmtilesUrl));
  }, [layerMode, theater.bbox, pmtilesUrl]);

  // Recenter when switching theater
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.jumpTo({ center: theater.center, zoom: theater.defaultZoom, bearing: 0 });
    setInspected(null);
  }, [theater.id, theater.center, theater.defaultZoom]);

  // Render DCS Airfields
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    airfieldMarkersRef.current.forEach((m) => m.remove());
    airfieldMarkersRef.current = [];
    if (!showAirfields) return;

    for (const af of theater.airfields) {
      const wrap = document.createElement('div');
      wrap.className = 'airfield-label-wrap';
      wrap.innerHTML = `<span class="airfield-dot"></span><span class="airfield-tag">${af.name}${af.tacan ? ` · ${af.tacan}` : ''}</span>`;
      wrap.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setInspected({
          kind: 'airfield',
          title: `${af.name}${af.icao ? ` (${af.icao})` : ''}`,
          lat: af.lat,
          lon: af.lon,
          airfield: af
        });
      });
      const marker = new maplibregl.Marker({ element: wrap, anchor: 'left' })
        .setLngLat([af.lon, af.lat])
        .addTo(map);
      airfieldMarkersRef.current.push(marker);
    }
  }, [theater.airfields, showAirfields]);

  // Render Mission Route Steerpoints
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateRouteSource = () => {
      const src = map.getSource('mission-route') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      if (route.length >= 2) {
        src.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: route.map((w) => [w.lon, w.lat])
          }
        });
      } else {
        src.setData({ type: 'FeatureCollection', features: [] });
      }
    };

    if (map.isStyleLoaded()) {
      updateRouteSource();
    } else {
      map.once('style.load', updateRouteSource);
    }

    routeMarkersRef.current.forEach((m) => m.remove());
    routeMarkersRef.current = route.map((wp) => {
      const el = document.createElement('div');
      el.className = 'airfield-tag mono';
      el.style.borderColor = wp.isActive ? '#22c55e' : '#38bdf8';
      el.style.color = wp.isActive ? '#86efac' : '#e0f2fe';
      el.textContent = wp.name ? `${wp.index} ${wp.name.replace(/^STPT\s*\d+\s*/i, '')}` : `STPT ${wp.index}`;
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setInspected({
          kind: 'point',
          title: wp.name ?? `STPT ${wp.index}`,
          lat: wp.lat,
          lon: wp.lon
        });
      });
      return new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([wp.lon, wp.lat])
        .addTo(map);
    });
  }, [route, layerMode]);

  // Render Bullseye
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    bullseyeMarkerRef.current?.remove();
    bullseyeMarkerRef.current = null;
    if (!bullseye) return;

    const el = document.createElement('div');
    el.className = 'bullseye-marker';
    el.innerHTML = `
      <svg viewBox="0 0 28 28" width="24" height="24">
        <circle cx="14" cy="14" r="10" fill="none" stroke="#38bdf8" stroke-width="1.6" />
        <circle cx="14" cy="14" r="5" fill="none" stroke="#38bdf8" stroke-width="1.4" />
        <circle cx="14" cy="14" r="1.8" fill="#38bdf8" />
      </svg>
    `;
    bullseyeMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([bullseye.lon, bullseye.lat])
      .addTo(map);
  }, [bullseye]);

  // Render Tactical Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    customMarkersRef.current.forEach((m) => m.remove());
    customMarkersRef.current = markers.map((mk) => {
      const el = document.createElement('div');
      el.className = 'custom-mark-pin';
      el.textContent = mk.label;
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setInspected({
          kind: 'marker',
          title: mk.label,
          lat: mk.lat,
          lon: mk.lon,
          marker: mk
        });
      });
      return new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([mk.lon, mk.lat])
        .addTo(map);
    });
  }, [markers]);

  // Live Ownship Update + Heading Vector + Follow Camera
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ownship) return;

    ownshipMarkerRef.current?.setLngLat([ownship.lon, ownship.lat]);
    const mapBearing = map.getBearing();
    if (ownshipSvgRef.current) {
      const iconRotation = followMode === 'track-up' ? 0 : ownship.headingTrueDeg - mapBearing;
      ownshipSvgRef.current.style.transform = `rotate(${iconRotation.toFixed(1)}deg)`;
    }

    const updateVector = () => {
      const src = map.getSource('heading-vector') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      const tip = projectPoint(ownship.lat, ownship.lon, ownship.headingTrueDeg, 18);
      src.setData({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [ownship.lon, ownship.lat],
            tip
          ]
        }
      });
    };
    if (map.isStyleLoaded()) {
      updateVector();
    }

    if (followMode === 'north-up') {
      map.easeTo({ center: [ownship.lon, ownship.lat], bearing: 0, duration: 220 });
    } else if (followMode === 'track-up') {
      map.easeTo({
        center: [ownship.lon, ownship.lat],
        bearing: ownship.headingTrueDeg,
        duration: 220
      });
    }
  }, [ownship, followMode]);

  const ownshipStats = useMemo(() => {
    if (!ownship) return null;
    const hdgMag = Math.round(normalizeHeading(ownship.headingMagDeg));
    const ias = Math.round(mpsToKnots(ownship.iasMetersPerSec));
    const tas = Math.round(mpsToKnots(ownship.tasMetersPerSec));
    const msl = Math.round(metersToFeet(ownship.altMslMeters));
    const agl = Math.round(metersToFeet(ownship.altAglMeters));
    const bullseyeBra = bullseye
      ? computeBra(bullseye.lat, bullseye.lon, ownship.lat, ownship.lon, theater.magVarDeg)
      : null;
    return { hdgMag, ias, tas, msl, agl, mach: ownship.mach, bullseyeBra };
  }, [ownship, bullseye, theater.magVarDeg]);

  const inspectedDetails = useMemo(() => {
    if (!inspected) return null;
    const ded = formatF16DedCoords(inspected.lat, inspected.lon);
    const dms = formatDmsCoords(inspected.lat, inspected.lon);
    const gsKnots = ownship ? mpsToKnots(ownship.tasMetersPerSec) : undefined;
    const fromOwn = ownship
      ? computeBra(ownship.lat, ownship.lon, inspected.lat, inspected.lon, theater.magVarDeg, gsKnots)
      : null;
    const fromBulls = bullseye
      ? computeBra(bullseye.lat, bullseye.lon, inspected.lat, inspected.lon, theater.magVarDeg)
      : null;
    return { ded, dms, fromOwn, fromBulls };
  }, [inspected, ownship, bullseye, theater.magVarDeg]);

  const handleCopyDed = async () => {
    if (!inspectedDetails) return;
    try {
      await navigator.clipboard.writeText(inspectedDetails.ded.combined);
      setCopiedDed(true);
      window.setTimeout(() => setCopiedDed(false), 1600);
    } catch {
      // Clipboard blocked in non-HTTPS mobile browser; silently ignore
    }
  };

  return (
    <div className="map-container-wrap">
      <div ref={mapDivRef} className="map-canvas" />

      {/* Top Flight Telemetry Tape */}
      {ownshipStats && (
        <div className="map-flight-tape">
          <div className="tape-cell">
            <span className="tape-label">HDG</span>
            <span className="tape-value mono">{String(ownshipStats.hdgMag).padStart(3, '0')}°</span>
          </div>
          <div className="tape-cell">
            <span className="tape-label">IAS</span>
            <span className="tape-value mono">{ownshipStats.ias}</span>
            <span className="tape-unit">KT</span>
          </div>
          <div className="tape-cell">
            <span className="tape-label">ALT</span>
            <span className="tape-value mono">{ownshipStats.msl.toLocaleString()}</span>
            <span className="tape-unit">FT</span>
          </div>
          <div className="tape-cell">
            <span className="tape-label">AGL</span>
            <span className="tape-value mono">{ownshipStats.agl.toLocaleString()}</span>
          </div>
          <div className="tape-cell">
            <span className="tape-label">M</span>
            <span className="tape-value mono">{ownshipStats.mach.toFixed(2)}</span>
          </div>
          {ownshipStats.bullseyeBra && (
            <div className="tape-cell">
              <span className="tape-label">BULLS</span>
              <span className="tape-value mono">
                {String(Math.round(ownshipStats.bullseyeBra.bearingMagDeg)).padStart(3, '0')}/
                {Math.round(ownshipStats.bullseyeBra.distanceNm)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Multiplayer Export Restriction Graceful Notice */}
      {connection.status === 'MP_RESTRICTED' && (
        <div className="mp-banner">
          当前联机服务器关闭了自机导出（allow_ownship_export = false），已切换至离线战术航图与手动坐标模式。
        </div>
      )}

      {/* Right-Edge Tactical Map Controls */}
      <div className="map-controls">
        <button
          className={`map-ctrl-btn ${followMode === 'track-up' ? 'active' : ''}`}
          title="切换北向上 / 航向向上"
          onClick={() => setFollowMode((m) => (m === 'track-up' ? 'north-up' : 'track-up'))}
        >
          {followMode === 'track-up' ? <Navigation size={16} /> : <Compass size={16} />}
        </button>
        <button
          className={`map-ctrl-btn ${followMode !== 'free' ? 'active' : ''}`}
          title="回中锁定自机"
          onClick={() => {
            setFollowMode('north-up');
            if (ownship && mapRef.current) {
              mapRef.current.easeTo({ center: [ownship.lon, ownship.lat], bearing: 0, duration: 250 });
            }
          }}
        >
          <Crosshair size={16} />
        </button>
        <button
          className={`map-ctrl-btn ${showAirfields ? 'active' : ''}`}
          title="显示/隐藏 DCS 校准机场层"
          onClick={() => setShowAirfields((v) => !v)}
        >
          AF
        </button>
        <button
          className="map-ctrl-btn"
          title="放大"
          onClick={() => mapRef.current?.zoomIn({ duration: 180 })}
        >
          <Plus size={16} />
        </button>
        <button
          className="map-ctrl-btn"
          title="缩小"
          onClick={() => mapRef.current?.zoomOut({ duration: 180 })}
        >
          <Minus size={16} />
        </button>
      </div>

      {/* Bottom-Right Map Layer Switcher */}
      <div className="map-layer-bar">
        {(
          [
            ['hsd', pmtilesUrl ? '离线矢量' : 'HSD网格'],
            ['satellite', '卫星'],
            ['topo', '地形'],
            ['dark', '暗色']
          ] as Array<[MapLayerMode, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            className={`layer-chip ${layerMode === id ? 'active' : ''}`}
            onClick={() => setLayerMode(id)}
            title={
              id !== 'hsd' && offlineLock.locked
                ? '作战离线锁生效中：仅读取本地已预缓存的瓦片'
                : `切换至${label}底图`
            }
          >
            {label}
          </button>
        ))}
      </div>

      {/* Bottom-Left Inspected Point / Airfield / F-16 DED Coordinate Inspector */}
      {inspected && inspectedDetails && (
        <div className="map-inspector">
          <div className="inspector-header">
            <span className="inspector-title">{inspected.title}</span>
            <button className="icon-btn" onClick={() => setInspected(null)} title="关闭">
              <X size={14} />
            </button>
          </div>

          <div className="ded-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="ded-caption">F-16C ICP / DED 格式 (DDM)</span>
              <button className="icon-btn" style={{ height: 22, padding: '0 6px', fontSize: 11 }} onClick={handleCopyDed}>
                {copiedDed ? <Check size={12} /> : <Copy size={12} />}
                {copiedDed ? '已复制' : '复制'}
              </button>
            </div>
            <div className="ded-lines mono">
              <span>{inspectedDetails.ded.lat}</span>
              <span>{inspectedDetails.ded.lon}</span>
            </div>
            <div className="mono" style={{ fontSize: 10, color: '#64768a', marginTop: 4 }}>
              DMS: {inspectedDetails.dms.combined}
            </div>
          </div>

          <div className="meta-grid">
            {inspectedDetails.fromOwn && (
              <div className="meta-cell">
                <div className="meta-cell-k">距自机 BRA / ETE</div>
                <div className="meta-cell-v mono">
                  {String(Math.round(inspectedDetails.fromOwn.bearingMagDeg)).padStart(3, '0')}° /{' '}
                  {inspectedDetails.fromOwn.distanceNm.toFixed(1)} NM ·{' '}
                  {formatDurationMs(inspectedDetails.fromOwn.eteSeconds)}
                </div>
              </div>
            )}
            {inspectedDetails.fromBulls && (
              <div className="meta-cell">
                <div className="meta-cell-k">相对 Bullseye</div>
                <div className="meta-cell-v mono">
                  {String(Math.round(inspectedDetails.fromBulls.bearingMagDeg)).padStart(3, '0')}° /{' '}
                  {inspectedDetails.fromBulls.distanceNm.toFixed(1)} NM
                </div>
              </div>
            )}
            {inspected.airfield && (
              <>
                <div className="meta-cell">
                  <div className="meta-cell-k">跑道 / 标高</div>
                  <div className="meta-cell-v mono">
                    RWY {inspected.airfield.runways} · {inspected.airfield.elevationFt} ft
                  </div>
                </div>
                <div className="meta-cell">
                  <div className="meta-cell-k">TACAN / ILS</div>
                  <div className="meta-cell-v mono">
                    {inspected.airfield.tacan ?? '—'} / {inspected.airfield.ils ?? '—'}
                  </div>
                </div>
                <div className="meta-cell" style={{ gridColumn: '1 / -1' }}>
                  <div className="meta-cell-k">塔台频率 (UHF / VHF)</div>
                  <div className="meta-cell-v mono">
                    UHF {inspected.airfield.towerUhf ?? '—'} MHz · VHF {inspected.airfield.towerVhf ?? '—'} MHz
                  </div>
                </div>
              </>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {inspected.kind === 'point' && (
              <button
                className="btn-primary"
                onClick={() => {
                  const idx = markers.length + 1;
                  onAddMarker({
                    source: 'manual',
                    affiliation: 'mark',
                    label: `MK ${idx}`,
                    lat: inspected.lat,
                    lon: inspected.lon
                  });
                  setInspected(null);
                }}
              >
                <MapPin size={13} />
                保存战术标点
              </button>
            )}
            {inspected.kind === 'marker' && inspected.marker && (
              <button
                className="btn-danger"
                onClick={() => {
                  onRemoveMarker(inspected.marker!.id);
                  setInspected(null);
                }}
              >
                <Trash2 size={13} />
                删除标点
              </button>
            )}
            <button
              className="icon-btn"
              onClick={() => {
                onSetBullseye(inspected.lat, inspected.lon);
                setInspected(null);
              }}
            >
              <Target size={13} />
              设为 Bullseye
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
