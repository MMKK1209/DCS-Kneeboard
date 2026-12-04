import type { StyleSpecification } from 'maplibre-gl';
import {
  isRasterTileFormat,
  type BoundingBox,
  type OfflineMapPack,
  type TileSourceId
} from '@dcs-efb/shared';

export type MapLayerMode = 'hsd' | TileSourceId;

/**
 * OpenMapTiles / OpenFreeMap vector tile source-layers styled locally for the
 * dark tactical basemap (zero external glyphs, sprites, or remote styles).
 */
export const DARK_VECTOR_SOURCE_LAYERS = [
  'globallandcover',
  'landcover',
  'park',
  'landuse',
  'water',
  'waterway',
  'aeroway',
  'building',
  'transportation',
  'boundary'
] as const;

/**
 * Protomaps Basemaps v3/v4 vector tile source-layers styled locally for dark
 * tactical PMTiles archives (zero external glyphs, sprites, or remote styles).
 */
export const PROTOMAPS_VECTOR_SOURCE_LAYERS = [
  'earth',
  'natural',
  'landuse',
  'water',
  'physical_line',
  'buildings',
  'roads',
  'transit',
  'boundaries'
] as const;

export function buildGraticuleGeoJson(bbox: BoundingBox): {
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

export function buildOpenMapTilesDarkLayers(sourceId: string, prefix = 'dark'): StyleSpecification['layers'] {
  return [
    {
      id: `${prefix}-globallandcover`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'globallandcover',
      paint: {
        'fill-color': '#18222f',
        'fill-opacity': 0.5
      }
    },
    {
      id: `${prefix}-landcover`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'landcover',
      paint: {
        'fill-color': [
          'match',
          ['get', 'class'],
          'wood',
          '#152524',
          'grass',
          '#182728',
          'wetland',
          '#13252c',
          'ice',
          '#2a3848',
          'sand',
          '#262825',
          '#1a2533'
        ],
        'fill-opacity': 0.55
      }
    },
    {
      id: `${prefix}-park`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'park',
      paint: {
        'fill-color': '#162726',
        'fill-opacity': 0.45
      }
    },
    {
      id: `${prefix}-landuse`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'landuse',
      paint: {
        'fill-color': [
          'match',
          ['get', 'class'],
          'residential',
          '#1f2b3a',
          'commercial',
          '#233042',
          'industrial',
          '#252e3b',
          'military',
          '#2e2736',
          '#1d2836'
        ],
        'fill-opacity': 0.72
      }
    },
    {
      id: `${prefix}-water`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'water',
      paint: {
        'fill-color': '#071320'
      }
    },
    {
      id: `${prefix}-water-shoreline`,
      type: 'line',
      source: sourceId,
      'source-layer': 'water',
      paint: {
        'line-color': '#1f425e',
        'line-width': 1
      }
    },
    {
      id: `${prefix}-waterway`,
      type: 'line',
      source: sourceId,
      'source-layer': 'waterway',
      paint: {
        'line-color': '#143957',
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 12, 1.8]
      }
    },
    {
      id: `${prefix}-aeroway-area`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'aeroway',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: {
        'fill-color': '#263549',
        'fill-opacity': 0.85
      }
    },
    {
      id: `${prefix}-aeroway-line`,
      type: 'line',
      source: sourceId,
      'source-layer': 'aeroway',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: {
        'line-color': '#6482a3',
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.0, 14, 3.2]
      }
    },
    {
      id: `${prefix}-building`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'building',
      paint: {
        'fill-color': '#263447',
        'fill-outline-color': '#32445c',
        'fill-opacity': 0.85
      }
    },
    {
      id: `${prefix}-transportation-minor`,
      type: 'line',
      source: sourceId,
      'source-layer': 'transportation',
      filter: [
        'all',
        ['!=', ['get', 'class'], 'motorway'],
        ['!=', ['get', 'class'], 'trunk'],
        ['!=', ['get', 'class'], 'primary'],
        ['!=', ['get', 'class'], 'rail']
      ],
      paint: {
        'line-color': '#2c3d52',
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 14, 1.8]
      }
    },
    {
      id: `${prefix}-transportation-rail`,
      type: 'line',
      source: sourceId,
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'rail'],
      paint: {
        'line-color': '#3c4f66',
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.7, 14, 1.6],
        'line-dasharray': [3, 2]
      }
    },
    {
      id: `${prefix}-transportation-major`,
      type: 'line',
      source: sourceId,
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
      paint: {
        'line-color': '#496582',
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 12, 2.4, 15, 3.8]
      }
    },
    {
      id: `${prefix}-boundary`,
      type: 'line',
      source: sourceId,
      'source-layer': 'boundary',
      paint: {
        'line-color': '#5c7c9e',
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.8, 10, 1.6],
        'line-dasharray': [4, 2],
        'line-opacity': 0.8
      }
    }
  ];
}

export function buildProtomapsDarkLayers(sourceId: string, prefix = 'pm'): StyleSpecification['layers'] {
  return [
    {
      id: `${prefix}-earth`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'earth',
      paint: {
        'fill-color': '#161f2b'
      }
    },
    {
      id: `${prefix}-natural`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'natural',
      paint: {
        'fill-color': '#182628',
        'fill-opacity': 0.5
      }
    },
    {
      id: `${prefix}-landuse`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'landuse',
      paint: {
        'fill-color': '#1e2a39',
        'fill-opacity': 0.65
      }
    },
    {
      id: `${prefix}-water`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'water',
      paint: {
        'fill-color': '#071320'
      }
    },
    {
      id: `${prefix}-water-shoreline`,
      type: 'line',
      source: sourceId,
      'source-layer': 'water',
      paint: {
        'line-color': '#1f425e',
        'line-width': 1
      }
    },
    {
      id: `${prefix}-physical-line`,
      type: 'line',
      source: sourceId,
      'source-layer': 'physical_line',
      paint: {
        'line-color': '#143957',
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 12, 1.8]
      }
    },
    {
      id: `${prefix}-buildings`,
      type: 'fill',
      source: sourceId,
      'source-layer': 'buildings',
      paint: {
        'fill-color': '#263447',
        'fill-outline-color': '#32445c',
        'fill-opacity': 0.85
      }
    },
    {
      id: `${prefix}-roads-minor`,
      type: 'line',
      source: sourceId,
      'source-layer': 'roads',
      filter: [
        'all',
        ['!=', ['get', 'kind'], 'highway'],
        ['!=', ['get', 'kind'], 'major_road'],
        ['!=', ['get', 'pmap:kind'], 'highway'],
        ['!=', ['get', 'pmap:kind'], 'major_road']
      ],
      paint: {
        'line-color': '#2c3d52',
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 14, 1.8]
      }
    },
    {
      id: `${prefix}-roads-major`,
      type: 'line',
      source: sourceId,
      'source-layer': 'roads',
      filter: [
        'any',
        ['==', ['get', 'kind'], 'highway'],
        ['==', ['get', 'kind'], 'major_road'],
        ['==', ['get', 'pmap:kind'], 'highway'],
        ['==', ['get', 'pmap:kind'], 'major_road']
      ],
      paint: {
        'line-color': '#496582',
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 12, 2.4, 15, 3.8]
      }
    },
    {
      id: `${prefix}-transit`,
      type: 'line',
      source: sourceId,
      'source-layer': 'transit',
      paint: {
        'line-color': '#3c4f66',
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.7, 14, 1.6],
        'line-dasharray': [3, 2]
      }
    },
    {
      id: `${prefix}-boundaries`,
      type: 'line',
      source: sourceId,
      'source-layer': 'boundaries',
      paint: {
        'line-color': '#5c7c9e',
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.8, 10, 1.6],
        'line-dasharray': [4, 2],
        'line-opacity': 0.8
      }
    }
  ];
}

export function buildMapStyle(
  layerMode: MapLayerMode,
  bbox: BoundingBox,
  activePack: OfflineMapPack | null,
  overlayPacks: OfflineMapPack[] = [],
  origin: string = window.location.origin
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
    },
    'range-rings': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    }
  };

  const isDarkVector =
    layerMode === 'dark' || (layerMode !== 'hsd' && activePack !== null && !isRasterTileFormat(activePack.tileFormat));

  const layers: StyleSpecification['layers'] = [
    {
      id: 'bg-slate',
      type: 'background',
      paint: {
        'background-color':
          layerMode === 'hsd'
            ? '#0d1418'
            : activePack?.schema === 'protomaps'
              ? '#071320'
              : isDarkVector
                ? '#161f2b'
                : '#0c1219'
      }
    }
  ];

  if (layerMode !== 'hsd' && activePack) {
    const pmtilesUri = `pmtiles://${origin}${activePack.url}`;
    if (isRasterTileFormat(activePack.tileFormat) || activePack.schema === 'raster') {
      sources['efb-pack-raster'] = {
        type: 'raster',
        url: pmtilesUri,
        tileSize: 256
      };
      layers.push({
        id: 'efb-pack-raster-layer',
        type: 'raster',
        source: 'efb-pack-raster',
        paint: {
          'raster-opacity': layerMode === 'satellite' ? 0.94 : 0.88,
          'raster-brightness-max': layerMode === 'topo' ? 0.86 : 1.0
        }
      });
    } else {
      sources['efb-pack-vector'] = {
        type: 'vector',
        url: pmtilesUri
      };
      if (activePack.schema === 'protomaps') {
        layers.push(...buildProtomapsDarkLayers('efb-pack-vector', 'pack-pm'));
      } else if (activePack.schema === 'openmaptiles') {
        layers.push(...buildOpenMapTilesDarkLayers('efb-pack-vector', 'pack-omt'));
      } else {
        // Unknown MVT schema: include both OpenMapTiles and Protomaps layers safely
        layers.push(
          ...buildProtomapsDarkLayers('efb-pack-vector', 'pack-pm'),
          ...buildOpenMapTilesDarkLayers('efb-pack-vector', 'pack-omt')
        );
      }
    }
  } else if (layerMode === 'satellite' || layerMode === 'topo') {
    sources['efb-raster'] = {
      type: 'raster',
      tiles: [`${origin}/api/tiles/${layerMode}/{z}/{x}/{y}`],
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
  } else if (layerMode === 'dark') {
    sources['efb-dark-vector'] = {
      type: 'vector',
      tiles: [`${origin}/api/tiles/dark/{z}/{x}/{y}`],
      minzoom: 0,
      maxzoom: 14
    };
    layers.push(...buildOpenMapTilesDarkLayers('efb-dark-vector', 'dark'));
  }

  // Scheme B: stack high-resolution focused overlays (e.g. airfields Z12-Z15, target areas)
  // directly above the continuous base layer so zooming in reveals HD imagery with zero holes.
  if (layerMode !== 'hsd' && overlayPacks.length > 0) {
    const orderedOverlays = [...overlayPacks].sort(
      (a, b) => a.maxZoom - b.maxZoom || a.filename.localeCompare(b.filename)
    );
    orderedOverlays.forEach((overlay, idx) => {
      const sourceId = `efb-overlay-${idx}`;
      const pmtilesUri = `pmtiles://${origin}${overlay.url}`;
      const minLayerZoom = Math.max(0, overlay.minZoom - 0.5);
      if (isRasterTileFormat(overlay.tileFormat) || overlay.schema === 'raster') {
        sources[sourceId] = {
          type: 'raster',
          url: pmtilesUri,
          tileSize: 256
        };
        layers.push({
          id: `${sourceId}-layer`,
          type: 'raster',
          source: sourceId,
          minzoom: minLayerZoom,
          paint: {
            'raster-opacity': layerMode === 'satellite' ? 0.96 : 0.92,
            'raster-brightness-max': layerMode === 'topo' ? 0.86 : 1.0,
            'raster-fade-duration': 150
          }
        });
      } else {
        sources[sourceId] = {
          type: 'vector',
          url: pmtilesUri
        };
        const overlayLayers =
          overlay.schema === 'protomaps'
            ? buildProtomapsDarkLayers(sourceId, `ov-pm-${idx}`)
            : buildOpenMapTilesDarkLayers(sourceId, `ov-omt-${idx}`);
        layers.push(
          ...overlayLayers.map((layer) => ({
            ...layer,
            minzoom: minLayerZoom
          }))
        );
      }
    });
  }

  layers.push(
    {
      id: 'graticule-lines',
      type: 'line',
      source: 'graticule',
      paint: {
        'line-color':
          layerMode === 'hsd'
            ? '#1d2b33'
            : layerMode === 'dark'
              ? 'rgba(148, 163, 184, 0.16)'
              : 'rgba(148, 163, 184, 0.22)',
        'line-width': 1,
        'line-dasharray': [3, 3]
      }
    },
    {
      id: 'theater-frame',
      type: 'line',
      source: 'theater-bounds',
      paint: {
        'line-color': 'rgba(232, 239, 242, 0.22)',
        'line-width': 1.2,
        'line-dasharray': [6, 4]
      }
    },
    {
      id: 'range-rings-line',
      type: 'line',
      source: 'range-rings',
      paint: {
        'line-color': 'rgba(232, 239, 242, 0.32)',
        'line-width': 1,
        'line-dasharray': [2, 3]
      }
    },
    {
      // Dark casing under the magenta line keeps it readable on satellite imagery
      id: 'route-line-casing',
      type: 'line',
      source: 'mission-route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': 'rgba(13, 20, 24, 0.75)',
        'line-width': 5.5
      }
    },
    {
      id: 'route-line',
      type: 'line',
      source: 'mission-route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#f25cf0',
        'line-width': 2.6
      }
    },
    {
      id: 'ownship-vector-line',
      type: 'line',
      source: 'heading-vector',
      paint: {
        'line-color': '#34d6f5',
        'line-width': 1.8,
        'line-opacity': 0.85
      }
    }
  );

  return {
    version: 8,
    sources,
    layers
  };
}
