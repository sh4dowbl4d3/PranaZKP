import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { tamperProofEnvelope, verifyZkProofEnvelope } from '../crypto/zkpEngine';
import { decodeQrFrame } from '../utils/qrProofCodec';
import type {
  AppLanguage,
  VerificationReceipt,
  ZkProofEnvelope,
  ZkVerificationResult,
} from '../types/abdm';

interface HiuVerifierViewProps {
  incomingProof: ZkProofEnvelope | null;
  receipts: VerificationReceipt[];
  onRecordReceipt: (receipt: VerificationReceipt) => void;
  onClearReceipts: () => void;
  language?: AppLanguage;
}

const VERIFIER_ORGS = [
  'HDFC ERGO Health Insurance Underwriting',
  'Infosys Pre-Employment Medical Clearance',
  'SMS Emergency Transfusion Blood Bank',
  'Immigration & Visa Health Desk',
];

export function HiuVerifierView({
  incomingProof,
  receipts,
  onRecordReceipt,
  onClearReceipts,
  language = 'en',
}: HiuVerifierViewProps) {
  const [verifierOrg, setVerifierOrg] = useState(VERIFIER_ORGS[0]);
  const [rawJson, setRawJson] = useState('');
  const [result, setResult] = useState<ZkVerificationResult | null>(null);
  const [parsedEnvelope, setParsedEnvelope] = useState<ZkProofEnvelope | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  // QR scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const qrFrameStoreRef = useRef<Map<string, string[]>>(new Map());

  const isHindi = language === 'hi';

  useEffect(() => {
    if (!incomingProof) return;
    const text = JSON.stringify(incomingProof, null, 2);
    setRawJson(text);
    runVerification(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingProof]);

  useEffect(() => {
    return () => {
      stopCameraScanner();
    };
  }, []);

  function stopCameraScanner() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setScannerOpen(false);
  }

  function handleDecodedQrString(qrData: string): boolean {
    const decoded = decodeQrFrame(qrData, qrFrameStoreRef.current);
    if (decoded.status === 'complete') {
      const pretty = JSON.stringify(decoded.envelope, null, 2);
      setRawJson(pretty);
      setScanStatus(null);
      stopCameraScanner();
      runVerification(pretty);
      return true;
    }
    if (decoded.status === 'partial') {
      setScanStatus(
        isHindi
          ? `QR भाग ${decoded.received}/${decoded.total} स्कैन हुआ — अगला QR फ्रेम दिखाएं`
          : `Scanned QR frame ${decoded.received}/${decoded.total} — keep camera aimed for next frame`
      );
      return false;
    }
    setScanStatus(decoded.error);
    return false;
  }

  async function startCameraScanner() {
    setParseError(null);
    setScanStatus(
      isHindi ? 'कैमरा शुरू हो रहा है...' : 'Starting rear camera for QR verification...'
    );

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setParseError(
        isHindi
          ? 'इस ब्राउज़र में कैमरा उपलब्ध नहीं है। कृपया "Upload QR Image" का उपयोग करें।'
          : 'Camera access is unavailable in this browser. Use "Upload QR Image" below instead.'
      );
      setScanStatus(null);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setScannerOpen(true);

      requestAnimationFrame(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        void video.play();
        scanVideoFrame();
      });
    } catch {
      setParseError(
        isHindi
          ? 'कैमरा अनुमति नहीं मिली। आप QR इमेज अपलोड कर सकते हैं।'
          : 'Camera permission denied or unavailable. You can upload a QR image screenshot below.'
      );
      setScanStatus(null);
    }
  }

  function scanVideoFrame() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert',
        });
        if (code?.data) {
          const done = handleDecodedQrString(code.data);
          if (done) return;
        }
      }
    }

    rafRef.current = requestAnimationFrame(scanVideoFrame);
  }

  function handleQrImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParseError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          setParseError('Unable to read QR image pixels.');
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (!code?.data) {
          setParseError(
            isHindi
              ? 'इस इमेज में मान्य PranaZK QR कोड नहीं मिला।'
              : 'No readable QR code found in the selected image.'
          );
          return;
        }
        handleDecodedQrString(code.data);
      };
      img.onerror = () => setParseError('Unable to decode selected image file.');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  }

  function runVerification(inputText: string) {
    setParseError(null);
    try {
      const trimmed = inputText.trim();
      let envelope: ZkProofEnvelope;

      if (trimmed.startsWith('PZK1:') || trimmed.startsWith('PZKM:')) {
        const decoded = decodeQrFrame(trimmed, qrFrameStoreRef.current);
        if (decoded.status === 'partial') {
          setScanStatus(
            `Scanned QR frame ${decoded.received}/${decoded.total} — add remaining frame.`
          );
          return;
        }
        if (decoded.status === 'invalid') {
          throw new Error(decoded.error);
        }
        envelope = decoded.envelope;
      } else {
        envelope = JSON.parse(trimmed) as ZkProofEnvelope;
      }

      if (!envelope || !envelope.commitmentHex || !envelope.issuerSigHex) {
        throw new Error('Payload is not a valid PranaZK Proof Envelope.');
      }

      const resolvedTier = envelope.trustTier ?? 'hip_attested';
      const normalizedEnvelope: ZkProofEnvelope = {
        ...envelope,
        trustTier: resolvedTier,
      };

      setParsedEnvelope(normalizedEnvelope);
      const res = verifyZkProofEnvelope(normalizedEnvelope);
      setResult(res);

      onRecordReceipt({
        receiptId: `rcpt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        proofId: normalizedEnvelope.proofId || 'unknown',
        predicateLabel: normalizedEnvelope.predicateLabel || 'Clinical Predicate',
        loincCode: normalizedEnvelope.loincCode || 'N/A',
        issuerName: normalizedEnvelope.issuerName || 'Unknown HIP',
        verifierOrg,
        verifiedAt: new Date().toISOString(),
        valid: res.valid,
        trustTier: res.trustTier,
        elapsedMs: res.elapsedMs,
      });
    } catch (err) {
      setParsedEnvelope(null);
      setResult(null);
      setParseError(err instanceof Error ? err.message : 'Invalid proof payload.');
    }
  }

  function handleTamperInPlace(mode: 'commitment' | 'signature' | 'proof_transcript') {
    if (!parsedEnvelope) return;
    const tampered = tamperProofEnvelope(parsedEnvelope, mode);
    const text = JSON.stringify(tampered, null, 2);
    setRawJson(text);
    runVerification(text);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left 6 cols: Verifier Input, Camera QR Scanner & HIU Context */}
        <div className="xl:col-span-6 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {isHindi
                ? 'HIU क्रिप्टोग्राफ़िक सत्यापन डेस्क'
                : 'HIU Cryptographic Verification Desk'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {isHindi
                ? 'मरीज का QR कोड स्कैन करें या प्रूफ पेस्ट करें। बिना असली रिपोर्ट देखे गणित से जांच होती है।'
                : "Scan a patient's Zero-Knowledge Proof QR or paste an envelope. Verification runs mathematically on secp256k1 without receiving raw values or ABHA identity."}
            </p>
          </div>

          {/* QR Scan Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {!scannerOpen ? (
              <button
                type="button"
                onClick={() => void startCameraScanner()}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors"
              >
                <Camera className="h-4 w-4 text-[#0F4C81]" />
                <span>{isHindi ? 'कैमरा से QR स्कैन करें' : 'Scan QR with Camera'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCameraScanner}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-100 transition-colors"
              >
                <X className="h-4 w-4" />
                <span>{isHindi ? 'कैमरा बंद करें' : 'Stop Camera'}</span>
              </button>
            )}

            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors">
              <Upload className="h-4 w-4 text-[#0F4C81]" />
              <span>{isHindi ? 'QR फोटो अपलोड करें' : 'Upload QR Image'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleQrImageUpload}
                className="sr-only"
              />
            </label>
          </div>

          {scannerOpen && (
            <div className="rounded-xl border border-slate-200 bg-slate-950 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <QrCode className="h-3.5 w-3.5 text-emerald-400" />
                  {isHindi ? 'QR कोड कैमरे के सामने रखें' : 'Point camera at PranaZK Proof QR'}
                </span>
                {scanStatus && <span className="text-amber-300">{scanStatus}</span>}
              </div>
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full max-h-64 rounded-lg object-cover bg-black"
              />
              <canvas ref={canvasRef} className="hidden" />
            </div>
          )}

          {!scannerOpen && scanStatus && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {scanStatus}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">
              {isHindi ? 'सत्यापन संस्था (HIU)' : 'Verifying Organization (HIU)'}
            </label>
            <select
              value={verifierOrg}
              onChange={(e) => setVerifierOrg(e.target.value)}
              className="mt-1.5 w-full min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F4C81] focus:outline-none"
            >
              {VERIFIER_ORGS.map((org) => (
                <option key={org} value={org}>
                  {org}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700">
                {isHindi
                  ? 'प्रूफ एनवलप (JSON या PZK1 QR टेक्स्ट)'
                  : 'Received Zero-Knowledge Proof Envelope (JSON or PZK1 QR)'}
              </label>
              {parsedEnvelope && (
                <span className="font-mono text-[11px] text-slate-500">
                  {parsedEnvelope.proofId}
                </span>
              )}
            </div>
            <textarea
              rows={9}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              placeholder='Paste a ZkProofEnvelope JSON, PZK1:... QR string, or scan a QR above...'
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-[#0F4C81] focus:outline-none"
            />
          </div>

          {parseError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {parseError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!rawJson.trim()}
              onClick={() => runVerification(rawJson)}
              className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-medium text-white hover:bg-[#0c3e69] disabled:opacity-50 transition-colors"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{isHindi ? 'प्रूफ सत्यापित करें' : 'Verify Cryptographic Proof'}</span>
            </button>

            {parsedEnvelope && (
              <>
                <button
                  type="button"
                  onClick={() => handleTamperInPlace('commitment')}
                  className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Flip Commitment Bit</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTamperInPlace('proof_transcript')}
                  className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Flip Transcript Bit</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Right 6 cols: Verification Output & Mathematical Trace */}
        <div className="xl:col-span-6 rounded-xl border border-slate-200 bg-white p-6">
          {!result || !parsedEnvelope ? (
            <div className="flex h-full min-h-80 flex-col items-center justify-center text-center">
              <ShieldAlert className="h-8 w-8 text-slate-300" />
              <h3 className="mt-3 text-sm font-semibold text-slate-900">
                {isHindi ? 'प्रूफ की प्रतीक्षा है' : 'Awaiting Proof Envelope'}
              </h3>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                {isHindi
                  ? 'जांच करने के लिए ऊपर QR कोड स्कैन करें या ZKP Studio से प्रूफ भेजें।'
                  : 'Scan a QR code, upload a QR screenshot, or paste a proof envelope on the left to run independent secp256k1 verification.'}
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Binary Outcome Banner */}
              <div
                className={`rounded-xl border p-4 ${
                  result.valid
                    ? 'border-emerald-200 bg-emerald-50/70'
                    : 'border-red-200 bg-red-50/80'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {result.valid ? (
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    ) : (
                      <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                    )}
                    <div>
                      <div
                        className={`text-sm font-semibold ${
                          result.valid ? 'text-emerald-900' : 'text-red-900'
                        }`}
                      >
                        {result.valid
                          ? isHindi
                            ? 'क्रिप्टोग्राफ़िक रूप से सत्यापित — दावा सही है'
                            : 'Cryptographically Verified — Claim Proven'
                          : isHindi
                            ? 'सत्यापन विफल — प्रूफ अस्वीकार'
                            : 'Verification Failed — Proof Rejected'}
                      </div>
                      <p
                        className={`mt-0.5 text-xs ${
                          result.valid ? 'text-emerald-800' : 'text-red-800'
                        }`}
                      >
                        {parsedEnvelope.predicateLabel} · LOINC {parsedEnvelope.loincCode}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                    {result.elapsedMs} ms
                  </span>
                </div>
              </div>

              {/* Explicit Trust Tier Banner */}
              <div
                className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs ${
                  result.trustTier === 'self_declared'
                    ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50/40 text-emerald-900'
                }`}
              >
                {result.trustTier === 'self_declared' ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                ) : (
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                )}
                <div>
                  <div className="font-semibold">
                    {result.trustTier === 'self_declared'
                      ? 'Self-Declared (Not Signed by ABDM HIP)'
                      : `HIP-Attested (${parsedEnvelope.issuerName})`}
                  </div>
                  <div className="mt-0.5 text-slate-700">
                    {result.trustTier === 'self_declared'
                      ? 'Proof is mathematically intact over local patient upload, but lacks an official ABDM Hospital Information Provider counter-signature.'
                      : 'Signed directly by an ABDM-registered Hospital Information Provider over the hidden Pedersen commitment.'}
                  </div>
                </div>
              </div>

              {/* Step-by-Step Mathematical Trace */}
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  Cryptographic Verification Trace
                </h3>
                <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {result.traces.map((t, idx) => (
                    <div key={idx} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <div>
                        <div className="text-xs font-medium text-slate-900">{t.step}</div>
                        <div className="mt-0.5 text-xs text-slate-500">{t.detail}</div>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-xs font-semibold ${
                          t.passed ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {t.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Zero-PHI Confirmation */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div className="font-semibold text-slate-900">
                  HIU Data Boundary Audit (DPDP Minimization)
                </div>
                <p className="mt-1 text-slate-600">
                  Issuer context: <span className="font-medium">{parsedEnvelope.issuerName}</span>{' '}
                  · Raw clinical measurement, ABHA address, and doctor narrative were{' '}
                  <span className="font-semibold text-slate-900">not transmitted</span>.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Verification Audit Ledger */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              HIU Verification Audit Ledger
            </h3>
            <p className="text-xs text-slate-500">
              Immutable verification receipts without storing underlying PHI
            </p>
          </div>
          {receipts.length > 0 && (
            <button
              type="button"
              onClick={onClearReceipts}
              className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-red-600 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Ledger
            </button>
          )}
        </div>

        {receipts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No verification receipts logged yet. Verify a proof envelope above to record an audit
            entry.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pl-5 pr-3">Proof ID</th>
                  <th className="px-3 py-2.5">Verified Predicate</th>
                  <th className="px-3 py-2.5">Trust Tier</th>
                  <th className="px-3 py-2.5">Verifier (HIU)</th>
                  <th className="px-3 py-2.5">HIP Issuer</th>
                  <th className="px-3 py-2.5">Outcome</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {receipts.map((r) => (
                  <tr key={r.receiptId} className="hover:bg-slate-50">
                    <td className="py-2.5 pl-5 pr-3 font-mono text-slate-700">{r.proofId}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">
                      {r.predicateLabel}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`font-medium ${
                          r.trustTier === 'self_declared' ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {r.trustTier === 'self_declared' ? 'Self-Declared' : 'HIP-Attested'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{r.verifierOrg}</td>
                    <td className="px-3 py-2.5 text-slate-600">{r.issuerName}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`font-semibold ${
                          r.valid ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {r.valid ? 'Verified' : 'Rejected'}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-right font-mono text-slate-500 tabular-nums">
                      {r.elapsedMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

