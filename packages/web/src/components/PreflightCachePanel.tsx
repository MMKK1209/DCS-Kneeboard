import { useState } from 'react';
import {
  estimateAirfieldHdTileCount,
  estimateTileCount,
  getPackRole,
  resolveActiveOverlaysForLayer,
  resolveActivePackForLayer,
  type BoundingBox,
  type CacheCoverageReport,
  type MapPackCatalog,
  type OfflineLockState,
  type OfflineMapPack,
  type PrefetchProgress,
  type PrefetchRequest,
  type TheaterInfo,
  type TileSourceId
} from '@dcs-efb/shared';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FolderOpen,
  HardDrive,
  Layers,
  Lock,
  Package,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
  XCircle
} from 'lucide-react';
import { Badge, Switch } from './ui';

interface PreflightCachePanelProps {
  theaters: TheaterInfo[];
  viewportBbox: BoundingBox | null;
  offlineLock: OfflineLockState;
  coverage: CacheCoverageReport;
  mapPackCatalog: MapPackCatalog;
  mapPacksApiSupported: boolean;
  prefetch: PrefetchProgress | null;
  backendOnline: boolean;
  onRescanMapPacks: () => Promise<{ ok: boolean; error?: string }>;
  onSetOfflinePackOnly: (enabled: boolean) => Promise<{ ok: boolean; error?: string }>;
  onSelectMapPack: (
    theaterId: string,
    layer: TileSourceId,
    packId: string | null
  ) => Promise<{ ok: boolean; error?: string }>;
  onToggleOverlayPack: (
    theaterId: string,
    layer: TileSourceId,
    packId: string,
    enabled: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteMapPack: (filename: string) => Promise<{ ok: boolean; error?: string }>;
  onStartPrefetch: (req: PrefetchRequest) => Promise<{ ok: boolean; error?: string }>;
  onCancelPrefetch: () => Promise<void>;
  onSetManualLock: (locked: boolean) => Promise<void>;
}

const ZOOM_PRESETS = [
  { id: 'cruise', label: 'Z6–Z10 巡航轻量', minZoom: 6, maxZoom: 10 },
  { id: 'tactical', label: 'Z6–Z11 战术标准', minZoom: 6, maxZoom: 11 },
  { id: 'approach', label: 'Z6–Z12 含机场细节', minZoom: 6, maxZoom: 12 }
] as const;

const LAYER_META: Array<{ id: TileSourceId; label: string }> = [
  { id: 'dark', label: '暗色矢量' },
  { id: 'satellite', label: '卫星影像' },
  { id: 'topo', label: '等高地形' }
];

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 100 ? `${mb.toFixed(0)} MB` : `${mb.toFixed(1)} MB`;
}

function formatSchemaBadge(pack: OfflineMapPack): string {
  if (pack.schema === 'openmaptiles') return 'OpenMapTiles';
  if (pack.schema === 'protomaps') return 'Protomaps';
  if (pack.schema === 'raster') return pack.tileFormat.toUpperCase();
  return pack.tileFormat.toUpperCase();
}

export function PreflightCachePanel({
  theaters,
  viewportBbox,
  offlineLock,
  coverage,
  mapPackCatalog,
  mapPacksApiSupported,
  prefetch,
  backendOnline,
  onRescanMapPacks,
  onSetOfflinePackOnly,
  onSelectMapPack,
  onToggleOverlayPack,
  onDeleteMapPack,
  onStartPrefetch,
  onCancelPrefetch,
  onSetManualLock
}: PreflightCachePanelProps) {
  const [selectedSource, setSelectedSource] = useState<TileSourceId>('satellite');
  const [zoomPresetId, setZoomPresetId] = useState<(typeof ZOOM_PRESETS)[number]['id']>('cruise');
  const [packFeedback, setPackFeedback] = useState<string | null>(null);
  const [prefetchFeedback, setPrefetchFeedback] = useState<string | null>(null);
  const [rescanning, setRescanning] = useState(false);
  const [confirmDeleteName, setConfirmDeleteName] = useState<string | null>(null);
  const [showLegacyPrefetch, setShowLegacyPrefetch] = useState(false);

  const zoomPreset = ZOOM_PRESETS.find((z) => z.id === zoomPresetId) ?? ZOOM_PRESETS[0];
  const isRunning = prefetch?.status === 'running';
  const prefetchPct =
    prefetch && prefetch.totalTiles > 0
      ? Math.min(100, Math.round(((prefetch.completedTiles + prefetch.skippedCachedTiles) / prefetch.totalTiles) * 100))
      : 0;

  const canOpenMapsDir = Boolean(window.efbDesktop?.openMapsDir);
  const totalPackBytes = mapPackCatalog.packs.reduce((sum, p) => sum + p.sizeBytes, 0);

  const handleRescan = async () => {
    setPackFeedback(null);
    setRescanning(true);
    try {
      const res = await onRescanMapPacks();
      if (!res.ok && res.error) {
        setPackFeedback(res.error);
      }
    } finally {
      setRescanning(false);
    }
  };

  const handleOpenMapsDir = async () => {
    if (!window.efbDesktop?.openMapsDir) return;
    setPackFeedback(null);
    const res = await window.efbDesktop.openMapsDir();
    if (!res.ok && res.error) {
      setPackFeedback(`无法打开目录：${res.error}`);
    }
  };

  const handleToggleOfflinePackOnly = async () => {
    setPackFeedback(null);
    const res = await onSetOfflinePackOnly(!mapPackCatalog.offlinePackOnly);
    if (res.error) {
      setPackFeedback(res.error);
    }
  };

  const handleDeletePack = async (filename: string) => {
    setPackFeedback(null);
    setConfirmDeleteName(null);
    const res = await onDeleteMapPack(filename);
    if (!res.ok && res.error) {
      setPackFeedback(res.error);
    }
  };

  const triggerPrefetch = async (bbox: BoundingBox, presetName: string) => {
    setPrefetchFeedback(null);
    const result = await onStartPrefetch({
      source: selectedSource,
      bbox,
      minZoom: zoomPreset.minZoom,
      maxZoom: zoomPreset.maxZoom,
      presetName
    });
    if (!result.ok && result.error) {
      setPrefetchFeedback(result.error);
    }
  };

  return (
    <div className="panel-scroll">
      {/* Primary Card: Pre-Mission Offline PMTiles Map Packs */}
      <div className="surface-card">
        <div className="section-heading">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Package size={15} color="#38bdf8" />
            离线地图包（游戏前备好 · 进任务秒开）
          </span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {canOpenMapsDir && (
              <button
                className="icon-btn"
                onClick={() => void handleOpenMapsDir()}
                title="打开 data/maps 目录以拖放 .pmtiles 离线包"
              >
                <FolderOpen size={12} />
                打开目录
              </button>
            )}
            <button
              className="icon-btn"
              disabled={!backendOnline || rescanning}
              onClick={() => void handleRescan()}
              title="热扫描 data/maps/*.pmtiles，无需重启后端"
            >
              <RefreshCw size={12} />
              {rescanning ? '扫描中…' : '刷新目录'}
            </button>
          </div>
        </div>

        <div style={{ fontSize: 12, color: 'var(--muted-foreground)', lineHeight: 1.55, marginBottom: 10 }}>
          在开启 DCS 之前将制作好的单文件 <span className="mono" style={{ color: 'var(--foreground)' }}>.pmtiles</span>{' '}
          离线包放入 <span className="mono" style={{ color: '#7dd3fc' }}>{mapPackCatalog.mapsDirHint || 'data/maps'}/</span>{' '}
          并点击刷新。进入任务时会自动优先加载对应战区的本地离线包，无需在跑道等待临时缓存。
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 8,
            background: 'var(--background)',
            border: mapPackCatalog.offlinePackOnly ? '1px solid rgba(34, 197, 94, 0.48)' : '1px solid var(--border)',
            marginBottom: 12
          }}
        >
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--foreground)' }}>
              纯离线包模式（游戏内永不联网拉图）
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>
              开启后仅读取本地 `.pmtiles` 离线包与已有缓存，彻底杜绝游戏内联网等待。
            </div>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <Badge variant={mapPackCatalog.offlinePackOnly ? 'ok' : 'warn'}>
              {mapPackCatalog.offlinePackOnly ? '已开启' : '未开启'}
            </Badge>
            <Switch
              checked={mapPackCatalog.offlinePackOnly}
              onCheckedChange={() => void handleToggleOfflinePackOnly()}
              aria-label="切换纯离线包模式"
            />
          </div>
        </div>

        {packFeedback && (
          <div className="copy-hint" style={{ marginBottom: 10 }} role="status">
            {packFeedback}
          </div>
        )}

        {/* Per-Theater Map Pack Readiness, Base Selection & HD Overlay Toggles */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
          {theaters.map((t) => {
            const theaterPacks = mapPackCatalog.packs.filter(
              (p) => p.theaterIds.includes(t.id) || p.theaterIds.includes('global')
            );
            const theaterBasePacks = theaterPacks.filter((p) => getPackRole(p) === 'base');
            const theaterOverlayPacks = theaterPacks.filter((p) => getPackRole(p) === 'overlay');
            const hasAnyPack = theaterPacks.length > 0;
            const hdTileEst = estimateAirfieldHdTileCount(t.airfields);
            const hdMbEst = ((hdTileEst * 14) / 1024).toFixed(0);
            return (
              <div key={t.id} className="pack-theater-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    {t.nameZh} ({t.name}) · <span className="mono" style={{ fontSize: 11, color: '#93a4b8' }}>{t.airfields.length} 机场</span>
                  </span>
                  {hasAnyPack ? (
                    <span className="pill pill-ok">
                      <ShieldCheck size={11} /> 已就绪 (底图 {theaterBasePacks.length} / 高清 {theaterOverlayPacks.length})
                    </span>
                  ) : (
                    <span className="pill pill-warn">未安装离线包</span>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {LAYER_META.map(({ id: layer, label }) => {
                    const baseCandidates = theaterBasePacks.filter((p) => p.layerKind === layer);
                    const overlayCandidates = theaterOverlayPacks.filter((p) => p.layerKind === layer);
                    const active = resolveActivePackForLayer(
                      mapPackCatalog.packs,
                      t.id,
                      layer,
                      mapPackCatalog.selectedPacks
                    );
                    const activeOverlayIds = new Set(
                      resolveActiveOverlaysForLayer(
                        mapPackCatalog.packs,
                        t.id,
                        layer,
                        mapPackCatalog.selectedOverlays
                      ).map((p) => p.id)
                    );
                    return (
                      <div key={layer} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div className="pack-layer-row">
                          <span className="pack-layer-label">{label}</span>
                          {baseCandidates.length > 0 ? (
                            <select
                              className="theater-select"
                              style={{ flex: 1, minWidth: 0, height: 28, fontSize: 11 }}
                              value={active?.id ?? ''}
                              onChange={(e) => void onSelectMapPack(t.id, layer, e.target.value || null)}
                            >
                              {baseCandidates.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} · {formatSchemaBadge(p)} · Z{p.minZoom}–Z{p.maxZoom} · {formatMb(p.sizeBytes)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span style={{ fontSize: 11, color: '#64768a' }}>未检测到全战区底图包</span>
                          )}
                        </div>
                        {overlayCandidates.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, paddingLeft: 64 }}>
                            {overlayCandidates.map((ov) => {
                              const enabled = activeOverlayIds.has(ov.id);
                              return (
                                <button
                                  key={ov.id}
                                  className={`overlay-chip ${enabled ? 'active' : ''}`}
                                  onClick={() => void onToggleOverlayPack(t.id, layer, ov.id, !enabled)}
                                  title={`点击${enabled ? '停用' : '启用'}高清叠加包：${ov.filename}`}
                                >
                                  <Layers size={11} />
                                  <span>
                                    {ov.name} (Z{ov.minZoom}–Z{ov.maxZoom} · {formatMb(ov.sizeBytes)})
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {theaterOverlayPacks.length === 0 && (
                  <div className="mono" style={{ fontSize: 10, color: '#7b91a8', marginTop: 8, lineHeight: 1.5 }}>
                    机场高清叠加包（{t.airfields.length} 机场 Z12–Z15，约 {hdTileEst.toLocaleString()} 块 / ~{hdMbEst} MB）：
                    <span style={{ color: '#7dd3fc' }}>
                      {' '}npm run pack-map -- --theater={t.id} --source=satellite --preset=airfields-hd
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Installed PMTiles Archive List */}
        {mapPackCatalog.packs.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#93a4b8' }}>
              <span>已安装离线包清单（{mapPackCatalog.packs.length} 个）</span>
              <span className="mono">共 {formatMb(totalPackBytes)}</span>
            </div>
            {mapPackCatalog.packs.map((pack) => {
              const role = getPackRole(pack);
              return (
                <div key={pack.id} className="pack-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#edf2f7', wordBreak: 'break-all' }}>
                        {pack.filename}
                      </span>
                      <span className={`role-badge ${role}`}>
                        {role === 'overlay' ? '高清叠加' : '全战区底图'}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: 10, color: '#8fa1b5', marginTop: 2 }}>
                      {formatSchemaBadge(pack)} · Z{pack.minZoom}–Z{pack.maxZoom} · {formatMb(pack.sizeBytes)} · 覆盖:{' '}
                      {pack.theaterIds.join(', ')}
                    </div>
                  </div>
                  {mapPacksApiSupported && (
                    <div style={{ display: 'inline-flex', gap: 4, flexShrink: 0 }}>
                      {confirmDeleteName === pack.filename ? (
                        <>
                          <button
                            className="btn-danger"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            onClick={() => void handleDeletePack(pack.filename)}
                          >
                            确认删除
                          </button>
                          <button
                            className="icon-btn"
                            style={{ height: 26, fontSize: 11 }}
                            onClick={() => setConfirmDeleteName(null)}
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <button
                          className="icon-btn"
                          style={{ height: 26 }}
                          title="删除此离线包"
                          onClick={() => setConfirmDeleteName(pack.filename)}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: '#0f141b',
              border: '1px dashed #36475c',
              fontSize: 11,
              color: '#93a4b8',
              lineHeight: 1.6
            }}
          >
            <strong style={{ color: '#e2e8f0' }}>尚未检测到离线地图包：</strong>
            游戏前可在命令行运行打包脚本（如 <span className="mono" style={{ color: '#7dd3fc' }}>npm run pack-map</span>
            ）或将切好的高加索/西奈 <span className="mono" style={{ color: '#7dd3fc' }}>.pmtiles</span> 直接放入{' '}
            <span className="mono" style={{ color: '#7dd3fc' }}>data/maps/</span>，点击上方「刷新目录」即可生效。
          </div>
        )}
      </div>

      {/* Secondary Card: Airborne Offline Lock Status Banner */}
      <div className="surface-card">
        <div className="section-heading">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {offlineLock.locked ? <Lock size={15} color="#f59e0b" /> : <Unlock size={15} color="#22c55e" />}
            作战断网锁（升空零外网保护）
          </span>
          <span className={`pill ${offlineLock.locked ? 'pill-warn' : 'pill-ok'}`}>
            {offlineLock.reason === 'AIRBORNE_AUTO_LOCK'
              ? '空中自动锁定'
              : offlineLock.reason === 'MANUAL_LOCK'
                ? '手动锁定离线'
                : '地面整备在线'}
          </span>
        </div>

        <div style={{ fontSize: 12, color: '#93a4b8', lineHeight: 1.6, marginBottom: 10 }}>
          {offlineLock.isAirborne
            ? '当前飞机已处于空中状态（AGL > 15m 且 TAS > 80 kts），后端瓦片代理已熔断一切外网请求，仅从本地离线包或磁盘缓存读取底图。'
            : '地面整备阶段可随时提前手动锁死离线；起飞离地后系统会自动切入空中离线锁。'}
        </div>

        <button
          className="icon-btn"
          disabled={offlineLock.isAirborne}
          onClick={() => void onSetManualLock(!offlineLock.manualLocked)}
        >
          {offlineLock.manualLocked ? <Unlock size={13} /> : <Lock size={13} />}
          {offlineLock.isAirborne
            ? '空中状态禁止解除离线锁'
            : offlineLock.manualLocked
              ? '解除手动离线锁'
              : '立即手动锁定为纯离线模式'}
        </button>
      </div>

      {/* Collapsible Backup Card: Legacy Tile-Cache Prefetch + Disk Storage Summary */}
      <div className="surface-card">
        <button
          className="collapsible-trigger"
          onClick={() => setShowLegacyPrefetch((v) => !v)}
          aria-expanded={showLegacyPrefetch}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {showLegacyPrefetch ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            <HardDrive size={14} color="#22c55e" />
            <span>传统碎瓦片在线预缓存与磁盘缓存概览（备用）</span>
          </span>
          <span className="mono" style={{ fontSize: 11, color: '#93a4b8' }}>
            {coverage.totalTiles.toLocaleString()} 块 · {formatMb(coverage.totalBytes)}
          </span>
        </button>

        {showLegacyPrefetch && (
          <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <div className="segmented">
                {(
                  [
                    ['satellite', '卫星图'],
                    ['topo', '地形图'],
                    ['dark', '深色图']
                  ] as Array<[TileSourceId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    className={`seg-btn ${selectedSource === id ? 'active' : ''}`}
                    onClick={() => setSelectedSource(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="segmented">
                {ZOOM_PRESETS.map((zp) => (
                  <button
                    key={zp.id}
                    className={`seg-btn ${zoomPresetId === zp.id ? 'active' : ''}`}
                    onClick={() => setZoomPresetId(zp.id)}
                  >
                    {zp.label}
                  </button>
                ))}
              </div>
            </div>

            {prefetchFeedback && (
              <div className="copy-hint" role="status">
                {prefetchFeedback}
              </div>
            )}

            {isRunning && prefetch && (
              <div
                style={{
                  padding: 10,
                  borderRadius: 8,
                  background: '#0f141b',
                  border: '1px solid rgba(56, 189, 248, 0.4)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    正在预下载：{prefetch.presetName ?? prefetch.source} ({prefetchPct}%)
                  </span>
                  <button className="btn-danger" style={{ padding: '4px 8px' }} onClick={() => void onCancelPrefetch()}>
                    <XCircle size={13} />
                    取消
                  </button>
                </div>
                <div className="bar-track" style={{ marginBottom: 6 }}>
                  <div className="bar-fill" style={{ width: `${prefetchPct}%`, background: '#38bdf8' }} />
                </div>
                <div className="mono" style={{ fontSize: 11, color: '#93a4b8' }}>
                  已完成 {prefetch.completedTiles} · 跳过已缓存 {prefetch.skippedCachedTiles} · 失败{' '}
                  {prefetch.failedTiles} / 共 {prefetch.totalTiles} 块（{formatMb(prefetch.bytesDownloaded)}）
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {theaters.map((t) => {
                const tileEst = estimateTileCount(t.bbox, zoomPreset.minZoom, zoomPreset.maxZoom);
                const mbEst = ((tileEst * 24) / 1024).toFixed(1);
                const readiness = coverage.theaterReadiness.find(
                  (r) => r.theaterId === t.id && r.source === selectedSource
                );
                return (
                  <div
                    key={t.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: '#0f141b',
                      border: '1px solid #263241'
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
                        <span>
                          {t.nameZh} ({t.name})
                        </span>
                        {readiness?.ready ? (
                          <span className="pill pill-ok">
                            <ShieldCheck size={11} /> 已缓存
                          </span>
                        ) : (
                          <span className="pill pill-warn">未完整缓存</span>
                        )}
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: '#8fa1b5', marginTop: 3 }}>
                        约 {tileEst.toLocaleString()} 瓦片 · 预计 ~{mbEst} MB
                      </div>
                    </div>
                    <button
                      className="btn-primary"
                      disabled={!backendOnline || offlineLock.locked || mapPackCatalog.offlinePackOnly || isRunning}
                      onClick={() => void triggerPrefetch(t.bbox, `${t.nameZh} ${selectedSource}`)}
                    >
                      <Download size={13} />
                      预缓存
                    </button>
                  </div>
                );
              })}

              {viewportBbox && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#0f141b',
                    border: '1px dashed #36475c'
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>当前地图视野范围</div>
                    <div className="mono" style={{ fontSize: 11, color: '#8fa1b5', marginTop: 3 }}>
                      约 {estimateTileCount(viewportBbox, zoomPreset.minZoom, zoomPreset.maxZoom).toLocaleString()} 瓦片
                    </div>
                  </div>
                  <button
                    className="btn-primary"
                    disabled={!backendOnline || offlineLock.locked || mapPackCatalog.offlinePackOnly || isRunning}
                    onClick={() => void triggerPrefetch(viewportBbox, `当前视口 ${selectedSource}`)}
                  >
                    <Download size={13} />
                    缓存当前视口
                  </button>
                </div>
              )}
            </div>

            <div className="meta-grid">
              {coverage.bySource.map((s) => (
                <div key={s.source} className="meta-cell">
                  <div className="meta-cell-k">{s.source.toUpperCase()} 碎瓦片缓存</div>
                  <div className="meta-cell-v mono">
                    {s.tileCount.toLocaleString()} 块 · {formatMb(s.sizeBytes)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
