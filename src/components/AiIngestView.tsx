import { useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  FileText,
  ImagePlus,
  Loader2,
  PlusCircle,
  Search,
  Sparkles,
} from 'lucide-react';
import { HIP_AUTHORITIES, issueCommittedCredential } from '../crypto/zkpEngine';
import { buildAbdmFhirBundle } from '../data/sampleVaultRecords';
import type {
  AbdmResourceType,
  AiParsedFhir,
  LoincSearchResult,
  VaultRecord,
} from '../types/abdm';

interface AiIngestViewProps {
  onAddRecord: (record: VaultRecord) => void;
}

const SAMPLE_REPORTS = [
  {
    label: 'Fasting Blood Glucose (102 mg/dL)',
    text: `APOLLO DIAGNOSTICS JAIPUR — CLINICAL BIOCHEMISTRY REPORT
Patient: Arjun Mehta | ABHA: arjun.mehta@abdm | Age/Sex: 29Y/M
Referred by: Dr. Anil Khandelwal (Internal Medicine)
Test: Fasting Plasma Glucose (Fluoride Plasma)
Observed Value: 102 mg/dL (Reference Range: 70 - 99 mg/dL)
Date: 2026-12-10
Clinical Remark: Mildly elevated fasting glucose; advise repeat HbA1c in 3 months and low-glycemic diet.`,
  },
  {
    label: 'Dengue NS1 Antigen (Negative)',
    text: `SMS HOSPITAL PATHOLOGY LAB — SEROLOGY
Patient Name: Arjun Mehta | ABHA: arjun.mehta@abdm | Ward: OPD-4
Test Performed: Dengue Virus NS1 Antigen (ELISA)
Result: Negative
Sample Date: 2026-12-12 | Authorized By: Dr. Priya Nair
Note: Mild viral fever resolved; platelet count normal at 215,000/cumm.`,
  },
  {
    label: 'Serum LDL Cholesterol (94 mg/dL)',
    text: `AIIMS CLINICAL PATHOLOGY LAB — LIPID PANEL
Patient: Arjun Mehta | ABHA: arjun.mehta@abdm
Test: Low Density Lipoprotein (LDL) Cholesterol, Direct
Measured Value: 94 mg/dL (Optimal < 100 mg/dL)
Report Date: 2026-12-05 | Physician: Dr. S. Kulkarni
Notes: Mild borderline triglycerides (158 mg/dL) observed; statin therapy not indicated.`,
  },
];

export function AiIngestView({ onAddRecord }: AiIngestViewProps) {
  const [rawText, setRawText] = useState(SAMPLE_REPORTS[0].text);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | null>(null);

  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<AiParsedFhir | null>(null);
  const [engineUsed, setEngineUsed] = useState<string | null>(null);

  // Live LOINC search state
  const [loincQuery, setLoincQuery] = useState('');
  const [loincLoading, setLoincLoading] = useState(false);
  const [loincError, setLoincError] = useState<string | null>(null);
  const [loincResults, setLoincResults] = useState<LoincSearchResult[]>([]);
  const [selectedLoincCode, setSelectedLoincCode] = useState('');
  const [selectedLoincDisplay, setSelectedLoincDisplay] = useState('');

  const [issuerId, setIssuerId] = useState(HIP_AUTHORITIES[0].id);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageName(file.name);
    setImageMimeType(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setImageBase64(base64);
    };
    reader.readAsDataURL(file);
  }

  async function searchLoinc(term: string) {
    const q = term.trim();
    if (q.length < 2) return;
    setLoincLoading(true);
    setLoincError(null);
    try {
      const res = await fetch(`/api/loinc/search?q=${encodeURIComponent(q)}`);
      const data = (await res.json()) as { items?: LoincSearchResult[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'LOINC lookup failed.');
      }
      const items = data.items ?? [];
      setLoincResults(items);
      if (items.length > 0 && !selectedLoincCode) {
        setSelectedLoincCode(items[0].code);
        setSelectedLoincDisplay(items[0].display);
      }
    } catch (err) {
      setLoincError(err instanceof Error ? err.message : 'Unable to reach NLM LOINC API.');
    } finally {
      setLoincLoading(false);
    }
  }

  async function handleAnalyzeReport() {
    setParsing(true);
    setParseError(null);
    setSavedNotice(null);
    setLoincResults([]);
    setLoincError(null);
    try {
      const res = await fetch('/api/ai/parse-fhir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText,
          imageBase64: imageBase64 ?? undefined,
          imageMimeType: imageMimeType ?? undefined,
        }),
      });
      const data = (await res.json()) as {
        parsed?: AiParsedFhir;
        engineUsed?: string;
        error?: string;
      };
      if (!res.ok || !data.parsed) {
        throw new Error(data.error || 'Failed to structure clinical report.');
      }
      setParsed(data.parsed);
      setEngineUsed(data.engineUsed || 'gemini-4-hydrogen');
      setSelectedLoincCode(data.parsed.suggestedLoincCode || '');
      setSelectedLoincDisplay(data.parsed.title);
      setLoincQuery(data.parsed.loincSearchHint || data.parsed.title);
      if (data.parsed.loincSearchHint) {
        void searchLoinc(data.parsed.loincSearchHint);
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Error parsing report with Gemini AI.');
    } finally {
      setParsing(false);
    }
  }

  function handleCommitToVault() {
    if (!parsed) return;

    const isNumeric = parsed.valueType === 'numeric' && parsed.numericValue !== undefined;
    const scale = isNumeric ? Math.max(1, Math.round(parsed.scaleMultiplier || 10)) : 1;
    const committedInt = isNumeric
      ? Math.max(0, Math.round((parsed.numericValue ?? 0) * scale))
      : 0; // Categorical index 0 for normalized finding

    const loincCode = selectedLoincCode || parsed.suggestedLoincCode || '30954-2';
    const loincDisplay = selectedLoincDisplay || parsed.title;
    const issuedDate = parsed.issuedDate || new Date().toISOString().slice(0, 10);
    const rawDisplayValue = isNumeric
      ? `${parsed.numericValue} ${parsed.unit || ''}`.trim()
      : parsed.categoricalValue || 'Negative';

    const categoricalDomain = !isNumeric
      ? Array.from(
          new Set([
            parsed.categoricalValue || 'Negative',
            'Negative',
            'Positive',
            'Indeterminate',
          ])
        ).slice(0, 4)
      : undefined;

    const cred = issueCommittedCredential({
      committedInt,
      loincCode,
      issuedDate,
      issuerId,
    });

    const id = `rec-${Date.now().toString(36)}`;
    const resourceType: AbdmResourceType =
      parsed.resourceType === 'Immunization' || parsed.resourceType === 'Observation'
        ? parsed.resourceType
        : 'DiagnosticReportLab';

    const fhirBundle = buildAbdmFhirBundle({
      id,
      abhaAddress: 'arjun.mehta@abdm',
      patientName: parsed.patientNameFound || 'Arjun Mehta',
      resourceType,
      title: parsed.title,
      category: parsed.category || 'Clinical Laboratory',
      loincCode,
      loincDisplay,
      valueType: isNumeric ? 'numeric' : 'categorical',
      rawDisplayValue,
      numericValue: isNumeric ? parsed.numericValue : undefined,
      unit: parsed.unit || (isNumeric ? 'units' : 'Qual'),
      issuedDate,
      issuerName: cred.issuerName,
      doctorName: parsed.doctorName || 'Attending Pathologist',
      narrativeNote: parsed.narrativeSummary,
    });

    const newRecord: VaultRecord = {
      id,
      abhaAddress: 'arjun.mehta@abdm',
      resourceType,
      title: parsed.title,
      category: parsed.category || 'Clinical Laboratory',
      loincCode,
      loincDisplay,
      valueType: isNumeric ? 'numeric' : 'categorical',
      committedInt,
      scaleMultiplier: scale,
      rawDisplayValue,
      unit: parsed.unit || (isNumeric ? 'units' : 'Qual'),
      categoricalDomain,
      issuedDate,
      issuerId,
      issuerName: cred.issuerName,
      issuerPubKeyHex: cred.issuerPubKeyHex,
      issuerSigHex: cred.issuerSigHex,
      commitmentHex: cred.commitmentHex,
      blindingHex: cred.blindingHex,
      narrativeNote: parsed.narrativeSummary,
      trustTier: 'self_declared',
      citizenSummaryEn:
        parsed.citizenSummaryEn ||
        `Your ${parsed.title} report (${rawDisplayValue}) is saved locally on your device.`,
      citizenSummaryHi:
        parsed.citizenSummaryHi ||
        `आपकी ${parsed.title} रिपोर्ट (${rawDisplayValue}) आपके फोन में सुरक्षित सेव है।`,
      fhirBundle,
    };

    onAddRecord(newRecord);
    setSavedNotice(
      `Committed "${newRecord.title}" as Self-Declared local record with secp256k1 Pedersen commitment.`
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left 5 cols: Raw Clinical Text / Lab Image Input */}
      <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            AI Clinical Report Ingest & LOINC Normalizer
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Paste diagnostic text or upload a lab image. Gemini AI structures an ABDM NRCeS FHIR R4
            resource and verifies canonical LOINC terminology via NLM Clinical Tables.
          </p>
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-700">Sample Diagnostic Reports</span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {SAMPLE_REPORTS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => setRawText(sample.text)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Raw Diagnostic Text
          </label>
          <textarea
            rows={8}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste lab test text, discharge summary, or immunization certificate..."
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs leading-relaxed text-slate-800 focus:border-[#0F4C81] focus:outline-none"
          />
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-700">
            Optional Lab Report Image (PNG / JPG)
          </span>
          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 hover:border-[#0F4C81] transition-colors">
            <label className="flex flex-1 cursor-pointer items-center gap-2 min-w-0">
              <ImagePlus className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="truncate">
                {imageName ? imageName : 'Attach diagnostic report photo...'}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
            {imageName && (
              <button
                type="button"
                onClick={() => {
                  setImageBase64(null);
                  setImageMimeType(null);
                  setImageName(null);
                }}
                className="shrink-0 text-red-600 hover:underline"
              >
                Remove
              </button>
            )}
          </div>
        </div>

        {parseError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {parseError}
          </div>
        )}

        <button
          type="button"
          disabled={parsing || (!rawText.trim() && !imageBase64)}
          onClick={handleAnalyzeReport}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0c3e69] disabled:opacity-50 transition-colors"
        >
          {parsing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Structuring FHIR R4 with Gemini AI...
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              Extract ABDM FHIR & Query LOINC
            </>
          )}
        </button>
      </div>

      {/* Right 7 cols: Structured Output + Live LOINC Search + Commit */}
      <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-6">
        {!parsed ? (
          <div className="flex h-full min-h-80 flex-col items-center justify-center text-center">
            <FileText className="h-8 w-8 text-slate-300" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900">
              No Extracted FHIR Resource Yet
            </h3>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">
              Analyze a sample or custom report on the left to normalize it into ABDM NRCeS FHIR R4,
              attach a canonical LOINC code, and seal it with a Pedersen commitment.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs text-slate-500">
                  {parsed.resourceType} · {parsed.category} · Self-Declared Upload
                  {engineUsed ? ` · Parsed by ${engineUsed}` : ''}
                </p>
                <h3 className="text-base font-semibold text-slate-900">{parsed.title}</h3>
              </div>
              <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {parsed.valueType === 'numeric'
                  ? `${parsed.numericValue} ${parsed.unit || ''}`
                  : parsed.categoricalValue}
              </div>
            </div>

            {/* Live NLM LOINC Search */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  Live NLM Clinical Tables LOINC Terminology Lookup
                </span>
                <span className="font-mono text-xs font-medium text-[#0F4C81]">
                  Selected: {selectedLoincCode || parsed.suggestedLoincCode}
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={loincQuery}
                  onChange={(e) => setLoincQuery(e.target.value)}
                  placeholder="Search LOINC analyte..."
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => searchLoinc(loincQuery)}
                  disabled={loincLoading}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  {loincLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  Query NLM API
                </button>
              </div>

              {loincError && <p className="text-xs text-red-600">{loincError}</p>}

              {loincResults.length > 0 && (
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
                  {loincResults.map((item) => {
                    const active = selectedLoincCode === item.code;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => {
                          setSelectedLoincCode(item.code);
                          setSelectedLoincDisplay(item.display);
                        }}
                        className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors ${
                          active ? 'bg-[#0F4C81]/5 text-[#0F4C81]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-900">{item.display}</div>
                          <div className="text-[11px] text-slate-500">
                            {item.component} · {item.system || 'Standard'}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono font-semibold tabular-nums">
                          {item.code}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* PII/PHI Detected by Gemini */}
            <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3.5 text-xs">
              <div className="font-semibold text-amber-900">
                Sensitive PII / PHI Flagged for Zero-Knowledge Shielding
              </div>
              <p className="mt-1 text-amber-800">
                {parsed.sensitiveFieldsFound.join(' · ')}
              </p>
            </div>

            {/* HIP Signing Authority Selector */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex-1">
                <label className="block text-xs font-medium text-slate-700">
                  Attesting ABDM Health Information Provider (HIP)
                </label>
                <select
                  value={issuerId}
                  onChange={(e) => setIssuerId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                >
                  {HIP_AUTHORITIES.map((hip) => (
                    <option key={hip.id} value={hip.id}>
                      {hip.name} ({hip.city})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleCommitToVault}
                className="inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-medium text-white hover:bg-[#0c3e69] transition-colors"
              >
                <PlusCircle className="h-4 w-4" />
                Commit Pedersen Secret & Save to Vault
              </button>
            </div>

            {savedNotice && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{savedNotice}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
