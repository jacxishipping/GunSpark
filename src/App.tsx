import React, { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { BuildsPage } from './components/builds/builds-page';
import { CatalogManagerPage } from './components/catalog/catalog-manager-page';
import { AppHeader } from './components/layout/app-header';
import { RangeWorkspace } from './components/range/range-workspace';
import { SettingsPage } from './components/settings/settings-page';
import { SharedBuildPage } from './components/share/shared-build-page';
import { StudioWorkspace } from './components/studio/studio-workspace';
import { ToastHost } from './components/ui/toast-host';
import { GunVaultPage } from './components/vault/gun-vault-page';
import { useAuthStore } from './stores/auth-store';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled gracefully by fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
          <div className="max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 text-center shadow-sm">
            <h1 className="text-base font-semibold text-[#111827]">
              True Precision 3D Pro encountered an error
            </h1>
            <p className="mt-2 text-xs text-[#64748B]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-medium text-white hover:bg-[#4F46E5]"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  useEffect(() => {
    useAuthStore.getState().init();
  }, []);

  return (
    <AppErrorBoundary>
      <BrowserRouter>
        <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#111827]">
          <AppHeader />
          <div className="min-h-0 flex-1">
            <Routes>
              <Route path="/" element={<StudioWorkspace />} />
              <Route path="/vault" element={<GunVaultPage />} />
              <Route path="/catalog" element={<CatalogManagerPage />} />
              <Route path="/range" element={<RangeWorkspace />} />
              <Route path="/builds" element={<BuildsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/share/:slug" element={<SharedBuildPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
          <ToastHost />
        </div>
      </BrowserRouter>
    </AppErrorBoundary>
  );
}
