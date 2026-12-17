import { useMemo, useState, type ChangeEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Droplets,
  FilePlus2,
  Languages,
  Loader2,
  QrCode,
  Settings2,
  ShieldCheck,
  Square,
  Syringe,
  Vault,
  Volume2,
} from 'lucide-react';
import { HIP_AUTHORITIES, generateZkProof, issueCommittedCredential } from '../crypto/zkpEngine';
import { buildAbdmFhirBundle } from '../data/sampleVaultRecords';
import type {
  AiParsedFhir,
  AppLanguage,
  VaultRecord,
  VerificationReceipt,
  ZkProofEnvelope,
} from '../types/abdm';
import { speakSummary, stopSpeaking } from '../utils/voicePlayer';
import { HiuVerifierView } from './HiuVerifierView';
import { PWAInstallButton } from './PWAInstallButton';
import { QrProofCard } from './QrProofCard';

type CitizenTab = 'locker' | 'share' | 'scan' | 'verifier';

interface CitizenModeViewProps {
  records: VaultRecord[];
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  onSwitchToInspector: () => void;
  onAddRecord: (record: VaultRecord) => void;
  receipts: VerificationReceipt[];
  onRecordReceipt: (receipt: VerificationReceipt) => void;
  onClearReceipts: () => void;
}

const QUICK_SAMPLE_HI_EN = {
  labelEn: 'Sample Sugar Report (102 mg/dL)',
  labelHi: 'नमूना शुगर रिपोर्ट (102 mg/dL)',
  text: `APOLLO DIAGNOSTICS JAIPUR — BIOCHEMISTRY
Patient: Arjun Mehta | ABHA: arjun.mehta@abdm
Test: Fasting Plasma Glucose
Observed Value: 102 mg/dL (Normal: 70 - 99 mg/dL)
Date: 2026-12-10
Remark: Mildly elevated fasting glucose; repeat HbA1c in 3 months.`,
};

function getRecordSummary(rec: VaultRecord, language: AppLanguage): string {
  if (language === 'hi' && rec.citizenSummaryHi) return rec.citizenSummaryHi;
  if (language === 'en' && rec.citizenSummaryEn) return rec.citizenSummaryEn;
  if (language === 'hi') {
    return `${rec.title} का परिणाम ${rec.rawDisplayValue} है। जारीकर्ता: ${rec.issuerName}।`;
  }
  return `${rec.title} recorded as ${rec.rawDisplayValue} from ${rec.issuerName}.`;
}

function getRecordIcon(rec: VaultRecord) {
  if (rec.loincCode === '882-1' || rec.loincCode === '718-7') return Droplets;
  if (rec.loincCode === '30954-2' || rec.resourceType === 'Immunization') return Syringe;
  if (rec.loincCode === '71773-6') return ShieldCheck;
  return Activity;
}

export function CitizenModeView({
  records,
  language,
  onChangeLanguage,
  onSwitchToInspector,
  onAddRecord,
  receipts,
  onRecordReceipt,
  onClearReceipts,
}: CitizenModeViewProps) {
  const [activeTab, setActiveTab] = useState<CitizenTab>('locker');
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [activeEnvelope, setActiveEnvelope] = useState<ZkProofEnvelope | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [verifierProof, setVerifierProof] = useState<ZkProofEnvelope | null>(null);

  // Scan report state
  const [reportText, setReportText] = useState('');
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [parsedResult, setParsedResult] = useState<{
    parsed: AiParsedFhir;
    engineUsed?: string;
  } | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const isHindi = language === 'hi';

  const navTabs: Array<{ id: CitizenTab; label: string; icon: typeof Vault }> = [
    { id: 'locker', label: isHindi ? 'मेरा लॉकर' : 'My Locker', icon: Vault },
    { id: 'share', label: isHindi ? 'QR भेजें' : 'Share QR', icon: QrCode },
    { id: 'scan', label: isHindi ? 'रिपोर्ट स्कैन' : 'Scan Report', icon: FilePlus2 },
    { id: 'verifier', label: isHindi ? 'जांच डेस्क' : 'Verifier', icon: ShieldCheck },
  ];

  // Build 1-tap purpose presets matched against current vault records
  const presets = useMemo(() => {
    const tbRec = records.find((r) => r.loincCode === '71773-6');
    const hba1cRec = records.find((r) => r.loincCode === '4548-4');
    const bloodRec = records.find((r) => r.loincCode === '882-1');
    return { tbRec, hba1cRec, bloodRec };
  }, [records]);

  function handleSpeak(id: string, text: string) {
    if (speakingId === id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(id);
    void speakSummary(text, language, () => {
      setSpeakingId((curr) => (curr === id ? null : curr));
    });
  }

  function generateProofForRecord(
    rec: VaultRecord,
    config?: {
      operator: 'lte' | 'gte' | 'eq' | 'in_set';
      predicateLabel: string;
      thresholdInt?: number;
      allowedCandidates?: Array<{ intVal: number; label: string }>;
    }
  ) {
    setShareError(null);
    try {
      const withheldFields = [
        `ABHA ID (${rec.abhaAddress})`,
        `Exact Result (${rec.rawDisplayValue})`,
        'Doctor Narrative Notes',
      ];

      if (rec.valueType === 'numeric') {
        const thresholdInt =
          config?.thresholdInt ??
          (rec.loincCode === '4548-4'
            ? 64
            : rec.loincCode === '718-7'
              ? 120
              : Math.ceil((rec.committedInt + 10) / 10) * 10);
        const operator = config?.operator === 'gte' ? 'gte' : 'lte';
        const opSym = operator === 'gte' ? '≥' : '≤';
        const displayThresh = thresholdInt / rec.scaleMultiplier;
        const predicateLabel =
          config?.predicateLabel ?? `${rec.title} ${opSym} ${displayThresh} ${rec.unit}`.trim();

        const env = generateZkProof({
          committedInt: rec.committedInt,
          blindingHex: rec.blindingHex,
          commitmentHex: rec.commitmentHex,
          loincCode: rec.loincCode,
          loincDisplay: rec.loincDisplay,
          issuedDate: rec.issuedDate,
          issuerId: rec.issuerId,
          issuerName: rec.issuerName,
          issuerPubKeyHex: rec.issuerPubKeyHex,
          issuerSigHex: rec.issuerSigHex,
          trustTier: rec.trustTier ?? 'hip_attested',
          operator,
          predicateLabel,
          thresholdInt,
          scaleMultiplier: rec.scaleMultiplier,
          unit: rec.unit,
          withheldFields,
          disclosedClaims: [predicateLabel],
        });
        setActiveEnvelope(env);
      } else {
        const domain = rec.categoricalDomain ?? [rec.rawDisplayValue];
        const allowedCandidates =
          config?.allowedCandidates ??
          (rec.loincCode === '882-1' && domain.includes('O+') && domain.includes('O-')
            ? [
                { intVal: domain.indexOf('O+'), label: 'O+' },
                { intVal: domain.indexOf('O-'), label: 'O-' },
              ]
            : [{ intVal: rec.committedInt, label: rec.rawDisplayValue }]);

        const operator = config?.operator ?? (allowedCandidates.length > 1 ? 'in_set' : 'eq');
        const predicateLabel =
          config?.predicateLabel ??
          (allowedCandidates.length > 1
            ? `${rec.title} in {${allowedCandidates.map((c) => c.label).join(', ')}}`
            : `${rec.title}: ${allowedCandidates[0].label}`);

        const env = generateZkProof({
          committedInt: rec.committedInt,
          blindingHex: rec.blindingHex,
          commitmentHex: rec.commitmentHex,
          loincCode: rec.loincCode,
          loincDisplay: rec.loincDisplay,
          issuedDate: rec.issuedDate,
          issuerId: rec.issuerId,
          issuerName: rec.issuerName,
          issuerPubKeyHex: rec.issuerPubKeyHex,
          issuerSigHex: rec.issuerSigHex,
          trustTier: rec.trustTier ?? 'hip_attested',
          operator,
          predicateLabel,
          allowedCandidates,
          withheldFields,
          disclosedClaims: [predicateLabel],
        });
        setActiveEnvelope(env);
      }
    } catch (err) {
      setShareError(
        err instanceof Error
          ? err.message
          : isHindi
            ? 'यह रिपोर्ट इस शर्त के लिए मान्य नहीं है।'
            : 'This record does not satisfy the selected condition.'
      );
    }
  }

  function handleQuickShareFromLocker(rec: VaultRecord) {
    generateProofForRecord(rec);
    setActiveTab('share');
  }

  function handleOpenQrInVerifier(env: ZkProofEnvelope) {
    setVerifierProof(env);
    setActiveTab('verifier');
  }

  function handleScanPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageName(file.name);
    setImageMimeType(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      setImageBase64(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.readAsDataURL(file);
  }

  async function handleRunReportScan() {
    setScanning(true);
    setScanError(null);
    setSavedNotice(null);
    setParsedResult(null);

    try {
      const res = await fetch('/api/ai/parse-fhir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: reportText.trim() || undefined,
          imageBase64: imageBase64 || undefined,
          imageMimeType: imageMimeType || undefined,
        }),
      });
      const data = (await res.json()) as {
        parsed?: AiParsedFhir;
        engineUsed?: string;
        error?: string;
      };
      if (!res.ok || !data.parsed) {
        throw new Error(data.error || 'Could not read the uploaded report.');
      }
      setParsedResult({ parsed: data.parsed, engineUsed: data.engineUsed });
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : isHindi
            ? 'रिपोर्ट पढ़ने में समस्या आई। कृपया दोबारा कोशिश करें।'
            : 'Unable to parse report right now.'
      );
    } finally {
      setScanning(false);
    }
  }

  function handleSaveScannedRecord() {
    if (!parsedResult) return;
    const p = parsedResult.parsed;
    const isNumeric = p.valueType === 'numeric';
    const scale = isNumeric ? p.scaleMultiplier || 10 : 1;
    const committedInt = isNumeric ? Math.round((p.numericValue ?? 0) * scale) : 0;
    const rawDisplayValue = isNumeric
      ? `${p.numericValue ?? 0} ${p.unit || ''}`.trim()
      : p.categoricalValue || 'Verified';

    const hip = HIP_AUTHORITIES[0];
    const loincCode = p.suggestedLoincCode || '4548-4';
    const issuedDate = p.issuedDate || new Date().toISOString().slice(0, 10);
    const issuerName = p.hospitalName || 'Patient Uploaded Lab Report';
    const cred = issueCommittedCredential({
      committedInt,
      loincCode,
      issuedDate,
      issuerId: hip.id,
    });

    const newId = `citizen-${Date.now().toString(36)}`;
    const newRecord: VaultRecord = {
      id: newId,
      abhaAddress: 'arjun.mehta@abdm',
      resourceType: p.resourceType,
      title: p.title,
      category: p.category,
      loincCode,
      loincDisplay: p.title,
      valueType: p.valueType,
      committedInt,
      scaleMultiplier: scale,
      rawDisplayValue,
      unit: p.unit || '',
      categoricalDomain: isNumeric
        ? undefined
        : [p.categoricalValue || 'Negative', 'Positive', 'Inconclusive'],
      issuedDate,
      issuerId: hip.id,
      issuerName,
      issuerPubKeyHex: cred.issuerPubKeyHex,
      issuerSigHex: cred.issuerSigHex,
      commitmentHex: cred.commitmentHex,
      blindingHex: cred.blindingHex,
      narrativeNote: p.narrativeSummary,
      trustTier: 'self_declared',
      citizenSummaryEn: p.citizenSummaryEn,
      citizenSummaryHi: p.citizenSummaryHi,
      fhirBundle: buildAbdmFhirBundle({
        id: newId,
        abhaAddress: 'arjun.mehta@abdm',
        patientName: p.patientNameFound || 'Arjun Mehta',
        resourceType: p.resourceType,
        title: p.title,
        category: p.category,
        loincCode,
        loincDisplay: p.title,
        valueType: p.valueType,
        rawDisplayValue,
        numericValue: isNumeric ? p.numericValue ?? 0 : undefined,
        unit: p.unit || '',
        issuedDate,
        issuerName,
        doctorName: p.doctorName || 'Self-Uploaded Report',
        narrativeNote: p.narrativeSummary,
      }),
    };

    onAddRecord(newRecord);
    setSavedNotice(
      isHindi
        ? 'रिपोर्ट आपके लॉकर में जुड़ गई है (Self-Declared)।'
        : 'Report added to your locker as Self-Declared.'
    );
    setActiveTab('locker');
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-20 lg:pb-8">
      {/* Compact Sticky Top Bar: h-12 (48px) mobile + h-16 desktop — stays under mobile chrome budget */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-3 px-4 lg:h-16 lg:px-6">
          <div className="flex items-center gap-4 min-w-0">
            <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 lg:text-lg">
              PranaZK
            </span>

            {/* Desktop Tab Nav */}
            <nav className="hidden lg:flex items-center gap-1">
              {navTabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#0F4C81]/10 text-[#0F4C81]'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />

            <button
              type="button"
              onClick={() => onChangeLanguage(isHindi ? 'en' : 'hi')}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Languages className="h-3.5 w-3.5 text-[#0F4C81]" />
              <span>{isHindi ? 'English' : 'हिन्दी'}</span>
            </button>

            <button
              type="button"
              onClick={onSwitchToInspector}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <Settings2 className="h-3.5 w-3.5 text-slate-600" />
              <span className="hidden sm:inline">Inspector Mode</span>
              <span className="sm:hidden">Inspector</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5 lg:px-6 lg:py-7 space-y-6">
        {/* Citizen Tab 1: My Locker */}
        {activeTab === 'locker' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900">
                  {isHindi ? 'नमस्ते अर्जुन — आपका स्वास्थ्य लॉकर' : 'Hello Arjun — Your Health Locker'}
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {isHindi
                    ? 'अस्पताल की रिपोर्ट सुनें या बिना पूरा नंबर दिखाए सुरक्षित QR प्रूफ भेजें।'
                    : 'Listen to plain-language summaries or share a private Zero-Knowledge QR without revealing exact numbers.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('share')}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0c3e69] transition-colors"
              >
                <QrCode className="h-4 w-4" />
                <span>{isHindi ? '1-टैप QR प्रूफ बनाएं' : '1-Tap Proof QR'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {records.map((rec) => {
                const Icon = getRecordIcon(rec);
                const summary = getRecordSummary(rec, language);
                const isSelfDeclared = rec.trustTier === 'self_declared';
                const isSpeaking = speakingId === rec.id;

                return (
                  <article
                    key={rec.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[#0F4C81]">
                            <Icon className="h-5 w-5" />
                          </div>
                          <div>
                            <h2 className="text-base font-semibold text-slate-900">{rec.title}</h2>
                            <div className="text-xs text-slate-500">
                              {rec.issuedDate} · {rec.issuerName}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {rec.rawDisplayValue}
                        </span>
                      </div>

                      <p className="text-sm leading-relaxed text-slate-700">{summary}</p>

                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        {isSelfDeclared ? (
                          <>
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                            <span className="text-amber-800">
                              {isHindi
                                ? 'स्वयं अपलोड की गई रिपोर्ट (Self-Declared)'
                                : 'Self-Declared Upload'}
                            </span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                            <span className="text-emerald-700">
                              {isHindi ? 'अस्पताल द्वारा प्रमाणित (HIP-Attested)' : 'HIP-Attested'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleSpeak(rec.id, summary)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800 hover:bg-slate-100 transition-colors"
                      >
                        {isSpeaking ? (
                          <Square className="h-4 w-4 text-red-600" />
                        ) : (
                          <Volume2 className="h-4 w-4 text-[#0F4C81]" />
                        )}
                        <span>
                          {isSpeaking
                            ? isHindi
                              ? 'रोकें'
                              : 'Stop'
                            : isHindi
                              ? 'सुनें'
                              : 'Listen'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleQuickShareFromLocker(rec)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#0F4C81] px-3 text-sm font-medium text-white hover:bg-[#0c3e69] transition-colors"
                      >
                        <QrCode className="h-4 w-4" />
                        <span>{isHindi ? 'QR भेजें' : 'Share QR'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* Citizen Tab 2: 1-Tap Share QR */}
        {activeTab === 'share' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-6 space-y-4">
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900">
                  {isHindi ? 'आपको किस काम के लिए प्रूफ चाहिए?' : 'Choose What to Prove'}
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {isHindi
                    ? 'नीचे एक विकल्प चुनें। असली नंबर और डॉक्टर नोट हमेशा गुप्त रहेंगे।'
                    : 'Tap a purpose below. Your exact lab value and doctor narrative stay hidden on your device.'}
                </p>
              </div>

              <div className="space-y-3">
                {/* Preset 1: Job / Travel TB Check */}
                <button
                  type="button"
                  disabled={!presets.tbRec}
                  onClick={() => {
                    if (!presets.tbRec) return;
                    generateProofForRecord(presets.tbRec, {
                      operator: 'eq',
                      predicateLabel: 'TB IGRA Screen: Negative (Job / Travel Clearance)',
                      allowedCandidates: [{ intVal: 0, label: 'Negative' }],
                    });
                  }}
                  className="flex w-full min-h-[72px] items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-[#0F4C81] disabled:opacity-50 transition-colors"
                >
                  <div>
                    <div className="text-base font-semibold text-slate-900">
                      {isHindi
                        ? 'नौकरी / यात्रा टीबी फिटनेस जांच'
                        : 'Job or Travel TB Clearance'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {isHindi
                        ? 'सिर्फ "TB Negative" साबित करें · बाकी रिपोर्ट गुप्त'
                        : 'Proves TB IGRA Negative · Hides lab details'}
                    </div>
                  </div>
                  <QrCode className="h-5 w-5 shrink-0 text-[#0F4C81]" />
                </button>

                {/* Preset 2: Insurance Diabetes Check */}
                <button
                  type="button"
                  disabled={!presets.hba1cRec}
                  onClick={() => {
                    if (!presets.hba1cRec) return;
                    generateProofForRecord(presets.hba1cRec, {
                      operator: 'lte',
                      predicateLabel: 'HbA1c <= 6.4% (Non-Diabetic Eligibility)',
                      thresholdInt: 64,
                    });
                  }}
                  className="flex w-full min-h-[72px] items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-[#0F4C81] disabled:opacity-50 transition-colors"
                >
                  <div>
                    <div className="text-base font-semibold text-slate-900">
                      {isHindi
                        ? 'स्वास्थ्य बीमा शुगर सीमा (≤ 6.4%)'
                        : 'Health Insurance HbA1c Check (≤ 6.4%)'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {isHindi
                        ? 'साबित करें कि शुगर नियंत्रण में है · असली नंबर (5.7%) नहीं दिखेगा'
                        : 'Proves non-diabetic range · Keeps exact 5.7% private'}
                    </div>
                  </div>
                  <QrCode className="h-5 w-5 shrink-0 text-[#0F4C81]" />
                </button>

                {/* Preset 3: Emergency Blood Group */}
                <button
                  type="button"
                  disabled={!presets.bloodRec}
                  onClick={() => {
                    if (!presets.bloodRec) return;
                    const domain = presets.bloodRec.categoricalDomain ?? ['O+', 'O-'];
                    generateProofForRecord(presets.bloodRec, {
                      operator: 'in_set',
                      predicateLabel: 'Emergency Blood Group in {O+, O-}',
                      allowedCandidates: [
                        { intVal: domain.indexOf('O+'), label: 'O+' },
                        { intVal: domain.indexOf('O-'), label: 'O-' },
                      ],
                    });
                  }}
                  className="flex w-full min-h-[72px] items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-[#0F4C81] disabled:opacity-50 transition-colors"
                >
                  <div>
                    <div className="text-base font-semibold text-slate-900">
                      {isHindi
                        ? 'आपातकालीन रक्त समूह {O+, O-}'
                        : 'Emergency Blood Compatibility {O+, O-}'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {isHindi
                        ? 'ब्लड बैंक को सिर्फ ग्रुप संगतता दिखाएं'
                        : 'Proves O-group match without leaking full file'}
                    </div>
                  </div>
                  <QrCode className="h-5 w-5 shrink-0 text-[#0F4C81]" />
                </button>
              </div>

              {shareError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  {shareError}
                </div>
              )}
            </div>

            <div className="lg:col-span-6">
              {activeEnvelope ? (
                <div className="space-y-3">
                  <QrProofCard
                    envelope={activeEnvelope}
                    language={language}
                    onOpenInVerifier={handleOpenQrInVerifier}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleSpeak(
                        'share-confirm',
                        isHindi
                          ? `आपका सुरक्षित QR कोड तैयार है। यह सिर्फ यह साबित करता है: ${activeEnvelope.predicateLabel}। आपकी असली रिपोर्ट नंबर गुप्त हैं।`
                          : `Your private QR code is ready. It only proves ${activeEnvelope.predicateLabel}. Your exact measurement remains hidden.`
                      )
                    }
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                  >
                    <Volume2 className="h-4 w-4 text-[#0F4C81]" />
                    <span>
                      {isHindi ? 'पुष्टि सुनें (आवाज़ में)' : 'Listen to Confirmation'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="flex min-h-80 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <QrCode className="h-10 w-10 text-slate-300" />
                  <h2 className="mt-3 text-base font-semibold text-slate-900">
                    {isHindi ? 'कोई भी विकल्प टैप करें' : 'Tap any purpose card to generate QR'}
                  </h2>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    {isHindi
                      ? 'यह QR इंटरनेट के बिना भी काम करता है और क्लिनिक तुरंत स्कैन कर सकता है।'
                      : 'Works offline too. The clinic or verifier scans your screen to verify the claim mathematically.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Citizen Tab 3: Scan Paper Report */}
        {activeTab === 'scan' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900">
                  {isHindi ? 'कागज की रिपोर्ट स्कैन करें' : 'Scan Paper Lab Report'}
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {isHindi
                    ? 'फोटो खींचें या रिपोर्ट टेक्स्ट डालें — AI सरल भाषा में समझाएगा और लॉकर में सुरक्षित करेगा।'
                    : 'Take a photo or paste report text. AI extracts the reading, explains it aloud, and saves it as Self-Declared.'}
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <label className="inline-flex min-h-[52px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-3 text-sm font-medium text-white hover:bg-[#0c3e69] transition-colors">
                  <Camera className="h-5 w-5" />
                  <span>
                    {imageName
                      ? imageName
                      : isHindi
                        ? 'रिपोर्ट की फोटो लें / अपलोड करें'
                        : 'Take Photo / Upload Report'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleScanPhoto}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setReportText(QUICK_SAMPLE_HI_EN.text)}
                  className="inline-flex min-h-[52px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  {isHindi ? QUICK_SAMPLE_HI_EN.labelHi : QUICK_SAMPLE_HI_EN.labelEn}
                </button>
              </div>

              <textarea
                rows={6}
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                placeholder={
                  isHindi
                    ? 'यदि फोटो साफ नहीं है तो यहाँ रिपोर्ट का टेक्स्ट भी पेस्ट कर सकते हैं...'
                    : 'Optional: paste report text or use the sample report button above...'
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:bg-white focus:outline-none"
              />

              {scanError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {scanError}
                </div>
              )}

              <button
                type="button"
                disabled={scanning || (!reportText.trim() && !imageBase64)}
                onClick={() => void handleRunReportScan()}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
              >
                {scanning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{isHindi ? 'रिपोर्ट पढ़ी जा रही है...' : 'Reading Report...'}</span>
                  </>
                ) : (
                  <span>{isHindi ? 'रिपोर्ट समझें और तैयार करें' : 'Read & Summarize Report'}</span>
                )}
              </button>
            </div>

            <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              {!parsedResult ? (
                <div className="flex min-h-72 flex-col items-center justify-center text-center">
                  <FilePlus2 className="h-9 w-9 text-slate-300" />
                  <h2 className="mt-3 text-base font-semibold text-slate-900">
                    {isHindi ? 'रिपोर्ट का सार यहाँ दिखेगा' : 'Plain-Language Summary Appears Here'}
                  </h2>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    {isHindi
                      ? 'स्वयं अपलोड की गई रिपोर्ट हमेशा Self-Declared के रूप में अलग पहचानी जाती है।'
                      : 'Patient-uploaded reports are saved with an explicit Self-Declared label so clinics know the source.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-medium text-amber-800">
                        {isHindi
                          ? 'Self-Declared · अस्पताल हस्ताक्षर नहीं'
                          : 'Self-Declared Upload · Not Signed by ABDM HIP'}
                      </div>
                      <h2 className="mt-1 text-lg font-bold text-slate-900">
                        {parsedResult.parsed.title}
                      </h2>
                    </div>
                    {parsedResult.engineUsed && (
                      <span className="font-mono text-xs text-slate-500">
                        {parsedResult.engineUsed}
                      </span>
                    )}
                  </div>

                  <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800">
                    {isHindi
                      ? parsedResult.parsed.citizenSummaryHi || parsedResult.parsed.narrativeSummary
                      : parsedResult.parsed.citizenSummaryEn || parsedResult.parsed.narrativeSummary}
                  </p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleSpeak(
                          'scan-readout',
                          isHindi
                            ? parsedResult.parsed.citizenSummaryHi ||
                                parsedResult.parsed.narrativeSummary
                            : parsedResult.parsed.citizenSummaryEn ||
                                parsedResult.parsed.narrativeSummary
                        )
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                    >
                      <Volume2 className="h-4 w-4 text-[#0F4C81]" />
                      <span>{isHindi ? 'आवाज़ में सुनें' : 'Listen Aloud'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSaveScannedRecord}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800 transition-colors"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{isHindi ? 'लॉकर में सेव करें' : 'Save to My Locker'}</span>
                    </button>
                  </div>

                  {savedNotice && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                      {savedNotice}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Citizen Tab 4: Verifier */}
        {activeTab === 'verifier' && (
          <HiuVerifierView
            incomingProof={verifierProof}
            receipts={receipts}
            onRecordReceipt={onRecordReceipt}
            onClearReceipts={onClearReceipts}
            language={language}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation (h-16 = 64px) */}
      <nav
        aria-label="Citizen Navigation"
        className="fixed bottom-0 inset-x-0 z-30 grid h-16 grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-xs lg:hidden"
      >
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 min-h-[44px] text-[11px] font-medium transition-colors ${
                active ? 'text-[#0F4C81]' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate max-w-[84px]">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
