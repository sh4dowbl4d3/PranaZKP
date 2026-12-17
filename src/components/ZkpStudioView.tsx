import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Lock,
  QrCode,
  ShieldCheck,
  ShieldX,
} from 'lucide-react';
import { generateZkProof, tamperProofEnvelope } from '../crypto/zkpEngine';
import { QrProofCard } from './QrProofCard';
import type { PredicateOperator, VaultRecord, ZkProofEnvelope } from '../types/abdm';

interface ZkpStudioViewProps {
  records: VaultRecord[];
  initialRecordId: string;
  onSendToVerifier: (envelope: ZkProofEnvelope) => void;
}

export function ZkpStudioView({
  records,
  initialRecordId,
  onSendToVerifier,
}: ZkpStudioViewProps) {
  const [recordId, setRecordId] = useState(initialRecordId || records[0]?.id || '');

  useEffect(() => {
    if (initialRecordId) {
      setRecordId(initialRecordId);
    }
  }, [initialRecordId]);

  const activeRecord = useMemo(
    () => records.find((r) => r.id === recordId) ?? records[0] ?? null,
    [records, recordId]
  );

  // Numeric predicate controls
  const [numericOp, setNumericOp] = useState<'lte' | 'gte'>('lte');
  const [thresholdInput, setThresholdInput] = useState('6.4');

  // Categorical predicate controls
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);

  const [generatedProof, setGeneratedProof] = useState<ZkProofEnvelope | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  // Sync sensible defaults whenever selected record changes
  useEffect(() => {
    if (!activeRecord) return;
    setGeneratedProof(null);
    setGenError(null);

    if (activeRecord.valueType === 'numeric') {
      const actual = activeRecord.committedInt / activeRecord.scaleMultiplier;
      if (activeRecord.loincCode === '4548-4') {
        setNumericOp('lte');
        setThresholdInput('6.4');
      } else if (activeRecord.loincCode === '718-7') {
        setNumericOp('gte');
        setThresholdInput('12.0');
      } else {
        setNumericOp('lte');
        setThresholdInput(String(Math.round((actual + 5) * 10) / 10));
      }
    } else {
      const domain = activeRecord.categoricalDomain ?? [activeRecord.rawDisplayValue];
      if (activeRecord.loincCode === '882-1' && domain.includes('O+') && domain.includes('O-')) {
        setSelectedLabels(['O+', 'O-']);
      } else {
        setSelectedLabels([activeRecord.rawDisplayValue]);
      }
    }
  }, [activeRecord]);

  if (!activeRecord) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
        No records available in your vault. Add a clinical record first to generate a Zero-Knowledge Proof.
      </div>
    );
  }

  function toggleCategoryLabel(label: string) {
    setSelectedLabels((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  }

  function handleGenerate() {
    if (!activeRecord) return;
    setGenError(null);

    try {
      const withheldFields = [
        `Patient ABHA ID (${activeRecord.abhaAddress})`,
        `Exact Clinical Finding (${activeRecord.rawDisplayValue})`,
        'Clinician Narrative & Comorbidity Notes',
        'Practitioner Identity & Patient Address',
      ];

      if (activeRecord.valueType === 'numeric') {
        const parsedThreshold = Number(thresholdInput);
        if (!Number.isFinite(parsedThreshold) || parsedThreshold < 0) {
          throw new Error('Enter a valid non-negative numeric threshold.');
        }
        const thresholdInt = Math.round(parsedThreshold * activeRecord.scaleMultiplier);
        const opSymbol = numericOp === 'lte' ? '≤' : '≥';
        const predicateLabel = `${activeRecord.title} ${opSymbol} ${parsedThreshold} ${activeRecord.unit}`;

        const envelope = generateZkProof({
          committedInt: activeRecord.committedInt,
          blindingHex: activeRecord.blindingHex,
          commitmentHex: activeRecord.commitmentHex,
          loincCode: activeRecord.loincCode,
          loincDisplay: activeRecord.loincDisplay,
          issuedDate: activeRecord.issuedDate,
          issuerId: activeRecord.issuerId,
          issuerName: activeRecord.issuerName,
          issuerPubKeyHex: activeRecord.issuerPubKeyHex,
          issuerSigHex: activeRecord.issuerSigHex,
          operator: numericOp,
          predicateLabel,
          thresholdInt,
          scaleMultiplier: activeRecord.scaleMultiplier,
          unit: activeRecord.unit,
          withheldFields,
          disclosedClaims: [
            predicateLabel,
            `LOINC ${activeRecord.loincCode} attested on ${activeRecord.issuedDate}`,
            `Signed by ${activeRecord.issuerName}`,
          ],
          trustTier: activeRecord.trustTier ?? 'hip_attested',
        });
        setGeneratedProof(envelope);
      } else {
        const domain = activeRecord.categoricalDomain ?? [activeRecord.rawDisplayValue];
        if (selectedLabels.length === 0) {
          throw new Error('Select at least one allowed clinical outcome for the proof.');
        }
        const operator: PredicateOperator = selectedLabels.length === 1 ? 'eq' : 'in_set';
        const predicateLabel =
          selectedLabels.length === 1
            ? `${activeRecord.title} = ${selectedLabels[0]}`
            : `${activeRecord.title} ∈ {${selectedLabels.join(', ')}}`;

        const allowedCandidates = selectedLabels.map((lbl) => {
          const idx = domain.indexOf(lbl);
          return { intVal: idx >= 0 ? idx : 0, label: lbl };
        });

        const envelope = generateZkProof({
          committedInt: activeRecord.committedInt,
          blindingHex: activeRecord.blindingHex,
          commitmentHex: activeRecord.commitmentHex,
          loincCode: activeRecord.loincCode,
          loincDisplay: activeRecord.loincDisplay,
          issuedDate: activeRecord.issuedDate,
          issuerId: activeRecord.issuerId,
          issuerName: activeRecord.issuerName,
          issuerPubKeyHex: activeRecord.issuerPubKeyHex,
          issuerSigHex: activeRecord.issuerSigHex,
          operator,
          predicateLabel,
          allowedCandidates,
          withheldFields,
          disclosedClaims: [
            predicateLabel,
            `LOINC ${activeRecord.loincCode} attested on ${activeRecord.issuedDate}`,
            `Signed by ${activeRecord.issuerName}`,
          ],
          trustTier: activeRecord.trustTier ?? 'hip_attested',
        });
        setGeneratedProof(envelope);
      }
    } catch (err) {
      setGeneratedProof(null);
      setGenError(err instanceof Error ? err.message : 'Failed to generate zero-knowledge proof.');
    }
  }

  async function handleCopyJson() {
    if (!generatedProof) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(generatedProof, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be blocked in restricted iframe contexts
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left 5 cols: Circuit & Predicate Builder */}
      <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Selective Disclosure Proof Builder
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Proves clinical threshold or set-membership over secp256k1 Pedersen Commitments without
            revealing raw values.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            1. Select Signed Vault Record
          </label>
          <select
            value={activeRecord.id}
            onChange={(e) => setRecordId(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
          >
            {records.map((rec) => (
              <option key={rec.id} value={rec.id}>
                {rec.title} ({rec.rawDisplayValue}) — LOINC {rec.loincCode}
              </option>
            ))}
          </select>
          <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
            <span>Issuer: {activeRecord.issuerName}</span>
            <span className="font-mono tabular-nums">
              Private: {activeRecord.rawDisplayValue}
            </span>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-4">
          <label className="block text-xs font-medium text-slate-700">
            2. Configure Zero-Knowledge Predicate
          </label>

          {activeRecord.valueType === 'numeric' ? (
            <div className="mt-2 space-y-3">
              <div className="flex items-center gap-2">
                <div className="flex rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setNumericOp('lte')}
                    className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      numericOp === 'lte'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Less or Equal (≤)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNumericOp('gte')}
                    className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      numericOp === 'gte'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Greater or Equal (≥)
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.1"
                  value={thresholdInput}
                  onChange={(e) => setThresholdInput(e.target.value)}
                  className="w-36 rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-[#0F4C81] focus:outline-none"
                />
                <span className="text-sm font-medium text-slate-600">{activeRecord.unit}</span>
              </div>

              <p className="text-xs text-slate-500">
                Uses a 12-bit Bit-Decomposition Range Proof on secp256k1. Try entering a threshold
                that fails (e.g., impossible claim) to verify cryptographic soundness.
              </p>
            </div>
          ) : (
            <div className="mt-2 space-y-2.5">
              <p className="text-xs text-slate-500">
                Select 1 target for a Schnorr Equality Proof, or multiple targets for a 1-out-of-M
                Disjunctive OR-Proof (e.g., proving Blood Group is O+ or O- without disclosing Rh).
              </p>
              <div className="flex flex-wrap gap-2">
                {(activeRecord.categoricalDomain ?? [activeRecord.rawDisplayValue]).map((lbl) => {
                  const active = selectedLabels.includes(lbl);
                  return (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => toggleCategoryLabel(lbl)}
                      className={`whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {genError && (
          <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            <ShieldX className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{genError}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleGenerate}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0c3e69] transition-colors"
        >
          <Lock className="h-4 w-4" />
          Generate Zero-Knowledge Proof
        </button>
      </div>

      {/* Right 7 cols: Proof Envelope Output & Tamper Lab */}
      <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-6">
        {!generatedProof ? (
          <div className="flex h-full min-h-80 flex-col items-center justify-center text-center">
            <ShieldCheck className="h-8 w-8 text-slate-300" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900">
              No Proof Envelope Generated Yet
            </h3>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Configure your diagnostic predicate on the left and generate a non-interactive
              secp256k1 proof. Raw lab measurements and patient identifiers never enter the proof
              envelope.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-mono text-xs text-emerald-700">
                  Generated · {generatedProof.proofId} · {generatedProof.version}
                </p>
                <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                  {generatedProof.predicateLabel}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    showQr
                      ? 'border-[#0F4C81] bg-[#0F4C81]/5 text-[#0F4C81]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  {showQr ? 'Show JSON' : 'Show QR Code'}
                </button>
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy JSON'}
                </button>
                <button
                  type="button"
                  onClick={() => onSendToVerifier(generatedProof)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0c3e69] transition-colors"
                >
                  Verify in HIU Desk
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <h4 className="text-xs font-semibold text-slate-900">
                  Withheld From Verifier (Zero-Knowledge)
                </h4>
                <ul className="mt-2 space-y-1 text-xs text-slate-600">
                  {generatedProof.withheldFields.map((item, idx) => (
                    <li key={idx}>• {item}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5">
                <h4 className="text-xs font-semibold text-emerald-900">
                  Cryptographically Disclosed Claims
                </h4>
                <ul className="mt-2 space-y-1 text-xs text-emerald-800">
                  {generatedProof.disclosedClaims.map((item, idx) => (
                    <li key={idx}>• {item}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Tamper Simulation Strip */}
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3.5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-xs font-medium text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>Soundness Test: Send a 1-bit tampered envelope to HIU Verifier</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onSendToVerifier(tamperProofEnvelope(generatedProof, 'proof_transcript'))
                    }
                    className="whitespace-nowrap rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                  >
                    Flip Proof Bit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onSendToVerifier(tamperProofEnvelope(generatedProof, 'signature'))
                    }
                    className="whitespace-nowrap rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                  >
                    Flip HIP Sig Bit
                  </button>
                </div>
              </div>
            </div>

            {showQr ? (
              <QrProofCard envelope={generatedProof} />
            ) : (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500">
                  <span>Transmitted Zero-Knowledge Envelope (secp256k1)</span>
                  <span className="font-mono tabular-nums">
                    {generatedProof.bitProofs
                      ? `${generatedProof.bitProofs.length} bit OR-proofs`
                      : `${generatedProof.setBranches?.length ?? 0} Schnorr branches`}
                  </span>
                </div>
                <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-slate-100">
                  {JSON.stringify(generatedProof, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
