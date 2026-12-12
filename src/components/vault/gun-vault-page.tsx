import React, { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Box,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  LayoutGrid,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Table2,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { PLATFORMS } from '../../lib/catalog/platforms';
import { calculateBuildStatistics } from '../../lib/statistics/calculate-stats';
import { studioAudio } from '../../lib/simulation/audio';
import { formatCurrency } from '../../lib/utils/cn';
import { useAuthStore } from '../../stores/auth-store';
import { useCustomizationStore } from '../../stores/customization-store';
import { usePreferencesStore } from '../../stores/preferences-store';
import { useRangeBagStore } from '../../stores/range-bag-store';
import { useRangeStore } from '../../stores/range-store';
import { useVaultLogisticsStore } from '../../stores/vault-logistics-store';
import { useVaultStore } from '../../stores/vault-store';
import { useViewportStore } from '../../stores/viewport-store';
import type { SavedBuild } from '../../types/build';
import {
  VAULT_STATUS_LABELS,
  type VaultFirearm,
  type VaultFirearmStatus,
} from '../../types/vault';
import { BuildSilhouettePreview } from '../builds/build-silhouette-preview';
import { Vault3DSafeCanvas } from './vault-3d-safe-canvas';
import { VaultFirearmDialog } from './vault-firearm-dialog';
import { VaultFromImageDialog } from './vault-from-image-dialog';
import { VaultInsuranceReportDialog } from './vault-insurance-report-dialog';
import { VaultAmmoPanel, VaultMaintenancePanel } from './vault-logistics-panels';
import { VaultRangeBagPanel } from './vault-range-bag-panel';

type VaultFilterTab = 'all' | 'stored' | 'range-ready' | 'service' | 'favorites';
type VaultSectionTab = 'firearms' | 'ammo' | 'maintenance' | 'bags';

function maskSerial(serial?: string, reveal = false): string {
  if (!serial) return '—';
  if (reveal) return serial;
  if (serial.length <= 4) return '••••';
  return `••••-${serial.slice(-4)}`;
}

function getStatusAccentClass(status: VaultFirearmStatus): string {
  switch (status) {
    case 'range-ready':
      return 'text-[#15803D]';
    case 'cleaning':
      return 'text-[#B45309]';
    case 'maintenance':
      return 'text-[#B91C1C]';
    case 'stored':
    default:
      return 'text-[#475569]';
  }
}

function toSavedBuildShape(item: VaultFirearm): SavedBuild {
  return {
    schemaVersion: 1,
    id: item.id,
    name: item.nickname,
    notes: item.notes,
    platformId: item.platformId,
    globalFinish: item.globalFinish,
    equipped: item.equipped,
    slotFinishes: item.slotFinishes,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    presetOrigin: null,
  };
}

export const GunVaultPage: React.FC = () => {
  const navigate = useNavigate();
  const firearms = useVaultStore((s) => s.firearms);
  const updateStatus = useVaultStore((s) => s.updateStatus);
  const addRounds = useVaultStore((s) => s.addRounds);
  const markCleaned = useVaultStore((s) => s.markCleaned);
  const toggleFavorite = useVaultStore((s) => s.toggleFavorite);
  const deleteFirearm = useVaultStore((s) => s.deleteFirearm);
  const importFirearms = useVaultStore((s) => s.importFirearms);

  const loadSavedBuild = useCustomizationStore((s) => s.loadSavedBuild);
  const setReconstructedModel = useViewportStore((s) => s.setReconstructedModel);
  const clearReconstructedModel = useViewportStore((s) => s.clearReconstructedModel);
  const user = useAuthStore((s) => s.user);
  const audioEnabled = usePreferencesStore((s) => s.audioEnabled);
  const audioVolume = usePreferencesStore((s) => s.audioVolume);
  const pushToast = usePreferencesStore((s) => s.pushToast);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const ammoLots = useVaultLogisticsStore((s) => s.ammoLots);
  const maintenanceLogs = useVaultLogisticsStore((s) => s.maintenanceLogs);
  const rangeBags = useRangeBagStore((s) => s.bags);

  const [sectionTab, setSectionTab] = useState<VaultSectionTab>('firearms');
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<VaultFilterTab>('all');
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'grid' | 'table' | 'safe3d'>('grid');
  const [showSerials, setShowSerials] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [imageDialogOpen, setImageDialogOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [editingFirearm, setEditingFirearm] = useState<VaultFirearm | null>(null);
  const [seedFromStudio, setSeedFromStudio] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<VaultFirearm | null>(null);

  const uniqueLocations = useMemo(() => {
    const set = new Set<string>();
    firearms.forEach((f) => set.add(f.storageLocation));
    return Array.from(set).sort();
  }, [firearms]);

  const metrics = useMemo(() => {
    let totalRounds = 0;
    let totalValue = 0;
    let rangeReadyCount = 0;
    let serviceCount = 0;

    for (const f of firearms) {
      totalRounds += f.roundCount;
      const estimated =
        f.purchasePrice !== undefined
          ? f.purchasePrice
          : calculateBuildStatistics(toSavedBuildShape(f)).totalMsrp;
      totalValue += estimated;
      if (f.status === 'range-ready') rangeReadyCount += 1;
      if (f.status === 'cleaning' || f.status === 'maintenance') serviceCount += 1;
    }

    return {
      totalCount: firearms.length,
      totalRounds,
      totalValue,
      rangeReadyCount,
      serviceCount,
    };
  }, [firearms]);

  const filteredFirearms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return firearms.filter((f) => {
      if (activeTab === 'stored' && f.status !== 'stored') return false;
      if (activeTab === 'range-ready' && f.status !== 'range-ready') return false;
      if (activeTab === 'service' && f.status !== 'cleaning' && f.status !== 'maintenance') {
        return false;
      }
      if (activeTab === 'favorites' && !f.isFavorite) return false;
      if (locationFilter !== 'ALL' && f.storageLocation !== locationFilter) return false;

      if (!q) return true;
      return (
        f.nickname.toLowerCase().includes(q) ||
        f.manufacturer.toLowerCase().includes(q) ||
        f.modelName.toLowerCase().includes(q) ||
        f.caliber.toLowerCase().includes(q) ||
        f.storageLocation.toLowerCase().includes(q) ||
        (f.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [firearms, activeTab, locationFilter, query]);

  const openAddManual = () => {
    setEditingFirearm(null);
    setSeedFromStudio(false);
    setDialogOpen(true);
  };

  const openStoreCurrentStudio = () => {
    setEditingFirearm(null);
    setSeedFromStudio(true);
    setDialogOpen(true);
  };

  const openEdit = (item: VaultFirearm) => {
    setEditingFirearm(item);
    setSeedFromStudio(false);
    setDialogOpen(true);
  };

  const handleLoadInStudio = (item: VaultFirearm) => {
    loadSavedBuild(toSavedBuildShape(item));
    if (item.reconstructedModel) {
      setReconstructedModel(item.reconstructedModel);
    } else {
      clearReconstructedModel();
    }
    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: `Loaded ${item.nickname}`,
      description: item.reconstructedModel
        ? 'Mounted Real 3D photo reconstruction in the 3D Studio viewport.'
        : 'Mounted vaulted firearm configuration in the 3D Studio.',
      tone: 'success',
    });
    navigate('/');
  };

  const handleTakeToRange = (item: VaultFirearm) => {
    loadSavedBuild(toSavedBuildShape(item));
    useRangeStore.getState().setLinkedVaultFirearmId(item.id);
    studioAudio.playEquipClick(audioEnabled, audioVolume);
    pushToast({
      title: `${item.nickname} ready on the firing line`,
      description: 'Loaded into the Virtual Range with automatic round-count syncing enabled.',
      tone: 'success',
    });
    navigate('/range');
  };

  const handleExportVault = () => {
    const payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      firearms,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'true-precision-gun-vault-backup.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    pushToast({
      title: 'Vault exported',
      description: `Saved ${firearms.length} vaulted firearm record${firearms.length === 1 ? '' : 's'}.`,
      tone: 'success',
    });
  };

  const handleImportVault = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      pushToast({
        title: 'Backup file too large',
        description: 'Vault JSON backups must be under 5 MB.',
        tone: 'error',
      });
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { firearms?: unknown[] } | unknown[];
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.firearms)
          ? parsed.firearms
          : [];
      const count = importFirearms(list);
      if (count === 0) {
        pushToast({
          title: 'Import failed',
          description: 'No valid Gun Vault entries were found in that JSON file.',
          tone: 'error',
        });
        return;
      }
      pushToast({
        title: `Imported ${count} firearm${count === 1 ? '' : 's'}`,
        description: 'Added to your Gun Vault inventory.',
        tone: 'success',
      });
    } catch {
      pushToast({
        title: 'Invalid JSON file',
        description: 'Could not read the selected Gun Vault backup.',
        tone: 'error',
      });
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E7EB] pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">Gun Vault</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Personal firearm safe &amp; maintenance ledger ·{' '}
            {user
              ? 'Synced privately to your signed-in account'
              : 'Stored locally in this browser · Sign in to sync across devices'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportVault}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] whitespace-nowrap transition-colors hover:bg-[#F8FAFC]"
          >
            <Upload className="h-3.5 w-3.5" />
            Import
          </button>
          <button
            type="button"
            onClick={() => setReportOpen(true)}
            disabled={firearms.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] whitespace-nowrap transition-colors hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5 text-[#4F46E5]" />
            Insurance Report
          </button>
          <button
            type="button"
            onClick={handleExportVault}
            disabled={firearms.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#111827] whitespace-nowrap transition-colors hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
          <button
            type="button"
            onClick={() => setImageDialogOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-3.5 py-2 text-xs font-semibold text-[#4F46E5] whitespace-nowrap transition-colors hover:bg-[#E0E7FF]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Create from Image
          </button>
          <button
            type="button"
            onClick={openAddManual}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] whitespace-nowrap transition-colors hover:bg-[#F8FAFC]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Firearm
          </button>
          <button
            type="button"
            onClick={openStoreCurrentStudio}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#4338CA]"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Store Active Studio Gun
          </button>
        </div>
      </div>

      {/* Vault Summary Strip (Single Elevation, Hairline Dividers, Tabular Figures) */}
      <div className="mt-6 grid grid-cols-2 divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-[#64748B]">Stored Firearms</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {metrics.totalCount}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-[#64748B]">Total Rounds Logged</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {metrics.totalRounds.toLocaleString()}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-[#64748B]">Estimated Vault Value</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
            {formatCurrency(metrics.totalValue)}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-[#64748B]">Readiness</p>
          <p className="mt-1 text-sm font-semibold text-[#111827] tabular-nums">
            <span className="text-[#15803D]">{metrics.rangeReadyCount} Range Ready</span>
            <span className="mx-1.5 text-[#CBD5E1]">·</span>
            <span className="text-[#B45309]">{metrics.serviceCount} Service</span>
          </p>
        </div>
      </div>

      {/* Top-Level Vault Section Navigation */}
      <div className="mt-6 flex flex-wrap items-center gap-6 border-b border-[#E5E7EB]">
        {(
          [
            { id: 'firearms', label: `Firearms (${firearms.length})` },
            {
              id: 'ammo',
              label: `Ammo Inventory (${ammoLots.reduce((a, b) => a + b.roundsOnHand, 0).toLocaleString()} rds)`,
            },
            { id: 'maintenance', label: `Maintenance & Reminders (${maintenanceLogs.length})` },
            { id: 'bags', label: `Range Bags (${rangeBags.length})` },
          ] as const
        ).map((tab) => {
          const active = sectionTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSectionTab(tab.id)}
              className={`border-b-2 pb-2.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#4F46E5] text-[#111827]'
                  : 'border-transparent text-[#64748B] hover:text-[#111827]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {sectionTab === 'ammo' ? (
        <VaultAmmoPanel />
      ) : sectionTab === 'maintenance' ? (
        <VaultMaintenancePanel firearms={firearms} />
      ) : sectionTab === 'bags' ? (
        <VaultRangeBagPanel firearms={firearms} />
      ) : (
        <>
          {/* Filter & Controls Toolbar */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        {/* Segmented Status Filter */}
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'stored', label: 'In Safe' },
              { id: 'range-ready', label: 'Range Ready' },
              { id: 'service', label: 'Cleaning & Maint.' },
              { id: 'favorites', label: 'Favorites' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Search, Safe Location, Serial Mask & Layout Switch */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search vault..."
              aria-label="Search Gun Vault"
              className="w-44 rounded-lg border border-[#E5E7EB] bg-white py-1.5 pr-3 pl-8 text-xs text-[#111827] placeholder-[#94A3B8] focus:border-[#6366F1] focus:outline-none"
            />
          </div>

          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            aria-label="Filter by storage location"
            className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none"
          >
            <option value="ALL">All Safe Locations</option>
            {uniqueLocations.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowSerials((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569] whitespace-nowrap transition-colors hover:text-[#111827]"
          >
            {showSerials ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showSerials ? 'Mask Serials' : 'Show Serials'}
          </button>

          <div className="flex items-center rounded-lg border border-[#E5E7EB] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Rack grid view"
              className={`rounded-md p-1.5 transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[#111827] text-white'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Inventory ledger table view"
              className={`rounded-md p-1.5 transition-colors ${
                viewMode === 'table'
                  ? 'bg-[#111827] text-white'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('safe3d')}
              aria-label="Interactive 3D Gun Safe view"
              title="Interactive 3D Gun Safe Rack"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                viewMode === 'safe3d'
                  ? 'bg-[#4F46E5] text-white'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              <Box className="h-3.5 w-3.5" />
              3D Safe
            </button>
          </div>
        </div>
      </div>

      {/* Main Content: Empty State / 3D Safe / Rack Grid / Ledger Table */}
      {filteredFirearms.length === 0 ? (
        <div className="mt-8 rounded-xl border border-dashed border-[#CBD5E1] bg-white p-12 text-center">
          <p className="text-sm font-semibold text-[#111827]">
            {firearms.length === 0 ? 'Your Gun Vault is empty' : 'No matching firearms in vault'}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {firearms.length === 0
              ? 'Store your active 3D Studio build or add any firearm manually to track rack locations, serial numbers, and round counts.'
              : 'Try adjusting your status tab, safe location filter, or search query.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setImageDialogOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4338CA]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Create from Image
            </button>
            <button
              type="button"
              onClick={openStoreCurrentStudio}
              className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F8FAFC]"
            >
              Store Active Studio Gun
            </button>
            <button
              type="button"
              onClick={openAddManual}
              className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
            >
              Add Manually
            </button>
          </div>
        </div>
      ) : viewMode === 'safe3d' ? (
        <Vault3DSafeCanvas
          firearms={filteredFirearms}
          onLoadInStudio={handleLoadInStudio}
          onTakeToRange={handleTakeToRange}
        />
      ) : viewMode === 'grid' ? (
        <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredFirearms.map((item) => {
            const estValue =
              item.purchasePrice !== undefined
                ? item.purchasePrice
                : calculateBuildStatistics(toSavedBuildShape(item)).totalMsrp;

            return (
              <article
                key={item.id}
                className="flex flex-col rounded-xl border border-[#E5E7EB] bg-white p-4 transition-colors hover:border-[#CBD5E1]"
              >
                {/* Visual Preview */}
                <div className="relative">
                  {item.thumbnailDataUrl ? (
                    <div className="flex h-36 w-full items-center justify-center overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2">
                      <img
                        src={item.thumbnailDataUrl}
                        alt={item.nickname}
                        referrerPolicy="no-referrer"
                        className="max-h-full w-auto object-contain"
                      />
                    </div>
                  ) : (
                    <BuildSilhouettePreview build={toSavedBuildShape(item)} />
                  )}

                  {item.reconstructedModel && (
                    <span className="absolute top-2 left-2 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#4338CA] shadow-xs">
                      Real 3D
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => toggleFavorite(item.id)}
                    aria-label={item.isFavorite ? 'Remove from favorites' : 'Mark as favorite'}
                    className={`absolute top-2 right-2 rounded-md border bg-white p-1.5 transition-colors ${
                      item.isFavorite
                        ? 'border-[#FDE68A] text-[#D97706]'
                        : 'border-[#E5E7EB] text-[#94A3B8] hover:text-[#111827]'
                    }`}
                  >
                    <Star className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-[#F59E0B]' : ''}`} />
                  </button>
                </div>

                {/* Title & Unboxed Inline Metadata */}
                <div className="mt-3.5 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="truncate text-sm font-semibold text-[#111827]">
                      {item.nickname}
                    </h2>
                    <span className="shrink-0 font-mono text-xs font-semibold text-[#111827] tabular-nums">
                      {formatCurrency(estValue)}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-[#64748B]">
                    <span>{item.manufacturer}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{item.caliber}</span>
                    <span aria-hidden="true"> · </span>
                    <span className={`font-medium ${getStatusAccentClass(item.status)}`}>
                      {VAULT_STATUS_LABELS[item.status]}
                    </span>
                  </p>

                  <p className="mt-1 text-xs text-[#64748B]">
                    <span>{item.storageLocation}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{item.condition}</span>
                  </p>

                  {item.notes && (
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#64748B]">
                      {item.notes}
                    </p>
                  )}

                  {/* Compact Tabular Spec Row */}
                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#F1F5F9] pt-3 text-[11px]">
                    <div>
                      <span className="block text-[#94A3B8]">Rounds</span>
                      <span className="font-mono font-semibold text-[#111827] tabular-nums">
                        {item.roundCount.toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[#94A3B8]">Serial</span>
                      <span className="block truncate font-mono text-[#111827] tabular-nums">
                        {maskSerial(item.serialNumber, showSerials)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[#94A3B8]">Cleaned</span>
                      <span className="font-mono text-[#111827] tabular-nums">
                        {item.lastCleanedAt ?? '—'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Quick Status & Maintenance Strip */}
                <div className="mt-3 flex items-center justify-between gap-1.5 border-t border-[#F1F5F9] pt-3">
                  <select
                    aria-label={`Change status for ${item.nickname}`}
                    value={item.status}
                    onChange={(e) => updateStatus(item.id, e.target.value as VaultFirearmStatus)}
                    className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-1 text-[11px] font-medium text-[#111827] focus:border-[#6366F1] focus:outline-none"
                  >
                    {(Object.keys(VAULT_STATUS_LABELS) as VaultFirearmStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {VAULT_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        addRounds(item.id, 50);
                        pushToast({
                          title: '+50 rounds logged',
                          description: `${item.nickname} now at ${(item.roundCount + 50).toLocaleString()} rounds.`,
                          tone: 'info',
                        });
                      }}
                      className="rounded-md border border-[#E5E7EB] bg-white px-2 py-1 font-mono text-[11px] font-medium text-[#111827] tabular-nums transition-colors hover:bg-[#F8FAFC]"
                    >
                      +50 rds
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        markCleaned(item.id);
                        pushToast({
                          title: 'Cleaning logged',
                          description: `Updated maintenance date for ${item.nickname}.`,
                          tone: 'success',
                        });
                      }}
                      title="Log cleaning today"
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#111827] transition-colors hover:bg-[#F8FAFC]"
                    >
                      <Wrench className="h-3 w-3 text-[#64748B]" />
                      Clean
                    </button>
                  </div>
                </div>

                {/* Primary Actions */}
                <div className="mt-3 flex items-center justify-between gap-1.5 border-t border-[#F1F5F9] pt-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleLoadInStudio(item)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[#334155]"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Studio
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTakeToRange(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] whitespace-nowrap transition-colors hover:bg-[#F8FAFC]"
                    >
                      <Crosshair className="h-3 w-3 text-[#4F46E5]" />
                      Range
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      title="Edit vault details"
                      aria-label={`Edit ${item.nickname}`}
                      className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      title="Remove from vault"
                      aria-label={`Remove ${item.nickname}`}
                      className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* High-Density Inventory Ledger Table */
        <div className="mt-6 overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]">
                <th className="px-4 py-3 font-medium">Firearm</th>
                <th className="px-3 py-3 font-medium">Caliber</th>
                <th className="px-3 py-3 font-medium">Safe Location</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 font-medium">Serial</th>
                <th className="px-3 py-3 text-right font-medium">Rounds</th>
                <th className="px-3 py-3 text-right font-medium">Value</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {filteredFirearms.map((item) => {
                const estValue =
                  item.purchasePrice !== undefined
                    ? item.purchasePrice
                    : calculateBuildStatistics(toSavedBuildShape(item)).totalMsrp;

                return (
                  <tr key={item.id} className="transition-colors hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleFavorite(item.id)}
                          aria-label="Toggle favorite"
                          className="text-[#94A3B8] hover:text-[#D97706]"
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              item.isFavorite ? 'fill-[#F59E0B] text-[#D97706]' : ''
                            }`}
                          />
                        </button>
                        <div>
                          <p className="font-semibold text-[#111827]">{item.nickname}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {item.manufacturer} · {PLATFORMS[item.platformId].code}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-[#334155]">{item.caliber}</td>
                    <td className="px-3 py-3 text-[#334155]">{item.storageLocation}</td>
                    <td className={`px-3 py-3 font-medium ${getStatusAccentClass(item.status)}`}>
                      {VAULT_STATUS_LABELS[item.status]}
                    </td>
                    <td className="px-3 py-3 font-mono text-[#475569] tabular-nums">
                      {maskSerial(item.serialNumber, showSerials)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-[#111827] tabular-nums">
                      {item.roundCount.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-medium text-[#111827] tabular-nums">
                      {formatCurrency(estValue)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleLoadInStudio(item)}
                          className="rounded-md bg-[#111827] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#334155]"
                        >
                          Studio
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTakeToRange(item)}
                          className="rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F8FAFC]"
                        >
                          Range
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          aria-label={`Edit ${item.nickname}`}
                          className="rounded-md p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#111827]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          aria-label={`Remove ${item.nickname}`}
                          className="rounded-md p-1 text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
        </>
      )}

      {/* Create Gun from Image Dialog */}
      <VaultFromImageDialog
        open={imageDialogOpen}
        onOpenChange={setImageDialogOpen}
        onCreatedAndOpenStudio={handleLoadInStudio}
      />

      {/* Printable Insurance Valuation Report Dialog */}
      <VaultInsuranceReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        firearms={firearms}
        ammoLots={ammoLots}
      />

      {/* Add / Edit Dialog */}
      <VaultFirearmDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingFirearm={editingFirearm}
        seedFromActiveStudio={seedFromStudio}
      />

      {/* Remove Confirmation Dialog */}
      <Dialog.Root open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/35" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <Dialog.Title className="text-base font-semibold text-[#111827]">
              Remove from Gun Vault
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-xs leading-relaxed text-[#64748B]">
              Permanently remove{' '}
              <strong className="text-[#111827]">{deleteTarget?.nickname}</strong> and its logged
              round count from your Gun Vault?
            </Dialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#64748B] hover:text-[#111827]"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={() => {
                  if (deleteTarget) {
                    deleteFirearm(deleteTarget.id);
                    pushToast({
                      title: 'Removed from Gun Vault',
                      description: deleteTarget.nickname,
                      tone: 'info',
                    });
                    setDeleteTarget(null);
                  }
                }}
                className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-medium text-white hover:bg-[#B91C1C]"
              >
                Remove
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};
