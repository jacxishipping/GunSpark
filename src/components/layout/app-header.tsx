import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Box, LogIn, LogOut, Menu, Save, Settings, X } from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { useAuthStore } from '../../stores/auth-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { useViewportStore } from '../../stores/viewport-store';
import { ImageTo3DDialog } from '../studio/image-to-3d-dialog';
import { SaveBuildDialog } from '../ui/save-build-dialog';

const NAV_ITEMS = [
  { to: '/', label: 'Studio' },
  { to: '/vault', label: 'Gun Vault' },
  { to: '/catalog', label: 'Catalog' },
  { to: '/range', label: 'Virtual Range' },
  { to: '/builds', label: 'My Builds' },
];

export const AppHeader: React.FC = () => {
  const location = useLocation();
  const platformId = useCustomizationStore((s) => s.platformId);
  const platform = PLATFORMS[platformId];
  const user = useAuthStore((s) => s.user);
  const signingIn = useAuthStore((s) => s.signingIn);
  const signIn = useAuthStore((s) => s.signIn);
  const signOut = useAuthStore((s) => s.signOut);
  const imageTo3DOpen = useViewportStore((s) => s.imageTo3DOpen);
  const setImageTo3DOpen = useViewportStore((s) => s.setImageTo3DOpen);
  const [saveOpen, setSaveOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 w-full items-center justify-between gap-8 border-b border-[#E5E7EB] bg-white px-4 lg:px-6">
        {/* Zone 1: Brand Wordmark (single line, clean geometric mark) */}
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-[#111827] focus:outline-none"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect x="2" y="2" width="20" height="20" rx="5" stroke="#111827" strokeWidth="1.75" />
            <path d="M7 9H17M12 9V17" stroke="#6366F1" strokeWidth="2" strokeLinecap="round" />
            <circle cx="16.5" cy="15.5" r="1.5" fill="#111827" />
          </svg>
          <span className="text-[15px] font-semibold tracking-tight whitespace-nowrap">
            True Precision 3D Pro
          </span>
        </Link>

        {/* Zone 2: Primary Navigation (4 concise single-line text links) */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-7 md:flex"
        >
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.to === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`relative py-4 text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'text-[#111827]'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#6366F1]" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Zone 3: Active Platform Indicator + Account + Primary Action */}
        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden text-xs font-medium text-[#64748B] whitespace-nowrap xl:inline">
            {platform.code} · {platform.familyLabel}
          </span>

          {user ? (
            <button
              type="button"
              onClick={() => void signOut()}
              title={`Signed in as ${user.email || user.displayName || 'User'} — click to sign out`}
              className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] whitespace-nowrap transition-colors hover:bg-[#F8FAFC] sm:inline-flex"
            >
              <span className="max-w-[110px] truncate">
                {user.displayName?.split(' ')[0] || user.email?.split('@')[0] || 'Account'}
              </span>
              <LogOut className="h-3.5 w-3.5 text-[#64748B]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signIn()}
              disabled={signingIn}
              className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] whitespace-nowrap transition-colors hover:bg-[#F8FAFC] disabled:opacity-60 sm:inline-flex"
            >
              <LogIn className="h-3.5 w-3.5 text-[#64748B]" />
              {signingIn ? 'Signing in...' : 'Sign In'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setImageTo3DOpen(true)}
            title="Convert any photograph into a realistic 3D model"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-3 py-2 text-xs font-semibold text-[#4338CA] whitespace-nowrap transition-colors hover:bg-[#E0E7FF]"
          >
            <Box className="h-3.5 w-3.5" />
            Image to 3D
          </button>

          <button
            type="button"
            onClick={() => setSaveOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#6366F1] px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#4F46E5]"
          >
            <Save className="h-3.5 w-3.5" />
            Save Build
          </button>

          <Link
            to="/settings"
            title="Workspace Settings"
            aria-label="Workspace Settings"
            className={`hidden shrink-0 rounded-lg border p-2 transition-colors md:inline-flex ${
              location.pathname.startsWith('/settings')
                ? 'border-[#6366F1] bg-[#EEF2FF] text-[#4F46E5]'
                : 'border-[#E5E7EB] bg-white text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#111827]'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
          </Link>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="inline-flex rounded-lg border border-[#E5E7EB] p-2 text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#111827] md:hidden"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile navigation dropdown */}
      {mobileMenuOpen && (
        <div className="border-b border-[#E5E7EB] bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            {[...NAV_ITEMS, { to: '/settings', label: 'Settings' }].map((item) => {
              const isActive =
                item.to === '/'
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`rounded-lg px-3 py-2 text-sm font-medium ${
                    isActive
                      ? 'bg-[#EEF2FF] text-[#4F46E5]'
                      : 'text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#111827]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-[#E5E7EB] pt-2.5 text-xs text-[#64748B]">
            <span>Active platform: {platform.name}</span>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void signOut();
                }}
                className="font-medium text-[#111827] underline"
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void signIn();
                }}
                className="font-medium text-[#4F46E5] underline"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      )}

      <SaveBuildDialog open={saveOpen} onOpenChange={setSaveOpen} />
      <ImageTo3DDialog open={imageTo3DOpen} onOpenChange={setImageTo3DOpen} />
    </>
  );
};
