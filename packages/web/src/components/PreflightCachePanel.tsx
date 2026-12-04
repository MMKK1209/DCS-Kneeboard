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
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
  XCircle
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger
} from '@/components/ui/collapsible';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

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
      ? Math.min(
          100,
          Math.round(((prefetch.completedTiles + prefetch.skippedCachedTiles) / prefetch.totalTiles) * 100)
        )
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

  const handleToggleOfflinePackOnly = async (next: boolean) => {
    setPackFeedback(null);
    const res = await onSetOfflinePackOnly(next);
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

  const prefetchDisabled =
    !backendOnline || offlineLock.locked || mapPackCatalog.offlinePackOnly || isRunning;
  const mapsDir = mapPackCatalog.mapsDirHint || 'data/maps';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 @[460px]/main:p-4">
      {/* Map packs: what is installed per theater, and which one each layer uses */}
      <section className="panel">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b px-3.5 py-3">
          <div className="min-w-0">
            <h2 className="panel-title">离线地图包</h2>
            <p className="mt-1 max-w-[60ch] text-xs leading-relaxed text-muted-foreground">
              把 <span className="coord text-foreground">.pmtiles</span> 文件放进{' '}
              <span className="coord text-foreground">{mapsDir}</span>，再点「刷新」。进入任务时会自动选用对应战区的地图包。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {canOpenMapsDir && (
              <Button variant="outline" size="sm" onClick={() => void handleOpenMapsDir()}>
                <FolderOpen className="size-3.5" />
                打开文件夹
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={!backendOnline || rescanning}
              onClick={() => void handleRescan()}
              title="重新扫描地图文件夹，无需重启"
            >
              <RefreshCw className={cn('size-3.5', rescanning && 'animate-spin')} />
              {rescanning ? '扫描中…' : '刷新'}
            </Button>
          </div>
        </header>

        <label className="flex cursor-pointer items-center justify-between gap-4 border-b px-3.5 py-3">
          <span className="min-w-0">
            <span className="block text-[13px] font-bold">只用本地地图</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              开启后不再联网下载地图，只显示地图包和已经缓存的部分。
            </span>
          </span>
          <Switch
            checked={mapPackCatalog.offlinePackOnly}
            onCheckedChange={(checked) => void handleToggleOfflinePackOnly(checked)}
            aria-label="只用本地地图"
          />
        </label>

        {packFeedback && (
          <div role="status" className="border-b bg-caution/8 px-3.5 py-2 text-xs text-caution">
            {packFeedback}
          </div>
        )}

        <ul className="divide-y">
          {theaters.map((t) => {
            const theaterPacks = mapPackCatalog.packs.filter(
              (p) => p.theaterIds.includes(t.id) || p.theaterIds.includes('global')
            );
            const theaterBasePacks = theaterPacks.filter((p) => getPackRole(p) === 'base');
            const theaterOverlayPacks = theaterPacks.filter((p) => getPackRole(p) === 'overlay');
            const hasAnyPack = theaterPacks.length > 0;
            return (
              <li key={t.id} className="px-3.5 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[13px] font-bold">
                    {t.nameZh}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {t.name}，{t.airfields.length} 个机场
                    </span>
                  </span>
                  {hasAnyPack ? (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-ok">
                      <ShieldCheck className="size-3.5" />
                      底图 {theaterBasePacks.length} · 高清 {theaterOverlayPacks.length}
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-caution">未安装</span>
                  )}
                </div>

                <dl className="mt-2.5 flex flex-col gap-1.5">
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
                      <div key={layer} className="grid grid-cols-[4.5rem_1fr] items-start gap-2">
                        <dt className="pt-1.5 text-xs text-muted-foreground">{label}</dt>
                        <dd className="flex min-w-0 flex-col gap-1.5">
                          {baseCandidates.length > 0 ? (
                            <Select
                              value={active?.id ?? baseCandidates[0].id}
                              onValueChange={(val) => void onSelectMapPack(t.id, layer, val || null)}
                            >
                              <SelectTrigger size="sm" className="w-full min-w-0">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {baseCandidates.map((p) => (
                                  <SelectItem key={p.id} value={p.id}>
                                    {p.name} · {formatSchemaBadge(p)} · Z{p.minZoom}–Z{p.maxZoom} ·{' '}
                                    {formatMb(p.sizeBytes)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <span className="pt-1.5 text-xs text-muted-foreground/70">未安装</span>
                          )}

                          {overlayCandidates.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {overlayCandidates.map((ov) => {
                                const enabled = activeOverlayIds.has(ov.id);
                                return (
                                  <button
                                    key={ov.id}
                                    type="button"
                                    role="switch"
                                    aria-checked={enabled}
                                    onClick={() => void onToggleOverlayPack(t.id, layer, ov.id, !enabled)}
                                    className={cn(
                                      'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[4px] border px-2 text-xs font-bold transition-colors',
                                      enabled
                                        ? 'border-sel/50 bg-sel/12 text-sel'
                                        : 'border-input text-muted-foreground hover:bg-accent hover:text-foreground'
                                    )}
                                    title={`${enabled ? '停用' : '启用'}高清包 ${ov.filename}`}
                                  >
                                    <Layers className="size-3.5" />
                                    {ov.name}
                                    <span className="font-normal opacity-75">
                                      Z{ov.minZoom}–{ov.maxZoom} · {formatMb(ov.sizeBytes)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </li>
            );
          })}
        </ul>

        <div className="border-t px-3.5 py-3">
          {mapPackCatalog.packs.length > 0 ? (
            <>
              <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-bold">已安装 {mapPackCatalog.packs.length} 个文件</span>
                <span className="mono">{formatMb(totalPackBytes)}</span>
              </div>
              <ul className="flex flex-col">
                {mapPackCatalog.packs.map((pack) => {
                  const role = getPackRole(pack);
                  return (
                    <li
                      key={pack.id}
                      className="flex min-h-11 items-center justify-between gap-3 border-b border-border/60 py-1.5 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="coord text-xs font-bold break-all">{pack.filename}</span>
                          <span className={cn('text-2xs font-bold', role === 'overlay' ? 'text-sel' : 'text-muted-foreground')}>
                            {role === 'overlay' ? '高清' : '底图'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-2xs text-muted-foreground">
                          {formatSchemaBadge(pack)} · Z{pack.minZoom}–Z{pack.maxZoom} · {formatMb(pack.sizeBytes)} ·{' '}
                          {pack.theaterIds.join(', ')}
                        </div>
                      </div>
                      {mapPacksApiSupported && (
                        <div className="flex shrink-0 items-center gap-1">
                          {confirmDeleteName === pack.filename ? (
                            <>
                              <Button variant="destructive" size="xs" onClick={() => void handleDeletePack(pack.filename)}>
                                删除文件
                              </Button>
                              <Button variant="outline" size="xs" onClick={() => setConfirmDeleteName(null)}>
                                取消
                              </Button>
                            </>
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="text-muted-foreground hover:text-warn"
                              aria-label={`删除 ${pack.filename}`}
                              title="删除这个地图包"
                              onClick={() => setConfirmDeleteName(pack.filename)}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="text-xs leading-relaxed text-muted-foreground">
              <span className="font-bold text-foreground">还没有地图包。</span>
              {canOpenMapsDir ? '点「打开文件夹」放入 .pmtiles 文件，' : `把 .pmtiles 文件放进 ${mapsDir}，`}
              或展开下方「高级」查看制作方法。
            </p>
          )}
        </div>
      </section>

      {/* Offline lock */}
      <section className="panel flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
        <div className="flex min-w-0 items-start gap-2.5">
          {offlineLock.locked ? (
            <Lock className="mt-0.5 size-4 shrink-0 text-caution" />
          ) : (
            <Unlock className="mt-0.5 size-4 shrink-0 text-ok" />
          )}
          <div className="min-w-0">
            <h2 className="panel-title">
              离线锁
              <span className={cn('ml-2 text-xs', offlineLock.locked ? 'text-caution' : 'text-ok')}>
                {offlineLock.reason === 'AIRBORNE_AUTO_LOCK'
                  ? '空中自动开启'
                  : offlineLock.reason === 'MANUAL_LOCK'
                    ? '已手动开启'
                    : '未开启'}
              </span>
            </h2>
            <p className="mt-1 max-w-[60ch] text-xs leading-relaxed text-muted-foreground">
              {offlineLock.isAirborne
                ? '飞机已离地，地图只从本地读取，着陆后自动解除。'
                : '开启后地图只从本地读取。起飞时会自动开启，着陆后解除。'}
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={offlineLock.isAirborne}
          onClick={() => void onSetManualLock(!offlineLock.manualLocked)}
        >
          {offlineLock.isAirborne ? '空中无法关闭' : offlineLock.manualLocked ? '关闭离线锁' : '开启离线锁'}
        </Button>
      </section>

      {/* Advanced: building packs and the legacy online tile cache */}
      <section className="panel">
        <Collapsible open={showLegacyPrefetch} onOpenChange={setShowLegacyPrefetch}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left outline-none focus-visible:bg-accent"
            >
              <span className="inline-flex items-center gap-1.5 panel-title">
                {showLegacyPrefetch ? (
                  <ChevronDown className="size-4 text-muted-foreground" />
                ) : (
                  <ChevronRight className="size-4 text-muted-foreground" />
                )}
                高级：制作地图包与在线缓存
              </span>
              <span className="mono text-xs text-muted-foreground">
                缓存 {coverage.totalTiles.toLocaleString()} 块 · {formatMb(coverage.totalBytes)}
              </span>
            </button>
          </CollapsibleTrigger>

          <CollapsibleContent>
            <div className="flex flex-col gap-4 border-t px-3.5 py-3">
              <div>
                <h3 className="text-xs font-bold">制作机场高清包</h3>
                <p className="mt-1 text-xs text-muted-foreground">在源码目录的命令行中运行：</p>
                <ul className="mt-2 flex flex-col gap-2">
                  {theaters.map((t) => {
                    const hdTileEst = estimateAirfieldHdTileCount(t.airfields);
                    const hdMbEst = ((hdTileEst * 14) / 1024).toFixed(0);
                    return (
                      <li key={t.id} className="rounded-[4px] border bg-glass px-2.5 py-2">
                        <div className="text-2xs text-muted-foreground">
                          {t.nameZh}：{t.airfields.length} 个机场，Z12–Z15，约 {hdTileEst.toLocaleString()} 块 / {hdMbEst} MB
                        </div>
                        <code className="coord mt-1 block text-xs break-all text-foreground select-text">
                          npm run pack-map -- --theater={t.id} --source=satellite --preset=airfields-hd
                        </code>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="border-t pt-3">
                <h3 className="text-xs font-bold">在线缓存（备用）</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  没有地图包时，可以提前把在线地图下载到本地缓存。关闭「只用本地地图」和离线锁后可用。
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Tabs value={selectedSource} onValueChange={(v) => setSelectedSource(v as TileSourceId)}>
                    <TabsList>
                      <TabsTrigger value="satellite">卫星</TabsTrigger>
                      <TabsTrigger value="topo">地形</TabsTrigger>
                      <TabsTrigger value="dark">暗色</TabsTrigger>
                    </TabsList>
                  </Tabs>
                  <Tabs
                    value={zoomPresetId}
                    onValueChange={(v) => setZoomPresetId(v as (typeof ZOOM_PRESETS)[number]['id'])}
                  >
                    <TabsList>
                      {ZOOM_PRESETS.map((zp) => (
                        <TabsTrigger key={zp.id} value={zp.id}>
                          {zp.label}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </div>
              </div>

              {prefetchFeedback && (
                <div role="status" className="text-xs text-caution">
                  {prefetchFeedback}
                </div>
              )}

              {isRunning && prefetch && (
                <div className="flex flex-col gap-2 rounded-[5px] border border-sel/40 bg-glass p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">
                      正在下载 {prefetch.presetName ?? prefetch.source}
                      <span className="mono ml-2 text-sel">{prefetchPct}%</span>
                    </span>
                    <Button variant="outline" size="xs" onClick={() => void onCancelPrefetch()}>
                      <XCircle className="size-3" />
                      停止
                    </Button>
                  </div>
                  <Progress value={prefetchPct} indicatorClassName="bg-sel" />
                  <div className="mono text-2xs text-muted-foreground">
                    完成 {prefetch.completedTiles} · 已有 {prefetch.skippedCachedTiles} · 失败 {prefetch.failedTiles} / 共{' '}
                    {prefetch.totalTiles} 块（{formatMb(prefetch.bytesDownloaded)}）
                  </div>
                </div>
              )}

              <ul className="flex flex-col">
                {theaters.map((t) => {
                  const tileEst = estimateTileCount(t.bbox, zoomPreset.minZoom, zoomPreset.maxZoom);
                  const mbEst = ((tileEst * 24) / 1024).toFixed(1);
                  const readiness = coverage.theaterReadiness.find(
                    (r) => r.theaterId === t.id && r.source === selectedSource
                  );
                  return (
                    <li
                      key={t.id}
                      className="flex min-h-12 items-center justify-between gap-3 border-b border-border/60 py-2"
                    >
                      <div>
                        <div className="text-xs font-bold">
                          {t.nameZh}
                          <span className={cn('ml-2 text-2xs', readiness?.ready ? 'text-ok' : 'text-muted-foreground')}>
                            {readiness?.ready ? '已缓存' : '未完整缓存'}
                          </span>
                        </div>
                        <div className="mono mt-0.5 text-2xs text-muted-foreground">
                          约 {tileEst.toLocaleString()} 块，{mbEst} MB
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={prefetchDisabled}
                        onClick={() => void triggerPrefetch(t.bbox, `${t.nameZh} ${selectedSource}`)}
                      >
                        <Download className="size-3.5" />
                        下载
                      </Button>
                    </li>
                  );
                })}

                {viewportBbox && (
                  <li className="flex min-h-12 items-center justify-between gap-3 py-2">
                    <div>
                      <div className="text-xs font-bold">当前地图范围</div>
                      <div className="mono mt-0.5 text-2xs text-muted-foreground">
                        约 {estimateTileCount(viewportBbox, zoomPreset.minZoom, zoomPreset.maxZoom).toLocaleString()} 块
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={prefetchDisabled}
                      onClick={() => void triggerPrefetch(viewportBbox, `当前视口 ${selectedSource}`)}
                    >
                      <Download className="size-3.5" />
                      下载
                    </Button>
                  </li>
                )}
              </ul>

              <dl className="grid grid-cols-2 gap-3 border-t pt-3 @[460px]/main:grid-cols-3">
                {coverage.bySource.map((s) => (
                  <div key={s.source}>
                    <dt className="text-2xs text-muted-foreground">{s.source.toUpperCase()} 缓存</dt>
                    <dd className="mono mt-0.5 text-xs font-bold">
                      {s.tileCount.toLocaleString()} 块 · {formatMb(s.sizeBytes)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </section>
    </div>
  );
}
