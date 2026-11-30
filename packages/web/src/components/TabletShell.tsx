import { useEffect, useState, type ReactNode } from 'react';
import type { DcsConnectionState, OfflineLockState, TheaterInfo } from '@dcs-efb/shared';
import {
  BookOpen,
  Crosshair,
  EyeOff,
  HardDrive,
  Lock,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  PlaneTakeoff,
  Smartphone,
  Unlock,
  X
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';

export type MainTab = 'map' | 'sms' | 'docs' | 'cache';

interface TabletShellProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  connection: DcsConnectionState;
  offlineLock: OfflineLockState;
  backendOnline: boolean;
  demoAirborne: boolean;
  onToggleDemoAirborne: () => void;
  theaters: TheaterInfo[];
  activeTheaterId: string;
  onSelectTheater: (id: string) => void;
  onOpenMobileModal: () => void;
  onToggleManualLock: () => void;
  children: ReactNode;
}

const NAV_TABS: Array<{ id: MainTab; label: string; icon: typeof MapIcon }> = [
  { id: 'map', label: '航图 MAP', icon: MapIcon },
  { id: 'sms', label: '挂载 SMS', icon: Crosshair },
  { id: 'docs', label: '资料检查单', icon: BookOpen },
  { id: 'cache', label: '离线地图包', icon: HardDrive }
];

export function TabletShell({
  activeTab,
  onSelectTab,
  connection,
  offlineLock,
  backendOnline,
  demoAirborne,
  onToggleDemoAirborne,
  theaters,
  activeTheaterId,
  onSelectTheater,
  onOpenMobileModal,
  onToggleManualLock,
  children
}: TabletShellProps) {
  const isDesktopElectron = Boolean(window.efbDesktop?.isDesktop);
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => !isDesktopElectron && window.innerWidth <= 768
  );
  const [showTabletFrame, setShowTabletFrame] = useState(true);
  const [ghostMode, setGhostMode] = useState(false);
  const [zuluTime, setZuluTime] = useState(() => new Date().toISOString().slice(11, 16) + 'Z');

  useEffect(() => {
    if (!isDesktopElectron) {
      document.body.classList.add('standalone-browser');
    }
    const onResize = () => setIsMobileViewport(!isDesktopElectron && window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    const clock = window.setInterval(() => {
      setZuluTime(new Date().toISOString().slice(11, 16) + 'Z');
    }, 5000);
    const unsubscribeGhost = window.efbDesktop?.onClickThroughChanged((enabled) => {
      setGhostMode(enabled);
    });
    return () => {
      window.removeEventListener('resize', onResize);
      window.clearInterval(clock);
      unsubscribeGhost?.();
    };
  }, [isDesktopElectron]);

  const framed = !isMobileViewport && showTabletFrame;

  const connectionBadge = () => {
    if (!backendOnline) {
      return { variant: 'info' as const, dot: 'bg-sky-400', label: '前端演示' };
    }
    switch (connection.status) {
      case 'CONNECTED':
        return { variant: 'success' as const, dot: 'bg-emerald-400', label: 'DCS 在线' };
      case 'SIM_MODE':
        return { variant: 'info' as const, dot: 'bg-sky-400', label: '模拟飞行' };
      case 'MP_RESTRICTED':
        return { variant: 'danger' as const, dot: 'bg-red-400', label: '导出受限' };
      default:
        return { variant: 'warning' as const, dot: 'bg-amber-400', label: '等待任务' };
    }
  };

  const badge = connectionBadge();

  return (
    <div
      className={cn(
        'flex h-full w-full items-stretch justify-center',
        framed ? 'p-1.5' : 'p-0'
      )}
    >
      <div
        className={cn(
          '@container/shell relative flex h-full w-full flex-col overflow-hidden bg-background text-foreground transition-opacity',
          framed && 'rounded-[20px] border-[8px] border-zinc-950 ring-1 ring-white/10 shadow-2xl',
          ghostMode && 'opacity-60'
        )}
      >
        {/* Top Bar — shadcn/ui Header */}
        <header
          className={cn(
            'z-30 flex h-10 shrink-0 items-center justify-between gap-2 border-b bg-card/95 px-2.5 backdrop-blur-sm',
            isDesktopElectron && 'electron-drag'
          )}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <Badge
              variant="secondary"
              className="mono hidden border-border font-semibold @[520px]/shell:inline-flex"
            >
              {connection.aircraftType || 'F-16C_50'}
            </Badge>

            <Badge variant={badge.variant} className="gap-1.5">
              <span className={cn('size-1.5 rounded-full', badge.dot)} aria-hidden="true" />
              {badge.label}
            </Badge>

            <Button
              variant="outline"
              size="xs"
              onClick={onToggleManualLock}
              disabled={offlineLock.isAirborne}
              className={cn(
                'h-6 rounded-md px-2 text-[11px] font-medium',
                offlineLock.locked
                  ? 'border-amber-500/35 bg-amber-500/12 text-amber-400 hover:bg-amber-500/20 hover:text-amber-300'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300'
              )}
              title={
                offlineLock.isAirborne
                  ? '已升空：空中离线锁自动生效，着陆后解除'
                  : '点击手动切换地面在线 / 纯离线模式'
              }
            >
              {offlineLock.locked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
              {offlineLock.reason === 'AIRBORNE_AUTO_LOCK'
                ? '空中离线锁'
                : offlineLock.reason === 'MANUAL_LOCK'
                  ? '离线锁定'
                  : '地面在线'}
            </Button>

            {!backendOnline && (
              <Button
                variant={demoAirborne ? 'secondary' : 'outline'}
                size="xs"
                onClick={onToggleDemoAirborne}
                className={cn(
                  demoAirborne && 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                )}
                title="在前端独立演示模式下切换地面/离地升空状态，预览自动离线锁"
              >
                <PlaneTakeoff className="size-3" />
                {demoAirborne ? '模拟降落' : '模拟起飞'}
              </Button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <Select value={activeTheaterId} onValueChange={onSelectTheater}>
              <SelectTrigger
                size="sm"
                className="h-7 min-w-[74px] gap-1 px-2 text-[11px]"
                aria-label="切换当前查看剧场"
                title="切换当前查看剧场"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {theaters.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.nameZh}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <span className="mono hidden px-1 text-[11px] text-muted-foreground @[500px]/shell:inline">
              {zuluTime}
            </span>

            <Separator
              orientation="vertical"
              className="mx-0.5 hidden h-4 @[500px]/shell:block"
            />

            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onOpenMobileModal}
              title="手机/平板扫码副屏连接"
              aria-label="手机或平板扫码副屏连接"
            >
              <Smartphone className="size-3.5" />
            </Button>

            {!isMobileViewport && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setShowTabletFrame((v) => !v)}
                title={showTabletFrame ? '隐藏平板外框' : '显示平板外框'}
                aria-label={showTabletFrame ? '隐藏平板外框' : '显示平板外框'}
              >
                {showTabletFrame ? (
                  <Maximize2 className="size-3.5" />
                ) : (
                  <Minimize2 className="size-3.5" />
                )}
              </Button>
            )}

            {isDesktopElectron && (
              <>
                <Button
                  variant={ghostMode ? 'secondary' : 'ghost'}
                  size="icon-sm"
                  onClick={() => window.efbDesktop?.toggleClickThrough()}
                  className={cn(ghostMode && 'text-sky-400')}
                  title="鼠标穿透幽灵模式 (Alt+L)"
                  aria-label="切换鼠标穿透幽灵模式"
                >
                  <EyeOff className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => window.efbDesktop?.hideWindow()}
                  title="隐藏平板 (Alt+K 再次呼出)"
                  aria-label="隐藏平板窗口"
                >
                  <X className="size-3.5" />
                </Button>
              </>
            )}
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="@container/main relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
          {children}
        </main>

        {/* Bottom Navigation Bar */}
        <nav
          aria-label="主导航"
          className="z-30 grid h-13 shrink-0 grid-cols-4 border-t bg-card/95 pb-[env(safe-area-inset-bottom,0px)]"
        >
          {NAV_TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                className={cn(
                  'relative flex cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors outline-none focus-visible:bg-accent/50',
                  active
                    ? 'text-foreground'
                    : 'text-muted-foreground hover:bg-accent/30 hover:text-foreground/85'
                )}
              >
                {active && (
                  <span
                    className="absolute top-0 right-[24%] left-[24%] h-0.5 rounded-b-full bg-foreground"
                    aria-hidden="true"
                  />
                )}
                <Icon className={cn('size-[18px]', active ? 'text-foreground' : 'text-muted-foreground')} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
