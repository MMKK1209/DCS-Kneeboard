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
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@/components/ui/card';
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
import { Separator } from '@/components/ui/separator';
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

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
      {/* Primary Card: Pre-Mission Offline PMTiles Map Packs */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5">
            <Package className="size-4 text-sky-400" />
            离线地图包（游戏前备好 · 进任务秒开）
          </CardTitle>
          <CardDescription>
            在开启 DCS 之前将制作好的单文件 <span className="mono text-foreground">.pmtiles</span>{' '}
            离线包放入 <span className="mono text-sky-300">{mapPackCatalog.mapsDirHint || 'data/maps'}/</span>{' '}
            并点击刷新。进入任务时会自动优先加载对应战区的本地离线包，无需在跑道等待临时缓存。
          </CardDescription>
          <CardAction>
            <div className="flex items-center gap-1.5">
              {canOpenMapsDir && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleOpenMapsDir()}
                  title="打开 data/maps 目录以拖放 .pmtiles 离线包"
                >
                  <FolderOpen className="size-3.5" />
                  打开目录
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={!backendOnline || rescanning}
                onClick={() => void handleRescan()}
                title="热扫描 data/maps/*.pmtiles，无需重启后端"
              >
                <RefreshCw className={cn('size-3.5', rescanning && 'animate-spin')} />
                {rescanning ? '扫描中…' : '刷新目录'}
              </Button>
            </div>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {/* Pure Offline Pack Mode Switch Row */}
          <div
            className={cn(
              'flex items-center justify-between gap-3 rounded-lg border bg-background/70 px-3 py-2.5 transition-colors',
              mapPackCatalog.offlinePackOnly ? 'border-emerald-500/45' : 'border-border'
            )}
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-foreground">
                纯离线包模式（游戏内永不联网拉图）
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                开启后仅读取本地 `.pmtiles` 离线包与已有缓存，彻底杜绝游戏内联网等待。
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Badge variant={mapPackCatalog.offlinePackOnly ? 'success' : 'warning'}>
                {mapPackCatalog.offlinePackOnly ? '已开启' : '未开启'}
              </Badge>
              <Switch
                checked={mapPackCatalog.offlinePackOnly}
                onCheckedChange={(checked) => void handleToggleOfflinePackOnly(checked)}
                aria-label="切换纯离线包模式"
              />
            </div>
          </div>

          {packFeedback && (
            <div
              role="status"
              className="rounded-md border border-amber-500/35 bg-amber-500/12 px-2.5 py-1.5 text-[11px] text-amber-300"
            >
              {packFeedback}
            </div>
          )}

          {/* Per-Theater Map Pack Readiness, Base Selection & HD Overlay Toggles */}
          <div className="flex flex-col gap-2">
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
                <div
                  key={t.id}
                  className="flex flex-col gap-2 rounded-lg border bg-background/60 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {t.nameZh} ({t.name}) ·{' '}
                      <span className="mono font-normal text-muted-foreground">
                        {t.airfields.length} 机场
                      </span>
                    </span>
                    {hasAnyPack ? (
                      <Badge variant="success">
                        <ShieldCheck className="size-3" />
                        已就绪 (底图 {theaterBasePacks.length} / 高清 {theaterOverlayPacks.length})
                      </Badge>
                    ) : (
                      <Badge variant="warning">未安装离线包</Badge>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    {LAYER_META.map(({ id: layer, label }) => {
                      const baseCandidates = theaterBasePacks.filter((p) => p.layerKind === layer);
                      const overlayCandidates = theaterOverlayPacks.filter(
                        (p) => p.layerKind === layer
                      );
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
                        <div key={layer} className="flex flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="w-14 shrink-0 text-[11px] font-medium text-muted-foreground">
                              {label}
                            </span>
                            {baseCandidates.length > 0 ? (
                              <Select
                                value={active?.id ?? baseCandidates[0].id}
                                onValueChange={(val) => void onSelectMapPack(t.id, layer, val || null)}
                              >
                                <SelectTrigger size="sm" className="min-w-0 flex-1 text-[11px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {baseCandidates.map((p) => (
                                    <SelectItem key={p.id} value={p.id}>
                                      {p.name} · {formatSchemaBadge(p)} · Z{p.minZoom}–Z{p.maxZoom}{' '}
                                      · {formatMb(p.sizeBytes)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              <span className="text-[11px] text-muted-foreground/75">
                                未检测到全战区底图包
                              </span>
                            )}
                          </div>

                          {overlayCandidates.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pl-16">
                              {overlayCandidates.map((ov) => {
                                const enabled = activeOverlayIds.has(ov.id);
                                return (
                                  <Button
                                    key={ov.id}
                                    variant={enabled ? 'secondary' : 'outline'}
                                    size="xs"
                                    onClick={() =>
                                      void onToggleOverlayPack(t.id, layer, ov.id, !enabled)
                                    }
                                    className={cn(
                                      'h-6 text-[10px]',
                                      enabled &&
                                        'border-sky-500/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                                    )}
                                    title={`点击${enabled ? '停用' : '启用'}高清叠加包：${ov.filename}`}
                                  >
                                    <Layers className="size-3" />
                                    <span>
                                      {ov.name} (Z{ov.minZoom}–Z{ov.maxZoom} ·{' '}
                                      {formatMb(ov.sizeBytes)})
                                    </span>
                                  </Button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {theaterOverlayPacks.length === 0 && (
                    <div className="mono pt-1 text-[10px] leading-relaxed text-muted-foreground">
                      机场高清叠加包（{t.airfields.length} 机场 Z12–Z15，约{' '}
                      {hdTileEst.toLocaleString()} 块 / ~{hdMbEst} MB）：
                      <span className="text-sky-300">
                        {' '}
                        npm run pack-map -- --theater={t.id} --source=satellite --preset=airfields-hd
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <Separator />

          {/* Installed PMTiles Archive List */}
          {mapPackCatalog.packs.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>已安装离线包清单（{mapPackCatalog.packs.length} 个）</span>
                <span className="mono">共 {formatMb(totalPackBytes)}</span>
              </div>
              {mapPackCatalog.packs.map((pack) => {
                const role = getPackRole(pack);
                return (
                  <div
                    key={pack.id}
                    className="flex items-center justify-between gap-2.5 rounded-lg border bg-background/60 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium break-all text-foreground">
                          {pack.filename}
                        </span>
                        <Badge variant={role === 'overlay' ? 'info' : 'success'} className="text-[10px]">
                          {role === 'overlay' ? '高清叠加' : '全战区底图'}
                        </Badge>
                      </div>
                      <div className="mono mt-0.5 text-[10px] text-muted-foreground">
                        {formatSchemaBadge(pack)} · Z{pack.minZoom}–Z{pack.maxZoom} ·{' '}
                        {formatMb(pack.sizeBytes)} · 覆盖: {pack.theaterIds.join(', ')}
                      </div>
                    </div>
                    {mapPacksApiSupported && (
                      <div className="flex shrink-0 items-center gap-1">
                        {confirmDeleteName === pack.filename ? (
                          <>
                            <Button
                              variant="destructive"
                              size="xs"
                              onClick={() => void handleDeletePack(pack.filename)}
                            >
                              确认删除
                            </Button>
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => setConfirmDeleteName(null)}
                            >
                              取消
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            title="删除此离线包"
                            aria-label={`删除 ${pack.filename}`}
                            onClick={() => setConfirmDeleteName(pack.filename)}
                          >
                            <Trash2 className="size-3.5 text-muted-foreground hover:text-red-400" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed bg-background/50 p-3 text-[11px] leading-relaxed text-muted-foreground">
              <strong className="text-foreground">尚未检测到离线地图包：</strong>
              游戏前可在命令行运行打包脚本（如 <span className="mono text-sky-300">npm run pack-map</span>
              ）或将切好的高加索/西奈 <span className="mono text-sky-300">.pmtiles</span> 直接放入{' '}
              <span className="mono text-sky-300">data/maps/</span>，点击上方「刷新目录」即可生效。
            </div>
          )}
        </CardContent>
      </Card>

      {/* Secondary Card: Airborne Offline Lock Status */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5">
            {offlineLock.locked ? (
              <Lock className="size-4 text-amber-400" />
            ) : (
              <Unlock className="size-4 text-emerald-400" />
            )}
            作战断网锁（升空零外网保护）
          </CardTitle>
          <CardDescription>
            {offlineLock.isAirborne
              ? '当前飞机已处于空中状态（AGL > 15m 且 TAS > 80 kts），后端瓦片代理已熔断一切外网请求，仅从本地离线包或磁盘缓存读取底图。'
              : '地面整备阶段可随时提前手动锁死离线；起飞离地后系统会自动切入空中离线锁。'}
          </CardDescription>
          <CardAction>
            <Badge variant={offlineLock.locked ? 'warning' : 'success'}>
              {offlineLock.reason === 'AIRBORNE_AUTO_LOCK'
                ? '空中自动锁定'
                : offlineLock.reason === 'MANUAL_LOCK'
                  ? '手动锁定离线'
                  : '地面整备在线'}
            </Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <Button
            variant="outline"
            size="sm"
            disabled={offlineLock.isAirborne}
            onClick={() => void onSetManualLock(!offlineLock.manualLocked)}
          >
            {offlineLock.manualLocked ? (
              <Unlock className="size-3.5" />
            ) : (
              <Lock className="size-3.5" />
            )}
            {offlineLock.isAirborne
              ? '空中状态禁止解除离线锁'
              : offlineLock.manualLocked
                ? '解除手动离线锁'
                : '立即手动锁定为纯离线模式'}
          </Button>
        </CardContent>
      </Card>

      {/* Collapsible Backup Card: Legacy Tile-Cache Prefetch */}
      <Card>
        <Collapsible open={showLegacyPrefetch} onOpenChange={setShowLegacyPrefetch}>
          <CardHeader className="pb-0">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center justify-between gap-2 text-left outline-none"
              >
                <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold">
                  {showLegacyPrefetch ? (
                    <ChevronDown className="size-4 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-4 text-muted-foreground" />
                  )}
                  <HardDrive className="size-3.5 text-emerald-400" />
                  <span>传统碎瓦片在线预缓存与磁盘缓存概览（备用）</span>
                </span>
                <span className="mono text-[11px] text-muted-foreground">
                  {coverage.totalTiles.toLocaleString()} 块 · {formatMb(coverage.totalBytes)}
                </span>
              </button>
            </CollapsibleTrigger>
          </CardHeader>

          <CollapsibleContent>
            <CardContent className="flex flex-col gap-3 pt-3">
              <div className="flex flex-wrap gap-2">
                <Tabs
                  value={selectedSource}
                  onValueChange={(v) => setSelectedSource(v as TileSourceId)}
                >
                  <TabsList>
                    <TabsTrigger value="satellite">卫星图</TabsTrigger>
                    <TabsTrigger value="topo">地形图</TabsTrigger>
                    <TabsTrigger value="dark">深色图</TabsTrigger>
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

              {prefetchFeedback && (
                <div
                  role="status"
                  className="rounded-md border border-amber-500/35 bg-amber-500/12 px-2.5 py-1.5 text-[11px] text-amber-300"
                >
                  {prefetchFeedback}
                </div>
              )}

              {isRunning && prefetch && (
                <div className="flex flex-col gap-2 rounded-lg border border-sky-500/40 bg-background/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">
                      正在预下载：{prefetch.presetName ?? prefetch.source} ({prefetchPct}%)
                    </span>
                    <Button
                      variant="destructive"
                      size="xs"
                      onClick={() => void onCancelPrefetch()}
                    >
                      <XCircle className="size-3" />
                      取消
                    </Button>
                  </div>
                  <Progress value={prefetchPct} indicatorClassName="bg-sky-400" />
                  <div className="mono text-[11px] text-muted-foreground">
                    已完成 {prefetch.completedTiles} · 跳过已缓存 {prefetch.skippedCachedTiles} · 失败{' '}
                    {prefetch.failedTiles} / 共 {prefetch.totalTiles} 块（
                    {formatMb(prefetch.bytesDownloaded)}）
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2">
                {theaters.map((t) => {
                  const tileEst = estimateTileCount(t.bbox, zoomPreset.minZoom, zoomPreset.maxZoom);
                  const mbEst = ((tileEst * 24) / 1024).toFixed(1);
                  const readiness = coverage.theaterReadiness.find(
                    (r) => r.theaterId === t.id && r.source === selectedSource
                  );
                  return (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2.5 rounded-lg border bg-background/60 px-3 py-2.5"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                          <span>
                            {t.nameZh} ({t.name})
                          </span>
                          {readiness?.ready ? (
                            <Badge variant="success">
                              <ShieldCheck className="size-3" /> 已缓存
                            </Badge>
                          ) : (
                            <Badge variant="warning">未完整缓存</Badge>
                          )}
                        </div>
                        <div className="mono mt-0.5 text-[11px] text-muted-foreground">
                          约 {tileEst.toLocaleString()} 瓦片 · 预计 ~{mbEst} MB
                        </div>
                      </div>
                      <Button
                        variant="default"
                        size="sm"
                        disabled={
                          !backendOnline ||
                          offlineLock.locked ||
                          mapPackCatalog.offlinePackOnly ||
                          isRunning
                        }
                        onClick={() => void triggerPrefetch(t.bbox, `${t.nameZh} ${selectedSource}`)}
                      >
                        <Download className="size-3.5" />
                        预缓存
                      </Button>
                    </div>
                  );
                })}

                {viewportBbox && (
                  <div className="flex items-center justify-between gap-2.5 rounded-lg border border-dashed bg-background/60 px-3 py-2.5">
                    <div>
                      <div className="text-xs font-semibold">当前地图视野范围</div>
                      <div className="mono mt-0.5 text-[11px] text-muted-foreground">
                        约{' '}
                        {estimateTileCount(
                          viewportBbox,
                          zoomPreset.minZoom,
                          zoomPreset.maxZoom
                        ).toLocaleString()}{' '}
                        瓦片
                      </div>
                    </div>
                    <Button
                      variant="default"
                      size="sm"
                      disabled={
                        !backendOnline ||
                        offlineLock.locked ||
                        mapPackCatalog.offlinePackOnly ||
                        isRunning
                      }
                      onClick={() => void triggerPrefetch(viewportBbox, `当前视口 ${selectedSource}`)}
                    >
                      <Download className="size-3.5" />
                      缓存当前视口
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {coverage.bySource.map((s) => (
                  <div key={s.source} className="rounded-lg border bg-background/60 px-2.5 py-2">
                    <div className="text-[10px] text-muted-foreground">
                      {s.source.toUpperCase()} 碎瓦片缓存
                    </div>
                    <div className="mono mt-0.5 text-xs font-semibold">
                      {s.tileCount.toLocaleString()} 块 · {formatMb(s.sizeBytes)}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </CollapsibleContent>
        </Collapsible>
      </Card>
    </div>
  );
}
