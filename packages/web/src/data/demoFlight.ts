import {
  BUILTIN_THEATERS,
  findTheaterById,
  normalizeF16Stations,
  type CacheCoverageReport,
  type ChecklistDocument,
  type DcsObjectOverlay,
  type EfbSnapshot,
  type LibraryCatalog,
  type NetworkInfo,
  type OwnshipTelemetry,
  type PayloadAndFuelState,
  type WaypointItem
} from '@dcs-efb/shared';

export const EMPTY_WORLD_OBJECTS: DcsObjectOverlay = { scope: 'inactive', objects: [] };

export const BUILTIN_F16_CHECKLIST: ChecklistDocument = {
  id: 'f16c-block50',
  title: 'F-16CM Block 50 标准检查单',
  aircraft: 'F-16C_50',
  version: '1.0',
  sections: [
    {
      id: 'cold-start',
      title: '1. 冷启动前与通电 (Pre-Start & Power)',
      items: [
        { id: 'cs-1', label: '主电源开关 MAIN PWR', value: 'BATT → MAIN PWR', note: '确认 FLCS 电源灯亮起' },
        { id: 'cs-2', label: 'EPU 保险销 / 座舱盖', value: '检查安全 / 保持开启或锁定' },
        { id: 'cs-3', label: '供油主开关 FUEL MASTER / ENG FEED', value: 'MASTER / NORM' },
        { id: 'cs-4', label: 'JFS 启动开关', value: 'START 2', note: '监控 RPM 上升至 20%' },
        { id: 'cs-5', label: '油门杆解锁 IDLE', value: 'RPM ≥ 20% 时推至 IDLE', note: '观察 FTIT 与油压正常' },
        { id: 'cs-6', label: '航电电源面板 (MMC / ST STA / MFD / UFC / GPS / DL)', value: '全部 ON' },
        { id: 'cs-7', label: 'INS 惯导对准', value: 'STOR HDG (约 1.5 分钟)', note: '核对 DED 坐标与本平板坐标一致，RDY 闪烁后切 NAV' },
        { id: 'cs-8', label: '雷达高度表 RDR ALT / 告警与对抗 CMDS', value: 'STBY / RWR & JMR & CH & FL ON' },
        { id: 'cs-9', label: 'EFB 离线底图预缓存检查', value: '确认 MAP READY', note: '滑行离地后将自动启用空中离线锁' }
      ]
    },
    {
      id: 'before-takeoff',
      title: '2. 滑行与起飞前 (Taxi & Before Takeoff)',
      items: [
        { id: 'bt-1', label: '座舱盖关闭并落锁 / 弹射座椅保险', value: 'LOCKED / ARMED' },
        { id: 'bt-2', label: '前轮转向 NWS', value: '滑行期间 ENGAGED，对准跑道后检查' },
        { id: 'bt-3', label: '飞控自检 FLCS BIT / 配平', value: 'PASS / 居中' },
        { id: 'bt-4', label: '高度表气压基准 QNH / 航向同步', value: '与塔台核对一致' },
        { id: 'bt-5', label: '敌我识别 IFF / 数据链 Link-16', value: 'NORM / 频道核对' },
        { id: 'bt-6', label: '航灯与防撞灯 / 空速管加温 PROBE HEAT', value: '按昼夜需求 / ON' }
      ]
    },
    {
      id: 'fence-in',
      title: '3. 接敌整备 (FENCE IN)',
      items: [
        { id: 'fi-1', label: '主武装开关 MASTER ARM', value: 'ARM（或按交战规则）' },
        { id: 'fi-2', label: '激光武装开关 LASER ARM', value: 'ARM（使用 LGB/TGP 时核对激光码）' },
        { id: 'fi-3', label: '雷达发射 FCR / 吊舱 TGP & HTS', value: 'OPER / 确认 HAD 威胁表' },
        { id: 'fi-4', label: '外部灯光 EXT LIGHTS', value: 'OFF（隐蔽接敌）' },
        { id: 'fi-5', label: '干扰弹程序 CMDS MODE', value: 'SEMI 或 BYP，确认余量' },
        { id: 'fi-6', label: 'BINGO 燃油警戒与 Bullseye', value: '核对 DED BINGO 与 EFB 返航油量' }
      ]
    },
    {
      id: 'landing',
      title: '4. 进近与着陆 (Approach & Landing)',
      items: [
        { id: 'ld-1', label: '主武装 / 激光武装', value: 'SAFE / OFF' },
        { id: 'ld-2', label: 'TACAN 与 ILS 频率调谐', value: '参照 EFB 机场卡片设置跑道 CRS' },
        { id: 'ld-3', label: '起落架放下', value: 'IAS < 300 kts，确认三绿灯' },
        { id: 'ld-4', label: '进近迎角 AOA', value: '保持 11°~13° 迎角括号内，着陆后柔和拉杆气动减速' },
        { id: 'ld-5', label: '减速板与滑出跑道', value: '速度降至 100 kts 以下柔和刹车，70 kts 以下接通 NWS' }
      ]
    },
    {
      id: 'emergency',
      title: '5. 常见特情速查 (Emergency Quick Ref)',
      items: [
        { id: 'em-1', label: '单发熄火空中再启动', value: '保持 300~350 kts，JFS START 2，RPM 20% 重放 IDLE' },
        { id: 'em-2', label: '低油量紧急返航', value: '抛弃空副油箱（若必要），爬升至高空经济马赫巡航，在 EFB 点击最近备降机场直飞' },
        { id: 'em-3', label: 'EPU 启动（液压/供电全失）', value: '确认 EPU ON，监控肼燃料（约 10 分钟供电），立即规划滑翔迫降' }
      ]
    }
  ]
};

export function createDemoRoute(theaterId: string): WaypointItem[] {
  if (theaterId === 'Sinai') {
    return [
      { index: 1, name: 'STPT 1 RAMON', lat: 30.7761, lon: 34.6668, altMeters: 650, isActive: false },
      { index: 2, name: 'STPT 2 EL ARISH', lat: 31.0733, lon: 33.8358, altMeters: 5486, isActive: true },
      { index: 3, name: 'STPT 3 BIR HASANAH', lat: 30.1972, lon: 33.4136, altMeters: 6096, isActive: false },
      { index: 4, name: 'STPT 4 NEVATIM', lat: 31.2083, lon: 35.0123, altMeters: 3048, isActive: false }
    ];
  }
  return [
    { index: 1, name: 'STPT 1 KOBULETI', lat: 41.9296, lon: 41.8654, altMeters: 150, isActive: false },
    { index: 2, name: 'STPT 2 SENAKI', lat: 42.2414, lon: 42.0486, altMeters: 4877, isActive: true },
    { index: 3, name: 'STPT 3 KUTAISI', lat: 42.1767, lon: 42.4826, altMeters: 5486, isActive: false },
    { index: 4, name: 'STPT 4 BATUMI', lat: 41.6103, lon: 41.5997, altMeters: 2438, isActive: false }
  ];
}

export function createDemoStores(fuelBurnKg = 0): PayloadAndFuelState {
  return {
    timestamp: Date.now(),
    currentStation: 3,
    cannonShells: 510,
    cannonMaxShells: 510,
    fuelInternalKg: Math.max(900, 3175 - Math.max(0, fuelBurnKg - 1600)),
    fuelExternalKg: Math.max(0, 1600 - fuelBurnKg),
    fuelFlowKgPerSec: 0.68,
    chaff: 60,
    flare: 60,
    stations: normalizeF16Stations(
      [
        { stationIndex: 1, clsid: '{AIM-120C}', weaponName: 'AIM-120C AMRAAM', count: 1 },
        { stationIndex: 2, clsid: '{AIM-9X}', weaponName: 'AIM-9X Sidewinder', count: 1 },
        { stationIndex: 3, clsid: '{AGM-88C}', weaponName: 'AGM-88C HARM', count: 1 },
        { stationIndex: 4, clsid: '{370_GAL_TANK}', weaponName: '370 gal Wing Tank', count: 1 },
        { stationIndex: 5, clsid: '{300_GAL_TANK}', weaponName: '300 gal Centerline Tank', count: 1 },
        { stationIndex: 6, clsid: '{370_GAL_TANK}', weaponName: '370 gal Wing Tank', count: 1 },
        { stationIndex: 7, clsid: '{GBU-12}', weaponName: 'GBU-12 Paveway II (TER)', count: 2 },
        { stationIndex: 8, clsid: '{AIM-9X}', weaponName: 'AIM-9X Sidewinder', count: 1 },
        { stationIndex: 9, clsid: '{AIM-120C}', weaponName: 'AIM-120C AMRAAM', count: 1 },
        { stationIndex: 10, clsid: '{AN_ASQ_213_HTS}', weaponName: 'AN/ASQ-213 HTS Pod', count: 1 },
        { stationIndex: 11, clsid: '{AN_AAQ_28_LITENING}', weaponName: 'AN/AAQ-28 LITENING TGP', count: 1 }
      ],
      3
    )
  };
}

export function createDemoOwnship(theaterId: string, angleRad: number, airborne: boolean): OwnshipTelemetry {
  const theater = findTheaterById(theaterId);
  const centerLat = theaterId === 'Sinai' ? 30.72 : 42.06;
  const centerLon = theaterId === 'Sinai' ? 34.15 : 41.98;
  const radiusLat = 0.24;
  const radiusLon = 0.34;

  const lat = airborne ? centerLat + Math.sin(angleRad) * radiusLat : theater.airfields[0].lat;
  const lon = airborne ? centerLon + Math.cos(angleRad) * radiusLon : theater.airfields[0].lon;
  const dLat = Math.cos(angleRad) * radiusLat;
  const dLon = -Math.sin(angleRad) * radiusLon;
  const headingTrueDeg = airborne
    ? ((Math.atan2(dLon * Math.cos((lat * Math.PI) / 180), dLat) * 180) / Math.PI + 360) % 360
    : 72;
  const headingMagDeg = (headingTrueDeg - theater.magVarDeg + 360) % 360;

  return {
    timestamp: Date.now(),
    aircraftType: 'F-16C_50',
    lat,
    lon,
    altMslMeters: airborne ? 5486 : theater.airfields[0].elevationFt / 3.28084,
    altAglMeters: airborne ? 5210 : 0,
    headingTrueDeg,
    headingMagDeg,
    pitchDeg: airborne ? 1.4 : 0,
    bankDeg: airborne ? -18.5 : 0,
    iasMetersPerSec: airborne ? 178 : 0,
    tasMetersPerSec: airborne ? 228 : 0,
    mach: airborne ? 0.72 : 0,
    isAirborne: airborne
  };
}

export function createInitialDemoSnapshot(theaterId = 'Caucasus', airborne = false): EfbSnapshot {
  const theater = findTheaterById(theaterId);
  return {
    connection: {
      status: 'SIM_MODE',
      ownshipAllowed: true,
      missionRunning: true,
      theater: theater.id,
      aircraftType: 'F-16C_50',
      lastPacketAt: Date.now()
    },
    offlineLock: {
      locked: airborne,
      manualLocked: false,
      isAirborne: airborne,
      reason: airborne ? 'AIRBORNE_AUTO_LOCK' : 'GROUND_ONLINE',
      updatedAt: Date.now()
    },
    ownship: createDemoOwnship(theater.id, 0.4, airborne),
    stores: createDemoStores(0),
    route: createDemoRoute(theater.id),
    bullseye: theater.defaultBullseye,
    bingoLbs: 2500,
    markers: [
      {
        id: 'demo-ip-1',
        source: 'manual',
        affiliation: 'mark',
        label: 'IP ALPHA',
        lat: theater.id === 'Sinai' ? 30.86 : 42.19,
        lon: theater.id === 'Sinai' ? 33.95 : 42.22,
        notes: '高空切入点示例',
        updatedAt: Date.now()
      }
    ],
    worldObjects: EMPTY_WORLD_OBJECTS,
    prefetch: null
  };
}

export const DEMO_LIBRARY: LibraryCatalog = {
  charts: [],
  manuals: [],
  checklists: [
    {
      id: BUILTIN_F16_CHECKLIST.id,
      title: BUILTIN_F16_CHECKLIST.title,
      aircraft: BUILTIN_F16_CHECKLIST.aircraft,
      sectionCount: BUILTIN_F16_CHECKLIST.sections.length,
      itemCount: BUILTIN_F16_CHECKLIST.sections.reduce((acc, s) => acc + s.items.length, 0)
    }
  ],
  kneeboardSyncEnabled: false,
  kneeboardPath: null
};

export const DEMO_COVERAGE: CacheCoverageReport = {
  totalTiles: 0,
  totalBytes: 0,
  bySource: [
    { source: 'satellite', tileCount: 0, sizeBytes: 0 },
    { source: 'topo', tileCount: 0, sizeBytes: 0 },
    { source: 'dark', tileCount: 0, sizeBytes: 0 }
  ],
  theaterReadiness: BUILTIN_THEATERS.map((t) => ({
    theaterId: t.id,
    source: 'satellite',
    ready: false,
    cachedTiles: 0,
    expectedBaseTiles: 240
  })),
  pmtilesFiles: []
};

export const DEMO_NETWORK_INFO: NetworkInfo = {
  port: 8420,
  urls: ['http://127.0.0.1:8420'],
  primaryUrl: 'http://127.0.0.1:8420'
};
