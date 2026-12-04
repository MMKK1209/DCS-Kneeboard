import { useEffect, useMemo, useRef, useState } from 'react';
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ChecklistDocument, LibraryCatalog, LibraryItem } from '@dcs-efb/shared';
import {
  BookOpen,
  Check,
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
import { Button } from '@/components/ui/button';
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

  // The first unchecked item is the one the pilot is working on; it gets the focus treatment
  const currentItemKey = useMemo(() => {
    for (const section of checklistDoc.sections) {
      for (const item of section.items) {
        const key = `${checklistDoc.id}:${item.id}`;
        if (!checkedMap[key]) return key;
      }
    }
    return null;
  }, [checklistDoc, checkedMap]);

  const totals = useMemo(() => {
    let done = 0;
    let all = 0;
    for (const section of checklistDoc.sections) {
      for (const item of section.items) {
        all += 1;
        if (checkedMap[`${checklistDoc.id}:${item.id}`]) done += 1;
      }
    }
    return { done, all };
  }, [checklistDoc, checkedMap]);

  const itemRefs = useRef(new Map<string, HTMLElement>());
  const lastScrolledKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (subTab !== 'checklists' || !currentItemKey) return;
    if (lastScrolledKeyRef.current === currentItemKey) return;
    lastScrolledKeyRef.current = currentItemKey;
    const el = itemRefs.current.get(currentItemKey);
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [currentItemKey, subTab]);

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
            <TabsTrigger value="charts">
              航图<span className="mono text-muted-foreground">{library.charts.length}</span>
            </TabsTrigger>
            <TabsTrigger value="manuals">
              手册<span className="mono text-muted-foreground">{library.manuals.length}</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => void onRefreshLibrary()}
          title="重新扫描资料文件夹"
          aria-label="重新扫描资料文件夹"
        >
          <RefreshCw className="size-4" />
        </Button>
      </div>

      {/* CHECKLISTS SUB-TAB */}
      {subTab === 'checklists' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-background/95 px-3 py-2.5 backdrop-blur-sm @[460px]/main:px-4">
            <Select value={activeChecklistId} onValueChange={setActiveChecklistId}>
              <SelectTrigger className="max-w-[320px] min-w-0 flex-1">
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
            <div className="flex shrink-0 items-center gap-3">
              <span className="text-xs text-muted-foreground">
                <span className="mono text-sm font-bold text-foreground">{totals.done}</span> / {totals.all}
              </span>
              <Button variant="outline" size="sm" onClick={() => resetChecklist()}>
                <RotateCcw className="size-3.5" />
                全部重置
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3 p-3 @[460px]/main:p-4">
            {checklistDoc.sections.map((section) => {
              const doneCount = section.items.filter(
                (item) => checkedMap[`${checklistDoc.id}:${item.id}`]
              ).length;
              const allDone = doneCount === section.items.length && section.items.length > 0;
              return (
                <section key={section.id} className="panel overflow-hidden">
                  <header className="flex items-center justify-between gap-3 border-b px-3.5 py-2.5">
                    <h2 className={cn('panel-title min-w-0', allDone && 'text-ok')}>{section.title}</h2>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className={cn('mono text-xs font-bold', allDone ? 'text-ok' : 'text-muted-foreground')}>
                        {doneCount}/{section.items.length}
                      </span>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-muted-foreground"
                        onClick={() => resetChecklist(section.items.map((i) => i.id))}
                      >
                        重置
                      </Button>
                    </div>
                  </header>

                  {/* Segmented progress: one tick per item */}
                  <div className="flex gap-0.5 px-3.5 pt-2" aria-hidden="true">
                    {section.items.map((item) => (
                      <span
                        key={item.id}
                        className={cn(
                          'h-1 flex-1 rounded-[1px]',
                          checkedMap[`${checklistDoc.id}:${item.id}`] ? (allDone ? 'bg-ok' : 'bg-foreground/80') : 'bg-muted'
                        )}
                      />
                    ))}
                  </div>

                  <ul className="flex flex-col py-1.5">
                    {section.items.map((item) => {
                      const key = `${checklistDoc.id}:${item.id}`;
                      const checked = Boolean(checkedMap[key]);
                      const isCurrent = key === currentItemKey;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            ref={(el) => {
                              if (el) itemRefs.current.set(key, el);
                              else itemRefs.current.delete(key);
                            }}
                            onClick={() => toggleCheck(item.id)}
                            className={cn(
                              'relative flex min-h-11 w-full cursor-pointer items-start gap-3 px-3.5 py-2.5 text-left transition-colors outline-none focus-visible:bg-accent',
                              isCurrent ? 'bg-sel/8' : 'hover:bg-accent/50'
                            )}
                          >
                            {isCurrent && (
                              <span className="absolute inset-y-1 left-0 w-[3px] rounded-r-[2px] bg-sel" aria-hidden="true" />
                            )}
                            <span
                              aria-hidden="true"
                              className={cn(
                                'mt-px flex size-5 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                                checked
                                  ? 'border-ok bg-ok text-glass'
                                  : isCurrent
                                    ? 'border-sel'
                                    : 'border-input'
                              )}
                            >
                              {checked && <Check className="size-3.5 stroke-[3]" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                                <span
                                  className={cn(
                                    'text-[13px] leading-snug font-bold',
                                    checked ? 'text-muted-foreground' : 'text-foreground'
                                  )}
                                >
                                  {item.label}
                                </span>
                                <span
                                  className={cn(
                                    'text-[13px] leading-snug font-bold',
                                    checked ? 'text-muted-foreground/70' : isCurrent ? 'text-sel' : 'text-foreground/85'
                                  )}
                                >
                                  {item.value}
                                </span>
                              </span>
                              {item.note && (
                                <span
                                  className={cn(
                                    'mt-1 block text-xs leading-relaxed',
                                    checked ? 'text-muted-foreground/60' : 'text-muted-foreground'
                                  )}
                                >
                                  {item.note}
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}

            {totals.all > 0 && totals.done === totals.all && (
              <div className="rounded-[5px] border border-ok/40 bg-ok/8 px-3.5 py-3 text-xs font-bold text-ok">
                检查单已全部完成。
              </div>
            )}
          </div>
        </div>
      )}

      {/* CHARTS SUB-TAB */}
      {subTab === 'charts' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden @[560px]/main:flex-row">
          <aside className="flex max-h-[140px] w-full shrink-0 flex-col gap-1 overflow-y-auto border-b bg-card/50 p-2 @[560px]/main:max-h-none @[560px]/main:w-[216px] @[560px]/main:border-r @[560px]/main:border-b-0">
            <div className="px-2 py-1 text-xs font-bold text-muted-foreground">
              航图与膝板图片
              {library.kneeboardSyncEnabled && (
                <div className="mt-0.5 text-2xs font-normal text-ok">已同步 DCS 膝板文件夹</div>
              )}
            </div>
            {library.charts.length === 0 ? (
              <div className="px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
                把 PNG 或 JPG 航图放进 <span className="coord text-foreground">library/charts</span> 或{' '}
                <span className="coord text-foreground">Saved Games\DCS\Kneeboard\F-16C_50</span>，然后点右上角刷新。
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
                      'relative flex w-full cursor-pointer flex-col gap-0.5 rounded-[4px] px-2.5 py-2 text-left text-xs transition-colors',
                      active
                        ? 'bg-accent text-foreground shadow-[inset_3px_0_0_var(--sel)]'
                        : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground'
                    )}
                  >
                    <span className="font-bold break-all">{item.name}</span>
                    <span className="text-2xs text-muted-foreground">
                      {item.source === 'dcs-kneeboard' ? 'DCS 膝板' : '本地航图'}，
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
                <FileImage className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{selectedChart ? selectedChart.name : '未选择航图'}</span>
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
                <span className="mono min-w-[42px] text-center text-xs text-muted-foreground">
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
                  className="block max-w-none rounded-[4px] border"
                />
              ) : (
                <div className="max-w-sm pt-10 text-center text-muted-foreground">
                  <FileImage className="mx-auto mb-2 size-8 opacity-40" />
                  <div className="panel-title mb-1.5">还没有航图</div>
                  <p className="text-xs leading-relaxed">
                    可以从 DCS User Files 下载机场图（例如 Minsky 的高加索、西奈航图），放进{' '}
                    <span className="coord text-foreground">library/charts</span>。离线时也能缩放查看。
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
            <div className="px-2 py-1 text-xs font-bold text-muted-foreground">PDF 手册</div>
            {library.manuals.length === 0 ? (
              <div className="px-2 py-1.5 text-xs leading-relaxed text-muted-foreground">
                把 PDF 手册（例如 Chuck&apos;s Guide 或 DCS 官方 F-16C 手册）放进{' '}
                <span className="coord text-foreground">library/manuals</span>，然后点右上角刷新。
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
                      'relative flex w-full cursor-pointer flex-col gap-0.5 rounded-[4px] px-2.5 py-2 text-left text-xs transition-colors',
                      active
                        ? 'bg-accent text-foreground shadow-[inset_3px_0_0_var(--sel)]'
                        : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground'
                    )}
                  >
                    <span className="font-bold break-all">{item.name}</span>
                    <span className="mono text-2xs text-muted-foreground">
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
                <BookOpen className="size-3.5 text-muted-foreground" />
                <Button
                  variant="outline"
                  size="icon-xs"
                  disabled={!pdfDoc || pdfPage <= 1}
                  onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                  aria-label="上一页"
                >
                  <ChevronLeft className="size-3.5" />
                </Button>
                <span className="mono min-w-[54px] text-center text-xs font-bold">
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
                <span className="mono min-w-[42px] text-center text-xs text-muted-foreground">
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
                <div className="pt-10 text-xs text-muted-foreground">正在加载页面…</div>
              )}
              {pdfError && <div className="pt-10 text-xs text-warn">无法打开这个 PDF：{pdfError}</div>}
              {!selectedManual && !pdfLoading && (
                <div className="max-w-sm pt-10 text-center text-muted-foreground">
                  <BookOpen className="mx-auto mb-2 size-8 opacity-40" />
                  <div className="panel-title mb-1.5">还没有手册</div>
                  <p className="text-xs leading-relaxed">
                    放入 PDF 后在左侧选择即可阅读，会记住每本手册上次看到的页码。
                  </p>
                </div>
              )}
              {selectedManual && !pdfError && (
                <canvas
                  ref={pdfCanvasRef}
                  className={cn('rounded-[4px] border', pdfLoading ? 'hidden' : 'block')}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
