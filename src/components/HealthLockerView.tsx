import { useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  FileJson,
  KeyRound,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AbdmResourceType, PrivacyAuditResult, VaultRecord } from '../types/abdm';

interface HealthLockerViewProps {
  records: VaultRecord[];
  selectedId: string;
  onSelectRecord: (id: string) => void;
  onProveRecord: (record: VaultRecord) => void;
  onDeleteRecord: (id: string) => void;
  onResetVault: () => void;
  onGoToIngest: () => void;
}

const RESOURCE_FILTERS: Array<'All' | AbdmResourceType> = [
  'All',
  'DiagnosticReportLab',
  'Observation',
  'Immunization',
];

export function HealthLockerView({
  records,
  selectedId,
  onSelectRecord,
  onProveRecord,
  onDeleteRecord,
  onResetVault,
  onGoToIngest,
}: HealthLockerViewProps) {
  const [search, setSearch] = useState('');
  const [resourceFilter, setResourceFilter] = useState<'All' | AbdmResourceType>('All');
  const [inspectorTab, setInspectorTab] = useState<'fhir' | 'crypto' | 'dpdp'>('dpdp');
  const [revealSecret, setRevealSecret] = useState(false);

  const [auditMap, setAuditMap] = useState<Record<string, PrivacyAuditResult>>({});
  const [auditingId, setAuditingId] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      if (resourceFilter !== 'All' && rec.resourceType !== resourceFilter) return false;
      if (!q) return true;
      return (
        rec.title.toLowerCase().includes(q) ||
        rec.loincCode.toLowerCase().includes(q) ||
        rec.issuerName.toLowerCase().includes(q) ||
        rec.category.toLowerCase().includes(q)
      );
    });
  }, [records, search, resourceFilter]);

  const activeRecord = useMemo(
    () => records.find((r) => r.id === selectedId) ?? filtered[0] ?? null,
    [records, selectedId, filtered]
  );

  async function runDpdpAudit(record: VaultRecord) {
    setInspectorTab('dpdp');
    setAuditingId(record.id);
    setAuditError(null);
    try {
      const suggestedPredicate =
        record.valueType === 'numeric'
          ? `Threshold proof over ${record.title} (${record.loincCode}) without revealing ${record.rawDisplayValue}`
          : `Categorical attestation over ${record.title} (${record.loincCode}) without revealing raw narrative or clinic`;

      const res = await fetch('/api/ai/privacy-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fhirBundle: record.fhirBundle,
          proposedPredicate: suggestedPredicate,
        }),
      });
      const data = (await res.json()) as { audit?: PrivacyAuditResult; error?: string };
      if (!res.ok || !data.audit) {
        throw new Error(data.error || 'Failed to run DPDP privacy audit.');
      }
      setAuditMap((prev) => ({ ...prev, [record.id]: data.audit! }));
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to complete DPDP audit.');
    } finally {
      setAuditingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search LOINC, analyte, or HIP..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C81]/20"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {RESOURCE_FILTERS.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setResourceFilter(type)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  resourceFilter === type
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {type === 'All' ? 'All Records' : type}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onResetVault}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Demo Vault
          </button>
        </div>
      </div>

      {/* Main Split Grid */}
      {records.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            Your local ABDM Health Locker is empty
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            Ingest a clinical lab report with AI or restore the signed NRCeS FHIR R4 sample records.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={onGoToIngest}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white hover:bg-[#0c3e69] transition-colors"
            >
              Ingest Lab Report
            </button>
            <button
              type="button"
              onClick={onResetVault}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Load Sample Records
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left 7 cols: Clinical Vault Table */}
          <div className="xl:col-span-7 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Signed ABDM NRCeS FHIR R4 Vault
                </h2>
                <p className="text-xs text-slate-500">
                  Stored locally in browser storage · Zero raw PHI persisted on server
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {filtered.length} of {records.length} records
              </span>
            </div>

            {filtered.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No clinical records match "{search}".
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-2.5 pl-5 pr-3">Diagnostic Record</th>
                      <th className="px-3 py-2.5">LOINC</th>
                      <th className="px-3 py-2.5">Private Value</th>
                      <th className="px-3 py-2.5">Issued</th>
                      <th className="py-2.5 pl-3 pr-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filtered.map((rec) => {
                      const isSelected = activeRecord?.id === rec.id;
                      return (
                        <tr
                          key={rec.id}
                          onClick={() => onSelectRecord(rec.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-[#0F4C81]/[0.05]' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3 pl-5 pr-3">
                            <div className="font-medium text-slate-900">{rec.title}</div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {rec.resourceType} · {rec.issuerName} ·{' '}
                              <span
                                className={
                                  rec.trustTier === 'self_declared'
                                    ? 'font-medium text-amber-700'
                                    : 'font-medium text-emerald-700'
                                }
                              >
                                {rec.trustTier === 'self_declared' ? 'Self-Declared' : 'HIP-Attested'}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            {rec.loincCode}
                          </td>
                          <td className="px-3 py-3 font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {rec.rawDisplayValue}
                          </td>
                          <td className="px-3 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {rec.issuedDate}
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onProveRecord(rec);
                              }}
                              className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#0F4C81] hover:border-[#0F4C81] hover:bg-[#0F4C81]/5 transition-colors"
                            >
                              Create ZKP
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Right 5 cols: Record Inspector & DPDP Privacy Auditor */}
          <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white">
            {activeRecord ? (
              <div className="flex h-full flex-col">
                <div className="border-b border-slate-200 px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-500">
                        {activeRecord.resourceType} · {activeRecord.category} ·{' '}
                        <span
                          className={
                            activeRecord.trustTier === 'self_declared'
                              ? 'font-medium text-amber-700'
                              : 'font-medium text-emerald-700'
                          }
                        >
                          {activeRecord.trustTier === 'self_declared'
                            ? 'Self-Declared Upload'
                            : 'HIP-Attested Record'}
                        </span>
                      </p>
                      <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                        {activeRecord.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteRecord(activeRecord.id)}
                      title="Delete record from local vault"
                      className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onProveRecord(activeRecord)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0c3e69] transition-colors"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Prove Selectively in ZKP Studio
                    </button>
                    <button
                      type="button"
                      onClick={() => runDpdpAudit(activeRecord)}
                      disabled={auditingId === activeRecord.id}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {auditingId === activeRecord.id ? 'Auditing...' : 'Run AI DPDP Audit'}
                    </button>
                  </div>

                  <div className="mt-4 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setInspectorTab('dpdp')}
                      className={`flex-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        inspectorTab === 'dpdp'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      DPDP Privacy Diff
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectorTab('crypto')}
                      className={`flex-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        inspectorTab === 'crypto'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Pedersen & HIP Sig
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectorTab('fhir')}
                      className={`flex-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        inspectorTab === 'fhir'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      FHIR R4 JSON
                    </button>
                  </div>
                </div>

                <div className="flex-1 p-5 text-sm">
                  {inspectorTab === 'dpdp' && (
                    <div className="space-y-4">
                      {auditingId === activeRecord.id && (
                        <div className="space-y-2.5">
                          <div className="h-4 w-1/2 animate-pulse rounded bg-slate-200" />
                          <div className="h-16 w-full animate-pulse rounded bg-slate-100" />
                          <div className="h-16 w-full animate-pulse rounded bg-slate-100" />
                        </div>
                      )}

                      {auditError && (
                        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                          {auditError}
                        </div>
                      )}

                      {auditMap[activeRecord.id] ? (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                            <span className="text-xs font-medium text-slate-500">
                              Standard ABDM Consent Exposure Risk
                            </span>
                            <span className="text-xs font-semibold text-amber-700">
                              {auditMap[activeRecord.id].dpdpRiskLevel} Risk
                            </span>
                          </div>

                          <div>
                            <h4 className="text-xs font-semibold text-red-700">
                              Leaked via Standard ABDM Consent Bundle
                            </h4>
                            <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                              {auditMap[activeRecord.id].standardAbdmExposure.map((item, idx) => (
                                <li key={idx}>• {item}</li>
                              ))}
                            </ul>
                          </div>

                          <div className="border-t border-slate-100 pt-3">
                            <h4 className="text-xs font-semibold text-emerald-700">
                              Shared via PranaZK Selective Proof
                            </h4>
                            <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                              {auditMap[activeRecord.id].zkpDisclosureSummary.map((item, idx) => (
                                <li key={idx}>• {item}</li>
                              ))}
                            </ul>
                          </div>

                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                            {auditMap[activeRecord.id].dpdpActComplianceNote}
                          </div>
                        </div>
                      ) : (
                        auditingId !== activeRecord.id && (
                          <div className="space-y-4">
                            <div>
                              <h4 className="text-xs font-semibold text-slate-900">
                                Raw Bundle Sensitivity Summary
                              </h4>
                              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                                Standard ABDM Consent Manager sharing transmits this full FHIR R4
                                document—exposing ABHA address{' '}
                                <span className="font-mono text-slate-800">
                                  {activeRecord.abhaAddress}
                                </span>
                                , raw result{' '}
                                <span className="font-mono font-semibold text-slate-800">
                                  {activeRecord.rawDisplayValue}
                                </span>
                                , and clinician narrative notes.
                              </p>
                            </div>
                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                              <span className="font-semibold text-slate-800">Clinician Note: </span>
                              {activeRecord.narrativeNote}
                            </div>
                            <button
                              type="button"
                              onClick={() => runDpdpAudit(activeRecord)}
                              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#0F4C81] hover:bg-slate-50 transition-colors"
                            >
                              Analyze DPDP Act Exposure with Gemini AI
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {inspectorTab === 'crypto' && (
                    <div className="space-y-3 text-xs">
                      <div>
                        <span className="font-medium text-slate-500">
                          Pedersen Commitment C = v·G + r·H (secp256k1)
                        </span>
                        <p className="mt-1 break-all rounded-md border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-800">
                          {activeRecord.commitmentHex}
                        </p>
                      </div>

                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-slate-500">
                            Private Blinding Factor r (Vault-Only)
                          </span>
                          <button
                            type="button"
                            onClick={() => setRevealSecret((v) => !v)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F4C81]"
                          >
                            {revealSecret ? (
                              <>
                                <EyeOff className="h-3 w-3" /> Hide
                              </>
                            ) : (
                              <>
                                <Eye className="h-3 w-3" /> Reveal
                              </>
                            )}
                          </button>
                        </div>
                        <p className="mt-1 break-all rounded-md border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-800">
                          {revealSecret ? activeRecord.blindingHex : '•'.repeat(48)}
                        </p>
                      </div>

                      <div>
                        <span className="font-medium text-slate-500">
                          HIP Authority ECDSA Signature ({activeRecord.issuerName})
                        </span>
                        <p className="mt-1 break-all rounded-md border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-800">
                          {activeRecord.issuerSigHex}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 pt-1 text-emerald-700">
                        <KeyRound className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          HIP signed commitment C without forcing ZKP verifier to see v ={' '}
                          <span className="font-mono">{activeRecord.committedInt}</span>.
                        </span>
                      </div>
                    </div>
                  )}

                  {inspectorTab === 'fhir' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1.5">
                          <FileJson className="h-3.5 w-3.5" />
                          NRCeS ABDM R4 StructureDefinition
                        </span>
                        <span className="font-mono">LOINC {activeRecord.loincCode}</span>
                      </div>
                      <pre className="max-h-80 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100">
                        {JSON.stringify(activeRecord.fhirBundle, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-sm text-slate-500">
                Select a record to inspect its ABDM FHIR R4 payload and Pedersen commitment.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
