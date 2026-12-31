import React, { useState } from 'react';
import {
  ShieldCheck,
  FileText,
  Brain,
  Terminal,
  Cpu,
  GitCompare,
  LayoutGrid,
  RefreshCw,
  BookTemplate,
  Upload,
  X,
} from 'lucide-react';
import { useGraphStore } from '../../store/useGraphStore';
import type { NodeTypeString } from '../../types/graph';
import { DAG_TEMPLATES, parseOpenAIMessagesToDag } from '../../utils/dagTemplates';

interface PaletteItem {
  code: string;
  type: NodeTypeString;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
  hoverClass: string;
  dotColor: string;
}

const PALETTE_ITEMS: PaletteItem[] = [
  {
    code: '01',
    type: 'system',
    label: 'System',
    subtitle: 'Pinned persona',
    icon: ShieldCheck,
    hoverClass: 'hover:bg-emerald-500/15 hover:text-emerald-300 hover:border-emerald-400/35',
    dotColor: '#34D399',
  },
  {
    code: '02',
    type: 'context_chunk',
    label: 'Context',
    subtitle: 'RAG evidence',
    icon: FileText,
    hoverClass: 'hover:bg-amber-500/15 hover:text-amber-300 hover:border-amber-400/35',
    dotColor: '#FBBF24',
  },
  {
    code: '03',
    type: 'memory_state',
    label: 'Memory',
    subtitle: 'State checkpoint',
    icon: Brain,
    hoverClass: 'hover:bg-sky-500/15 hover:text-sky-300 hover:border-sky-400/35',
    dotColor: '#38BDF8',
  },
  {
    code: '04',
    type: 'prompt_query',
    label: 'Prompt',
    subtitle: 'User instruction',
    icon: Terminal,
    hoverClass: 'hover:bg-cyan-500/15 hover:text-cyan-300 hover:border-cyan-400/35',
    dotColor: '#22D3EE',
  },
  {
    code: '05',
    type: 'llm_runner',
    label: 'Runner',
    subtitle: 'Model execution',
    icon: Cpu,
    hoverClass: 'hover:bg-purple-500/15 hover:text-purple-300 hover:border-purple-400/35',
    dotColor: '#A78BFA',
  },
  {
    code: '06',
    type: 'diff_fork',
    label: 'Diff / Fork',
    subtitle: 'A/B comparison',
    icon: GitCompare,
    hoverClass: 'hover:bg-fuchsia-500/15 hover:text-fuchsia-300 hover:border-fuchsia-400/35',
    dotColor: '#E879F9',
  },
];

export const CanvasToolbar: React.FC = () => {
  const addNode = useGraphStore((s) => s.addNode);
  const resetGraph = useGraphStore((s) => s.resetGraph);
  const loadTemplateGraph = useGraphStore((s) => s.loadTemplateGraph);
  const viewMode = useGraphStore((s) => s.viewMode);
  const theme = useGraphStore((s) => s.theme);
  const isLight = theme === 'light';
  const [showTemplates, setShowTemplates] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const handleImportJson = () => {
    const res = parseOpenAIMessagesToDag(importText);
    if (res.error) {
      setImportError(res.error);
      return;
    }
    setImportError(null);
    setImportText('');
    setShowTemplates(false);
    loadTemplateGraph(res.nodes, res.edges);
    window.dispatchEvent(new CustomEvent('loom:auto-arrange'));
  };

  const templatesPopover = showTemplates && (
    <div
      role="dialog"
      aria-label="Starter DAG templates and JSON importer"
      className={`absolute left-full top-0 ml-3 w-80 max-w-[calc(100vw-5rem)] p-3 space-y-3 z-40 ${
        isLight
          ? 'bg-white border-2 border-black shadow-[6px_6px_0px_#000000] text-black font-mono'
          : 'glass-panel rounded-2xl border border-white/[0.12] text-slate-100 shadow-obsidian'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono font-bold uppercase tracking-wider">
          Templates &amp; Import
        </span>
        <button
          type="button"
          onClick={() => setShowTemplates(false)}
          aria-label="Close templates panel"
          className="p-0.5 opacity-70 hover:opacity-100"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-1.5">
        {DAG_TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            onClick={() => {
              loadTemplateGraph(tpl.nodes, tpl.edges);
              setShowTemplates(false);
              window.dispatchEvent(new CustomEvent('loom:auto-arrange'));
            }}
            className={`w-full text-left p-2 transition-colors ${
              isLight
                ? 'border border-black hover:bg-black hover:text-white'
                : 'rounded-xl bg-white/[0.03] hover:bg-cyan-400/12 border border-white/[0.07] hover:border-cyan-400/35'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold truncate">{tpl.name}</span>
              <span
                className={`text-[9px] font-mono px-1.5 py-0.5 shrink-0 ${
                  isLight ? 'border border-current' : 'rounded-full bg-white/[0.07] text-cyan-300'
                }`}
              >
                {tpl.badge}
              </span>
            </div>
            <p className="text-[10px] opacity-75 mt-0.5 leading-snug">{tpl.description}</p>
          </button>
        ))}
      </div>

      <div className={`pt-2 border-t space-y-1.5 ${isLight ? 'border-black/25' : 'border-white/[0.08]'}`}>
        <div className="text-[10px] font-mono uppercase opacity-75 flex items-center gap-1">
          <Upload className="w-3 h-3" />
          Import OpenAI Messages JSON
        </div>
        <textarea
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          rows={3}
          placeholder='{"messages":[{"role":"system","content":"..."},{"role":"user","content":"..."}]}'
          className={`w-full p-2 text-[10px] font-mono resize-none focus:outline-none ${
            isLight
              ? 'border border-black bg-white text-black'
              : 'loom-recessed rounded-lg text-slate-200 placeholder:text-slate-600'
          }`}
        />
        {importError && (
          <p role="alert" className="text-[10px] font-mono text-rose-400">
            {importError}
          </p>
        )}
        <button
          type="button"
          onClick={handleImportJson}
          disabled={!importText.trim()}
          className={`w-full py-1.5 text-[10.5px] font-mono font-bold uppercase tracking-wider disabled:opacity-40 transition-colors ${
            isLight
              ? 'bg-black text-white border border-black'
              : 'rounded-lg bg-cyan-400/20 hover:bg-cyan-400/30 text-cyan-200 border border-cyan-400/40'
          }`}
        >
          Import to Canvas
        </button>
      </div>
    </div>
  );

  const handleAutoArrange = () => {
    window.dispatchEvent(new CustomEvent('loom:auto-arrange'));
  };

  if (isLight) {
    return (
      <aside
        aria-label="Node Palette"
        className="gsap-toolbar absolute left-4 top-1/2 -translate-y-1/2 z-20 font-mono"
      >
        <div className="glass-panel p-1 flex flex-col items-center gap-1">
          {PALETTE_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.type}
                type="button"
                onClick={() => addNode(item.type)}
                aria-label={`Add ${item.label} Node`}
                className="group relative w-9 h-9 flex items-center justify-center text-black hover:bg-black hover:text-white transition-colors"
              >
                <Icon className="w-4 h-4" />
                <div className="pointer-events-none absolute left-full ml-3 px-2.5 py-1.5 border bg-black text-white border-black opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-120 whitespace-nowrap z-30">
                  <div className="text-[10px] font-bold tracking-[0.12em] uppercase">
                    {item.code} // ADD_{item.label}
                  </div>
                  <div className="text-[9px] opacity-75">{item.subtitle}</div>
                </div>
              </button>
            );
          })}

          <div className="w-6 h-px my-1 bg-black/30" />

          <button
            type="button"
            onClick={() => setShowTemplates((v) => !v)}
            aria-label="Open Starter Templates and JSON Importer"
            aria-expanded={showTemplates}
            className="group relative w-9 h-9 flex items-center justify-center text-black hover:bg-black hover:text-white transition-colors"
          >
            <BookTemplate className="w-4 h-4" />
            <div className="pointer-events-none absolute left-full ml-3 px-2.5 py-1.5 border bg-black text-white border-black opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-120 whitespace-nowrap z-30">
              <div className="text-[10px] font-bold tracking-[0.12em]">&gt; TEMPLATES</div>
              <div className="text-[9px] opacity-75">Presets &amp; JSON import</div>
            </div>
          </button>

          {viewMode === '2d' && (
            <button
              type="button"
              onClick={handleAutoArrange}
              aria-label="Auto-Arrange DAG Layout"
              aria-keyshortcuts="Alt+Shift+A"
              className="group relative w-9 h-9 flex items-center justify-center text-black hover:bg-black hover:text-white transition-colors"
            >
              <LayoutGrid className="w-4 h-4" />
              <div className="pointer-events-none absolute left-full ml-3 px-2.5 py-1.5 border bg-black text-white border-black opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-120 whitespace-nowrap z-30">
                <div className="text-[10px] font-bold tracking-[0.12em]">&gt; AUTO_ARRANGE</div>
                <div className="text-[9px] opacity-75">Snap DAG to columns</div>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={resetGraph}
            aria-label="Reset to Blueprint Seed Graph"
            className="group relative w-9 h-9 flex items-center justify-center text-black hover:bg-black hover:text-white transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <div className="pointer-events-none absolute left-full ml-3 px-2.5 py-1.5 border bg-black text-white border-black opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-120 whitespace-nowrap z-30">
              <div className="text-[10px] font-bold tracking-[0.12em]">&gt; RESET_CANVAS</div>
              <div className="text-[9px] opacity-75">Restore seed blueprint</div>
            </div>
          </button>
          {templatesPopover}
        </div>
      </aside>
    );
  }

  /* DARK MODE — OBSIDIAN ATELIER */
  return (
    <aside
      aria-label="Node Palette"
      className="gsap-toolbar absolute left-4 top-1/2 -translate-y-1/2 z-20"
    >
      <div className="glass-panel rounded-2xl p-1.5 flex flex-col items-center gap-1">
        {PALETTE_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.type}
              type="button"
              onClick={() => addNode(item.type)}
              aria-label={`Add ${item.label} Node`}
              className={`group relative w-10 h-10 rounded-xl border border-transparent text-slate-400 flex items-center justify-center transition-all duration-150 active:scale-[0.94] ${item.hoverClass}`}
            >
              <Icon className="w-4 h-4 transition-transform duration-150 group-hover:scale-110" />
              <span
                aria-hidden="true"
                className="absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full opacity-70 group-hover:opacity-100 transition-opacity"
                style={{ backgroundColor: item.dotColor }}
              />

              <div className="pointer-events-none absolute left-full ml-3 px-2.5 py-1.5 rounded-xl bg-[#0D101B]/95 border border-white/10 shadow-obsidian backdrop-blur-xl opacity-0 -translate-x-1.5 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 whitespace-nowrap z-30">
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: item.dotColor }}
                  />
                  <span className="text-[11px] font-display font-semibold text-slate-100">
                    Add {item.label}
                  </span>
                </div>
                <div className="text-[9.5px] font-mono text-slate-400 mt-0.5">{item.subtitle}</div>
              </div>
            </button>
          );
        })}

        <div className="w-6 h-px bg-white/[0.08] my-1" />

        <button
          type="button"
          onClick={() => setShowTemplates((v) => !v)}
          aria-label="Open Starter Templates and JSON Importer"
          aria-expanded={showTemplates}
          className="group relative w-10 h-10 rounded-xl border border-transparent text-slate-400 hover:bg-purple-500/15 hover:text-purple-200 hover:border-purple-400/35 flex items-center justify-center transition-all duration-150 active:scale-[0.94]"
        >
          <BookTemplate className="w-4 h-4 transition-transform duration-150 group-hover:scale-110" />
          <div className="pointer-events-none absolute left-full ml-3 px-2.5 py-1.5 rounded-xl bg-[#0D101B]/95 border border-white/10 shadow-obsidian backdrop-blur-xl opacity-0 -translate-x-1.5 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 transition-all duration-150 whitespace-nowrap z-30">
            <div className="text-[11px] font-display font-semibold text-slate-100">
              Templates &amp; Import
            </div>
            <div className="text-[9.5px] font-mono text-slate-400 mt-0.5">
              Load presets or OpenAI JSON
            </div>
          </div>
        </button>

        {viewMode === '2d' && (
          <button
            type="button"
            onClick={handleAutoArrange}
            aria-label="Auto-Arrange DAG Layout"
            aria-keyshortcuts="Alt+Shift+A"
            className="group relative w-10 h-10 rounded-xl border border-transparent text-slate-400 hover:bg-cyan-500/15 hover:text-cyan-300 hover:border-cyan-400/35 flex items-center justify-center transition-all duration-150 active:scale-[0.94]"
          >
            <LayoutGrid className="w-4 h-4 transition-transform duration-150 group-hover:scale-110" />
            <div className="pointer-events-none absolute left-full ml-3 px-2.5 py-1.5 rounded-xl bg-[#0D101B]/95 border border-white/10 shadow-obsidian backdrop-blur-xl opacity-0 -translate-x-1.5 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 whitespace-nowrap z-30">
              <div className="text-[11px] font-display font-semibold text-slate-100">
                Auto-Arrange
              </div>
              <div className="text-[9.5px] font-mono text-slate-400 mt-0.5">
                Snap DAG to clean columns
              </div>
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={resetGraph}
          aria-label="Reset to Blueprint Seed Graph"
          className="group relative w-10 h-10 rounded-xl border border-transparent text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 hover:border-rose-400/35 flex items-center justify-center transition-all duration-150 active:scale-[0.94]"
        >
          <RefreshCw className="w-4 h-4 transition-transform duration-300 group-hover:-rotate-90" />
          <div className="pointer-events-none absolute left-full ml-3 px-2.5 py-1.5 rounded-xl bg-[#0D101B]/95 border border-white/10 shadow-obsidian backdrop-blur-xl opacity-0 -translate-x-1.5 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 whitespace-nowrap z-30">
            <div className="text-[11px] font-display font-semibold text-slate-100">
              Reset Canvas
            </div>
            <div className="text-[9.5px] font-mono text-slate-400 mt-0.5">
              Restore seed blueprint
            </div>
          </div>
        </button>
        {templatesPopover}
      </div>
    </aside>
  );
};
