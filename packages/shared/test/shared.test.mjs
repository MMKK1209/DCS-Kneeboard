import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_THEATERS,
  DEFAULT_AIRFIELD_HD_RINGS,
  buildTheaterPackSummaries,
  computeBra,
  enumerateAirfieldHdTiles,
  enumerateTiles,
  estimateTileCount,
  fallbackPacksFromPmtilesList,
  findTheaterById,
  formatDmsCoords,
  formatDurationHm,
  formatF16DedCoords,
  inferMapPackLayerKind,
  inferMapPackRole,
  inferMapPackSchema,
  kgToLbs,
  matchPackTheaters,
  normalizeF16Stations,
  resolveActiveOverlaysForLayer,
  resolveActivePackForLayer
} from '../dist/index.js';

test('formatF16DedCoords formats Kobuleti coordinates to F-16C DED 3-decimal DDM', () => {
  const ded = formatF16DedCoords(41.9296, 41.8654);
  assert.equal(ded.lat, "N 41°55.776'");
  assert.equal(ded.lon, "E 041°51.924'");
});

test('formatF16DedCoords handles negative hemispheres cleanly', () => {
  const ded = formatF16DedCoords(-33.5, -115.25);
  assert.equal(ded.lat, "S 33°30.000'");
  assert.equal(ded.lon, "W 115°15.000'");
});

test('formatDmsCoords formats degrees minutes seconds accurately', () => {
  const dms = formatDmsCoords(30.1219, 31.4056);
  assert.equal(dms.lat, 'N 30°07\'19"');
  assert.equal(dms.lon, 'E 031°24\'20"');
});

test('computeBra calculates accurate range, true/mag bearing, and ETE', () => {
  const bra = computeBra(42.0, 42.0, 43.0, 42.0, 6.5, 360);
  assert.ok(Math.abs(bra.distanceNm - 60.0) < 0.2, `Expected ~60 NM, got ${bra.distanceNm}`);
  assert.ok(Math.abs(bra.bearingTrueDeg - 0) < 0.1 || Math.abs(bra.bearingTrueDeg - 360) < 0.1);
  assert.ok(Math.abs(bra.bearingMagDeg - 353.5) < 0.2);
  assert.ok(bra.eteSeconds !== null && Math.abs(bra.eteSeconds - 600) < 5);
});

test('normalizeF16Stations normalizes 11 pylons and aligns HTS (5L) and TGP (5R)', () => {
  const stations = normalizeF16Stations(
    [
      { stationIndex: 1, clsid: '{AIM-120C}', weaponName: 'AIM-120C', count: 1 },
      { stationIndex: 5, clsid: '{300_GAL_TANK}', weaponName: '300 gal Fuel Tank', count: 1 },
      // Deliberately reversed chin pods to verify auto-swap
      { stationIndex: 10, clsid: '{AN_AAQ_28_LITENING}', weaponName: 'AN/AAQ-28 LITENING', count: 1 },
      { stationIndex: 11, clsid: '{AN_ASQ_213_HTS}', weaponName: 'AN/ASQ-213 HTS', count: 1 }
    ],
    1
  );

  assert.equal(stations.length, 11);
  assert.equal(stations[0].shortLabel, 'AIM-120C');
  assert.equal(stations[0].isSelected, true);
  assert.equal(stations[4].shortLabel, '300 GAL');
  assert.equal(stations[4].category, 'tank');
  assert.equal(stations[9].shortLabel, 'HTS POD');
  assert.equal(stations[10].shortLabel, 'TGP LTN');
});

test('BUILTIN_THEATERS includes all 21 Caucasus and 56 Sinai calibrated airfields', () => {
  const caucasus = findTheaterById('Caucasus');
  const sinai = findTheaterById('Sinai');
  assert.equal(caucasus.id, 'Caucasus');
  assert.equal(sinai.id, 'Sinai');
  assert.equal(caucasus.airfields.length, 21);
  assert.equal(sinai.airfields.length, 56);
  // Every airfield coordinate must sit inside its theater bbox
  for (const theater of [caucasus, sinai]) {
    for (const af of theater.airfields) {
      assert.ok(
        af.lon >= theater.bbox.west &&
          af.lon <= theater.bbox.east &&
          af.lat >= theater.bbox.south &&
          af.lat <= theater.bbox.north,
        `${theater.id} airfield ${af.name} (${af.lat}, ${af.lon}) outside bbox`
      );
    }
  }
});

test('tile count estimation matches enumerated tile array length', () => {
  const bbox = { west: 41.0, south: 41.5, east: 42.5, north: 42.5 };
  const count = estimateTileCount(bbox, 6, 8);
  const tiles = enumerateTiles(bbox, 6, 8);
  assert.equal(count, tiles.length);
  assert.ok(count > 0);
});

test('unit conversions format fuel and playtime accurately', () => {
  assert.ok(Math.abs(kgToLbs(3175) - 7000) < 5);
  assert.equal(formatDurationHm(5400), '01:30');
  assert.equal(formatDurationHm(null), '--:--');
});

test('map pack helpers infer schemas, layers, theater matches, and active selection', () => {
  assert.equal(inferMapPackSchema('mvt', ['water', 'transportation', 'landuse', 'aeroway']), 'openmaptiles');
  assert.equal(inferMapPackSchema('mvt', ['water', 'earth', 'roads', 'buildings']), 'protomaps');
  assert.equal(inferMapPackSchema('jpeg', []), 'raster');

  assert.equal(inferMapPackLayerKind('caucasus-dark.pmtiles', 'mvt'), 'dark');
  assert.equal(inferMapPackLayerKind('caucasus-satellite.pmtiles', 'jpeg'), 'satellite');
  assert.equal(inferMapPackLayerKind('sinai-topo.pmtiles', 'png'), 'topo');
  assert.equal(inferMapPackLayerKind('custom.pmtiles', 'jpeg', 'Custom', 'topo'), 'topo');

  assert.deepEqual(
    matchPackTheaters({ west: 37.5, south: 41.2, east: 45.0, north: 45.0 }, 'random.pmtiles'),
    ['Caucasus']
  );
  assert.deepEqual(
    matchPackTheaters({ west: 29.0, south: 27.5, east: 35.8, north: 33.2 }, 'region.pmtiles'),
    ['Sinai']
  );
  assert.deepEqual(matchPackTheaters(null, 'Sinai_dark.pmtiles'), ['Sinai']);

  const packs = [
    ...fallbackPacksFromPmtilesList([
      { name: 'caucasus-satellite.pmtiles', sizeBytes: 50_000_000, url: '/api/pmtiles/caucasus-satellite.pmtiles' },
      { name: 'world-dark.pmtiles', sizeBytes: 80_000_000, url: '/api/pmtiles/world-dark.pmtiles' }
    ])
  ];
  const caucasusSat = resolveActivePackForLayer(packs, 'Caucasus', 'satellite');
  assert.equal(caucasusSat?.filename, 'caucasus-satellite.pmtiles');
  const sinaiDark = resolveActivePackForLayer(packs, 'Sinai', 'dark');
  assert.equal(sinaiDark?.filename, 'world-dark.pmtiles');

  const summaries = buildTheaterPackSummaries(packs, BUILTIN_THEATERS);
  const caucasusSummary = summaries.find((s) => s.theaterId === 'Caucasus');
  assert.equal(caucasusSummary?.ready, true);
  assert.equal(caucasusSummary?.activePackIds.satellite, 'caucasus-satellite.pmtiles');
  assert.equal(caucasusSummary?.activePackIds.dark, 'world-dark.pmtiles');

  // Scheme B two-layer base + HD overlay resolution
  assert.equal(inferMapPackRole('caucasus-satellite.pmtiles', 6), 'base');
  assert.equal(inferMapPackRole('caucasus-satellite-airfields-hd.pmtiles', 12), 'overlay');
  assert.equal(inferMapPackRole('custom-target-hd.pmtiles', 10), 'overlay');
  assert.equal(inferMapPackRole('custom.pmtiles', 12, 'base'), 'base');

  const layeredPacks = [
    ...packs,
    {
      id: 'caucasus-satellite-airfields-hd.pmtiles',
      filename: 'caucasus-satellite-airfields-hd.pmtiles',
      name: 'Caucasus Airfields HD',
      url: '/api/pmtiles/caucasus-satellite-airfields-hd.pmtiles',
      sizeBytes: 75_000_000,
      tileFormat: 'jpeg',
      schema: 'raster',
      layerKind: 'satellite',
      role: 'overlay',
      theaterIds: ['Caucasus'],
      minZoom: 12,
      maxZoom: 15,
      bbox: findTheaterById('Caucasus').bbox,
      vectorLayers: [],
      updatedAt: 0
    }
  ];
  // Base resolver must keep picking base pack, never an overlay pack
  assert.equal(
    resolveActivePackForLayer(layeredPacks, 'Caucasus', 'satellite')?.id,
    'caucasus-satellite.pmtiles'
  );
  // Overlay resolver auto-activates matching overlays unless explicitly cleared
  assert.deepEqual(
    resolveActiveOverlaysForLayer(layeredPacks, 'Caucasus', 'satellite').map((p) => p.id),
    ['caucasus-satellite-airfields-hd.pmtiles']
  );
  assert.deepEqual(
    resolveActiveOverlaysForLayer(layeredPacks, 'Caucasus', 'satellite', { Caucasus: { satellite: [] } }),
    []
  );

  // Airfield HD tile enumerator deduplicates overlapping airfields cleanly
  const caucasusHdTiles = enumerateAirfieldHdTiles(findTheaterById('Caucasus').airfields, DEFAULT_AIRFIELD_HD_RINGS);
  assert.ok(caucasusHdTiles.length > 1000 && caucasusHdTiles.length < 10000);
  const sinaiHdTiles = enumerateAirfieldHdTiles(findTheaterById('Sinai').airfields, DEFAULT_AIRFIELD_HD_RINGS);
  assert.ok(sinaiHdTiles.length > 2000 && sinaiHdTiles.length < 20000);
});
