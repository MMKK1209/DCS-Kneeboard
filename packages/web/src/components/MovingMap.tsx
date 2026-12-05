import { useEffect, useMemo, useRef, useState } from 'react';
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
  type DcsObjectOverlay,
  type DcsWorldObject,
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
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface InspectedPoint {
  kind: 'airfield' | 'marker' | 'point' | 'world-object';
  title: string;
  lat: number;
  lon: number;
  airfield?: AirfieldInfo;
  marker?: TacticalEntityMarker;
  worldObject?: DcsWorldObject;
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
  worldObjects: DcsObjectOverlay;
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
const WORLD_OBJECT_SCOPE_LABELS: Record<Exclude<DcsObjectOverlay['scope'], 'inactive'>, string> = {
  all: '全部对象',
  allies: '仅友军',
  export_disabled: '服务器已禁用对象导出',
  visibility_restricted: '当前 F10 规则限制对象显示',
  visibility_unknown: '服务器可见范围未确认',
  unavailable: 'DCS 对象数据暂不可用'
};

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
  worldObjects,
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
  const [showWorldObjects, setShowWorldObjects] = useState(true);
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
  const [selection, setInspected] = useState<InspectedPoint | { objectId: string } | null>(null);
  const selectedWorldObject = selection && 'objectId' in selection && showWorldObjects
    ? worldObjects.objects.find(object => object.id === selection.objectId)
    : undefined;
  const inspected = useMemo<InspectedPoint | null>(() => {
    if (selectedWorldObject) {
      return { kind: 'world-object', title: selectedWorldObject.name, lat: selectedWorldObject.lat,
        lon: selectedWorldObject.lon, worldObject: selectedWorldObject };
    }
    return selection && !('objectId' in selection) ? selection : null;
  }, [selection, selectedWorldObject]);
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
      if (map.getLayer('world-object-points')) {
        const [object] = map.queryRenderedFeatures(e.point, { layers: ['world-object-points'] });
        const objectId = object?.properties?.objectId;
        if (typeof objectId === 'string') {
          setInspected({ objectId });
          return;
        }
      }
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

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const features = showWorldObjects ? worldObjects.objects.map(object => ({
      type: 'Feature' as const,
      properties: { objectId: object.id, coalition: object.coalition ?? -1 },
      geometry: { type: 'Point' as const, coordinates: [object.lon, object.lat] }
    })) : [];
    const updateWorldSource = () => {
      map.getSource<maplibregl.GeoJSONSource>('world-objects')?.setData({ type: 'FeatureCollection', features });
    };
    updateWorldSource();
    map.on('style.load', updateWorldSource);
    return () => { map.off('style.load', updateWorldSource); };
  }, [showWorldObjects, worldObjects.objects, layerMode, theater.bbox, activePackKey]);

  useEffect(() => {
    if (selection && 'objectId' in selection && !selectedWorldObject) setInspected(null);
  }, [selection, selectedWorldObject]);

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
    <div
      className={cn(
        'relative h-full w-full bg-[#090b0f]',
        compactAirfields && 'airfields-compact'
      )}
    >
      <div ref={mapDivRef} className="h-full w-full" />

      {/* Top Flight Telemetry Tape */}
      {ownshipStats && (
        <div className="pointer-events-none absolute top-2.5 right-14 left-2.5 z-15 flex flex-wrap gap-1.5">
          <div className="flex items-baseline gap-1.5 rounded-lg border bg-background/85 px-2.5 py-1 shadow-sm backdrop-blur-md">
            <span className="text-[10px] font-semibold text-muted-foreground">HDG</span>
            <span className="mono text-xs font-bold text-foreground">
              {String(ownshipStats.hdgMag).padStart(3, '0')}°
            </span>
          </div>
          <div className="flex items-baseline gap-1.5 rounded-lg border bg-background/85 px-2.5 py-1 shadow-sm backdrop-blur-md">
            <span className="text-[10px] font-semibold text-muted-foreground">IAS</span>
            <span className="mono text-xs font-bold text-foreground">{ownshipStats.ias}</span>
            <span className="text-[10px] text-muted-foreground">KT</span>
          </div>
          <div className="flex items-baseline gap-1.5 rounded-lg border bg-background/85 px-2.5 py-1 shadow-sm backdrop-blur-md">
            <span className="text-[10px] font-semibold text-muted-foreground">ALT</span>
            <span className="mono text-xs font-bold text-foreground">
              {ownshipStats.msl.toLocaleString()}
            </span>
            <span className="text-[10px] text-muted-foreground">FT</span>
          </div>
          <div className="flex items-baseline gap-1.5 rounded-lg border bg-background/85 px-2.5 py-1 shadow-sm backdrop-blur-md">
            <span className="text-[10px] font-semibold text-muted-foreground">AGL</span>
            <span className="mono text-xs font-bold text-foreground">
              {ownshipStats.agl.toLocaleString()}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5 rounded-lg border bg-background/85 px-2.5 py-1 shadow-sm backdrop-blur-md">
            <span className="text-[10px] font-semibold text-muted-foreground">M</span>
            <span className="mono text-xs font-bold text-foreground">
              {ownshipStats.mach.toFixed(2)}
            </span>
          </div>
          {ownshipStats.bullseyeBra && (
            <div className="flex items-baseline gap-1.5 rounded-lg border bg-background/85 px-2.5 py-1 shadow-sm backdrop-blur-md">
              <span className="text-[10px] font-semibold text-muted-foreground">BULLS</span>
              <span className="mono text-xs font-bold text-foreground">
                {String(Math.round(ownshipStats.bullseyeBra.bearingMagDeg)).padStart(3, '0')}/
                {Math.round(ownshipStats.bullseyeBra.distanceNm)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Multiplayer Export Restriction Graceful Notice */}
      {connection.status === 'MP_RESTRICTED' && (
        <div className="absolute top-14 right-14 left-2.5 z-18 rounded-lg border border-red-500/45 bg-red-950/90 px-3 py-1.5 text-[11px] text-red-100 shadow-sm backdrop-blur-md">
          当前联机服务器关闭了自机导出（allow_ownship_export = false），已切换至离线战术航图与手动坐标模式。
        </div>
      )}

      {/* Right-Edge Tactical Map Controls */}
      <div className="absolute top-2.5 right-2.5 z-16 flex flex-col gap-1.5">
        <Button
          variant="outline"
          size="icon"
          className={cn(
            'size-9 bg-background/88 backdrop-blur-md dark:bg-background/88 dark:hover:bg-accent/95',
            followMode === 'track-up' &&
              'border-sky-500/60 bg-sky-500/20 text-sky-300 dark:border-sky-500/60 dark:bg-sky-950/85 dark:text-sky-300'
          )}
          title="切换北向上 / 航向向上"
          onClick={() => setFollowMode((m) => (m === 'track-up' ? 'north-up' : 'track-up'))}
        >
          {followMode === 'track-up' ? <Navigation className="size-4" /> : <Compass className="size-4" />}
        </Button>
        <Button
          variant="outline"
          size="icon"
          className={cn(
            'size-9 bg-background/88 backdrop-blur-md dark:bg-background/88 dark:hover:bg-accent/95',
            followMode !== 'free' &&
              'border-sky-500/60 bg-sky-500/20 text-sky-300 dark:border-sky-500/60 dark:bg-sky-950/85 dark:text-sky-300'
          )}
          title="回中锁定自机"
          onClick={() => {
            setFollowMode('north-up');
            if (ownship && mapRef.current) {
              mapRef.current.easeTo({ center: [ownship.lon, ownship.lat], bearing: 0, duration: 250 });
            }
          }}
        >
          <Crosshair className="size-4" />
        </Button>
        <Button
          variant="outline"
          size="icon"
          className={cn(
            'size-9 bg-background/88 font-bold backdrop-blur-md dark:bg-background/88 dark:hover:bg-accent/95',
            showAirfields &&
              'border-sky-500/60 bg-sky-500/20 text-sky-300 dark:border-sky-500/60 dark:bg-sky-950/85 dark:text-sky-300'
          )}
          title="显示/隐藏 DCS 校准机场层"
          onClick={() => setShowAirfields((v) => !v)}
        >
          AF
        </Button>
        <Button
          variant="outline"
          size="icon"
          disabled={atMaxZoom}
          className="size-9 bg-background/88 backdrop-blur-md disabled:pointer-events-auto disabled:cursor-not-allowed disabled:hover:bg-background/88 dark:bg-background/88 dark:hover:bg-accent/95 dark:disabled:hover:bg-background/88"
          aria-label={
            atMaxZoom
              ? `已达最大缩放（${formatZoomLevel(zoomBounds.maxZoom)}）`
              : `放大（最大 ${formatZoomLevel(zoomBounds.maxZoom)}）`
          }
          title={
            atMaxZoom
              ? `已达最大缩放（${formatZoomLevel(zoomBounds.maxZoom)}）`
              : `放大（最大 ${formatZoomLevel(zoomBounds.maxZoom)}）`
          }
          onClick={() => mapRef.current?.zoomIn({ duration: 180 })}
        >
          <Plus className="size-4" />
        </Button>
        <Button
          variant="outline"
          size="icon"
          disabled={atMinZoom}
          className="size-9 bg-background/88 backdrop-blur-md disabled:pointer-events-auto disabled:cursor-not-allowed disabled:hover:bg-background/88 dark:bg-background/88 dark:hover:bg-accent/95 dark:disabled:hover:bg-background/88"
          aria-label={
            atMinZoom
              ? `已达最小缩放（${formatZoomLevel(zoomBounds.minZoom)}）`
              : `缩小（最小 ${formatZoomLevel(zoomBounds.minZoom)}）`
          }
          title={
            atMinZoom
              ? `已达最小缩放（${formatZoomLevel(zoomBounds.minZoom)}）`
              : `缩小（最小 ${formatZoomLevel(zoomBounds.minZoom)}）`
          }
          onClick={() => mapRef.current?.zoomOut({ duration: 180 })}
        >
          <Minus className="size-4" />
        </Button>
      </div>

      {worldObjects.scope !== 'inactive' && (
        <div className="absolute right-2.5 bottom-14 z-16 rounded-lg border bg-background/90 shadow-md backdrop-blur-md">
          {worldObjects.scope === 'all' || worldObjects.scope === 'allies' ? (
            <Button variant="ghost" size="sm" aria-pressed={showWorldObjects}
              onClick={() => setShowWorldObjects(show => !show)}
              className={cn('h-7 text-[11px]', showWorldObjects && 'text-sky-400')}>
              {WORLD_OBJECT_SCOPE_LABELS[worldObjects.scope]} · {worldObjects.objects.length}
            </Button>
          ) : (
            <p role="status" className="px-2.5 py-1.5 text-[11px] text-muted-foreground">
              {WORLD_OBJECT_SCOPE_LABELS[worldObjects.scope]}
            </p>
          )}
        </div>
      )}

      {/* Bottom-Right Map Layer Switcher */}
      <div className="absolute right-2.5 bottom-3 z-16 flex items-center gap-0.5 rounded-lg border bg-background/90 p-1 shadow-md backdrop-blur-md">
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
          const active = layerMode === id;
          return (
            <button
              key={id}
              type="button"
              className={cn(
                'layer-chip inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                active
                  ? 'active bg-primary text-primary-foreground font-semibold shadow-xs'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
              onClick={() => {
                userPickedLayerRef.current = true;
                setLayerMode(id);
              }}
              title={title}
            >
              {(pack || hasHdOverlay) && (
                <span
                  className="inline-block size-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(34,197,94,0.8)]"
                  aria-hidden="true"
                />
              )}
              <span>{label}</span>
              {hasHdOverlay && (
                <span
                  className={cn(
                    'rounded px-1 text-[9px] leading-3.5 font-extrabold',
                    active
                      ? 'bg-zinc-950 text-sky-400'
                      : 'border border-sky-500/45 bg-sky-500/20 text-sky-200'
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
        <div className="absolute bottom-0 left-2.5 z-16 rounded-t bg-background/90 px-1 text-[9px] text-muted-foreground">
          © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">OpenStreetMap</a>
          {' · Protomaps'}
        </div>
      )}

      {/* Bottom-Left Inspected Point / Airfield / F-16 DED Coordinate Inspector */}
      {inspected && inspectedDetails && (
        <Card className="absolute bottom-3 left-2.5 z-20 max-h-[55%] w-[min(360px,calc(100%-20px))] overflow-y-auto bg-card/95 py-3 shadow-xl backdrop-blur-md">
          <CardHeader className="px-3">
            <CardTitle>{inspected.title}</CardTitle>
            <CardAction>
              <Button variant="ghost" size="icon-xs" onClick={() => setInspected(null)} title="关闭">
                <X className="size-3.5" />
              </Button>
            </CardAction>
          </CardHeader>

          <CardContent className="flex flex-col gap-2.5 px-3">
            {inspected.worldObject && (
              <p className="text-xs text-muted-foreground">
                {inspected.worldObject.coalition === 1 ? '红方' : inspected.worldObject.coalition === 2 ? '蓝方'
                  : inspected.worldObject.coalition === 0 ? '中立' : '阵营未知'}
                {inspected.worldObject.altMeters !== undefined &&
                  ` · ${Math.round(metersToFeet(inspected.worldObject.altMeters)).toLocaleString()} ft MSL`}
                {inspected.worldObject.headingTrueDeg !== undefined &&
                  ` · ${String(Math.round(inspected.worldObject.headingTrueDeg) % 360).padStart(3, '0')}° 真航向`}
              </p>
            )}
            <div className="rounded-lg border border-sky-500/35 bg-background/90 p-2.5">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-sky-400">
                  F-16C ICP / DED 格式 (DDM)
                </span>
                <Button variant="secondary" size="xs" onClick={handleCopyDed}>
                  {dedCopyState === 'copied' ? <Check className="size-3" /> : <Copy className="size-3" />}
                  {dedCopyState === 'copied' ? '已复制' : '复制'}
                </Button>
              </div>
              <div className="mono flex flex-col gap-0.5 text-sm font-bold text-sky-100">
                <span>{inspectedDetails.ded.lat}</span>
                <span>{inspectedDetails.ded.lon}</span>
              </div>
              <Input
                ref={dedInputRef}
                type="text"
                readOnly
                aria-label="F-16C DED 完整坐标"
                className="mono mt-1.5 h-7 border-border/60 bg-transparent px-2 text-[11px] text-sky-300"
                value={inspectedDetails.ded.combined}
                onFocus={(e) => selectTextElement(e.currentTarget)}
                onClick={(e) => selectTextElement(e.currentTarget)}
              />
              {dedCopyState === 'manual' && (
                <div
                  role="status"
                  className="mt-1.5 rounded-md border border-amber-500/35 bg-amber-500/12 px-2 py-1 text-[11px] text-amber-300 select-text"
                >
                  无法自动写入剪贴板，已选中完整坐标，请长按或按 Ctrl+C 手动复制。
                </div>
              )}
              <div className="mono mt-1.5 text-[10px] text-muted-foreground">
                DMS: {inspectedDetails.dms.combined}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {inspectedDetails.fromOwn && (
                <div className="rounded-lg border bg-background/60 px-2 py-1.5">
                  <div className="text-[10px] text-muted-foreground">距自机 BRA / ETE</div>
                  <div className="mono mt-0.5 text-[11px] font-semibold">
                    {String(Math.round(inspectedDetails.fromOwn.bearingMagDeg)).padStart(3, '0')}° /{' '}
                    {inspectedDetails.fromOwn.distanceNm.toFixed(1)} NM ·{' '}
                    {formatDurationMs(inspectedDetails.fromOwn.eteSeconds)}
                  </div>
                </div>
              )}
              {inspectedDetails.fromBulls && (
                <div className="rounded-lg border bg-background/60 px-2 py-1.5">
                  <div className="text-[10px] text-muted-foreground">相对 Bullseye</div>
                  <div className="mono mt-0.5 text-[11px] font-semibold">
                    {String(Math.round(inspectedDetails.fromBulls.bearingMagDeg)).padStart(3, '0')}° /{' '}
                    {inspectedDetails.fromBulls.distanceNm.toFixed(1)} NM
                  </div>
                </div>
              )}
              {inspected.airfield && (
                <>
                  <div className="rounded-lg border bg-background/60 px-2 py-1.5">
                    <div className="text-[10px] text-muted-foreground">跑道 / 标高</div>
                    <div className="mono mt-0.5 text-[11px] font-semibold">
                      RWY {inspected.airfield.runways} · {inspected.airfield.elevationFt} ft
                    </div>
                  </div>
                  <div className="rounded-lg border bg-background/60 px-2 py-1.5">
                    <div className="text-[10px] text-muted-foreground">TACAN / ILS</div>
                    <div className="mono mt-0.5 text-[11px] font-semibold">
                      {inspected.airfield.tacan ?? '—'} / {inspected.airfield.ils ?? '—'}
                    </div>
                  </div>
                  <div className="col-span-2 rounded-lg border bg-background/60 px-2 py-1.5">
                    <div className="text-[10px] text-muted-foreground">塔台频率 (UHF / VHF)</div>
                    <div className="mono mt-0.5 text-[11px] font-semibold">
                      UHF {inspected.airfield.towerUhf ?? '—'} MHz · VHF{' '}
                      {inspected.airfield.towerVhf ?? '—'} MHz
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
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
                  保存战术标点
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
              {inspected.kind !== 'world-object' && <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onSetBullseye(inspected.lat, inspected.lon);
                  setInspected(null);
                }}
              >
                <Target className="size-3.5" />
                设为 Bullseye
              </Button>}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
