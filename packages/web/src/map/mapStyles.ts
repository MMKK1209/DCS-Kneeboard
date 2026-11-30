import type { StyleSpecification } from 'maplibre-gl';
import type { BoundingBox, TileSourceId } from '@dcs-efb/shared';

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

function buildDarkVectorLayers(sourceId: string): StyleSpecification['layers'] {
  return [
    {
      id: 'dark-globallandcover',
      type: 'fill',
      source: sourceId,
      'source-layer': 'globallandcover',
      paint: {
        'fill-color': '#18222f',
        'fill-opacity': 0.5
      }
    },
    {
      id: 'dark-landcover',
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
      id: 'dark-park',
      type: 'fill',
      source: sourceId,
      'source-layer': 'park',
      paint: {
        'fill-color': '#162726',
        'fill-opacity': 0.45
      }
    },
    {
      id: 'dark-landuse',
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
      id: 'dark-water',
      type: 'fill',
      source: sourceId,
      'source-layer': 'water',
      paint: {
        'fill-color': '#071320'
      }
    },
    {
      id: 'dark-water-shoreline',
      type: 'line',
      source: sourceId,
      'source-layer': 'water',
      paint: {
        'line-color': '#1f425e',
        'line-width': 1
      }
    },
    {
      id: 'dark-waterway',
      type: 'line',
      source: sourceId,
      'source-layer': 'waterway',
      paint: {
        'line-color': '#143957',
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.7, 12, 1.8]
      }
    },
    {
      id: 'dark-aeroway-area',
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
      id: 'dark-aeroway-line',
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
      id: 'dark-building',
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
      id: 'dark-transportation-minor',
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
      id: 'dark-transportation-rail',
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
      id: 'dark-transportation-major',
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
      id: 'dark-boundary',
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

export function buildMapStyle(
  layerMode: MapLayerMode,
  bbox: BoundingBox,
  pmtilesUrl: string | null,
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
    }
  };

  const layers: StyleSpecification['layers'] = [
    {
      id: 'bg-slate',
      type: 'background',
      paint: { 'background-color': layerMode === 'dark' ? '#161f2b' : '#0c1219' }
    }
  ];

  if (layerMode === 'satellite' || layerMode === 'topo') {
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
    layers.push(...buildDarkVectorLayers('efb-dark-vector'));
  } else if (pmtilesUrl) {
    sources['local-pmtiles'] = {
      type: 'vector',
      url: `pmtiles://${origin}${pmtilesUrl}`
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
        'line-color':
          layerMode === 'hsd'
            ? '#1e2c3c'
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
