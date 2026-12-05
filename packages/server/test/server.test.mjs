import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { BUILTIN_THEATERS, DEFAULT_AIRFIELD_HD_RINGS, enumerateAirfieldHdTiles, enumerateTiles } from '@dcs-efb/shared';
import { WebSocket } from 'ws';
import { startServer } from '../dist/index.js';
import { StateHub } from '../dist/state-hub.js';
import { parsePacket } from '../dist/udp-receiver.js';

const flight = { defaultTheater: 'Caucasus', defaultBingoLbs: 2500,
  autoAirborneLock: true, airborneAglMeters: 15, airborneTasMetersPerSec: 41 };
const sample = { kind: 'telemetry', timestamp: 0, aircraftType: 'F-16C_50', lat: 41.93, lon: 41.86,
  altMslMeters: 100, altAglMeters: 50, headingTrueDeg: 45, headingMagDeg: 38.5, pitchDeg: 8,
  bankDeg: 0, iasMetersPerSec: 67, tasMetersPerSec: 75, mach: 0.25 };
const stores = { kind: 'stores', timestamp: 0, currentStation: 3, cannonShells: 510,
  fuelInternalKg: 3000, fuelExternalKg: 1000, fuelFlowKgPerSec: 0.85, chaff: 60, flare: 60,
  stations: [{ stationIndex: 11, weaponName: 'HTS', count: 1 }, { stationIndex: 10, weaponName: 'AAQ-28', count: 1 }] };
const route = { kind: 'route', waypoints: [{ index: 1, lat: 42, lon: 42, altMeters: 3000, isActive: true }] };
const status = { kind: 'status', ownshipAllowed: false, missionRunning: true, theater: 'Sinai' };
const blue = { id: '2', name: 'Blue object', coalition: 2, lat: 42, lon: 42 };
const red = { id: '1', name: 'Red object', coalition: 1, lat: 41, lon: 41 };
const worldFrame = (sequence, scope, objects = [], extra = {}) => ({
  kind: 'world_objects', sequence, scope, part: 1, parts: 1, objects, ...extra
});
const post = data => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const patch = data => ({ ...post(data), method: 'PATCH' });
const mvtTile = Buffer.from('1a200a05776174657212121803220e0900001a804000008040ff3f000f2880207802', 'hex');
const packScript = fileURLToPath(new URL('../../../scripts/build-map-pack.mjs', import.meta.url));
const runPack = (cwd, ...args) => promisify(execFile)(process.execPath, [packScript, ...args], { cwd, timeout: 15_000 });

async function eventually(check, timeout = 2000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await delay(20);
  }
  assert.fail('Timed out waiting for state update');
}

async function fixture(t, options = {}) {
  const workDir = await mkdtemp(path.join(tmpdir(), 'dcs-efb-test-'));
  const dataDir = path.join(workDir, 'data');
  let server;
  t.after(async () => {
    await server?.close();
    await rm(workDir, { force: true, recursive: true });
  });
  const put = async (name, content) => {
    const file = path.join(dataDir, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
    return file;
  };
  server = await startServer({ host: '127.0.0.1', port: 0, udpPort: 0,
    dataDir, webDir: path.join(dataDir, 'web'), ...options });
  const get = (url, init) => fetch('http://127.0.0.1:' + server.port + url, init);
  return { server, get, put, dataDir, workDir };
}

function pmtilesFixture({ tileType = 1, compression = 2, bounds = [37.2, 41.2, 44.3, 45.1], minZoom = 1, metadata = {} } = {}) {
  const tile = tileType === 1 ? mvtTile : Buffer.from('ffd8ffd9', 'hex');
  const directory = [2];
  // The first tile at minZoom and the next zoom, with consecutive payload offsets.
  for (let value of [(4 ** minZoom - 1) / 3, 4 ** minZoom]) {
    while (value >= 128) {
      directory.push(value % 128 + 128);
      value = Math.floor(value / 128);
    }
    directory.push(value);
  }
  directory.push(1, 1, tile.length, tile.length, 1, 0);
  const encode = bytes => compression === 2 ? gzipSync(bytes) : bytes;
  const root = encode(Buffer.from(directory));
  const json = encode(Buffer.from(JSON.stringify(metadata)));
  const header = Buffer.alloc(127);
  header.write('PMTiles');
  header[7] = 3;
  const tileOffset = header.length + root.length + json.length;
  const fields = [127, root.length, 127 + root.length, json.length, tileOffset, 0, tileOffset, 2 * tile.length, 2, 2, 2];
  for (const [index, value] of fields.entries()) header.writeBigUInt64LE(BigInt(value), 8 + index * 8);
  header.set([1, compression, 1, tileType, minZoom, minZoom + 1], 96);
  for (const [index, value] of bounds.entries()) header.writeInt32LE(Math.round(value * 1e7), 102 + index * 4);
  return Buffer.concat([header, root, json, tile, tile]);
}

function connect(server) {
  const ws = new WebSocket('ws://127.0.0.1:' + server.port + '/ws');
  const messages = [];
  ws.on('message', data => messages.push(JSON.parse(data.toString())));
  return { ws, messages, wait: (predicate, ms) => eventually(() => messages.find(predicate), ms) };
}

test('parses UDP packet kinds and rejects malformed packets', () => {
  for (const packet of [sample, stores, route, status, worldFrame(1, 'all', [red, blue])]) {
    assert.deepEqual(parsePacket(Buffer.from(JSON.stringify(packet))), packet);
  }
  for (const packet of ['{', '[]', 'null', '{"kind":"alien"}', '{"kind":"telemetry","lat":1}',
    '{"kind":"stores","stations":[null]}', '{"kind":"route","waypoints":[null]}',
    '{"kind":"status","ownshipAllowed":"false"}']) {
    assert.equal(parsePacket(Buffer.from(packet)), null);
  }
  assert.equal(parsePacket(Buffer.from([0xc3, 0x28])), null);
  for (const packet of [worldFrame(1, 'allies', [red], { coalition: 2 }), worldFrame(1, 'export_disabled', [blue]),
    worldFrame(1, 'allies'), worldFrame(1, 'all', [blue], { part: 2 })]) {
    assert.equal(parsePacket(Buffer.from(JSON.stringify(packet))), null);
  }
});

test('world objects assemble complete frames and clear on a scope or coalition change, timeout and mission exit', () => {
  let now = 0;
  const hub = new StateHub(flight, false, () => now);
  const overlay = () => hub.snapshot.worldObjects;
  hub.receive(worldFrame(1, 'all', [blue], { part: 2, parts: 2 }));
  assert.deepEqual(overlay(), { scope: 'all', objects: [] });
  hub.receive(worldFrame(1, 'all', [red], { parts: 2 }));
  assert.deepEqual(new Set(overlay().objects), new Set([red, blue]));

  hub.receive(worldFrame(2, 'allies', [blue], { coalition: 2 }));
  assert.deepEqual(overlay(), { scope: 'allies', objects: [blue] });
  hub.receive(worldFrame(3, 'allies', [red], { coalition: 1, parts: 2 }));
  assert.deepEqual(overlay(), { scope: 'allies', objects: [] });
  hub.receive(worldFrame(3, 'allies', [], { coalition: 1, part: 2, parts: 2 }));
  assert.deepEqual(overlay(), { scope: 'allies', objects: [red] });

  hub.receive(worldFrame(4, 'export_disabled'));
  hub.receive(worldFrame(3, 'all', [red, blue]));
  assert.deepEqual(overlay(), { scope: 'export_disabled', objects: [] });
  hub.receive(worldFrame(5, 'all', [red, blue]));
  now = 3001;
  hub.checkTimeout();
  assert.deepEqual(overlay(), { scope: 'inactive', objects: [] });

  hub.receive(worldFrame(6, 'all', [red, blue]));
  hub.receive({ kind: 'status', missionRunning: false });
  hub.receive(worldFrame(6, 'all', [red, blue]));
  assert.deepEqual(overlay(), { scope: 'inactive', objects: [] });
});

test('object scope and positions reach active WebSocket clients and only permitted positions enter a reconnect snapshot', async t => {
  const { server } = await fixture(t);
  const desktop = connect(server);
  const phone = connect(server);
  t.after(() => { desktop.ws.terminate(); phone.ws.terminate(); });
  await Promise.all([desktop, phone].map(client => client.wait(message => message.type === 'snapshot')));
  const udp = createSocket('udp4');
  t.after(() => udp.close());
  const send = packet => new Promise((resolve, reject) => {
    udp.send(JSON.stringify(packet), server.udpPort, '127.0.0.1', error => error ? reject(error) : resolve());
  });
  await send(status);
  await send(worldFrame(1, 'all', [blue, red]));
  await Promise.all([desktop, phone].map(async client => {
    const update = await client.wait(message => message.type === 'world_objects' && message.payload.objects.length === 2);
    assert.deepEqual(update.payload, { scope: 'all', objects: [blue, red] });
  }));
  assert.equal(server.hub.snapshot.connection.status, 'MP_RESTRICTED');

  await send(worldFrame(2, 'allies', [blue], { coalition: 2 }));
  await phone.wait(message => message.type === 'world_objects' && message.payload.objects.length === 1);
  const reconnected = connect(server);
  t.after(() => reconnected.ws.terminate());
  const { payload } = await reconnected.wait(message => message.type === 'snapshot');
  assert.deepEqual(payload.worldObjects, { scope: 'allies', objects: [blue] });
  await send(worldFrame(3, 'inactive'));
  await Promise.all([desktop, phone, reconnected].map(client =>
    client.wait(message => message.type === 'world_objects' && message.payload.scope === 'inactive')));
});

test('UDP recovers after invalid datagrams and publishes normalized F-16 data and restriction', async t => {
  const { server } = await fixture(t);
  const client = createSocket('udp4');
  t.after(() => client.close());
  const send = packet => new Promise((resolve, reject) => {
    client.send(typeof packet === 'string' ? packet : JSON.stringify(packet), server.udpPort, '127.0.0.1',
      error => error ? reject(error) : resolve());
  });
  await send('{');
  await send(sample);
  await send(stores);
  await send(route);
  await eventually(() => server.hub.snapshot.route.length === 1);
  const state = server.hub.snapshot;
  assert.equal(state.connection.status, 'CONNECTED');
  assert.equal(state.stores.stations.length, 11);
  assert.equal(state.stores.stations[9].shortLabel, 'HTS POD');
  assert.equal(state.stores.stations[10].shortLabel, 'TGP LTN');
  await send(status);
  await eventually(() => server.hub.snapshot.connection.status === 'MP_RESTRICTED');
  assert.equal(server.hub.snapshot.ownship, null);
  assert.deepEqual(server.hub.snapshot.route, []);
});

test('requires continuous samples at strict thresholds, honors manual lock and retains an airborne lock through timeout', () => {
  let now = 0;
  const hub = new StateHub(flight, false, () => now);
  const send = (time, altAglMeters, tasMetersPerSec) => {
    now = time;
    hub.receive({ ...sample, altAglMeters, tasMetersPerSec, timestamp: 0 });
  };
  send(0, 16, 42);
  send(1000, 15, 42);
  send(2000, 16, 42);
  send(3999, 16, 42);
  assert.equal(hub.offlineLock.locked, false);
  send(4000, 16, 42);
  assert.equal(hub.offlineLock.reason, 'AIRBORNE_AUTO_LOCK');
  hub.setManualLock(true);
  assert.equal(hub.offlineLock.reason, 'MANUAL_LOCK');
  hub.setManualLock(false);
  assert.equal(hub.offlineLock.reason, 'AIRBORNE_AUTO_LOCK');
  now = 7001;
  hub.checkTimeout();
  assert.equal(hub.snapshot.connection.status, 'DISCONNECTED');
  assert.equal(hub.offlineLock.locked, true);
  hub.setManualLock(true);
  send(7100, 5, 14);
  send(8000, 5, 15);
  send(8100, 5, 14);
  send(10_500, 5, 14);
  send(13_099, 5, 14);
  assert.equal(hub.offlineLock.isAirborne, true);
  send(13_100, 5, 14);
  assert.equal(hub.offlineLock.isAirborne, false);
  assert.equal(hub.offlineLock.reason, 'MANUAL_LOCK');
  hub.setManualLock(false);
  assert.equal(hub.offlineLock.reason, 'GROUND_ONLINE');
});

test('locked misses and prefetch cause zero outbound fetches while existing cached tiles still stream', async t => {
  let outbound = 0;
  const { get, put } = await fixture(t, { fetchTile: async () => {
    outbound++;
    return new Response('tile', { headers: { 'Content-Type': 'image/jpeg' } });
  } });
  await put('tile-cache/satellite/2/1/1.jpg', 'cached');
  assert.equal((await get('/api/offline-lock', post({ manualLocked: true }))).status, 200);
  const miss = await get('/api/tiles/satellite/2/2/2');
  assert.equal(miss.status, 204);
  assert.equal(miss.headers.get('X-EFB-Cache'), 'OFFLINE-MISS');
  assert.equal(await miss.text(), '');
  const hit = await get('/api/tiles/satellite/2/1/1');
  assert.equal(hit.status, 200);
  assert.equal(hit.headers.get('X-EFB-Cache'), 'HIT');
  assert.equal(await hit.text(), 'cached');
  const prefetch = await get('/api/cache/prefetch', post({}));
  assert.equal(prefetch.status, 409);
  assert.deepEqual(await prefetch.json(), { error: 'OFFLINE_LOCK_ACTIVE' });
  assert.equal(outbound, 0);
  await get('/api/offline-lock', post({ manualLocked: false }));
  const fetched = await get('/api/tiles/satellite/2/2/2');
  assert.equal(fetched.headers.get('X-EFB-Cache'), 'FETCHED');
  assert.equal(await fetched.text(), 'tile');
  assert.equal((await get('/api/tiles/satellite/2/2/2')).headers.get('X-EFB-Cache'), 'HIT');
  const coverage = await (await get('/api/cache/coverage')).json();
  assert.equal(coverage.totalTiles, 2);
  assert.equal(coverage.totalBytes, 10);
  assert.equal(coverage.theaterReadiness.length, 6);
  assert.equal(outbound, 1);
});

test('fetches and caches dark vector tiles, then serves them without upstream access while locked', async t => {
  const tile = mvtTile;
  const vectorMime = 'application/vnd.mapbox-vector-tile';
  let outbound = 0;
  const { get } = await fixture(t, { fetchTile: async () => {
    outbound++;
    return new Response(tile, { headers: { 'Content-Type': 'application/x-protobuf' } });
  } });

  async function assertTile(cacheStatus) {
    const response = await get('/api/tiles/dark/2/1/1');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-EFB-Cache'), cacheStatus);
    assert.equal(response.headers.get('Content-Type'), vectorMime);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), tile);
    assert.equal(outbound, 1);
  }

  await assertTile('FETCHED');
  await assertTile('HIT');

  const lock = await get('/api/offline-lock', post({ manualLocked: true }));
  assert.equal(lock.status, 200);
  assert.equal((await lock.json()).reason, 'MANUAL_LOCK');
  await assertTile('HIT');

  const miss = await get('/api/tiles/dark/2/2/2');
  assert.equal(miss.status, 204);
  assert.equal(miss.headers.get('X-EFB-Cache'), 'OFFLINE-MISS');
  assert.equal((await miss.arrayBuffer()).byteLength, 0);
  assert.equal(outbound, 1);
});

test('engaging the lock cancels queued prefetch and aborts an in-flight fetch', async t => {
  const signals = [];
  const { server, get } = await fixture(t, { fetchTile: async (_url, { signal }) => {
    signals.push(signal);
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  } });
  const { wait } = connect(server);
  await wait(message => message.type === 'snapshot');
  const accepted = await get('/api/cache/prefetch', post({
    source: 'topo', bbox: { west: -180, east: 180, south: -80, north: 80 }, minZoom: 2, maxZoom: 2
  }));
  assert.equal(accepted.status, 202);
  const { jobId, totalTiles } = await accepted.json();
  assert.equal(totalTiles, 16);
  await eventually(() => signals.length > 0);
  await get('/api/offline-lock', post({ manualLocked: true }));
  const calls = signals.length;
  const cancelled = await wait(message => message.type === 'prefetch_progress' && message.payload.status === 'cancelled');
  assert.equal(cancelled.payload.jobId, jobId);
  assert.ok(signals.every(signal => signal.aborted));
  await delay(300);
  assert.equal(signals.length, calls);
});

test('serves PDF and PMTiles byte ranges and rejects direct and encoded traversal', async t => {
  const { get, put } = await fixture(t);
  await put('library/manuals/test manual.pdf', '%PDF-123456789');
  await put('library/checklists/start.json', JSON.stringify({
    id: 'start', aircraft: 'F-16C_50', title: 'Start', version: '1', sections: []
  }));
  await put('maps/Sinai sample.pmtiles', 'PMTiles123456789');
  const catalog = await (await get('/api/library')).json();
  assert.equal(catalog.manuals.length, 1);
  assert.equal(catalog.checklists[0].id, 'start');
  assert.equal((await get('/api/library/checklists/start')).status, 200);
  const manualUrl = '/api/library/file?id=' + encodeURIComponent(catalog.manuals[0].id);
  const { files: [map] } = await (await get('/api/pmtiles')).json();
  assert.equal(map.name, 'Sinai sample.pmtiles');
  for (const [url, text, size] of [[manualUrl, 'PDF', 14], [map.url, 'MTi', 16]]) {
    const piece = await get(url, { headers: { Range: 'bytes=1-3' } });
    assert.equal(piece.status, 206);
    assert.equal(piece.headers.get('content-range'), 'bytes 1-3/' + size);
    assert.equal(piece.headers.get('accept-ranges'), 'bytes');
    assert.equal(await piece.text(), text);
    assert.equal(await (await get(url, { headers: { Range: 'bytes=-3' } })).text(), '789');
    const invalid = await get(url, { headers: { Range: 'bytes=999-' } });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get('content-range'), 'bytes */' + size);
  }
  for (const url of [
    '/api/library/file?id=..%2Fsecret.pdf',
    '/api/library/file?id=manuals-' + Buffer.from('../secret.pdf').toString('base64url'),
    '/api/library/checklists/..%2Fsecret',
    '/api/pmtiles/..%5Csecret.pmtiles'
  ]) assert.ok([400, 403].includes((await get(url)).status));
});

test('catalogs valid PMTiles metadata and ignores corrupt files without breaking the legacy range endpoint', async t => {
  const { get, put } = await fixture(t);
  const open = pmtilesFixture({
    metadata: { name: 'Caucasus vector', attribution: 'Test data', vector_layers: [
      { id: 'water' }, { id: 'transportation' }, { id: 'landcover' }
    ] }
  });
  await put('maps/caucasus dark.pmtiles', open);
  await put('maps/sinai-protomaps.pmtiles', pmtilesFixture({
    compression: 1, bounds: [30.4, 28, 35, 32],
    metadata: { vector_layers: [{ id: 'earth' }, { id: 'roads' }, { id: 'physical_line' }] }
  }));
  await put('maps/sinai-photo.PMTILES', pmtilesFixture({
    tileType: 3, bounds: [30.4, 28, 35, 32], metadata: { efbLayerKind: 'satellite' }
  }));
  await put('maps/corrupt.pmtiles', 'not a PMTiles archive');
  const response = await get('/api/map-packs');
  assert.equal(response.status, 200);
  const catalog = await response.json();
  assert.equal(catalog.mapsDirHint, 'data/maps');
  assert.equal(catalog.offlinePackOnly, false);
  assert.deepEqual(catalog.selectedPacks, {});
  assert.equal(catalog.packs.length, 3);
  const [caucasus, sinaiJpeg, sinaiVector] = catalog.packs;
  assert.deepEqual(caucasus, {
    id: 'caucasus dark.pmtiles', filename: 'caucasus dark.pmtiles', name: 'Caucasus vector',
    url: '/api/pmtiles/caucasus%20dark.pmtiles', sizeBytes: open.length, tileFormat: 'mvt',
    schema: 'openmaptiles', layerKind: 'dark', role: 'base', theaterIds: ['Caucasus'], minZoom: 1, maxZoom: 2,
    bbox: { west: 37.2, south: 41.2, east: 44.3, north: 45.1 },
    vectorLayers: ['water', 'transportation', 'landcover'], attribution: 'Test data', updatedAt: caucasus.updatedAt
  });
  assert.ok(caucasus.updatedAt > 0);
  assert.deepEqual([sinaiVector.tileFormat, sinaiVector.schema, sinaiVector.layerKind, sinaiVector.theaterIds],
    ['mvt', 'protomaps', 'dark', ['Sinai']]);
  assert.deepEqual([sinaiJpeg.tileFormat, sinaiJpeg.schema, sinaiJpeg.layerKind, sinaiJpeg.theaterIds],
    ['jpeg', 'raster', 'satellite', ['Sinai']]);
  assert.deepEqual(catalog.byTheater.map(theater => [theater.theaterId, theater.ready, theater.activePackIds]), [
    ['Caucasus', true, { dark: caucasus.id }], ['Sinai', true, { dark: sinaiVector.id, satellite: sinaiJpeg.id }]
  ]);
  const legacy = await (await get('/api/pmtiles')).json();
  assert.ok(legacy.files.some(file => file.name === 'corrupt.pmtiles'));
  assert.equal((await get(caucasus.url, { method: 'HEAD' })).headers.get('content-length'), String(open.length));
});

test('rescans changed metadata and discovers newly installed packs', async t => {
  const { get, put } = await fixture(t);
  const file = await put('maps/first.pmtiles', pmtilesFixture({ compression: 1, metadata: { name: 'First' } }));
  const timestamp = new Date(1_700_000_000_000);
  await utimes(file, timestamp, timestamp);
  assert.equal((await (await get('/api/map-packs')).json()).packs[0].name, 'First');
  await writeFile(file, pmtilesFixture({ compression: 1, metadata: { name: 'Other' } }));
  await utimes(file, timestamp, timestamp);
  assert.equal((await (await get('/api/map-packs')).json()).packs[0].name, 'First');
  await put('maps/new.pmtiles', pmtilesFixture());
  const refreshed = await get('/api/map-packs/rescan', { method: 'POST' });
  assert.equal(refreshed.status, 200);
  assert.deepEqual((await refreshed.json()).packs.map(pack => pack.name), ['Other', 'new']);
});

test('persists per-theater pack selections and rejects invalid map settings on either route', async t => {
  const { get, put, dataDir } = await fixture(t);
  await put('maps/chosen.pmtiles', pmtilesFixture());
  const requested = { offlinePackOnly: true, selectedPacks: {
    Caucasus: { dark: 'chosen.pmtiles' }, FutureTheater: { topo: 'another.pmtiles' }
  } };
  const first = await get('/api/map-packs/config', patch(requested));
  assert.equal(first.status, 200);
  const { selectedPacks, offlinePackOnly, byTheater } = await first.json();
  assert.deepEqual({ selectedPacks, offlinePackOnly }, requested);
  assert.equal(byTheater[0].activePackIds.dark, 'chosen.pmtiles');
  assert.deepEqual(JSON.parse(await readFile(path.join(dataDir, 'config.json'), 'utf8')).maps,
    { ...requested, selectedOverlays: {} });
  const restarted = await startServer({ dataDir, host: '127.0.0.1', port: 0, udpPort: 0 });
  try {
    const reread = await (await fetch('http://127.0.0.1:' + restarted.port + '/api/map-packs')).json();
    assert.deepEqual(reread.selectedPacks, requested.selectedPacks);
    assert.equal(reread.offlinePackOnly, true);
  } finally {
    await restarted.close();
  }
  const clear = await get('/api/config', patch({ maps: { selectedPacks: {} } }));
  assert.equal(clear.status, 200);
  assert.deepEqual((await clear.json()).maps, { offlinePackOnly: true, selectedPacks: {}, selectedOverlays: {} });
  for (const invalid of [
    { offlinePackOnly: 'true' }, { selectedPacks: [] }, { selectedPacks: { Caucasus: null } },
    { selectedPacks: { Caucasus: { invalid: 'chosen.pmtiles' } } },
    { selectedPacks: { Caucasus: { dark: '../chosen.pmtiles' } } },
    { selectedPacks: { Caucasus: { dark: 'chosen.txt' } } },
    { selectedPacks: JSON.parse('{"__proto__":{"dark":"chosen.pmtiles"}}') }
  ]) {
    assert.equal((await get('/api/map-packs/config', patch(invalid))).status, 400);
    assert.equal((await get('/api/config', patch({ maps: invalid }))).status, 400);
  }
  assert.deepEqual((await (await get('/api/config')).json()).maps,
    { offlinePackOnly: true, selectedPacks: {}, selectedOverlays: {} });
});

test('categorizes base and overlay packs and infers the role of older high-zoom packs', async t => {
  const { get, put } = await fixture(t);
  await put('maps/region.pmtiles', pmtilesFixture({ minZoom: 12, metadata: { efbPackRole: 'base' } }));
  await put('maps/sector-a.pmtiles', pmtilesFixture({ metadata: { efbPackRole: 'overlay' } }));
  await put('maps/sector-b.pmtiles', pmtilesFixture({ minZoom: 12 }));
  const catalog = await (await get('/api/map-packs')).json();
  assert.deepEqual(catalog.packs.map(pack => [pack.id, pack.role]), [
    ['region.pmtiles', 'base'], ['sector-a.pmtiles', 'overlay'], ['sector-b.pmtiles', 'overlay']
  ]);
  const caucasus = catalog.byTheater.find(theater => theater.theaterId === 'Caucasus');
  assert.deepEqual(caucasus.packsByLayer.dark.map(pack => pack.id), ['region.pmtiles']);
  assert.deepEqual(caucasus.overlaysByLayer.dark.map(pack => pack.id), ['sector-a.pmtiles', 'sector-b.pmtiles']);
  assert.deepEqual(caucasus.activeOverlayIds.dark, ['sector-a.pmtiles', 'sector-b.pmtiles']);
});

test('persists explicit overlay lists including disabled layers and clears references on delete', async t => {
  const { get, put, dataDir } = await fixture(t);
  await put('maps/remove-overlay.pmtiles', pmtilesFixture({ minZoom: 12 }));
  await put('maps/fallback-overlay.pmtiles', pmtilesFixture({ minZoom: 12 }));
  const saved = await get('/api/map-packs/config', patch({ selectedOverlays: {
    Caucasus: { dark: ['remove-overlay.pmtiles', 'remove-overlay.pmtiles'], satellite: [] },
    Sinai: { dark: [] }
  } }));
  assert.equal(saved.status, 200);
  const first = await saved.json();
  assert.deepEqual(first.selectedOverlays, {
    Caucasus: { dark: ['remove-overlay.pmtiles'], satellite: [] }, Sinai: { dark: [] }
  });
  assert.deepEqual(first.byTheater[0].activeOverlayIds.dark, ['remove-overlay.pmtiles']);

  const selectedOverlays = { ...first.selectedOverlays, FutureTheater: {
    topo: ['remove-overlay.pmtiles', 'future.pmtiles']
  } };
  const updated = await get('/api/config', patch({ maps: { selectedOverlays } }));
  assert.equal(updated.status, 200);
  assert.deepEqual((await updated.json()).maps.selectedOverlays, selectedOverlays);
  assert.deepEqual(JSON.parse(await readFile(path.join(dataDir, 'config.json'), 'utf8')).maps.selectedOverlays, selectedOverlays);
  const restarted = await startServer({ dataDir, host: '127.0.0.1', port: 0, udpPort: 0 });
  try {
    const reread = await (await fetch('http://127.0.0.1:' + restarted.port + '/api/map-packs')).json();
    assert.deepEqual(reread.selectedOverlays, selectedOverlays);
  } finally {
    await restarted.close();
  }
  for (const invalid of [
    [], { Caucasus: [] }, { '': { dark: [] } }, { Caucasus: { street: [] } },
    { Caucasus: { dark: 'remove-overlay.pmtiles' } }, { Caucasus: { topo: ['../outside.pmtiles'] } },
    { Caucasus: { dark: ['plain.txt', {}] } }
  ]) {
    assert.equal((await get('/api/map-packs/config', patch({ selectedOverlays: invalid }))).status, 400);
    assert.equal((await get('/api/config', patch({ maps: { selectedOverlays: invalid } }))).status, 400);
  }
  const removed = await get('/api/map-packs/remove-overlay.pmtiles', { method: 'DELETE' });
  assert.equal(removed.status, 200);
  const final = await removed.json();
  assert.deepEqual(final.selectedOverlays, {
    Caucasus: { dark: [], satellite: [] }, Sinai: { dark: [] }, FutureTheater: { topo: ['future.pmtiles'] }
  });
  assert.deepEqual(final.byTheater[0].activeOverlayIds, {});
  assert.equal(final.byTheater[0].overlaysByLayer.dark[0].filename, 'fallback-overlay.pmtiles');
  assert.deepEqual(JSON.parse(await readFile(path.join(dataDir, 'config.json'), 'utf8')).maps.selectedOverlays,
    final.selectedOverlays);
});

test('serves only cached tiles in offline-pack mode on the ground and rejects prefetch', async t => {
  let outbound = 0;
  const { get, put } = await fixture(t, { fetchTile: async () => {
    outbound++;
    return new Response(mvtTile, { headers: { 'Content-Type': 'application/vnd.mapbox-vector-tile' } });
  } });
  await put('tile-cache/dark/2/1/1.pbf', mvtTile);
  assert.equal((await (await get('/api/snapshot')).json()).offlineLock.locked, false);
  assert.equal((await get('/api/map-packs/config', patch({ offlinePackOnly: true }))).status, 200);
  const hit = await get('/api/tiles/dark/2/1/1');
  assert.equal(hit.status, 200);
  assert.equal(hit.headers.get('X-EFB-Cache'), 'HIT');
  assert.deepEqual(Buffer.from(await hit.arrayBuffer()), mvtTile);
  const miss = await get('/api/tiles/dark/2/2/2');
  assert.equal(miss.status, 204);
  assert.equal(miss.headers.get('X-EFB-Cache'), 'OFFLINE-MISS');
  assert.equal(await miss.text(), '');
  const prefetch = await get('/api/cache/prefetch', post({}));
  assert.equal(prefetch.status, 409);
  assert.deepEqual(await prefetch.json(), { error: 'OFFLINE_PACK_ONLY' });
  assert.equal(outbound, 0);
});

test('enabling offline-pack mode cancels prefetch and aborts outbound requests through either config route', async t => {
  for (const route of ['/api/config', '/api/map-packs/config']) {
    const signals = [];
    const { server, get } = await fixture(t, { fetchTile: async (_url, { signal }) => {
      signals.push(signal);
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    } });
    const direct = get('/api/tiles/dark/5/1/1');
    const accepted = await get('/api/cache/prefetch', post({
      source: 'topo', bbox: { west: -180, east: 180, south: -80, north: 80 }, minZoom: 2, maxZoom: 2
    }));
    assert.equal(accepted.status, 202);
    await eventually(() => signals.length >= 2);
    const maps = { offlinePackOnly: true };
    const updated = await get(route, patch(route === '/api/config' ? { maps } : maps));
    assert.equal(updated.status, 200);
    const response = await direct;
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('X-EFB-Cache'), 'OFFLINE-MISS');
    assert.equal(server.hub.snapshot.prefetch.status, 'cancelled');
    assert.ok(signals.every(signal => signal.aborted));
    const calls = signals.length;
    await delay(250);
    assert.equal(signals.length, calls);
  }
});

test('deletes a safe pack and clears its persisted references across theaters', async t => {
  const { get, put, dataDir } = await fixture(t);
  await put('maps/delete me.pmtiles', pmtilesFixture());
  await put('maps/keep.pmtiles', pmtilesFixture());
  const outside = await put('outside.pmtiles', 'outside');
  const deleteRequest = { method: 'DELETE' };
  for (const invalid of ['..%2Foutside.pmtiles', 'folder%2Fkeep.pmtiles', '..%5Coutside.pmtiles', 'wrong.txt']) {
    assert.ok([400, 403].includes((await get('/api/map-packs/' + invalid, deleteRequest)).status));
  }
  const linkedFile = await put('outside-folder/keep.txt', 'linked');
  await symlink(path.dirname(linkedFile), path.join(dataDir, 'maps', 'external.pmtiles'),
    process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await get('/api/map-packs/external.pmtiles', deleteRequest)).status, 403);
  assert.equal(await readFile(linkedFile, 'utf8'), 'linked');
  assert.equal(await readFile(outside, 'utf8'), 'outside');
  const selectedPacks = { Caucasus: { dark: 'delete me.pmtiles', topo: 'keep.pmtiles' },
    Sinai: { dark: 'delete me.pmtiles' } };
  assert.equal((await get('/api/map-packs/config', patch({ selectedPacks }))).status, 200);
  const deleted = await get('/api/map-packs/delete%20me.pmtiles', deleteRequest);
  assert.equal(deleted.status, 200);
  const catalog = await deleted.json();
  assert.deepEqual(catalog.packs.map(pack => pack.filename), ['keep.pmtiles']);
  assert.deepEqual(catalog.selectedPacks, { Caucasus: { topo: 'keep.pmtiles' } });
  assert.deepEqual(JSON.parse(await readFile(path.join(dataDir, 'config.json'), 'utf8')).maps.selectedPacks,
    catalog.selectedPacks);
  assert.equal((await get('/api/pmtiles/delete%20me.pmtiles')).status, 404);
  assert.equal((await get('/api/map-packs/delete%20me.pmtiles', deleteRequest)).status, 404);
});

test('pack-map converts cached MVT tiles into a searchable, range-readable PMTiles v3 archive', async t => {
  const { get, put, workDir } = await fixture(t);
  const secondTile = Buffer.concat([mvtTile, Buffer.from([8, 1])]);
  await put('tile-cache/dark/1/1/0.pbf', secondTile);
  await put('tile-cache/dark/1/0/1.pbf', gzipSync(mvtTile));
  await put('tile-cache/dark/0/0/0.pbf', mvtTile);
  await put('config.json', JSON.stringify({ maps: { offlinePackOnly: true } }));
  const { stdout } = await runPack(workDir, '--from-cache', '--minZoom=1', '--maxZoom=1', '--out=data/maps/test dark.pmtiles');
  assert.match(stdout, /Wrote 2 tiles/);

  const { packs: [pack] } = await (await get('/api/map-packs/rescan', { method: 'POST' })).json();
  assert.equal(pack.filename, 'test dark.pmtiles');
  assert.equal(pack.role, 'base');
  assert.deepEqual([pack.tileFormat, pack.schema, pack.layerKind, pack.minZoom, pack.maxZoom],
    ['mvt', 'openmaptiles', 'dark', 1, 1]);
  assert.ok(pack.vectorLayers.includes('transportation'));
  async function range(start, length) {
    const end = start + length - 1;
    const response = await get(pack.url, { headers: { Range: 'bytes=' + start + '-' + end } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), 'bytes ' + start + '-' + end + '/' + pack.sizeBytes);
    return Buffer.from(await response.arrayBuffer());
  }
  const header = await range(0, 127);
  assert.equal(header.toString('ascii', 0, 7), 'PMTiles');
  assert.equal(header[7], 3);
  assert.deepEqual([...header.subarray(96, 102)], [1, 2, 1, 1, 1, 1]);
  const root = gunzipSync(await range(Number(header.readBigUInt64LE(8)), Number(header.readBigUInt64LE(16))));
  // Count, TileID deltas (IDs 2 and 4), run lengths, payload lengths, offsets.
  assert.deepEqual([...root], [2, 2, 2, 1, 1, mvtTile.length, secondTile.length, 1, 0]);
  const tileDataOffset = Number(header.readBigUInt64LE(56));
  assert.deepEqual(await range(tileDataOffset, mvtTile.length), mvtTile);
  assert.deepEqual(await range(tileDataOffset + mvtTile.length, secondTile.length), secondTile);
});

test('pack-map online mode uses the configured tile endpoint and reuses cached tiles', async t => {
  const calls = [];
  const upstream = createServer((request, response) => {
    calls.push(request.url);
    response.writeHead(200, { 'Content-Type': 'application/vnd.mapbox-vector-tile', 'Content-Encoding': 'gzip' });
    response.end(gzipSync(mvtTile));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => upstream.close(resolve)));
  const { get, put, workDir } = await fixture(t);
  await put('tile-cache/dark/0/0/0.pbf', mvtTile);
  await put('config.json', JSON.stringify({ maps: { offlinePackOnly: true }, tiles: { sources: { dark:
    'http://127.0.0.1:' + upstream.address().port + '/{z}/{x}/{y}.pbf'
  } } }));
  const { stdout } = await runPack(workDir, '--theater=Caucasus', '--minZoom=0', '--maxZoom=1');
  assert.match(stdout, /1 downloaded, 1 cached, 0 failed/);
  assert.deepEqual(calls, ['/1/1/0.pbf']);
  const { packs: [pack] } = await (await get('/api/map-packs')).json();
  assert.equal(pack.filename, 'caucasus-dark.pmtiles');
  assert.deepEqual(pack.theaterIds, ['Caucasus']);
});

test('airfields-hd clips to the shared airport tiles, retries a 503 and cleans only new downloads', async t => {
  const calls = [];
  const upstream = createServer((request, response) => {
    calls.push(request.url);
    if (calls.length === 1) {
      response.writeHead(503).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/vnd.mapbox-vector-tile' }).end(mvtTile);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => upstream.close(resolve)));
  const { get, put, workDir, dataDir } = await fixture(t);
  const theater = BUILTIN_THEATERS.find(theater => theater.id === 'Caucasus');
  assert.equal(theater.airfields.length, 21);
  const hdTiles = enumerateAirfieldHdTiles(theater.airfields, DEFAULT_AIRFIELD_HD_RINGS);
  const key = ({ z, x, y }) => z + '/' + x + '/' + y;
  const zoom12 = hdTiles.filter(tile => tile.z === 12);
  const ringKeys = new Set(zoom12.map(key));
  const unrelated = enumerateTiles(theater.bbox, 12, 12).find(tile => !ringKeys.has(key(tile)));
  const higherZoom = hdTiles.find(tile => tile.z === 13);
  const uncached = zoom12[0];
  const cacheName = tile => 'tile-cache/dark/' + key(tile) + '.pbf';
  const otherPayload = Buffer.concat([mvtTile, Buffer.from([8, 1])]);
  for (const tile of zoom12.slice(1)) await put(cacheName(tile), mvtTile);
  const unrelatedFile = await put(cacheName(unrelated), otherPayload);
  const highZoomFile = await put(cacheName(higherZoom), otherPayload);
  await put('config.json', JSON.stringify({ maps: { offlinePackOnly: true },
    tiles: { sources: { dark: 'http://127.0.0.1:' + upstream.address().port + '/{z}/{x}/{y}.pbf' } } }));

  const args = ['--preset=airfields-hd', '--theater=Caucasus', '--maxZoom=12'];
  const cached = await runPack(workDir, ...args, '--from-cache', '--out=data/maps/cached-hd.pmtiles');
  assert.match(cached.stdout, new RegExp('Wrote ' + (zoom12.length - 1) + ' tiles'));
  assert.deepEqual(calls, []);
  const online = await runPack(workDir, ...args, '--concurrency=3', '--rate=50', '--clean-cache');
  assert.match(online.stdout, new RegExp('Wrote ' + zoom12.length + ' tiles'));
  assert.match(online.stdout, /Removed 1 newly downloaded cache tiles/);
  assert.deepEqual(calls, ['/' + key(uncached) + '.pbf', '/' + key(uncached) + '.pbf']);
  await assert.rejects(readFile(path.join(dataDir, cacheName(uncached))), { code: 'ENOENT' });
  assert.deepEqual(await readFile(path.join(dataDir, cacheName(zoom12[1]))), mvtTile);
  assert.deepEqual(await readFile(unrelatedFile), otherPayload);
  assert.deepEqual(await readFile(highZoomFile), otherPayload);

  const catalog = await (await get('/api/map-packs')).json();
  const pack = catalog.packs.find(pack => pack.filename === 'caucasus-dark-airfields-hd.pmtiles');
  assert.deepEqual([pack.role, pack.minZoom, pack.maxZoom], ['overlay', 12, 12]);
  const headerResponse = await get(pack.url, { headers: { Range: 'bytes=0-126' } });
  assert.equal(headerResponse.status, 206);
  const header = Buffer.from(await headerResponse.arrayBuffer());
  assert.equal(header.readBigUInt64LE(72), BigInt(zoom12.length));
  assert.equal(header.readBigUInt64LE(64), BigInt(zoom12.length * mvtTile.length));
  const offset = Number(header.readBigUInt64LE(24));
  const length = Number(header.readBigUInt64LE(32));
  const metadata = await get(pack.url, { headers: { Range: 'bytes=' + offset + '-' + (offset + length - 1) } });
  assert.equal(metadata.status, 206);
  assert.equal(JSON.parse(gunzipSync(Buffer.from(await metadata.arrayBuffer()))).efbPackRole, 'overlay');
});

test('target bbox packs preserve bounds and publish partial results only when requested', async t => {
  const calls = [];
  const upstream = createServer((request, response) => {
    calls.push(request.url);
    if (request.url === '/2/1/1.pbf') {
      response.writeHead(404).end();
    } else {
      response.writeHead(200, { 'Content-Type': 'application/vnd.mapbox-vector-tile' }).end(mvtTile);
    }
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => upstream.close(resolve)));
  const { get, put, workDir, dataDir } = await fixture(t);
  await put('tile-cache/dark/2/0/0.pbf', mvtTile);
  await put('config.json', JSON.stringify({ tiles: { sources: {
    dark: 'http://127.0.0.1:' + upstream.address().port + '/{z}/{x}/{y}.pbf'
  } } }));
  const args = ['--bbox=-0.1,1,0.1,2', '--minZoom=2', '--maxZoom=2',
    '--role=overlay', '--out=data/maps/target.pmtiles', '--concurrency=1', '--rate=50'];
  await assert.rejects(runPack(workDir, ...args, '--clean-cache'), /1 tiles missing/);
  assert.deepEqual((await (await get('/api/map-packs')).json()).packs, []);
  assert.deepEqual(await readFile(path.join(dataDir, 'tile-cache/dark/2/2/1.pbf')), mvtTile);
  const { stdout, stderr } = await runPack(workDir, ...args, '--allow-partial');
  assert.match(stdout, /Wrote 1 tiles/);
  assert.match(stderr, /Packing with 1 missing tiles/);
  assert.deepEqual(calls, ['/2/1/1.pbf', '/2/2/1.pbf', '/2/1/1.pbf']);
  const { packs: [pack] } = await (await get('/api/map-packs')).json();
  assert.equal(pack.role, 'overlay');
  assert.deepEqual(pack.bbox, { west: -0.1, south: 1, east: 0.1, north: 2 });
});

test('persists nested config patches and serves local kneeboard and theater overlays', async t => {
  const { get, put, dataDir } = await fixture(t);
  const item = await put('dcs/Kneeboard/F-16C_50/sub/chart.png', 'local chart');
  await put('theaters/Sinai.json', JSON.stringify({ id: 'Sinai', beacons: [{ id: 'sample' }] }));
  await put('web/index.html', '<!doctype html><title>Test</title>');
  await put('web/assets/pdf.worker.mjs', 'export {};');
  const [patched, second] = await Promise.all([
    get('/api/config', { ...post({ library: { dcsSavedGamesPath: path.join(dataDir, 'dcs') } }), method: 'PATCH' }),
    get('/api/config', { ...post({ tiles: { sources: { topo: 'http://localhost/{z}/{x}/{y}.png' } } }), method: 'PATCH' })
  ]);
  assert.equal(patched.status, 200);
  assert.equal(second.status, 200);
  const config = JSON.parse(await readFile(path.join(dataDir, 'config.json'), 'utf8'));
  assert.equal(config.tiles.sources.topo, 'http://localhost/{z}/{x}/{y}.png');
  assert.ok(config.tiles.sources.satellite.startsWith('https:'));
  assert.equal(config.library.dcsSavedGamesPath, path.join(dataDir, 'dcs'));
  const { charts, kneeboardPath } = await (await get('/api/library')).json();
  assert.equal(kneeboardPath, path.dirname(path.dirname(item)));
  assert.equal(charts[0].source, 'dcs-kneeboard');
  assert.equal(await (await get('/api/library/file?id=' + charts[0].id)).text(), 'local chart');
  const theaters = await (await get('/api/theaters')).json();
  assert.deepEqual(theaters.map(theater => theater.id), ['Caucasus', 'Sinai']);
  const sinai = theaters.find(theater => theater.id === 'Sinai');
  assert.ok(sinai.airfields.length);
  assert.deepEqual(sinai.beacons, [{ id: 'sample' }]);
  assert.match(await (await get('/route/history')).text(), /<title>Test/);
  assert.match((await get('/assets/pdf.worker.mjs')).headers.get('content-type'), /^text\/javascript/);
  assert.equal((await get('/missing.js')).status, 404);
});

test('sim endpoints and two WebSockets follow ground taxi, client commands and airborne lock', { timeout: 25_000 }, async t => {
  const { server, get } = await fixture(t, { sim: true, theater: 'Sinai' });
  assert.deepEqual(await (await get('/api/health')).json(), { ok: true, mode: 'sim', version: '0.1.0' });
  const network = await (await get('/api/network-info')).json();
  assert.equal(network.port, server.port);
  assert.match(network.primaryUrl, new RegExp('^http://[\\d.]+:' + server.port + '$'));
  const snapshot = await (await get('/api/snapshot')).json();
  assert.equal(snapshot.connection.status, 'SIM_MODE');
  assert.equal(snapshot.connection.theater, 'Sinai');
  assert.equal(snapshot.offlineLock.reason, 'GROUND_ONLINE');
  assert.equal(snapshot.stores.stations.length, 11);
  assert.equal(snapshot.route.length, 4);
  const a = connect(server);
  const b = connect(server);
  await Promise.all([a.wait(message => message.type === 'snapshot'), b.wait(message => message.type === 'snapshot')]);
  assert.equal(a.messages[0].type, 'snapshot');
  assert.equal(b.messages[0].type, 'snapshot');
  a.ws.send(JSON.stringify({ type: 'set_bingo_lbs', bingoLbs: 3210 }));
  a.ws.send(JSON.stringify({ type: 'set_bullseye', lat: 31, lon: 32 }));
  a.ws.send(JSON.stringify({ type: 'add_marker',
    marker: { source: 'manual', affiliation: 'mark', label: 'Test', lat: 31, lon: 32 } }));
  const added = await b.wait(message => message.type === 'markers' && message.payload.length);
  a.ws.send(JSON.stringify({ type: 'remove_marker', id: added.payload[0].id }));
  await b.wait(message => message.type === 'markers' && message.payload.length === 0);
  const edited = await b.wait(message => message.type === 'snapshot' && message.payload.bullseye?.lat === 31);
  assert.equal(edited.payload.bingoLbs, 3210);
  await b.wait(message => message.type === 'telemetry' && message.payload.altAglMeters === 0);
  await b.wait(message => message.type === 'stores' && message.payload.fuelExternalKg < snapshot.stores.fuelExternalKg);
  await b.wait(message => message.type === 'offline_lock' && message.payload.reason === 'AIRBORNE_AUTO_LOCK', 21_000);
  const airborne = await (await get('/api/snapshot')).json();
  assert.equal(airborne.offlineLock.locked, true);
  assert.equal(airborne.ownship.isAirborne, true);
});
