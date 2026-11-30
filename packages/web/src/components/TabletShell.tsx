import { useEffect, useState, type ReactNode } from 'react';
import type { DcsConnectionState, OfflineLockState, TheaterInfo } from '@dcs-efb/shared';
import {
  BookOpen,
  Crosshair,
  EyeOff,
  HardDrive,
  Lock,
  Map as MapIcon,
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
import {
  RuggedCornerBumpers,
  RuggedSideKeys,
  RuggedTopBezel,
  type BrowserFormFactor,
  type DesktopSizePreset
} from '@/components/RuggedBezelParts';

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

const STORAGE_FORM_KEY = 'dcs-efb-form-factor-v1';

const NAV_ITEMS: Array<{ id: MainTab; label: string; icon: typeof MapIcon }> = [
  { id: 'map', label: '航图 MAP', icon: MapIcon },
  { id: 'sms', label: '挂载 SMS', icon: Crosshair },
  { id: 'docs', label: '资料检查单', icon: BookOpen },
  { id: 'cache', label: '离线地图包', icon: HardDrive }
];

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const val = localStorage.getItem(key) as T | null;
    if (val && allowed.includes(val)) return val;
  } catch {
    // ignore storage failures
  }
  return fallback;
}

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
  const [browserFormFactor, setBrowserFormFactor] = useState<BrowserFormFactor>(() =>
    readStored(STORAGE_FORM_KEY, ['landscape', 'portrait', 'fill'] as const, 'landscape')
  );
  const [desktopSizePreset, setDesktopSizePreset] = useState<DesktopSizePreset>('standard');
  const [ghostMode, setGhostMode] = useState(false);
  const [browserGhostPreview, setBrowserGhostPreview] = useState(false);
  const [standbyBlackout, setStandbyBlackout] = useState(false);
  const [zuluTime, setZuluTime] = useState(() => new Date().toISOString().slice(11, 16) + 'Z');

  useEffect(() => {
    if (!isDesktopElectron) {
      document.body.classList.add('standalone-browser');
    }
    const onResize = () => {
      setIsMobileViewport(!isDesktopElectron && window.innerWidth <= 768);
    };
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

  const cycleSize = () => {
    if (isDesktopElectron) {
      setDesktopSizePreset((prev) => {
        const next: DesktopSizePreset =
          prev === 'standard' ? 'wide' : prev === 'wide' ? 'compact' : 'standard';
        window.efbDesktop?.setSizePreset(next);
        return next;
      });
      return;
    }
    setBrowserFormFactor((prev) => {
      const next: BrowserFormFactor =
        prev === 'landscape' ? 'portrait' : prev === 'portrait' ? 'fill' : 'landscape';
      try {
        localStorage.setItem(STORAGE_FORM_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleToggleGhost = () => {
    if (isDesktopElectron) {
      window.efbDesktop?.toggleClickThrough();
    } else {
      setBrowserGhostPreview((v) => !v);
    }
  };

  const handlePressPower = () => {
    if (isDesktopElectron) {
      window.efbDesktop?.hideWindow();
    } else {
      setStandbyBlackout((v) => !v);
    }
  };

  // Rugged 2.5D hardware enclosure is always enabled on desktop/Electron; mobile browsers stay full-screen
  const isRugged = !isMobileViewport;
  const effectiveGhost = isDesktopElectron ? ghostMode : browserGhostPreview;

  const sizeLabel = isDesktopElectron
    ? desktopSizePreset === 'wide'
      ? '宽屏'
      : desktopSizePreset === 'compact'
        ? '紧凑'
        : '标准'
    : browserFormFactor === 'portrait'
      ? '竖屏'
      : browserFormFactor === 'fill'
        ? '铺满'
        : '横屏';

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
        'tablet-viewport',
        isRugged ? 'mode-rugged' : 'mode-frameless',
        !isDesktopElectron && !isMobileViewport && 'browser-stage',
        !isDesktopElectron && !isMobileViewport && `form-${browserFormFactor}`
      )}
      data-chassis-mode={isRugged ? 'rugged' : 'frameless'}
      data-form-factor={isDesktopElectron ? desktopSizePreset : browserFormFactor}
    >
      <div className={cn('tablet-mount', effectiveGhost && 'ghost-mode')}>
        <div className="tablet-chassis">
          {/* 2.5D Rugged Military Aviation Tablet Exterior */}
          {isRugged && (
            <>
              <RuggedCornerBumpers />
              <div className="rugged-left-grip" aria-hidden="true" />
              <RuggedSideKeys
                isDesktopElectron={isDesktopElectron}
                offlineLock={offlineLock}
                ghostActive={effectiveGhost}
                standbyBlackout={standbyBlackout}
                sizeLabel={sizeLabel}
                onPressPower={handlePressPower}
                onToggleLock={onToggleManualLock}
                onToggleGhost={handleToggleGhost}
                onOpenMobileModal={onOpenMobileModal}
                onCycleSize={cycleSize}
              />
              <RuggedTopBezel
                isDesktopElectron={isDesktopElectron}
                backendOnline={backendOnline}
                connection={connection}
                offlineLock={offlineLock}
                standbyBlackout={standbyBlackout}
              />
            </>
          )}

          {/* Recessed Optical-Bonded Glass Display Cavity */}
          <div className="tablet-screen-well">
            <div className="tablet-screen @container/shell">
              {isRugged && <div className="screen-glass-glare" aria-hidden="true" />}

              {/* Official shadcn/ui Top Status Bar */}
              <header
                className={cn(
                  'z-30 flex h-9.5 shrink-0 items-center justify-between gap-1.5 border-b bg-card/95 px-2 backdrop-blur-sm @[460px]/shell:h-10 @[460px]/shell:px-2.5',
                  isDesktopElectron && 'electron-drag'
                )}
              >
                <div className="flex min-w-0 items-center gap-1 @[460px]/shell:gap-1.5">
                  <Badge
                    variant="secondary"
                    className="mono hidden border-border font-semibold @[510px]/shell:inline-flex"
                  >
                    {connection.aircraftType || 'F-16C_50'}
                  </Badge>

                  <Badge variant={badge.variant} className="gap-1.5 px-1.5 text-[10.5px] @[430px]/shell:px-2 @[430px]/shell:text-[11px]">
                    <span className={cn('size-1.5 rounded-full', badge.dot)} aria-hidden="true" />
                    {badge.label}
                  </Badge>

                  <Button
                    variant="outline"
                    size="xs"
                    onClick={onToggleManualLock}
                    disabled={offlineLock.isAirborne}
                    className={cn(
                      'h-6 rounded-md px-1.5 text-[10.5px] font-medium @[430px]/shell:px-2 @[430px]/shell:text-[11px]',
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

                <div className="flex shrink-0 items-center gap-0.5 @[430px]/shell:gap-1">
                  <Select value={activeTheaterId} onValueChange={onSelectTheater}>
                    <SelectTrigger
                      size="sm"
                      className="h-6.5 min-w-[66px] gap-1 px-1.5 text-[10.5px] @[430px]/shell:h-7 @[430px]/shell:min-w-[74px] @[430px]/shell:px-2 @[430px]/shell:text-[11px]"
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

                  <span className="mono hidden px-1 text-[11px] text-muted-foreground @[490px]/shell:inline">
                    {zuluTime}
                  </span>

                  <Separator
                    orientation="vertical"
                    className="mx-0.5 hidden h-4 @[490px]/shell:block"
                  />

                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="@[430px]/shell:size-7"
                    onClick={onOpenMobileModal}
                    title="手机/平板扫码副屏连接"
                    aria-label="手机或平板扫码副屏连接"
                  >
                    <Smartphone className="size-3.5" />
                  </Button>

                  {isDesktopElectron && (
                    <>
                      <Button
                        variant={ghostMode ? 'secondary' : 'ghost'}
                        size="icon-xs"
                        className={cn('@[430px]/shell:size-7', ghostMode && 'text-sky-400')}
                        onClick={() => window.efbDesktop?.toggleClickThrough()}
                        title="鼠标穿透幽灵模式 (Alt+L)"
                        aria-label="切换鼠标穿透幽灵模式"
                      >
                        <EyeOff className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="@[430px]/shell:size-7"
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

              {/* Active Module Viewport (shadcn @container/main) */}
              <main className="@container/main relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
                {children}
              </main>

              {/* Mobile Full-Screen Bottom Navigation (Desktop/Electron uses rugged chin softkeys) */}
              {!isRugged && (
                <nav
                  aria-label="主导航"
                  className="z-30 grid h-13 shrink-0 grid-cols-4 border-t bg-card/95 pb-[env(safe-area-inset-bottom,0px)]"
                >
                  {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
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
              )}

              {/* Stealth Standby Cover (Browser Power Key) */}
              {standbyBlackout && !isDesktopElectron && (
                <button
                  type="button"
                  className="screen-standby-cover"
                  onClick={() => setStandbyBlackout(false)}
                  aria-label="点击唤醒平板屏幕"
                >
                  <span className="standby-clock mono">{zuluTime}</span>
                  <span className="standby-hint mono">EFB STANDBY · 点击任意处或按 PWR 唤醒</span>
                </button>
              )}
            </div>
          </div>

          {/* 2.5D Rugged Bottom Chin with Kneeboard Strap Lugs & Backlit Hardware Softkeys */}
          {isRugged && (
            <div className={cn('rugged-bottom-chin', isDesktopElectron && 'bezel-draggable')}>
              <span className="chin-strap-slot" aria-hidden="true" />
              <nav className="chin-hw-keys electron-no-drag" aria-label="平板底部实体导航键">
                {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    className={cn('hw-softkey', activeTab === id && 'active')}
                    onClick={() => onSelectTab(id)}
                  >
                    <span className="hw-softkey-bar" aria-hidden="true" />
                    <Icon size={16} />
                    <span>{label}</span>
                  </button>
                ))}
              </nav>
              <span className="chin-strap-slot" aria-hidden="true" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
