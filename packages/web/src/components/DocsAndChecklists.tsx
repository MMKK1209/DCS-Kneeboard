import { useEffect, useRef, useState } from 'react';
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ChecklistDocument, LibraryCatalog, LibraryItem } from '@dcs-efb/shared';
import {
  BookOpen,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FileImage,
  Moon,
  RefreshCw,
  RotateCcw,
  Square,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { BUILTIN_F16_CHECKLIST } from '../data/demoFlight';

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
  const [nightInvert, setNightInvert] = useState(true);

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

  // Render active PDF page onto canvas
  useEffect(() => {
    if (!pdfDoc || !pdfCanvasRef.current || pdfPage < 1) return;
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
  }, [pdfDoc, pdfPage, pdfZoom, selectedManual]);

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

  return (
    <div className="docs-shell">
      {/* Sub-navigation & Night Invert Toggle */}
      <div className="docs-subbar">
        <div className="segmented">
          <button
            className={`seg-btn ${subTab === 'checklists' ? 'active' : ''}`}
            onClick={() => setSubTab('checklists')}
          >
            检查单
          </button>
          <button
            className={`seg-btn ${subTab === 'charts' ? 'active' : ''}`}
            onClick={() => setSubTab('charts')}
          >
            航图 ({library.charts.length})
          </button>
          <button
            className={`seg-btn ${subTab === 'manuals' ? 'active' : ''}`}
            onClick={() => setSubTab('manuals')}
          >
            战机手册 ({library.manuals.length})
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {subTab !== 'checklists' && (
            <button
              className={`icon-btn ${nightInvert ? 'active' : ''}`}
              onClick={() => setNightInvert((v) => !v)}
              title="将白底航图或 PDF 手册反色为夜间护眼模式"
            >
              <Moon size={13} />
              夜间反色
            </button>
          )}
          <button className="icon-btn" onClick={() => void onRefreshLibrary()} title="重新扫描本地资料库">
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {/* CHECKLISTS SUB-TAB */}
      {subTab === 'checklists' && (
        <div className="panel-scroll">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <select
              className="theater-select"
              style={{ height: 30, fontSize: 12 }}
              value={activeChecklistId}
              onChange={(e) => setActiveChecklistId(e.target.value)}
            >
              {(library.checklists.length > 0
                ? library.checklists
                : [{ id: BUILTIN_F16_CHECKLIST.id, title: BUILTIN_F16_CHECKLIST.title }]
              ).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <button className="icon-btn" onClick={() => resetChecklist()}>
              <RotateCcw size={13} />
              全部重置
            </button>
          </div>

          {checklistDoc.sections.map((section) => {
            const doneCount = section.items.filter(
              (item) => checkedMap[`${checklistDoc.id}:${item.id}`]
            ).length;
            return (
              <div key={section.id} className="surface-card">
                <div className="section-heading">
                  <span>{section.title}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      className="mono"
                      style={{
                        fontSize: 11,
                        color: doneCount === section.items.length ? '#4ade80' : '#93a4b8'
                      }}
                    >
                      {doneCount}/{section.items.length}
                    </span>
                    <button
                      className="icon-btn"
                      style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                      onClick={() => resetChecklist(section.items.map((i) => i.id))}
                    >
                      重置
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {section.items.map((item) => {
                    const checked = Boolean(checkedMap[`${checklistDoc.id}:${item.id}`]);
                    return (
                      <div
                        key={item.id}
                        className={`checklist-item ${checked ? 'checked' : ''}`}
                        onClick={() => toggleCheck(item.id)}
                      >
                        <div style={{ marginTop: 1, color: checked ? '#22c55e' : '#64768a' }}>
                          {checked ? <CheckSquare size={16} /> : <Square size={16} />}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                            <span className="cl-label" style={{ fontSize: 12, fontWeight: 600 }}>
                              {item.label}
                            </span>
                            <span className="mono" style={{ fontSize: 12, color: '#38bdf8', fontWeight: 600 }}>
                              {item.value}
                            </span>
                          </div>
                          {item.note && (
                            <div style={{ fontSize: 11, color: '#8fa1b5', marginTop: 3 }}>{item.note}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CHARTS SUB-TAB */}
      {subTab === 'charts' && (
        <div className="docs-body">
          <div className="docs-sidebar">
            <div style={{ fontSize: 11, color: '#64768a', padding: '2px 4px 6px' }}>
              本地航图 / DCS 膝板图片
              {library.kneeboardSyncEnabled && (
                <div style={{ color: '#4ade80', marginTop: 2 }}>已同步 DCS Kneeboard</div>
              )}
            </div>
            {library.charts.length === 0 ? (
              <div style={{ fontSize: 11, color: '#93a4b8', padding: 6, lineHeight: 1.55 }}>
                暂无导入的航图图片。将 Minsky 机场图等 PNG/JPG 放入 <span className="mono">data/library/charts/</span>{' '}
                或你的 <span className="mono">Saved Games\DCS\Kneeboard\F-16C_50\</span> 后点击右上角刷新。
              </div>
            ) : (
              library.charts.map((item) => (
                <button
                  key={item.id}
                  className={`doc-item-btn ${selectedChart?.id === item.id ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedChart(item);
                    setChartZoom(1);
                  }}
                >
                  <span style={{ fontWeight: 600, wordBreak: 'break-all' }}>{item.name}</span>
                  <span style={{ fontSize: 10, color: '#64768a' }}>
                    {item.source === 'dcs-kneeboard' ? 'DCS 原生膝板' : '本地航图库'} ·{' '}
                    {Math.max(1, Math.round(item.sizeBytes / 1024))} KB
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="docs-viewer">
            <div className="viewer-toolbar">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <FileImage size={14} color="#38bdf8" />
                {selectedChart ? selectedChart.name : '航图预览区'}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <button className="icon-btn" onClick={() => setChartZoom((z) => Math.max(0.4, +(z - 0.2).toFixed(2)))}>
                  <ZoomOut size={13} />
                </button>
                <span className="mono" style={{ minWidth: 42, textAlign: 'center', fontSize: 11 }}>
                  {Math.round(chartZoom * 100)}%
                </span>
                <button className="icon-btn" onClick={() => setChartZoom((z) => Math.min(3.5, +(z + 0.2).toFixed(2)))}>
                  <ZoomIn size={13} />
                </button>
              </div>
            </div>
            <div className="viewer-stage">
              {selectedChart ? (
                <img
                  src={`/api/library/file?id=${encodeURIComponent(selectedChart.id)}`}
                  alt={selectedChart.name}
                  className={nightInvert ? 'night-invert' : ''}
                  style={{
                    width: `${chartZoom * 100}%`,
                    maxWidth: 'none',
                    borderRadius: 6,
                    display: 'block'
                  }}
                />
              ) : (
                <div style={{ maxWidth: 400, textAlign: 'center', color: '#8fa1b5', paddingTop: 32, lineHeight: 1.7 }}>
                  <FileImage size={32} color="#36475c" style={{ marginBottom: 8 }} />
                  <div style={{ fontWeight: 600, color: '#edf2f7', marginBottom: 4 }}>支持 100% 离线高清航图查看</div>
                  <div style={{ fontSize: 12 }}>
                    推荐从 DCS User Files 下载 <strong>Minsky</strong> 的高加索与西奈机场频率图，放入{' '}
                    <span className="mono">data/library/charts/</span>，升空断网后依然可高清缩放查阅。
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MANUALS (PDF) SUB-TAB */}
      {subTab === 'manuals' && (
        <div className="docs-body">
          <div className="docs-sidebar">
            <div style={{ fontSize: 11, color: '#64768a', padding: '2px 4px 6px' }}>战机 PDF 手册</div>
            {library.manuals.length === 0 ? (
              <div style={{ fontSize: 11, color: '#93a4b8', padding: 6, lineHeight: 1.55 }}>
                将 <strong>Chuck&apos;s Guide F-16C</strong> 或 DCS 官方 F-16C 手册 PDF 放入{' '}
                <span className="mono">data/library/manuals/</span>（也可运行本机导入脚本自动同步官方手册）。
              </div>
            ) : (
              library.manuals.map((item) => (
                <button
                  key={item.id}
                  className={`doc-item-btn ${selectedManual?.id === item.id ? 'active' : ''}`}
                  onClick={() => setSelectedManual(item)}
                >
                  <span style={{ fontWeight: 600, wordBreak: 'break-all' }}>{item.name}</span>
                  <span style={{ fontSize: 10, color: '#64768a' }}>
                    {(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="docs-viewer">
            <div className="viewer-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <BookOpen size={14} color="#38bdf8" />
                <button
                  className="icon-btn"
                  disabled={!pdfDoc || pdfPage <= 1}
                  onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="mono" style={{ fontSize: 11 }}>
                  {pdfTotalPages > 0 ? `${pdfPage} / ${pdfTotalPages}` : '— / —'}
                </span>
                <button
                  className="icon-btn"
                  disabled={!pdfDoc || pdfPage >= pdfTotalPages}
                  onClick={() => setPdfPage((p) => Math.min(pdfTotalPages, p + 1))}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <button className="icon-btn" onClick={() => setPdfZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}>
                  <ZoomOut size={13} />
                </button>
                <span className="mono" style={{ minWidth: 42, textAlign: 'center', fontSize: 11 }}>
                  {Math.round(pdfZoom * 100)}%
                </span>
                <button className="icon-btn" onClick={() => setPdfZoom((z) => Math.min(2.8, +(z + 0.15).toFixed(2)))}>
                  <ZoomIn size={13} />
                </button>
              </div>
            </div>

            <div className="viewer-stage">
              {pdfLoading && <div style={{ color: '#93a4b8', paddingTop: 32 }}>正在离线渲染 PDF 页面…</div>}
              {pdfError && <div style={{ color: '#f87171', paddingTop: 32 }}>{pdfError}</div>}
              {!selectedManual && !pdfLoading && (
                <div style={{ maxWidth: 400, textAlign: 'center', color: '#8fa1b5', paddingTop: 32, lineHeight: 1.7 }}>
                  <BookOpen size={32} color="#36475c" style={{ marginBottom: 8 }} />
                  <div style={{ fontWeight: 600, color: '#edf2f7', marginBottom: 4 }}>内置零外链离线 PDF 阅读器</div>
                  <div style={{ fontSize: 12 }}>
                    支持 Chuck&apos;s Guide、ED 官方 F-16C 指南等大型 PDF 分页快速渲染，自动记住上次阅读页码并支持夜间反色护眼。
                  </div>
                </div>
              )}
              {selectedManual && !pdfError && (
                <canvas
                  ref={pdfCanvasRef}
                  className={nightInvert ? 'night-invert' : ''}
                  style={{ borderRadius: 6, display: pdfLoading ? 'none' : 'block' }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
