import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { NetworkInfo } from '@dcs-efb/shared';
import { Check, Copy, Smartphone } from 'lucide-react';
import { copyTextWithFallback, selectTextElement } from '@/utils/clipboard';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';

interface MobileConnectModalProps {
  open: boolean;
  networkInfo: NetworkInfo;
  backendOnline: boolean;
  onClose: () => void;
}

export function MobileConnectModal({
  open,
  networkInfo,
  backendOnline,
  onClose
}: MobileConnectModalProps) {
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [selectedUrl, setSelectedUrl] = useState(networkInfo.primaryUrl);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');

  const canvasRefCallback = useCallback((node: HTMLCanvasElement | null) => {
    setCanvasEl(node);
  }, []);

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
    if (!open || !canvasEl || !selectedUrl) return;
    QRCode.toCanvas(canvasEl, selectedUrl, {
      width: 204,
      margin: 2,
      color: { dark: '#09090b', light: '#fafafa' }
    }).catch(() => {});
  }, [open, canvasEl, selectedUrl]);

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
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Smartphone className="size-4 text-sky-400" />
            连接手机 / 平板副屏
          </DialogTitle>
          <DialogDescription>
            {backendOnline
              ? '确保手机与电脑处于同一局域网 Wi-Fi，扫码即可自动全屏运行无线电子膝板；若无法打开请检查 Windows 防火墙是否放行 8420 端口。'
              : '当前后端服务未启动，扫码地址为占位演示地址。待后端服务监听 0.0.0.0:8420 后，这里会自动显示你的真实局域网 IP。'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex justify-center py-1">
          <div className="rounded-xl border bg-zinc-50 p-2 shadow-xs">
            <canvas ref={canvasRefCallback} className="block rounded-md" />
          </div>
        </div>

        {networkInfo.urls.length > 1 && (
          <Select value={selectedUrl} onValueChange={setSelectedUrl}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {networkInfo.urls.map((u) => (
                <SelectItem key={u} value={u}>
                  <span className="mono">{u}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Input
              ref={urlInputRef}
              type="text"
              readOnly
              aria-label="无线副屏完整访问地址"
              className={copyState === 'manual' ? 'mono border-amber-500/60 text-sky-300' : 'mono text-sky-300'}
              value={selectedUrl}
              onFocus={(e) => selectTextElement(e.currentTarget, selectedUrl.length)}
              onClick={(e) => selectTextElement(e.currentTarget, selectedUrl.length)}
            />
            <Button variant="secondary" size="default" onClick={copyUrl} className="shrink-0">
              {copyState === 'copied' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {copyState === 'copied' ? '已复制' : '复制'}
            </Button>
          </div>
          {copyState === 'manual' && (
            <div
              role="status"
              className="rounded-md border border-amber-500/35 bg-amber-500/12 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-300 select-text"
            >
              当前浏览器限制自动复制，已选中完整地址，请长按或按 Ctrl+C 手动复制。
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
