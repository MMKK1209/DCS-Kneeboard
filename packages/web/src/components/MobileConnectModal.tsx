import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { NetworkInfo } from '@dcs-efb/shared';
import { Check, Copy, Smartphone, X } from 'lucide-react';

interface MobileConnectModalProps {
  open: boolean;
  networkInfo: NetworkInfo;
  backendOnline: boolean;
  onClose: () => void;
}

export function MobileConnectModal({ open, networkInfo, backendOnline, onClose }: MobileConnectModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selectedUrl, setSelectedUrl] = useState(networkInfo.primaryUrl);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSelectedUrl(networkInfo.primaryUrl);
  }, [networkInfo.primaryUrl]);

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
    try {
      await navigator.clipboard.writeText(selectedUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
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

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '8px 10px',
            borderRadius: 8,
            background: '#0f141b',
            border: '1px solid #263241'
          }}
        >
          <span className="mono" style={{ fontSize: 12, color: '#7dd3fc', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {selectedUrl}
          </span>
          <button className="icon-btn" onClick={copyUrl}>
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? '已复制' : '复制'}
          </button>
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
