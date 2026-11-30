import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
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
  type OfflineMapPack,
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
import { buildMapStyle, type MapLayerMode } from '../map/mapStyles';
import { copyTextWithFallback, selectTextElement } from '../utils/clipboard';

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
  offlinePackOnly: boolean;
  backendOnline: boolean;
  ownship: OwnshipTelemetry | null;
  route: WaypointItem[];
  bullseye: BullseyePoint | null;
  markers: TacticalEntityMarker[];
  activePacksByLayer: Partial<Record<TileSourceId, OfflineMapPack>>;
  activeOverlaysByLayer: Partial<Record<TileSourceId, OfflineMapPack[]>>;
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
  offlinePackOnly,
  backendOnline,
  ownship,
  route,
  bullseye,
  markers,
  activePacksByLayer,
  activeOverlaysByLayer,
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

  const pickPreferredPackLayer = (): MapLayerMode | null => {
    if (activePacksByLayer.satellite && (activeOverlaysByLayer.satellite?.length ?? 0) > 0) return 'satellite';
    if (activePacksByLayer.dark) return 'dark';
    if (activePacksByLayer.satellite) return 'satellite';
    if (activePacksByLayer.topo) return 'topo';
    return null;
  };

  const [layerMode, setLayerMode] = useState<MapLayerMode>(
    () => pickPreferredPackLayer() ?? (backendOnline ? 'satellite' : 'hsd')
  );
  const userPickedLayerRef = useRef(false);
  const [followMode, setFollowMode] = useState<'north-up' | 'track-up' | 'free'>('north-up');
  const [showAirfields, setShowAirfields] = useState(true);
  const [compactAirfields, setCompactAirfields] = useState(() => theater.defaultZoom < 9);
  const [inspected, setInspected] = useState<InspectedPoint | null>(null);
  const [dedCopyState, setDedCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const dedInputRef = useRef<HTMLInputElement | null>(null);
  const dedCopyTimerRef = useRef<number | null>(null);

  const activePack: OfflineMapPack | null =
    layerMode === 'hsd' ? null : (activePacksByLayer[layerMode] ?? null);
  const activeOverlays: OfflineMapPack[] =
    layerMode === 'hsd' ? [] : (activeOverlaysByLayer[layerMode] ?? []);

  const followModeRef = useRef(followMode);
  followModeRef.current = followMode;

  // Auto-select an installed offline map pack when entering a theater if the user hasn't manually picked a layer
  useEffect(() => {
    if (userPickedLayerRef.current) return;
    const preferred =
      activePacksByLayer.satellite && (activeOverlaysByLayer.satellite?.length ?? 0) > 0
        ? 'satellite'
        : activePacksByLayer.dark
          ? 'dark'
          : activePacksByLayer.satellite
            ? 'satellite'
            : activePacksByLayer.topo
              ? 'topo'
              : null;
    if (preferred && layerMode === 'hsd') {
      setLayerMode(preferred);
    }
  }, [
    activePacksByLayer.dark,
    activePacksByLayer.satellite,
    activePacksByLayer.topo,
    activeOverlaysByLayer.satellite,
    layerMode
  ]);

  // Initialize MapLibre instance
  useEffect(() => {
    if (!mapDivRef.current) return;
    ensurePmtilesProtocol();

    const map = new maplibregl.Map({
      container: mapDivRef.current,
      style: buildMapStyle(layerMode, theater.bbox, activePack, activeOverlays),
      center: theater.center,
      zoom: theater.defaultZoom,
      attributionControl: false
    });
    mapRef.current = map;

    const emitBounds = () => {
      const b = map.getBounds();
      setCompactAirfields(map.getZoom() < 9);
      onViewportChange({
        west: b.getWest(),
        south: b.getSouth(),
        east: b.getEast(),
        north: b.getNorth()
      });
    };

    map.on('load', emitBounds);
    map.on('moveend', emitBounds);
    map.on('zoomend', () => setCompactAirfields(map.getZoom() < 9));
    map.on('dragstart', () => {
      if (followModeRef.current !== 'free') {
        setFollowMode('free');
      }
    });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (mapDivRef.current && mapDivRef.current.clientWidth > 0 && mapDivRef.current.clientHeight > 0) {
              map.resize();
            }
          })
        : null;
    resizeObserver?.observe(mapDivRef.current);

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
      resizeObserver?.disconnect();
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

  // Switch style when layerMode / theater / active base or HD overlay packs change
  const activeOverlayKey = activeOverlays
    .map((o) => `${o.id}|${o.url}|${o.minZoom}-${o.maxZoom}|${o.schema}|${o.tileFormat}`)
    .join(',');
  const activePackKey = `${
    activePack ? `${activePack.id}|${activePack.url}|${activePack.schema}|${activePack.tileFormat}` : 'none'
  }::${activeOverlayKey}`;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(buildMapStyle(layerMode, theater.bbox, activePack, activeOverlays));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerMode, theater.bbox, activePackKey]);

  // Recenter when switching theater (and allow auto-selecting that theater's offline pack)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.jumpTo({ center: theater.center, zoom: theater.defaultZoom, bearing: 0 });
    setCompactAirfields(theater.defaultZoom < 9);
    setInspected(null);
    userPickedLayerRef.current = false;
    const preferred =
      activePacksByLayer.satellite && (activeOverlaysByLayer.satellite?.length ?? 0) > 0
        ? 'satellite'
        : activePacksByLayer.dark
          ? 'dark'
          : activePacksByLayer.satellite
            ? 'satellite'
            : activePacksByLayer.topo
              ? 'topo'
              : null;
    if (preferred && layerMode === 'hsd') {
      setLayerMode(preferred);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theater.id, theater.center, theater.defaultZoom]);

  // Render DCS Airfields (with zoom-responsive decluttering for high-density theaters like 56-airfield Sinai)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    airfieldMarkersRef.current.forEach((m) => m.remove());
    airfieldMarkersRef.current = [];
    if (!showAirfields) return;

    for (const af of theater.airfields) {
      const isHeliport = af.category === 'heliport';
      const isMajor = !isHeliport && Boolean(af.ils || af.tacan);
      const wrap = document.createElement('div');
      wrap.className = `airfield-label-wrap ${isMajor ? 'airfield-major' : 'airfield-minor'} ${isHeliport ? 'airfield-heli' : ''}`;
      wrap.title = `${af.name}${af.icao ? ` (${af.icao})` : ''} · RWY ${af.runways}`;
      wrap.innerHTML = `<span class="airfield-dot${isHeliport ? ' heli' : ''}"></span><span class="airfield-tag">${af.name}${af.tacan ? ` · ${af.tacan}` : ''}</span>`;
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
  }, [route, layerMode, activePackKey]);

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

  useEffect(() => {
    setDedCopyState('idle');
    if (dedCopyTimerRef.current !== null) {
      window.clearTimeout(dedCopyTimerRef.current);
      dedCopyTimerRef.current = null;
    }
  }, [inspected]);

  useEffect(() => {
    return () => {
      if (dedCopyTimerRef.current !== null) {
        window.clearTimeout(dedCopyTimerRef.current);
      }
    };
  }, []);

  const handleCopyDed = async () => {
    if (!inspectedDetails) return;
    if (dedCopyTimerRef.current !== null) {
      window.clearTimeout(dedCopyTimerRef.current);
      dedCopyTimerRef.current = null;
    }
    const result = await copyTextWithFallback(inspectedDetails.ded.combined, dedInputRef.current);
    setDedCopyState(result);
    if (result === 'copied') {
      dedCopyTimerRef.current = window.setTimeout(() => {
        setDedCopyState('idle');
        dedCopyTimerRef.current = null;
      }, 1600);
    } else {
      selectTextElement(dedInputRef.current, inspectedDetails.ded.combined.length);
    }
  };

  return (
    <div className={`map-container-wrap ${compactAirfields ? 'airfields-compact' : ''}`}>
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
            ['hsd', 'HSD网格'],
            ['satellite', '卫星'],
            ['topo', '地形'],
            ['dark', '暗色']
          ] as Array<[MapLayerMode, string]>
        ).map(([id, label]) => {
          const pack = id === 'hsd' ? null : (activePacksByLayer[id] ?? null);
          const overlays = id === 'hsd' ? [] : (activeOverlaysByLayer[id] ?? []);
          const hasHdOverlay = overlays.length > 0;
          const maxHdZoom = hasHdOverlay ? Math.max(...overlays.map((o) => o.maxZoom)) : null;
          const overlaySummary = hasHdOverlay
            ? ` + ${overlays.length} 个高清叠加包（最高 Z${maxHdZoom}）`
            : '';
          const title =
            id === 'hsd'
              ? '纯本地 HSD 经纬网格底图（零瓦片请求）'
              : pack
                ? `使用本地离线地图包：${pack.name}（Z${pack.minZoom}–Z${pack.maxZoom}，${(pack.sizeBytes / (1024 * 1024)).toFixed(1)} MB）${overlaySummary}`
                : hasHdOverlay
                  ? `已挂载高清叠加包（${overlays.map((o) => o.name).join('、')}）`
                  : offlinePackOnly
                    ? `纯离线包模式已开启：当前战区未安装${label}离线包（仅读取已有本地缓存）`
                    : offlineLock.locked
                      ? '作战离线锁生效中：仅读取本地已预缓存的瓦片'
                      : `切换至${label}底图（在线/本地缓存）`;
          return (
            <button
              key={id}
              className={`layer-chip ${layerMode === id ? 'active' : ''}`}
              onClick={() => {
                userPickedLayerRef.current = true;
                setLayerMode(id);
              }}
              title={title}
            >
              {(pack || hasHdOverlay) && <span className="pack-dot" aria-hidden="true" />}
              {label}
              {hasHdOverlay && <span className="hd-badge">HD</span>}
            </button>
          );
        })}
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
                {dedCopyState === 'copied' ? <Check size={12} /> : <Copy size={12} />}
                {dedCopyState === 'copied' ? '已复制' : '复制'}
              </button>
            </div>
            <div className="ded-lines mono">
              <span>{inspectedDetails.ded.lat}</span>
              <span>{inspectedDetails.ded.lon}</span>
            </div>
            <input
              ref={dedInputRef}
              type="text"
              readOnly
              aria-label="F-16C DED 完整坐标"
              className="copy-input mono"
              style={{ marginTop: 4, fontSize: 11 }}
              value={inspectedDetails.ded.combined}
              onFocus={(e) => selectTextElement(e.currentTarget)}
              onClick={(e) => selectTextElement(e.currentTarget)}
            />
            {dedCopyState === 'manual' && (
              <div className="copy-hint" role="status">
                无法自动写入剪贴板，已选中完整坐标，请长按或按 Ctrl+C 手动复制。
              </div>
            )}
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
