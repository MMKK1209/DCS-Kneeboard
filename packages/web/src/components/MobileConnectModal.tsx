import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { NetworkInfo } from '@dcs-efb/shared';
import { Check, Copy, Smartphone, X } from 'lucide-react';
import { copyTextWithFallback, selectTextElement } from '../utils/clipboard';

interface MobileConnectModalProps {
  open: boolean;
  networkInfo: NetworkInfo;
  backendOnline: boolean;
  onClose: () => void;
}

export function MobileConnectModal({ open, networkInfo, backendOnline, onClose }: MobileConnectModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [selectedUrl, setSelectedUrl] = useState(networkInfo.primaryUrl);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');

  useEffect(() => {
    setSelectedUrl(networkInfo.primaryUrl);
  }, [networkInfo.primaryUrl]);

  useEffect(() => {
    setCopyState('idle');
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [open, selectedUrl]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open || !canvasRef.current || !selectedUrl) return;
    QRCode.toCanvas(canvasRef.current, selectedUrl, {
      width: 210,
      margin: 2,
      color: { dark: '#0f141b', light: '#edf2f7' }
    }).catch(() => {});
  }, [open, selectedUrl]);

  if (!open) return null;

  const copyUrl = async () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    const result = await copyTextWithFallback(selectedUrl, urlInputRef.current);
    setCopyState(result);
    if (result === 'copied') {
      copyTimerRef.current = window.setTimeout(() => {
        setCopyState('idle');
        copyTimerRef.current = null;
      }, 1500);
    } else {
      selectTextElement(urlInputRef.current, selectedUrl.length);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 14 }}>
            <Smartphone size={16} color="#38bdf8" />
            连接手机 / 平板副屏
          </span>
          <button className="icon-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', padding: '6px 0' }}>
          <canvas ref={canvasRef} style={{ borderRadius: 10 }} />
        </div>

        {networkInfo.urls.length > 1 && (
          <select
            className="theater-select"
            style={{ width: '100%', height: 32 }}
            value={selectedUrl}
            onChange={(e) => setSelectedUrl(e.target.value)}
          >
            {networkInfo.urls.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '6px 10px',
              borderRadius: 8,
              background: '#0f141b',
              border: copyState === 'manual' ? '1px solid #f59e0b' : '1px solid #263241'
            }}
          >
            <input
              ref={urlInputRef}
              type="text"
              readOnly
              aria-label="无线副屏完整访问地址"
              className="copy-input mono"
              value={selectedUrl}
              onFocus={(e) => selectTextElement(e.currentTarget, selectedUrl.length)}
              onClick={(e) => selectTextElement(e.currentTarget, selectedUrl.length)}
            />
            <button className="icon-btn" style={{ flexShrink: 0 }} onClick={copyUrl}>
              {copyState === 'copied' ? <Check size={12} /> : <Copy size={12} />}
              {copyState === 'copied' ? '已复制' : '复制'}
            </button>
          </div>
          {copyState === 'manual' && (
            <div className="copy-hint" role="status">
              当前浏览器限制自动复制，已选中完整地址，请长按或按 Ctrl+C 手动复制。
            </div>
          )}
        </div>

        <div style={{ fontSize: 11, color: '#93a4b8', lineHeight: 1.5 }}>
          {backendOnline
            ? '确保手机与电脑处于同一局域网 Wi-Fi，扫码即可自动全屏运行无线电子膝板；若无法打开请检查 Windows 防火墙是否放行 8420 端口。'
            : '当前后端服务未启动，扫码地址为占位演示地址。待后端服务监听 0.0.0.0:8420 后，这里会自动显示你的真实局域网 IP。'}
        </div>
      </div>
    </div>
  );
}
