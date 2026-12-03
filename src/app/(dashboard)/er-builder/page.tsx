'use client';

import { useMemo, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { Box, BookOpen } from 'lucide-react';
import { useERStore } from '@/features/er-builder/store';
import { ERCanvas } from '@/features/er-builder/components/er-canvas';
import { ERToolbar } from '@/features/er-builder/components/er-toolbar';
import { PropertiesPanel } from '@/features/er-builder/components/properties-panel';
import { SchemaPanel } from '@/features/er-builder/components/schema-panel';
import { erToRelational } from '@/features/er-builder/lib/er-to-relational';
import { ER_PRESETS } from '@/features/er-builder/lib/er-presets';
import { cn } from '@/shared/lib/cn';

type PanelTab = 'inspect' | 'schema';

export default function ERBuilderPage() {
  const entities = useERStore((s) => s.entities);
  const attributes = useERStore((s) => s.attributes);
  const relationships = useERStore((s) => s.relationships);
  const loadDiagram = useERStore((s) => s.loadDiagram);
  const [showPanel, setShowPanel] = useState(true);
  const [tab, setTab] = useState<PanelTab>('inspect');

  // Picking a node on the canvas brings its properties into view.
  const selectedId = useERStore((s) => s.selectedId);
  const [prevSelected, setPrevSelected] = useState(selectedId);
  if (prevSelected !== selectedId) {
    setPrevSelected(selectedId);
    if (selectedId) setTab('inspect');
  }

  const tables = useMemo(
    () => erToRelational({ entities, attributes, relationships }),
    [entities, attributes, relationships],
  );

  const isEmpty = entities.length === 0;

  return (
    <ReactFlowProvider>
      <div className="qc-sandbox-page flex h-full min-h-0 flex-col">
        <ERToolbar
          showPanel={showPanel}
          onTogglePanel={() => setShowPanel((v) => !v)}
          onConvert={() => {
            setTab('schema');
            setShowPanel(true);
          }}
        />

        <div className="flex min-h-0 flex-1">
          <div className="relative min-w-0 flex-1">
            <ERCanvas />
            {isEmpty && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <div className="pointer-events-auto max-w-sm text-center">
                  <Box size={22} className="mx-auto text-violet-400" />
                  <p className="mt-3 text-sm font-medium text-foreground">Start with an entity</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Use Entity in the toolbar, then add attributes and relationships. Or open an example:
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {ER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => loadDiagram(preset.build())}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground/90 transition-colors hover:bg-muted"
                      >
                        <BookOpen size={13} className="text-amber-400" />
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {showPanel && (
            <aside className="flex w-80 shrink-0 flex-col border-l border-border bg-surface-soft">
              <div className="flex shrink-0 items-center gap-1 border-b border-border p-2">
                {(
                  [
                    ['inspect', 'Inspect'],
                    ['schema', `Tables${tables.length ? ` · ${tables.length}` : ''}`],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setTab(value)}
                    aria-pressed={tab === value}
                    className={cn(
                      'h-7 flex-1 rounded-md text-xs font-medium transition-colors',
                      tab === value ? 'bg-card text-foreground shadow-sm ring-1 ring-border' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="min-h-0 flex-1">
                {tab === 'inspect' ? <PropertiesPanel /> : <SchemaPanel tables={tables} />}
              </div>
            </aside>
          )}
        </div>
      </div>
    </ReactFlowProvider>
  );
}
