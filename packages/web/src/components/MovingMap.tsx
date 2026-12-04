import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import {
  clampMapZoom,
  computeBra,
  computeMapZoomBounds,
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
  type MapZoomBounds,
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
  CircleDot,
  Compass,
  Copy,
  LocateFixed,
  MapPin,
  Minus,
  Navigation,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  Target,
  Trash2,
  X
} from 'lucide-react';
import { buildMapStyle, type MapLayerMode } from '../map/mapStyles';
import { copyTextWithFallback, selectTextElement } from '../utils/clipboard';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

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
  demoAirborne: boolean;
  onToggleDemoAirborne: () => void;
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

const ZOOM_LIMIT_EPSILON = 0.01;

function formatZoomLevel(zoom: number): string {
  return `Z${Number.isInteger(zoom) ? zoom : zoom.toFixed(1)}`;
}

function applyMapZoomBounds(map: maplibregl.Map, bounds: MapZoomBounds) {
  const { minZoom, maxZoom } = bounds;
  if (minZoom > map.getMaxZoom()) {
    if (map.getMaxZoom() !== maxZoom) map.setMaxZoom(maxZoom);
    if (map.getMinZoom() !== minZoom) map.setMinZoom(minZoom);
  } else {
    if (map.getMinZoom() !== minZoom) map.setMinZoom(minZoom);
    if (map.getMaxZoom() !== maxZoom) map.setMaxZoom(maxZoom);
  }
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

const RANGE_RING_NM = [10, 20, 40] as const;

function buildRangeRings(lat: number, lon: number) {
  return {
    type: 'FeatureCollection' as const,
    features: RANGE_RING_NM.map((nm) => {
      const coords: Array<[number, number]> = [];
      for (let b = 0; b <= 360; b += 6) coords.push(projectPoint(lat, lon, b, nm));
      return {
        type: 'Feature' as const,
        properties: { nm },
        geometry: { type: 'LineString' as const, coordinates: coords }
      };
    })
  };
}

const pad3 = (deg: number) => String(Math.round(deg) % 360).padStart(3, '0');

export function MovingMap({
  theater,
  connection,
  offlineLock,
  offlinePackOnly,
  backendOnline,
  demoAirborne,
  onToggleDemoAirborne,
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
  const [showRangeRings, setShowRangeRings] = useState(false);
  const showRangeRingsRef = useRef(showRangeRings);
  showRangeRingsRef.current = showRangeRings;
  const activePack: OfflineMapPack | null =
    layerMode === 'hsd' ? null : (activePacksByLayer[layerMode] ?? null);
  const activeOverlays: OfflineMapPack[] =
    layerMode === 'hsd' ? [] : (activeOverlaysByLayer[layerMode] ?? []);

  const activeOverlayKey = activeOverlays
    .map((o) => `${o.id}|${o.url}|${o.minZoom}-${o.maxZoom}|${o.schema}|${o.tileFormat}`)
    .join(',');
  const activePackKey = `${
    activePack
      ? `${activePack.id}|${activePack.url}|${activePack.minZoom}-${activePack.maxZoom}|${activePack.schema}|${activePack.tileFormat}`
      : 'none'
  }::${activeOverlayKey}`;

  const zoomBounds = useMemo(
    () =>
      computeMapZoomBounds({
        bbox: theater.bbox,
        defaultZoom: theater.defaultZoom,
        layerMode,
        activePack,
        overlayPacks: activeOverlays
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      theater.bbox.west,
      theater.bbox.south,
      theater.bbox.east,
      theater.bbox.north,
      theater.defaultZoom,
      layerMode,
      activePackKey
    ]
  );

  const [compactAirfields, setCompactAirfields] = useState(
    () => clampMapZoom(theater.defaultZoom, zoomBounds) < 9
  );
  const [atMinZoom, setAtMinZoom] = useState(
    () => clampMapZoom(theater.defaultZoom, zoomBounds) <= zoomBounds.minZoom + ZOOM_LIMIT_EPSILON
  );
  const [atMaxZoom, setAtMaxZoom] = useState(
    () => clampMapZoom(theater.defaultZoom, zoomBounds) >= zoomBounds.maxZoom - ZOOM_LIMIT_EPSILON
  );
  const [inspected, setInspected] = useState<InspectedPoint | null>(null);
  const [dedCopyState, setDedCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const dedInputRef = useRef<HTMLInputElement | null>(null);
  const dedCopyTimerRef = useRef<number | null>(null);

  const followModeRef = useRef(followMode);
  followModeRef.current = followMode;

  const syncZoomUiState = (map: maplibregl.Map) => {
    const zoom = map.getZoom();
    setCompactAirfields(zoom < 9);
    setAtMinZoom(zoom <= map.getMinZoom() + ZOOM_LIMIT_EPSILON);
    setAtMaxZoom(zoom >= map.getMaxZoom() - ZOOM_LIMIT_EPSILON);
  };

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
      zoom: clampMapZoom(theater.defaultZoom, zoomBounds),
      minZoom: zoomBounds.minZoom,
      maxZoom: zoomBounds.maxZoom,
      attributionControl: false
    });
    mapRef.current = map;
    map.addControl(new maplibregl.ScaleControl({ unit: 'nautical', maxWidth: 120 }), 'top-left');

    const emitBounds = () => {
      const b = map.getBounds();
      syncZoomUiState(map);
      onViewportChange({
        west: b.getWest(),
        south: b.getSouth(),
        east: b.getEast(),
        north: b.getNorth()
      });
    };

    const handleZoom = () => syncZoomUiState(map);

    map.on('load', emitBounds);
    map.on('moveend', emitBounds);
    map.on('zoom', handleZoom);
    map.on('zoomend', handleZoom);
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
        title: '地图选点',
        lat: e.lngLat.lat,
        lon: e.lngLat.lng
      });
    });

    // Ownship marker element
    const ownEl = document.createElement('div');
    ownEl.className = 'ownship-marker';
    ownEl.innerHTML = `
      <svg viewBox="0 0 36 36" width="34" height="34" style="filter: drop-shadow(0 1px 3px rgba(0,0,0,0.85));">
        <path d="M18 3 L21.5 14 L32 22 L32 25 L21 21 L20.5 29 L25 32 L25 34 L18 32 L11 34 L11 32 L15.5 29 L15 21 L4 25 L4 22 L14.5 14 Z"
              fill="#34d6f5" stroke="#0d1418" stroke-width="1.6" stroke-linejoin="round" />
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
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(buildMapStyle(layerMode, theater.bbox, activePack, activeOverlays));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerMode, theater.bbox, activePackKey]);

  // Keep MapLibre minZoom / maxZoom bounds synced with the active theater, layer, and offline packs
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    applyMapZoomBounds(map, zoomBounds);
    syncZoomUiState(map);
  }, [zoomBounds]);

  // Recenter when switching theater (and allow auto-selecting that theater's offline pack)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    applyMapZoomBounds(map, zoomBounds);
    const targetZoom = clampMapZoom(theater.defaultZoom, zoomBounds);
    map.jumpTo({ center: theater.center, zoom: targetZoom, bearing: 0 });
    syncZoomUiState(map);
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
      wrap.innerHTML = `<span class="airfield-dot${isHeliport ? ' heli' : ''}"></span><span class="airfield-tag">${af.name}${af.tacan ? `<span class="af-tacan">${af.tacan}</span>` : ''}</span>`;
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
      el.className = `stpt-marker${wp.isActive ? ' is-active' : ''}`;
      const label = document.createElement('span');
      label.className = 'stpt-label';
      const shortName = wp.name?.replace(/^STPT\s*\d+\s*/i, '').trim();
      label.textContent = shortName ? `${wp.index} ${shortName}` : String(wp.index);
      const diamond = document.createElement('span');
      diamond.className = 'stpt-diamond';
      el.append(label, diamond);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setInspected({
          kind: 'point',
          title: wp.name ?? `STPT ${wp.index}`,
          lat: wp.lat,
          lon: wp.lon
        });
      });
      return new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 6] })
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
      <svg viewBox="0 0 28 28" width="28" height="28">
        <circle cx="14" cy="14" r="11" fill="none" stroke="#0d1418" stroke-width="3.6" opacity="0.7" />
        <circle cx="14" cy="14" r="11" fill="none" stroke="#e8eff2" stroke-width="1.6" />
        <circle cx="14" cy="14" r="6" fill="none" stroke="#e8eff2" stroke-width="1.4" />
        <circle cx="14" cy="14" r="1.8" fill="#e8eff2" />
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
    const updateRings = () => {
      const src = map.getSource('range-rings') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      src.setData(
        showRangeRingsRef.current
          ? buildRangeRings(ownship.lat, ownship.lon)
          : { type: 'FeatureCollection', features: [] }
      );
    };
    if (map.isStyleLoaded()) {
      updateVector();
      updateRings();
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
  }, [ownship, followMode, showRangeRings]);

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

  // The steerpoint DCS reports as active (falls back to the first one) with bearing / range / ETE from ownship
  const nextSteerpoint = useMemo(() => {
    if (route.length === 0) return null;
    const wp = route.find((w) => w.isActive) ?? route[0];
    const bra = ownship
      ? computeBra(
          ownship.lat,
          ownship.lon,
          wp.lat,
          wp.lon,
          theater.magVarDeg,
          mpsToKnots(ownship.tasMetersPerSec)
        )
      : null;
    const name = wp.name?.replace(/^STPT\s*\d+\s*/i, '').trim();
    return { wp, bra, name: name || null };
  }, [route, ownship, theater.magVarDeg]);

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

  const layerOptions: Array<[MapLayerMode, string]> = [
    ['hsd', '网格'],
    ['satellite', '卫星'],
    ['topo', '地形'],
    ['dark', '暗色']
  ];

  return (
    <div className="flex h-full w-full flex-col bg-glass">
      {/* Flight data band: docked above the map so it never covers terrain */}
      {ownshipStats && (
        <div className="z-20 flex h-12 shrink-0 items-stretch border-b bg-card/95 text-foreground">
          <DataCell label="IAS" value={ownshipStats.ias} unit="KT" />
          <DataCell label="ALT" value={ownshipStats.msl.toLocaleString()} unit="FT" wide />
          <DataCell
            label="AGL"
            value={ownshipStats.agl.toLocaleString()}
            className="hidden @[560px]/main:flex"
            dim
          />
          <div className="flex shrink-0 items-center justify-center px-2 @[460px]/main:px-4">
            <div
              className="flex items-baseline gap-1.5 rounded-[4px] border-2 border-foreground/85 px-2.5 py-0.5"
              title="磁航向"
            >
              <span className="text-2xs font-bold text-muted-foreground">HDG</span>
              <span className="mono text-xl leading-none font-bold">{pad3(ownshipStats.hdgMag)}°</span>
            </div>
          </div>
          <DataCell label="M" value={ownshipStats.mach.toFixed(2)} />
          {ownshipStats.bullseyeBra ? (
            <DataCell
              label="BULL"
              value={`${pad3(ownshipStats.bullseyeBra.bearingMagDeg)}/${Math.round(ownshipStats.bullseyeBra.distanceNm)}`}
              className="hidden @[420px]/main:flex"
            />
          ) : (
            <div className="flex-1" />
          )}
        </div>
      )}

      <div
        className={cn('relative min-h-0 flex-1', compactAirfields && 'airfields-compact')}
      >
        <div ref={mapDivRef} className="h-full w-full" />

        {connection.status === 'MP_RESTRICTED' && (
          <div
            role="status"
            className="absolute top-2.5 right-16 left-2.5 z-18 rounded-[5px] border border-warn/50 bg-glass/95 px-3 py-2 text-xs text-foreground"
          >
            <span className="font-bold text-warn">服务器禁止导出本机数据。</span>
            地图只显示航路和手动标点，本机位置不会更新。
          </div>
        )}

        {!backendOnline && (
          <button
            type="button"
            onClick={onToggleDemoAirborne}
            className={cn(
              'absolute top-9 left-2.5 z-16 flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] border border-dashed px-2.5 text-xs font-bold transition-colors',
              demoAirborne
                ? 'border-sel/60 bg-sel/12 text-sel'
                : 'border-input bg-glass/85 text-muted-foreground hover:text-foreground'
            )}
            title="仅演示模式：切换地面 / 空中，预览自动离线锁"
          >
            {demoAirborne ? <PlaneLanding className="size-3.5" /> : <PlaneTakeoff className="size-3.5" />}
            {demoAirborne ? '演示：着陆' : '演示：起飞'}
          </button>
        )}

        {/* Right-edge control columns: view first, then map content */}
        <div className="absolute top-2.5 right-2.5 z-16 flex flex-col gap-2">
          <ControlStack>
            <MapControl
              active={followMode === 'track-up'}
              label={followMode === 'track-up' ? '航向朝上（点按切换为北朝上）' : '北朝上（点按切换为航向朝上）'}
              onClick={() => setFollowMode((m) => (m === 'track-up' ? 'north-up' : 'track-up'))}
            >
              {followMode === 'track-up' ? <Navigation className="size-[18px]" /> : <Compass className="size-[18px]" />}
            </MapControl>
            <MapControl
              active={followMode !== 'free'}
              label={followMode === 'free' ? '回到本机并跟随' : '正在跟随本机'}
              onClick={() => {
                setFollowMode('north-up');
                if (ownship && mapRef.current) {
                  mapRef.current.easeTo({ center: [ownship.lon, ownship.lat], bearing: 0, duration: 250 });
                }
              }}
            >
              <LocateFixed className="size-[18px]" />
            </MapControl>
          </ControlStack>

          <ControlStack>
            <MapControl
              active={showAirfields}
              label={showAirfields ? '隐藏机场' : '显示机场'}
              onClick={() => setShowAirfields((v) => !v)}
            >
              <PlaneLanding className="size-[18px]" />
            </MapControl>
            <MapControl
              active={showRangeRings}
              label={showRangeRings ? '隐藏距离圈' : '显示距离圈（10 / 20 / 40 NM）'}
              onClick={() => setShowRangeRings((v) => !v)}
            >
              <CircleDot className="size-[18px]" />
            </MapControl>
          </ControlStack>

          <ControlStack>
            <MapControl
              disabled={atMaxZoom}
              label={
                atMaxZoom
                  ? `已达最大缩放（${formatZoomLevel(zoomBounds.maxZoom)}）`
                  : `放大（最大 ${formatZoomLevel(zoomBounds.maxZoom)}）`
              }
              onClick={() => mapRef.current?.zoomIn({ duration: 180 })}
            >
              <Plus className="size-[18px]" />
            </MapControl>
            <MapControl
              disabled={atMinZoom}
              label={
                atMinZoom
                  ? `已达最小缩放（${formatZoomLevel(zoomBounds.minZoom)}）`
                  : `缩小（最小 ${formatZoomLevel(zoomBounds.minZoom)}）`
              }
              onClick={() => mapRef.current?.zoomOut({ duration: 180 })}
            >
              <Minus className="size-[18px]" />
            </MapControl>
          </ControlStack>
        </div>

        {/* Next steerpoint: the one magenta panel on the page, matching the route line */}
        {nextSteerpoint && !inspected && (
          <button
            type="button"
            onClick={() =>
              setInspected({
                kind: 'point',
                title: nextSteerpoint.wp.name ?? `STPT ${nextSteerpoint.wp.index}`,
                lat: nextSteerpoint.wp.lat,
                lon: nextSteerpoint.wp.lon
              })
            }
            className="absolute bottom-3 left-2.5 z-16 flex cursor-pointer items-stretch overflow-hidden rounded-[5px] border border-route/55 bg-glass/92 text-left transition-colors hover:border-route"
            title="查看当前航路点坐标"
          >
            <span className="flex w-12 flex-col items-center justify-center bg-route text-[#1a0619]">
              <span className="text-2xs font-bold">STPT</span>
              <span className="mono text-xl leading-none font-bold">{nextSteerpoint.wp.index}</span>
            </span>
            <span className="flex flex-col justify-center gap-0.5 px-3 py-1.5">
              {nextSteerpoint.name && (
                <span className="max-w-[180px] truncate text-xs font-bold text-route">{nextSteerpoint.name}</span>
              )}
              {nextSteerpoint.bra ? (
                <span className="mono flex items-baseline gap-2.5 text-base leading-tight font-bold">
                  <span>{pad3(nextSteerpoint.bra.bearingMagDeg)}°</span>
                  <span>
                    {nextSteerpoint.bra.distanceNm.toFixed(1)}
                    <span className="ml-0.5 text-2xs text-muted-foreground">NM</span>
                  </span>
                  <span className="text-muted-foreground">{formatDurationMs(nextSteerpoint.bra.eteSeconds)}</span>
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">等待本机位置</span>
              )}
            </span>
          </button>
        )}

        {/* Base layer selector */}
        <div
          role="radiogroup"
          aria-label="底图"
          className={cn(
            'absolute right-2.5 z-16 flex items-center gap-0.5 rounded-[6px] border bg-glass/92 p-0.5',
            nextSteerpoint && !inspected ? 'bottom-[76px] @[600px]/main:bottom-5' : 'bottom-5'
          )}
        >
          {layerOptions.map(([id, label]) => {
            const pack = id === 'hsd' ? null : (activePacksByLayer[id] ?? null);
            const overlays = id === 'hsd' ? [] : (activeOverlaysByLayer[id] ?? []);
            const hasHdOverlay = overlays.length > 0;
            const maxHdZoom = hasHdOverlay ? Math.max(...overlays.map((o) => o.maxZoom)) : null;
            const overlaySummary = hasHdOverlay
              ? `，另有 ${overlays.length} 个高清包（最高 Z${maxHdZoom}）`
              : '';
            const title =
              id === 'hsd'
                ? '经纬网格底图，不加载任何地图数据'
                : pack
                  ? `本地离线包：${pack.name}（Z${pack.minZoom}–Z${pack.maxZoom}，${(pack.sizeBytes / (1024 * 1024)).toFixed(1)} MB）${overlaySummary}`
                  : hasHdOverlay
                    ? `已加载高清包：${overlays.map((o) => o.name).join('、')}`
                    : offlinePackOnly
                      ? `仅用本地离线包：本战区没有${label}离线包，只显示已缓存的部分`
                      : offlineLock.locked
                        ? '离线锁已开启：只显示已缓存的地图'
                        : `切换到${label}底图`;
            const active = layerMode === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                className={cn(
                  'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-xs font-bold transition-colors',
                  active
                    ? 'bg-foreground text-glass'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
                onClick={() => {
                  userPickedLayerRef.current = true;
                  setLayerMode(id);
                }}
                title={title}
              >
                {(pack || hasHdOverlay) && (
                  <span className="inline-block size-1.5 rounded-full bg-ok" aria-label="有本地离线包" />
                )}
                <span>{label}</span>
                {hasHdOverlay && (
                  <span
                    className={cn(
                      'rounded-[2px] px-1 text-[9.5px] leading-3.5 font-bold',
                      active ? 'bg-glass text-sel' : 'bg-sel/15 text-sel'
                    )}
                  >
                    HD
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activePack?.schema === 'protomaps' && (
          <div className="absolute right-2.5 bottom-0 z-16 rounded-t-[3px] bg-glass/90 px-1.5 text-[9.5px] text-muted-foreground">
            © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">OpenStreetMap</a>
            {' · Protomaps'}
          </div>
        )}

        {/* Inspector: coordinates of any tapped point, ready to type into the DED */}
        {inspected && inspectedDetails && (
          <section
            aria-label={inspected.title}
            className="absolute bottom-3 left-2.5 z-20 flex max-h-[62%] w-[min(380px,calc(100%-20px))] flex-col overflow-hidden rounded-[6px] border bg-card/97"
          >
            <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
              <h3 className="panel-title truncate">{inspected.title}</h3>
              <Button variant="ghost" size="icon-sm" onClick={() => setInspected(null)} aria-label="关闭">
                <X className="size-4" />
              </Button>
            </header>

            <div className="flex flex-col gap-3 overflow-y-auto p-3">
              <div className="rounded-[5px] border border-sel/40 bg-glass p-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-2xs font-bold text-sel">DED 坐标</span>
                  <Button variant="secondary" size="xs" onClick={handleCopyDed}>
                    {dedCopyState === 'copied' ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
                    {dedCopyState === 'copied' ? '已复制' : '复制'}
                  </Button>
                </div>
                <div className="coord flex flex-col gap-0.5 text-lg leading-tight font-bold text-foreground">
                  <span>{inspectedDetails.ded.lat}</span>
                  <span>{inspectedDetails.ded.lon}</span>
                </div>
                <Input
                  ref={dedInputRef}
                  type="text"
                  readOnly
                  aria-label="F-16C DED 完整坐标"
                  className="coord mt-2 h-7 px-2 text-2xs text-muted-foreground"
                  value={inspectedDetails.ded.combined}
                  onFocus={(e) => selectTextElement(e.currentTarget)}
                  onClick={(e) => selectTextElement(e.currentTarget)}
                />
                {dedCopyState === 'manual' && (
                  <div role="status" className="mt-2 text-xs text-caution select-text">
                    无法写入剪贴板。坐标已选中，按 Ctrl+C 复制。
                  </div>
                )}
                <div className="coord mt-1.5 text-2xs text-muted-foreground">
                  DMS {inspectedDetails.dms.combined}
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                {inspectedDetails.fromOwn && (
                  <InfoItem label="距本机 方位/距离/时间">
                    {pad3(inspectedDetails.fromOwn.bearingMagDeg)}° {inspectedDetails.fromOwn.distanceNm.toFixed(1)} NM{' '}
                    <span className="text-muted-foreground">{formatDurationMs(inspectedDetails.fromOwn.eteSeconds)}</span>
                  </InfoItem>
                )}
                {inspectedDetails.fromBulls && (
                  <InfoItem label="距 Bullseye">
                    {pad3(inspectedDetails.fromBulls.bearingMagDeg)}° {inspectedDetails.fromBulls.distanceNm.toFixed(1)} NM
                  </InfoItem>
                )}
                {inspected.airfield && (
                  <>
                    <InfoItem label="跑道 · 标高">
                      {inspected.airfield.runways} · {inspected.airfield.elevationFt} FT
                    </InfoItem>
                    <InfoItem label="TACAN · ILS">
                      {inspected.airfield.tacan ?? '—'} · {inspected.airfield.ils ?? '—'}
                    </InfoItem>
                    <InfoItem label="塔台 UHF · VHF" className="col-span-2">
                      {inspected.airfield.towerUhf ?? '—'} · {inspected.airfield.towerVhf ?? '—'} MHz
                    </InfoItem>
                  </>
                )}
              </dl>

              <div className="flex flex-wrap gap-2">
                {inspected.kind === 'point' && (
                  <Button
                    variant="default"
                    size="sm"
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
                    <MapPin className="size-3.5" />
                    保存标点
                  </Button>
                )}
                {inspected.kind === 'marker' && inspected.marker && (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      onRemoveMarker(inspected.marker!.id);
                      setInspected(null);
                    }}
                  >
                    <Trash2 className="size-3.5" />
                    删除标点
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onSetBullseye(inspected.lat, inspected.lon);
                    setInspected(null);
                  }}
                >
                  <Target className="size-3.5" />
                  设为 Bullseye
                </Button>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function DataCell({
  label,
  value,
  unit,
  wide,
  dim,
  className
}: {
  label: string;
  value: string | number;
  unit?: string;
  wide?: boolean;
  dim?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-1 items-baseline justify-center gap-1.5 self-center border-r border-border/70 px-2 last:border-r-0',
        wide && 'flex-[1.3]',
        className
      )}
    >
      <span className="text-2xs font-bold text-muted-foreground">{label}</span>
      <span className={cn('mono truncate text-lg leading-none font-bold', dim && 'text-foreground/80')}>
        {value}
      </span>
      {unit && <span className="hidden text-2xs text-muted-foreground @[520px]/main:inline">{unit}</span>}
    </div>
  );
}

function ControlStack({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-[6px] border bg-glass/92 [&>*+*]:border-t">
      {children}
    </div>
  );
}

function MapControl({
  active,
  disabled,
  label,
  onClick,
  children
}: {
  active?: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        'flex size-10 cursor-pointer items-center justify-center transition-colors outline-none focus-visible:bg-accent disabled:cursor-not-allowed disabled:opacity-35',
        active ? 'bg-sel/14 text-sel' : 'text-foreground hover:bg-accent'
      )}
    >
      {children}
    </button>
  );
}

function InfoItem({
  label,
  className,
  children
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-2xs text-muted-foreground">{label}</dt>
      <dd className="mono mt-0.5 text-xs font-bold">{children}</dd>
    </div>
  );
}
