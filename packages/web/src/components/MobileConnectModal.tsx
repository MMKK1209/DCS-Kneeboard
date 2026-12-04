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
      color: { dark: '#0d1418', light: '#e8eff2' }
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
            <Smartphone className="size-4 text-muted-foreground" />
            用手机或平板作为副屏
          </DialogTitle>
          <DialogDescription>
            {backendOnline
              ? '手机和电脑连同一个 Wi-Fi，扫码即可打开。打不开时，请在 Windows 防火墙中放行 8420 端口。'
              : '后端未运行，下面是示例地址。后端启动后会显示这台电脑的实际局域网地址。'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex justify-center py-1">
          <div className="rounded-[6px] bg-[#e8eff2] p-2.5">
            <canvas ref={canvasRefCallback} className="block" />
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
                  <span className="coord">{u}</span>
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
              className={copyState === 'manual' ? 'coord border-caution/60' : 'coord'}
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
              className="text-xs leading-relaxed text-caution select-text"
            >
              无法写入剪贴板。地址已选中，按 Ctrl+C 或长按复制。
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
