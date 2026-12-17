import { useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  Lock,
  Menu,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Vault,
  X,
} from 'lucide-react';
import { AiIngestView } from './components/AiIngestView';
import { CitizenModeView } from './components/CitizenModeView';
import { EnigmaAuditView } from './components/EnigmaAuditView';
import { HealthLockerView } from './components/HealthLockerView';
import { HiuVerifierView } from './components/HiuVerifierView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ZkpStudioView } from './components/ZkpStudioView';
import { createInitialVaultRecords } from './data/sampleVaultRecords';
import type {
  AppLanguage,
  AppMode,
  VaultRecord,
  VerificationReceipt,
  ZkProofEnvelope,
} from './types/abdm';
import { stopSpeaking } from './utils/voicePlayer';

type WorkspaceTab = 'locker' | 'studio' | 'verifier' | 'ingest' | 'audit';

const VAULT_STORAGE_KEY = 'pranazk_abdm_vault_v1';
const RECEIPTS_STORAGE_KEY = 'pranazk_hiu_receipts_v1';
const MODE_STORAGE_KEY = 'pranazk_app_mode_v1';
const LANG_STORAGE_KEY = 'pranazk_app_lang_v1';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  breadcrumb: string;
  icon: typeof Vault;
}> = [
  { id: 'locker', label: 'Health Locker', breadcrumb: 'ABDM FHIR R4 Vault', icon: Vault },
  { id: 'studio', label: 'ZKP Studio', breadcrumb: 'Selective Proof Builder', icon: Lock },
  { id: 'verifier', label: 'HIU Verifier', breadcrumb: 'Independent Clinic Desk', icon: ShieldCheck },
  { id: 'ingest', label: 'AI Report Ingest', breadcrumb: 'Gemini & NLM LOINC', icon: Sparkles },
  { id: 'audit', label: '60-Problem Audit', breadcrumb: 'ENIGMA 2.0 Gap Matrix', icon: FileSpreadsheet },
];

export default function App() {
  const [appMode, setAppMode] = useState<AppMode>(() => {
    try {
      const saved = localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === 'citizen' || saved === 'inspector') return saved;
    } catch {
      // Default to inspector mode
    }
    return 'inspector';
  });

  const [language, setLanguage] = useState<AppLanguage>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'hi' || saved === 'en') return saved;
    } catch {
      // Default English
    }
    return 'en';
  });

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('locker');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [records, setRecords] = useState<VaultRecord[]>(() => {
    try {
      const saved = localStorage.getItem(VAULT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as VaultRecord[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Fallback to signed initial records
    }
    return createInitialVaultRecords();
  });

  const [selectedRecordId, setSelectedRecordId] = useState<string>(() => records[0]?.id ?? '');
  const [pendingProof, setPendingProof] = useState<ZkProofEnvelope | null>(null);

  const [receipts, setReceipts] = useState<VerificationReceipt[]>(() => {
    try {
      const saved = localStorage.getItem(RECEIPTS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as VerificationReceipt[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Empty ledger
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, appMode);
    } catch {
      // Ignore storage quota errors
    }
  }, [appMode]);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, language);
    } catch {
      // Ignore storage quota errors
    }
  }, [language]);

  useEffect(() => {
    try {
      localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(records));
    } catch {
      // Ignore storage quota errors
    }
  }, [records]);

  useEffect(() => {
    try {
      localStorage.setItem(RECEIPTS_STORAGE_KEY, JSON.stringify(receipts));
    } catch {
      // Ignore storage quota errors
    }
  }, [receipts]);

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  function handleSwitchMode(nextMode: AppMode) {
    stopSpeaking();
    setMobileMenuOpen(false);
    setAppMode(nextMode);
  }

  function handleProveRecord(rec: VaultRecord) {
    setSelectedRecordId(rec.id);
    setActiveTab('studio');
  }

  function handleSendToVerifier(envelope: ZkProofEnvelope) {
    setPendingProof(envelope);
    setActiveTab('verifier');
  }

  function handleAddRecord(newRec: VaultRecord) {
    setRecords((prev) => [newRec, ...prev]);
    setSelectedRecordId(newRec.id);
  }

  function handleDeleteRecord(id: string) {
    setRecords((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (selectedRecordId === id) {
        setSelectedRecordId(next[0]?.id ?? '');
      }
      return next;
    });
  }

  function handleResetVault() {
    const fresh = createInitialVaultRecords();
    setRecords(fresh);
    setSelectedRecordId(fresh[0]?.id ?? '');
  }

  function handleRecordReceipt(receipt: VerificationReceipt) {
    setReceipts((prev) => [receipt, ...prev].slice(0, 50));
  }

  return (
    <>
      {appMode === 'citizen' ? (
        <CitizenModeView
          records={records}
          language={language}
          onChangeLanguage={setLanguage}
          onSwitchToInspector={() => handleSwitchMode('inspector')}
          onAddRecord={handleAddRecord}
          receipts={receipts}
          onRecordReceipt={handleRecordReceipt}
          onClearReceipts={() => setReceipts([])}
        />
      ) : (
        <div className="min-h-screen bg-slate-50 text-slate-900 flex">
          {/* Desktop Sidebar (256px) */}
          <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-slate-100/70">
            <div className="flex h-16 items-center justify-between px-6 border-b border-slate-200">
              <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
                PranaZK
              </span>
              <PWAInstallButton compact />
            </div>

            <nav className="flex-1 space-y-1 px-3 py-5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-[#0F4C81] shadow-xs border border-slate-200/80'
                        : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}

              <div className="pt-4 mt-4 border-t border-slate-200/80">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('citizen')}
                  className="flex w-full items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 hover:border-[#0F4C81] hover:text-[#0F4C81] transition-colors whitespace-nowrap shrink-0"
                >
                  <Smartphone className="h-4 w-4 shrink-0 text-[#0F4C81]" />
                  <span>Citizen Mode (Voice &amp; QR)</span>
                </button>
              </div>
            </nav>

            <div className="border-t border-slate-200 p-5 text-xs">
              <div className="font-semibold text-slate-900">Arjun Mehta</div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500">arjun.mehta@abdm</div>
              <div className="mt-2 text-[11px] text-slate-500">
                {records.length} signed FHIR bundles · secp256k1
              </div>
            </div>
          </aside>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div className="fixed inset-0 z-50 flex lg:hidden">
              <div
                className="fixed inset-0 bg-slate-900/40"
                onClick={() => setMobileMenuOpen(false)}
              />
              <aside className="relative flex w-64 flex-col bg-white border-r border-slate-200">
                <div className="flex h-14 items-center justify-between px-5 border-b border-slate-200">
                  <span className="font-display text-lg font-bold text-slate-900">PranaZK</span>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <nav className="flex-1 space-y-1 p-3">
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                          active ? 'bg-[#0F4C81]/10 text-[#0F4C81]' : 'text-slate-600'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}

                  <div className="pt-3 mt-3 border-t border-slate-200 space-y-2">
                    <button
                      type="button"
                      onClick={() => handleSwitchMode('citizen')}
                      className="flex w-full items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800"
                    >
                      <Smartphone className="h-4 w-4 text-[#0F4C81]" />
                      <span>Citizen Mode</span>
                    </button>
                    <PWAInstallButton />
                  </div>
                </nav>
              </aside>
            </div>
          )}

          {/* Main Content Area */}
          <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
            {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
            <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs lg:h-16 lg:px-6">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
                  aria-label="Open navigation"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <div className="flex items-center gap-2 text-sm truncate">
                  <span className="font-medium text-slate-500">EN2-58</span>
                  <span className="text-slate-300">/</span>
                  <h1 className="font-display font-semibold text-slate-900 truncate">
                    {currentNav.breadcrumb}
                  </h1>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('citizen')}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors lg:hidden"
                >
                  <Smartphone className="h-3.5 w-3.5 text-[#0F4C81]" />
                  <span>Citizen</span>
                </button>

                {activeTab !== 'studio' ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('studio')}
                    className="whitespace-nowrap shrink-0 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-medium text-white hover:bg-[#0c3e69] transition-colors"
                  >
                    Generate ZKP Proof
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveTab('ingest')}
                    className="whitespace-nowrap shrink-0 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-medium text-white hover:bg-[#0c3e69] transition-colors"
                  >
                    Ingest Lab Report
                  </button>
                )}
              </div>
            </header>

            {/* Workspace Viewport */}
            <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
              {activeTab === 'locker' && (
                <HealthLockerView
                  records={records}
                  selectedId={selectedRecordId}
                  onSelectRecord={setSelectedRecordId}
                  onProveRecord={handleProveRecord}
                  onDeleteRecord={handleDeleteRecord}
                  onResetVault={handleResetVault}
                  onGoToIngest={() => setActiveTab('ingest')}
                />
              )}

              {activeTab === 'studio' && (
                <ZkpStudioView
                  records={records}
                  initialRecordId={selectedRecordId}
                  onSendToVerifier={handleSendToVerifier}
                />
              )}

              {activeTab === 'verifier' && (
                <HiuVerifierView
                  incomingProof={pendingProof}
                  receipts={receipts}
                  onRecordReceipt={handleRecordReceipt}
                  onClearReceipts={() => setReceipts([])}
                />
              )}

              {activeTab === 'ingest' && <AiIngestView onAddRecord={handleAddRecord} />}

              {activeTab === 'audit' && (
                <EnigmaAuditView onOpenPrototype={() => setActiveTab('locker')} />
              )}
            </main>
          </div>
        </div>
      )}
      <OfflineIndicator />
    </>
  );
}

