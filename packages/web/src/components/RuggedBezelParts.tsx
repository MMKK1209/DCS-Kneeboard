import type { DcsConnectionState, OfflineLockState } from '@dcs-efb/shared';
import {
  EyeOff,
  Lock,
  Maximize2,
  Power,
  Smartphone,
  Unlock
} from 'lucide-react';

export type ChassisMode = 'rugged' | 'minimal' | 'frameless';
export type BrowserFormFactor = 'landscape' | 'portrait' | 'fill';
export type DesktopSizePreset = 'standard' | 'wide' | 'compact';

interface CornerBumperProps {
  corner: 'tl' | 'tr' | 'bl' | 'br';
}

/**
 * Precision 2.5D molded elastomer corner bumper + counterbored Torx aerospace screw.
 * Each corner keeps consistent top-left studio lighting instead of rotating light angles.
 */
function CornerBumper({ corner }: CornerBumperProps) {
  const isRight = corner === 'tr' || corner === 'br';
  const isBottom = corner === 'bl' || corner === 'br';

  const sx = isRight ? -1 : 1;
  const sy = isBottom ? -1 : 1;
  const gradId = `bumperBody-${corner}`;
  const bevelId = `bumperBevel-${corner}`;
  const screwId = `torxHead-${corner}`;

  return (
    <svg
      className={`rugged-corner-bumper corner-${corner}`}
      viewBox="0 0 42 42"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradId}
          x1={isRight ? '100%' : '0%'}
          y1={isBottom ? '100%' : '0%'}
          x2={isRight ? '0%' : '100%'}
          y2={isBottom ? '0%' : '100%'}
        >
          <stop offset="0%" stopColor={isBottom || isRight ? '#2b303a' : '#3c4350'} />
          <stop offset="48%" stopColor="#1f242c" />
          <stop offset="100%" stopColor="#101318" />
        </linearGradient>
        <linearGradient id={bevelId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
          <stop offset="50%" stopColor="rgba(255,255,255,0.06)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0.7)" />
        </linearGradient>
        <radialGradient id={screwId} cx="34%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#707b8f" />
          <stop offset="55%" stopColor="#323946" />
          <stop offset="100%" stopColor="#13171e" />
        </radialGradient>
      </defs>

      <g transform={`translate(${isRight ? 42 : 0}, ${isBottom ? 42 : 0}) scale(${sx}, ${sy})`}>
        {/* Molded TPU drop armor L-pad with octagonal chamfer */}
        <path
          d="M 1 13 L 13 1 L 39 1 L 39 10 L 18 10 L 10 18 L 10 39 L 1 39 Z"
          fill={`url(#${gradId})`}
          stroke={`url(#${bevelId})`}
          strokeWidth="1"
        />

        {/* Molded outer shock-absorption grip ribs */}
        <path d="M 4.5 11.5 L 11.5 4.5" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M 21 3.5 L 33 3.5" stroke="rgba(0,0,0,0.7)" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M 21 5 L 33 5" stroke="rgba(255,255,255,0.1)" strokeWidth="0.8" strokeLinecap="round" />
        <path d="M 3.5 21 L 3.5 33" stroke="rgba(0,0,0,0.7)" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M 5 21 L 5 33" stroke="rgba(255,255,255,0.1)" strokeWidth="0.8" strokeLinecap="round" />

        {/* Inner parting seam between rubber guard and CNC aluminum hull */}
        <path
          d="M 10 38.5 L 10 18 L 18 10 L 38.5 10"
          fill="none"
          stroke="rgba(0,0,0,0.8)"
          strokeWidth="1.1"
        />

        {/* Counterbored screw well + 6-lobe aerospace Torx fastener */}
        <circle cx="11.5" cy="11.5" r="4.6" fill="#090c10" stroke="rgba(255,255,255,0.16)" strokeWidth="0.7" />
        <circle cx="11.5" cy="11.5" r="3.5" fill={`url(#${screwId})`} />
        <path
          d="M 11.5 9.3 L 12.1 10.4 L 13.4 10.4 L 12.7 11.5 L 13.4 12.6 L 12.1 12.6 L 11.5 13.7 L 10.9 12.6 L 9.6 12.6 L 10.3 11.5 L 9.6 10.4 L 10.9 10.4 Z"
          fill="#0a0d12"
          opacity="0.92"
        />
      </g>
    </svg>
  );
}

export function RuggedCornerBumpers() {
  return (
    <>
      <CornerBumper corner="tl" />
      <CornerBumper corner="tr" />
      <CornerBumper corner="bl" />
      <CornerBumper corner="br" />
    </>
  );
}

interface RuggedTopBezelProps {
  isDesktopElectron: boolean;
  backendOnline: boolean;
  connection: DcsConnectionState;
  offlineLock: OfflineLockState;
  standbyBlackout: boolean;
}

export function RuggedTopBezel({
  isDesktopElectron,
  backendOnline,
  connection,
  offlineLock,
  standbyBlackout
}: RuggedTopBezelProps) {
  const pwrLedState = standbyBlackout ? 'amber-pulse' : 'emerald';
  const pwrTitle = standbyBlackout ? 'PWR: 待机遮光状态' : 'PWR: 航电平板正常运行';

  const linkLedState = !backendOnline
    ? 'cyan'
    : connection.status === 'CONNECTED'
      ? 'emerald'
      : connection.status === 'SIM_MODE'
        ? 'cyan'
        : connection.status === 'MP_RESTRICTED'
          ? 'red'
          : 'amber-pulse';

  const linkTitle = !backendOnline
    ? 'DCS: 前端独立演示模式'
    : connection.status === 'CONNECTED'
      ? 'DCS: 实时遥测在线'
      : connection.status === 'SIM_MODE'
        ? 'DCS: 内置 F-16C 模拟飞行'
        : connection.status === 'MP_RESTRICTED'
          ? 'DCS: 联机服自机导出受限'
          : 'DCS: 等待任务连接';

  const lockLedState = offlineLock.locked ? 'amber' : 'emerald-dim';
  const lockTitle = offlineLock.isAirborne
    ? 'LOCK: 空中自动断网锁已激活'
    : offlineLock.locked
      ? 'LOCK: 手动纯离线锁已激活'
      : 'LOCK: 地面在线整备状态';

  return (
    <div
      className={`rugged-top-bezel ${isDesktopElectron ? 'bezel-draggable' : ''}`}
      title={isDesktopElectron ? '拖动金属外框移动平板位置' : undefined}
    >
      <div className="bezel-brand-cluster">
        <div className="bezel-speaker-slits" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
        <span className="bezel-engraving mono">VIPER EFB-50</span>
        <span className="bezel-engraving-sub mono">MIL-STD-810H</span>
      </div>

      <div className="bezel-center-cluster" aria-hidden="true">
        <span className="bezel-knurl-bar" />
        <span className="bezel-als-sensor" />
        <span className="bezel-camera-lens">
          <span className="bezel-camera-glint" />
        </span>
        <span className="bezel-knurl-bar" />
      </div>

      <div className="bezel-led-bank no-drag">
        <div className="hw-led-item" title={pwrTitle}>
          <span className={`hw-led led-${pwrLedState}`} />
          <span className="hw-led-label mono">PWR</span>
        </div>
        <div className="hw-led-item" title={linkTitle}>
          <span className={`hw-led led-${linkLedState}`} />
          <span className="hw-led-label mono">DCS</span>
        </div>
        <div className="hw-led-item" title={lockTitle}>
          <span className={`hw-led led-${lockLedState}`} />
          <span className="hw-led-label mono">LOCK</span>
        </div>
      </div>
    </div>
  );
}

interface RuggedSideKeysProps {
  isDesktopElectron: boolean;
  offlineLock: OfflineLockState;
  ghostActive: boolean;
  standbyBlackout: boolean;
  sizeLabel: string;
  onPressPower: () => void;
  onToggleLock: () => void;
  onToggleGhost: () => void;
  onOpenMobileModal: () => void;
  onCycleSize: () => void;
}

/**
 * Protruding mechanical hardware keys mounted along the right casing flank.
 * Each key performs a genuine cockpit action with tactile pressed feedback.
 */
export function RuggedSideKeys({
  isDesktopElectron,
  offlineLock,
  ghostActive,
  standbyBlackout,
  sizeLabel,
  onPressPower,
  onToggleLock,
  onToggleGhost,
  onOpenMobileModal,
  onCycleSize
}: RuggedSideKeysProps) {
  return (
    <div className="rugged-side-keys no-drag" role="group" aria-label="平板侧边实体功能键">
      <button
        type="button"
        className={`side-hw-key key-power ${standbyBlackout ? 'active-amber' : ''}`}
        onClick={onPressPower}
        title={isDesktopElectron ? '隐藏平板窗口 (Alt+K 再次呼出)' : standbyBlackout ? '唤醒屏幕' : '屏幕遮光待机 (Standby)'}
        aria-label={isDesktopElectron ? '隐藏平板' : standbyBlackout ? '唤醒屏幕' : '屏幕遮光待机'}
      >
        <span className="side-key-cap" />
        <span className="side-key-tip mono">
          <Power size={10} />
          {isDesktopElectron ? '隐藏' : standbyBlackout ? '唤醒' : '待机'}
        </span>
      </button>

      <div className="side-hw-spacer" aria-hidden="true" />

      <button
        type="button"
        className={`side-hw-key ${offlineLock.locked ? 'active-amber' : ''}`}
        onClick={onToggleLock}
        disabled={offlineLock.isAirborne}
        title={
          offlineLock.isAirborne
            ? '已升空：空中离线锁自动生效，着陆后解除'
            : offlineLock.locked
              ? '点击解除手动离线锁'
              : '点击启用手动离线锁'
        }
        aria-label="切换离线断网锁"
        aria-pressed={offlineLock.locked}
      >
        <span className="side-key-cap" />
        <span className="side-key-tip mono">
          {offlineLock.locked ? <Lock size={10} /> : <Unlock size={10} />}
          离线锁
        </span>
      </button>

      <button
        type="button"
        className={`side-hw-key ${ghostActive ? 'active-cyan' : ''}`}
        onClick={onToggleGhost}
        title={
          isDesktopElectron
            ? '切换鼠标穿透幽灵模式 (Alt+L)'
            : ghostActive
              ? '关闭半透明幽灵预览'
              : '预览半透明座舱穿透效果'
        }
        aria-label="切换半透明幽灵模式"
        aria-pressed={ghostActive}
      >
        <span className="side-key-cap" />
        <span className="side-key-tip mono">
          <EyeOff size={10} />
          穿透
        </span>
      </button>

      <button
        type="button"
        className="side-hw-key"
        onClick={onOpenMobileModal}
        title="手机/平板扫码副屏连接"
        aria-label="打开手机平板扫码副屏窗口"
      >
        <span className="side-key-cap" />
        <span className="side-key-tip mono">
          <Smartphone size={10} />
          副屏
        </span>
      </button>

      <button
        type="button"
        className="side-hw-key"
        onClick={onCycleSize}
        title={`切换平板尺寸形态（当前：${sizeLabel}）`}
        aria-label={`切换平板尺寸形态（当前：${sizeLabel}）`}
      >
        <span className="side-key-cap" />
        <span className="side-key-tip mono">
          <Maximize2 size={10} />
          {sizeLabel}
        </span>
      </button>
    </div>
  );
}
