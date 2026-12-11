import React, { Suspense, lazy, useState } from 'react';
import { Layers, SlidersHorizontal, X } from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { useCustomizationStore } from '../../stores/customization-store';
import { useViewportStore } from '../../stores/viewport-store';
import { ComponentCatalog } from './component-catalog';
import { ComponentInspector } from './component-inspector';
import { CustomizationBar } from './customization-bar';
import { ViewportToolbar } from './viewport-toolbar';

const LazySceneCanvas = lazy(() =>
  import('../three/scene-canvas').then((m) => ({ default: m.SceneCanvas }))
);

export const StudioWorkspace: React.FC = () => {
  const zenMode = useViewportStore((s) => s.zenMode);
  const platformId = useCustomizationStore((s) => s.platformId);
  const platform = PLATFORMS[platformId];

  const [mobileDrawer, setMobileDrawer] = useState<'none' | 'catalog' | 'inspector'>('none');

  return (
    <div className="relative flex h-[calc(100vh-56px)] w-full overflow-hidden bg-[#F8FAFC]">
      {/* Left Desktop Catalog Panel (280px) */}
      {!zenMode && (
        <div className="hidden h-full w-[280px] shrink-0 lg:block">
          <ComponentCatalog />
        </div>
      )}

      {/* Center Interactive 3D Viewport (dominant focal area) */}
      <main className="relative flex-1 overflow-hidden">
        <ViewportToolbar />

        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center bg-[#F4F6FA]">
              <div className="text-center">
                <p className="text-sm font-medium text-[#111827]">Initializing 3D Studio…</p>
                <p className="mt-1 text-xs text-[#64748B]">
                  Preparing {platform.name} geometry and PBR studio lighting
                </p>
              </div>
            </div>
          }
        >
          <LazySceneCanvas />
        </Suspense>

        {!zenMode && <CustomizationBar />}

        {/* Mobile / Tablet Drawer Triggers (shown below lg breakpoint) */}
        <div className="pointer-events-none absolute right-3 bottom-20 left-3 z-10 flex items-center justify-between lg:hidden">
          <button
            type="button"
            onClick={() => setMobileDrawer('catalog')}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] shadow-sm"
          >
            <Layers className="h-3.5 w-3.5 text-[#6366F1]" />
            Catalog
          </button>
          <button
            type="button"
            onClick={() => setMobileDrawer('inspector')}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] shadow-sm"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#6366F1]" />
            Inspector
          </button>
        </div>
      </main>

      {/* Right Desktop Inspector Panel (304px) */}
      {!zenMode && (
        <div className="hidden h-full w-[304px] shrink-0 lg:block">
          <ComponentInspector />
        </div>
      )}

      {/* Responsive Slide-over Drawers for Tablet & Mobile */}
      {mobileDrawer !== 'none' && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#0F172A]/25"
            onClick={() => setMobileDrawer('none')}
            aria-hidden="true"
          />
          <div
            className={`relative z-10 flex h-full w-[310px] max-w-[88vw] flex-col bg-white shadow-xl ${
              mobileDrawer === 'inspector' ? 'ml-auto' : ''
            }`}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
              <span className="text-xs font-semibold text-[#111827]">
                {mobileDrawer === 'catalog' ? 'Component Catalog' : 'Inspector & Build Summary'}
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawer('none')}
                className="rounded-lg p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
                aria-label="Close panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              {mobileDrawer === 'catalog' ? (
                <ComponentCatalog onSelectDone={() => setMobileDrawer('none')} />
              ) : (
                <ComponentInspector />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
