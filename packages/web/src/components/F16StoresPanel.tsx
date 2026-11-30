import {
  F16_STATION_LAYOUT,
  formatDurationHm,
  kgToLbs,
  type PayloadAndFuelState,
  type StationItem
} from '@dcs-efb/shared';
import { Flame, Fuel, Minus, Plus, ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';

interface F16StoresPanelProps {
  stores: PayloadAndFuelState | null;
  bingoLbs: number;
  onChangeBingoLbs: (lbs: number) => void;
}

const STATION_COORDS: Record<number, { x: number; y: number }> = {
  1: { x: 26, y: 150 },
  2: { x: 64, y: 146 },
  3: { x: 96, y: 140 },
  4: { x: 128, y: 134 },
  5: { x: 180, y: 162 },
  6: { x: 232, y: 134 },
  7: { x: 264, y: 140 },
  8: { x: 296, y: 146 },
  9: { x: 334, y: 150 },
  10: { x: 148, y: 92 },
  11: { x: 212, y: 92 }
};

function categoryColor(cat: StationItem['category'], selected: boolean): string {
  if (selected) return '#f59e0b';
  switch (cat) {
    case 'aa':
      return '#38bdf8';
    case 'sead':
      return '#f59e0b';
    case 'ag':
      return '#fb7185';
    case 'tank':
      return '#60a5fa';
    case 'pod':
      return '#22c55e';
    default:
      return '#52525b';
  }
}

function categoryBorderClass(cat: StationItem['category']): string {
  switch (cat) {
    case 'aa':
      return 'border-l-sky-400';
    case 'sead':
      return 'border-l-amber-400';
    case 'ag':
      return 'border-l-rose-400';
    case 'tank':
      return 'border-l-blue-400';
    case 'pod':
      return 'border-l-emerald-400';
    default:
      return 'border-l-zinc-700 opacity-60';
  }
}

export function F16StoresPanel({ stores, bingoLbs, onChangeBingoLbs }: F16StoresPanelProps) {
  if (!stores) {
    return (
      <div className="flex-1 overflow-y-auto p-3.5">
        <Card className="py-10 text-center">
          <CardContent className="text-xs text-muted-foreground">
            正在等待 F-16C 挂载与燃油遥测数据…（若在联机服，请确认服务器允许自机导出）
          </CardContent>
        </Card>
      </div>
    );
  }

  const internalLbs = Math.round(kgToLbs(stores.fuelInternalKg));
  const externalLbs = Math.round(kgToLbs(stores.fuelExternalKg));
  const totalLbs = internalLbs + externalLbs;
  const maxRefLbs = 12000;
  const fuelRatio = Math.min(100, (totalLbs / maxRefLbs) * 100);
  const fuelFlowPph = Math.round(kgToLbs(stores.fuelFlowKgPerSec) * 3600);
  const playtimeSec =
    stores.fuelFlowKgPerSec > 0.02
      ? Math.round((stores.fuelInternalKg + stores.fuelExternalKg) / stores.fuelFlowKgPerSec)
      : null;

  const isBingo = totalLbs <= bingoLbs;
  const isCriticalFuel = totalLbs <= 1200;
  const gunRatio = Math.min(100, (stores.cannonShells / Math.max(1, stores.cannonMaxShells)) * 100);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
      <div className="grid grid-cols-1 gap-3 @[680px]/main:grid-cols-[1.25fr_0.9fr]">
        {/* Left: Top-Down F-16CM Block 50 11-Station Diagram */}
        <Card>
          <CardHeader>
            <CardTitle>F-16CM Block 50 挂载拓扑（SMS）</CardTitle>
            <CardAction>
              <Badge variant={stores.currentStation > 0 ? 'warning' : 'secondary'} className="mono">
                {stores.currentStation > 0 ? `选中挂架 #${stores.currentStation}` : '未选中武器站'}
              </Badge>
            </CardAction>
          </CardHeader>

          <CardContent className="flex flex-col gap-3">
            <svg viewBox="0 0 360 236" className="block max-h-[240px] w-full">
              <g fill="#18181b" stroke="#3f3f46" strokeWidth="1.4">
                <path d="M180 12 L192 52 L195 102 L195 186 L188 212 L172 212 L165 186 L165 102 L168 52 Z" />
                <path d="M165 102 L34 148 L34 166 L165 162 Z" />
                <path d="M195 102 L326 148 L326 166 L195 162 Z" />
                <path d="M168 186 L112 212 L112 222 L168 208 Z" />
                <path d="M192 186 L248 212 L248 222 L192 208 Z" />
                <ellipse cx="180" cy="68" rx="7" ry="18" fill="#1e293b" stroke="#38bdf8" strokeOpacity="0.45" />
              </g>

              {stores.stations.map((st) => {
                const pos = STATION_COORDS[st.stationIndex];
                const meta = F16_STATION_LAYOUT.find((m) => m.stationIndex === st.stationIndex);
                if (!pos || !meta) return null;
                const col = categoryColor(st.category, st.isSelected);
                return (
                  <g key={st.stationIndex}>
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={st.isSelected ? 10 : 8}
                      fill={st.category === 'empty' ? '#09090b' : '#18181b'}
                      stroke={col}
                      strokeWidth={st.isSelected ? 2.4 : 1.6}
                    />
                    <text
                      x={pos.x}
                      y={pos.y + 3.5}
                      textAnchor="middle"
                      fill={st.category === 'empty' ? '#71717a' : '#fafafa'}
                      fontSize="9"
                      fontWeight="700"
                      fontFamily="Consolas, monospace"
                    >
                      {meta.code}
                    </text>
                    {st.category !== 'empty' && (
                      <text
                        x={pos.x}
                        y={st.stationIndex >= 10 ? pos.y - 13 : pos.y + 21}
                        textAnchor="middle"
                        fill={col}
                        fontSize="8"
                        fontWeight="600"
                        fontFamily="Consolas, monospace"
                      >
                        {st.count > 1 ? `${st.count}×` : ''}
                        {st.shortLabel.slice(0, 8)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            <div className="grid grid-cols-3 gap-1.5">
              {stores.stations.map((st) => {
                const meta = F16_STATION_LAYOUT.find((m) => m.stationIndex === st.stationIndex);
                return (
                  <div
                    key={st.stationIndex}
                    className={cn(
                      'flex flex-col gap-0.5 rounded-lg border border-l-[3px] bg-background/70 px-2 py-1.5 transition-colors',
                      categoryBorderClass(st.category),
                      st.isSelected && 'border-amber-500/70 bg-amber-500/10'
                    )}
                  >
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span className="mono font-semibold">STA {meta?.code}</span>
                      <span className="truncate">{meta?.label}</span>
                    </div>
                    <div className="mono truncate text-xs font-semibold text-foreground">
                      {st.category === 'empty'
                        ? '—'
                        : `${st.shortLabel}${st.count > 1 ? ` ×${st.count}` : ''}`}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Right: Fuel (LBS) + Bingo + Gun + Countermeasures */}
        <div className="flex flex-col gap-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Fuel className="size-4 text-sky-400" />
                燃油与留空续航（LBS）
              </CardTitle>
              {isBingo && (
                <CardAction>
                  <Badge variant={isCriticalFuel ? 'danger' : 'warning'}>
                    {isCriticalFuel ? '油量危急' : 'BINGO 返航'}
                  </Badge>
                </CardAction>
              )}
            </CardHeader>

            <CardContent className="flex flex-col gap-3">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <div
                    className={cn(
                      'mono text-[28px] leading-none font-bold tracking-tight',
                      isCriticalFuel
                        ? 'text-red-400'
                        : isBingo
                          ? 'text-amber-400'
                          : 'text-foreground'
                    )}
                  >
                    {totalLbs.toLocaleString()}
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">总剩余油量 (LBS)</div>
                </div>
                <div className="text-right">
                  <div className="mono text-[22px] leading-none font-bold text-sky-400">
                    {formatDurationHm(playtimeSec)}
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">预计续航 PLAYTIME</div>
                </div>
              </div>

              <Progress
                value={fuelRatio}
                indicatorClassName={
                  isCriticalFuel ? 'bg-red-500' : isBingo ? 'bg-amber-500' : 'bg-sky-400'
                }
              />

              <div className="grid grid-cols-2 gap-1.5">
                <div className="rounded-lg border bg-background/60 px-2.5 py-2">
                  <div className="text-[10px] text-muted-foreground">内油 INTERNAL</div>
                  <div className="mono mt-0.5 text-xs font-semibold">{internalLbs.toLocaleString()} LBS</div>
                </div>
                <div className="rounded-lg border bg-background/60 px-2.5 py-2">
                  <div className="text-[10px] text-muted-foreground">外油 EXTERNAL</div>
                  <div className="mono mt-0.5 text-xs font-semibold">{externalLbs.toLocaleString()} LBS</div>
                </div>
                <div className="rounded-lg border bg-background/60 px-2.5 py-2">
                  <div className="text-[10px] text-muted-foreground">瞬时油耗 FF</div>
                  <div className="mono mt-0.5 text-xs font-semibold">{fuelFlowPph.toLocaleString()} PPH</div>
                </div>
                <div className="rounded-lg border bg-background/60 px-2.5 py-2">
                  <div className="text-[10px] text-muted-foreground">BINGO 警戒线</div>
                  <div className="mt-1 flex items-center justify-between gap-1">
                    <Button
                      variant="outline"
                      size="icon-xs"
                      className="size-5"
                      onClick={() => onChangeBingoLbs(bingoLbs - 200)}
                      aria-label="降低 Bingo 告警油量"
                    >
                      <Minus className="size-3" />
                    </Button>
                    <span className="mono text-xs font-bold text-amber-400">{bingoLbs}</span>
                    <Button
                      variant="outline"
                      size="icon-xs"
                      className="size-5"
                      onClick={() => onChangeBingoLbs(bingoLbs + 200)}
                      aria-label="提高 Bingo 告警油量"
                    >
                      <Plus className="size-3" />
                    </Button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Flame className="size-4 text-amber-400" />
                M61A1 20mm 机炮
              </CardTitle>
              <CardAction>
                <span className="mono text-sm font-bold">
                  {stores.cannonShells} / {stores.cannonMaxShells}
                </span>
              </CardAction>
            </CardHeader>
            <CardContent>
              <Progress
                value={gunRatio}
                indicatorClassName={stores.cannonShells < 100 ? 'bg-amber-500' : 'bg-emerald-500'}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <ShieldAlert className="size-4 text-emerald-400" />
                电子对抗 CMDS 余量
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-1.5">
                <div className="rounded-lg border bg-background/60 px-2.5 py-2">
                  <div className="text-[10px] text-muted-foreground">箔条 CHAFF</div>
                  <div
                    className={cn(
                      'mono mt-0.5 text-[22px] leading-tight font-bold',
                      stores.chaff <= 10 ? 'text-red-400' : 'text-sky-400'
                    )}
                  >
                    {stores.chaff}
                  </div>
                </div>
                <div className="rounded-lg border bg-background/60 px-2.5 py-2">
                  <div className="text-[10px] text-muted-foreground">热焰弹 FLARE</div>
                  <div
                    className={cn(
                      'mono mt-0.5 text-[22px] leading-tight font-bold',
                      stores.flare <= 10 ? 'text-red-400' : 'text-amber-400'
                    )}
                  >
                    {stores.flare}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
