import { useEffect, useRef, useState } from 'react';
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ChecklistDocument, LibraryCatalog, LibraryItem } from '@dcs-efb/shared';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileImage,
  RefreshCw,
  RotateCcw,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { BUILTIN_F16_CHECKLIST } from '@/data/demoFlight';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type DocsSubTab = 'checklists' | 'charts' | 'manuals';

interface DocsAndChecklistsProps {
  library: LibraryCatalog;
  onRefreshLibrary: () => Promise<void>;
  fetchChecklist: (id: string) => Promise<ChecklistDocument | null>;
}

const CHECKLIST_STORAGE_KEY = 'dcs-efb-checklist-state-v1';
const PDF_PAGE_STORAGE_KEY = 'dcs-efb-pdf-pages-v1';

function loadJsonMap<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, T>) : {};
  } catch {
    return {};
  }
}

export function DocsAndChecklists({
  library,
  onRefreshLibrary,
  fetchChecklist
}: DocsAndChecklistsProps) {
  const [subTab, setSubTab] = useState<DocsSubTab>('checklists');

  // Checklists state
  const [activeChecklistId, setActiveChecklistId] = useState<string>(
    library.checklists[0]?.id ?? BUILTIN_F16_CHECKLIST.id
  );
  const [checklistDoc, setChecklistDoc] = useState<ChecklistDocument>(BUILTIN_F16_CHECKLIST);
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() =>
    loadJsonMap<boolean>(CHECKLIST_STORAGE_KEY)
  );

  // Charts state
  const [selectedChart, setSelectedChart] = useState<LibraryItem | null>(null);
  const [chartZoom, setChartZoom] = useState(1);

  // PDF manual state
  const [selectedManual, setSelectedManual] = useState<LibraryItem | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [pdfZoom, setPdfZoom] = useState(1.15);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync checklist document
  useEffect(() => {
    let active = true;
    void fetchChecklist(activeChecklistId).then((doc) => {
      if (active && doc) setChecklistDoc(doc);
    });
    return () => {
      active = false;
    };
  }, [activeChecklistId, fetchChecklist]);

  // Select first available chart / manual automatically
  useEffect(() => {
    if (!selectedChart && library.charts.length > 0) {
      setSelectedChart(library.charts[0]);
    }
    if (!selectedManual && library.manuals.length > 0) {
      setSelectedManual(library.manuals[0]);
    }
  }, [library.charts, library.manuals, selectedChart, selectedManual]);

  // Load PDF document from local backend when selectedManual changes
  useEffect(() => {
    if (!selectedManual) {
      setPdfDoc(null);
      setPdfTotalPages(0);
      return;
    }
    let cancelled = false;
    setPdfLoading(true);
    setPdfError(null);

    const url = `/api/library/file?id=${encodeURIComponent(selectedManual.id)}`;
    const loadingTask = getDocument({ url, disableAutoFetch: false });
    loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          void doc.destroy();
          return;
        }
        setPdfDoc(doc);
        setPdfTotalPages(doc.numPages);
        const savedPages = loadJsonMap<number>(PDF_PAGE_STORAGE_KEY);
        const saved = savedPages[selectedManual.id] ?? 1;
        setPdfPage(Math.max(1, Math.min(doc.numPages, saved)));
        setPdfLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setPdfError(err instanceof Error ? err.message : 'PDF 加载失败');
          setPdfLoading(false);
        }
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy();
    };
  }, [selectedManual]);

  // Render active PDF page onto canvas (also triggers when switching into manuals sub-tab)
  useEffect(() => {
    if (subTab !== 'manuals' || !pdfDoc || !pdfCanvasRef.current || pdfPage < 1) return;
    let cancelled = false;

    if (selectedManual) {
      const savedPages = loadJsonMap<number>(PDF_PAGE_STORAGE_KEY);
      savedPages[selectedManual.id] = pdfPage;
      localStorage.setItem(PDF_PAGE_STORAGE_KEY, JSON.stringify(savedPages));
    }

    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    pdfDoc
      .getPage(pdfPage)
      .then((page) => {
        if (cancelled || !pdfCanvasRef.current) return;
        const viewport = page.getViewport({ scale: pdfZoom * (window.devicePixelRatio || 1) });
        const canvas = pdfCanvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.width = `${viewport.width / (window.devicePixelRatio || 1)}px`;
        canvas.style.height = `${viewport.height / (window.devicePixelRatio || 1)}px`;
        renderTask = page.render({ canvasContext: ctx, viewport });
        return renderTask.promise;
      })
      .catch(() => {
        // Ignore cancelled render task
      });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [subTab, pdfDoc, pdfPage, pdfZoom, selectedManual]);

  const toggleCheck = (itemId: string) => {
    setCheckedMap((prev) => {
      const key = `${checklistDoc.id}:${itemId}`;
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const resetChecklist = (sectionItemIds?: string[]) => {
    setCheckedMap((prev) => {
      const next = { ...prev };
      if (sectionItemIds) {
        for (const id of sectionItemIds) {
          delete next[`${checklistDoc.id}:${id}`];
        }
      } else {
        for (const key of Object.keys(next)) {
          if (key.startsWith(`${checklistDoc.id}:`)) delete next[key];
        }
      }
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const checklistOptions =
    library.checklists.length > 0
      ? library.checklists
      : [{ id: BUILTIN_F16_CHECKLIST.id, title: BUILTIN_F16_CHECKLIST.title }];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Sub-navigation & Refresh */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-card px-3 py-2">
        <Tabs value={subTab} onValueChange={(v) => setSubTab(v as DocsSubTab)}>
          <TabsList>
            <TabsTrigger value="checklists">检查单</TabsTrigger>
            <TabsTrigger value="charts">航图 ({library.charts.length})</TabsTrigger>
            <TabsTrigger value="manuals">战机手册 ({library.manuals.length})</TabsTrigger>
          </TabsList>
        </Tabs>

        <Button
          variant="outline"
          size="icon-sm"
          onClick={() => void onRefreshLibrary()}
          title="重新扫描本地资料库"
          aria-label="重新扫描本地资料库"
        >
          <RefreshCw className="size-3.5" />
        </Button>
      </div>

      {/* CHECKLISTS SUB-TAB */}
      {subTab === 'checklists' && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
          <div className="flex items-center justify-between gap-2">
            <Select value={activeChecklistId} onValueChange={setActiveChecklistId}>
              <SelectTrigger className="max-w-[300px] flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {checklistOptions.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" size="sm" onClick={() => resetChecklist()}>
              <RotateCcw className="size-3.5" />
              全部重置
            </Button>
          </div>

          {checklistDoc.sections.map((section) => {
            const doneCount = section.items.filter(
              (item) => checkedMap[`${checklistDoc.id}:${item.id}`]
            ).length;
            const pct = section.items.length > 0 ? (doneCount / section.items.length) * 100 : 0;
            const allDone = doneCount === section.items.length && section.items.length > 0;
            return (
              <Card key={section.id}>
                <CardHeader>
                  <CardTitle>{section.title}</CardTitle>
                  <CardAction>
                    <div className="flex items-center gap-2">
                      <Badge variant={allDone ? 'success' : 'secondary'} className="mono">
                        {doneCount}/{section.items.length}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => resetChecklist(section.items.map((i) => i.id))}
                      >
                        重置
                      </Button>
                    </div>
                  </CardAction>
                </CardHeader>

                <CardContent className="flex flex-col gap-2">
                  <Progress
                    value={pct}
                    className="h-1.5"
                    indicatorClassName={allDone ? 'bg-emerald-500' : 'bg-sky-400'}
                  />
                  <div className="mt-1 flex flex-col gap-1.5">
                    {section.items.map((item) => {
                      const checked = Boolean(checkedMap[`${checklistDoc.id}:${item.id}`]);
                      return (
                        <div
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => toggleCheck(item.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleCheck(item.id);
                            }
                          }}
                          className={cn(
                            'flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors',
                            checked
                              ? 'border-emerald-500/30 bg-emerald-500/8'
                              : 'border-border bg-background/60 hover:bg-accent/35'
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleCheck(item.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="mt-0.5"
                            aria-label={item.label}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={cn(
                                  'text-xs font-medium',
                                  checked && 'text-muted-foreground line-through'
                                )}
                              >
                                {item.label}
                              </span>
                              <span className="mono text-xs font-semibold text-sky-400">
                                {item.value}
                              </span>
                            </div>
                            {item.note && (
                              <div className="mt-1 text-[11px] text-muted-foreground">
                                {item.note}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* CHARTS SUB-TAB */}
      {subTab === 'charts' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden @[560px]/main:flex-row">
          <aside className="flex max-h-[140px] w-full shrink-0 flex-col gap-1 overflow-y-auto border-b bg-card/50 p-2 @[560px]/main:max-h-none @[560px]/main:w-[216px] @[560px]/main:border-r @[560px]/main:border-b-0">
            <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
              本地航图 / DCS 膝板图片
              {library.kneeboardSyncEnabled && (
                <div className="mt-0.5 text-emerald-400">已同步 DCS Kneeboard</div>
              )}
            </div>
            {library.charts.length === 0 ? (
              <div className="px-2 py-1.5 text-[11px] leading-relaxed text-muted-foreground">
                暂无导入的航图图片。将 Minsky 机场图等 PNG/JPG 放入{' '}
                <span className="mono text-foreground">data/library/charts/</span> 或你的{' '}
                <span className="mono text-foreground">Saved Games\DCS\Kneeboard\F-16C_50\</span>{' '}
                后点击右上角刷新。
              </div>
            ) : (
              library.charts.map((item) => {
                const active = selectedChart?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedChart(item);
                      setChartZoom(1);
                    }}
                    className={cn(
                      'flex w-full cursor-pointer flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left text-xs transition-colors',
                      active
                        ? 'border-border bg-accent text-foreground shadow-xs'
                        : 'border-transparent text-muted-foreground hover:bg-accent/40 hover:text-foreground'
                    )}
                  >
                    <span className="font-medium break-all">{item.name}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {item.source === 'dcs-kneeboard' ? 'DCS 原生膝板' : '本地航图库'} ·{' '}
                      {Math.max(1, Math.round(item.sizeBytes / 1024))} KB
                    </span>
                  </button>
                );
              })
            )}
          </aside>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-card/80 px-3 py-1.5 text-xs">
              <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium">
                <FileImage className="size-3.5 shrink-0 text-sky-400" />
                <span className="truncate">{selectedChart ? selectedChart.name : '航图预览区'}</span>
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="outline"
                  size="icon-xs"
                  onClick={() => setChartZoom((z) => Math.max(0.4, +(z - 0.2).toFixed(2)))}
                  aria-label="缩小航图"
                >
                  <ZoomOut className="size-3.5" />
                </Button>
                <span className="mono min-w-[42px] text-center text-[11px] text-muted-foreground">
                  {Math.round(chartZoom * 100)}%
                </span>
                <Button
                  variant="outline"
                  size="icon-xs"
                  onClick={() => setChartZoom((z) => Math.min(3.5, +(z + 0.2).toFixed(2)))}
                  aria-label="放大航图"
                >
                  <ZoomIn className="size-3.5" />
                </Button>
              </div>
            </div>

            <div className="viewer-stage flex min-h-0 flex-1 items-start justify-center overflow-auto p-3">
              {selectedChart ? (
                <img
                  src={`/api/library/file?id=${encodeURIComponent(selectedChart.id)}`}
                  alt={selectedChart.name}
                  style={{ width: `${chartZoom * 100}%` }}
                  className="block max-w-none rounded-md border shadow-sm"
                />
              ) : (
                <div className="max-w-sm pt-10 text-center text-muted-foreground">
                  <FileImage className="mx-auto mb-2 size-8 opacity-40" />
                  <div className="mb-1 text-sm font-semibold text-foreground">
                    支持 100% 离线高清航图查看
                  </div>
                  <p className="text-xs leading-relaxed">
                    推荐从 DCS User Files 下载 <strong className="text-foreground">Minsky</strong>{' '}
                    的高加索与西奈机场频率图，放入 <span className="mono text-foreground">data/library/charts/</span>
                    ，升空断网后依然可高清缩放查阅。
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MANUALS (PDF) SUB-TAB */}
      {subTab === 'manuals' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden @[560px]/main:flex-row">
          <aside className="flex max-h-[140px] w-full shrink-0 flex-col gap-1 overflow-y-auto border-b bg-card/50 p-2 @[560px]/main:max-h-none @[560px]/main:w-[216px] @[560px]/main:border-r @[560px]/main:border-b-0">
            <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
              战机 PDF 手册
            </div>
            {library.manuals.length === 0 ? (
              <div className="px-2 py-1.5 text-[11px] leading-relaxed text-muted-foreground">
                将 <strong className="text-foreground">Chuck&apos;s Guide F-16C</strong> 或 DCS 官方
                F-16C 手册 PDF 放入 <span className="mono text-foreground">data/library/manuals/</span>
                （也可运行本机导入脚本自动同步官方手册）。
              </div>
            ) : (
              library.manuals.map((item) => {
                const active = selectedManual?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedManual(item)}
                    className={cn(
                      'flex w-full cursor-pointer flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left text-xs transition-colors',
                      active
                        ? 'border-border bg-accent text-foreground shadow-xs'
                        : 'border-transparent text-muted-foreground hover:bg-accent/40 hover:text-foreground'
                    )}
                  >
                    <span className="font-medium break-all">{item.name}</span>
                    <span className="mono text-[10px] text-muted-foreground">
                      {(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                    </span>
                  </button>
                );
              })
            )}
          </aside>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
            <div className="viewer-toolbar flex shrink-0 items-center justify-between gap-2 border-b bg-card/80 px-3 py-1.5 text-xs">
              <div className="flex items-center gap-1.5">
                <BookOpen className="size-3.5 text-sky-400" />
                <Button
                  variant="outline"
                  size="icon-xs"
                  disabled={!pdfDoc || pdfPage <= 1}
                  onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                  aria-label="上一页"
                >
                  <ChevronLeft className="size-3.5" />
                </Button>
                <span className="mono min-w-[54px] text-center text-[11px]">
                  {pdfTotalPages > 0 ? `${pdfPage} / ${pdfTotalPages}` : '— / —'}
                </span>
                <Button
                  variant="outline"
                  size="icon-xs"
                  disabled={!pdfDoc || pdfPage >= pdfTotalPages}
                  onClick={() => setPdfPage((p) => Math.min(pdfTotalPages, p + 1))}
                  aria-label="下一页"
                >
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon-xs"
                  onClick={() => setPdfZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}
                  aria-label="缩小 PDF"
                >
                  <ZoomOut className="size-3.5" />
                </Button>
                <span className="mono min-w-[42px] text-center text-[11px] text-muted-foreground">
                  {Math.round(pdfZoom * 100)}%
                </span>
                <Button
                  variant="outline"
                  size="icon-xs"
                  onClick={() => setPdfZoom((z) => Math.min(2.8, +(z + 0.15).toFixed(2)))}
                  aria-label="放大 PDF"
                >
                  <ZoomIn className="size-3.5" />
                </Button>
              </div>
            </div>

            <div className="viewer-stage flex min-h-0 flex-1 items-start justify-center overflow-auto p-3">
              {pdfLoading && (
                <div className="pt-10 text-xs text-muted-foreground">正在离线渲染 PDF 页面…</div>
              )}
              {pdfError && <div className="pt-10 text-xs text-red-400">{pdfError}</div>}
              {!selectedManual && !pdfLoading && (
                <div className="max-w-sm pt-10 text-center text-muted-foreground">
                  <BookOpen className="mx-auto mb-2 size-8 opacity-40" />
                  <div className="mb-1 text-sm font-semibold text-foreground">
                    内置零外链离线 PDF 阅读器
                  </div>
                  <p className="text-xs leading-relaxed">
                    支持 Chuck&apos;s Guide、ED 官方 F-16C 指南等大型 PDF 分页快速渲染，并自动记住上次阅读页码。
                  </p>
                </div>
              )}
              {selectedManual && !pdfError && (
                <canvas
                  ref={pdfCanvasRef}
                  className={cn('rounded-md border shadow-sm', pdfLoading ? 'hidden' : 'block')}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
