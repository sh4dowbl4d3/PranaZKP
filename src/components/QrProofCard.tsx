import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { ChevronLeft, ChevronRight, Pause, Play, QrCode, ShieldCheck } from 'lucide-react';
import type { AppLanguage, ZkProofEnvelope } from '../types/abdm';
import { encodeProofToQrFrames } from '../utils/qrProofCodec';

interface QrProofCardProps {
  envelope: ZkProofEnvelope;
  language?: AppLanguage;
  onOpenInVerifier?: (envelope: ZkProofEnvelope) => void;
}

export function QrProofCard({
  envelope,
  language = 'en',
  onOpenInVerifier,
}: QrProofCardProps) {
  const frames = useMemo(() => encodeProofToQrFrames(envelope), [envelope]);
  const [frameIndex, setFrameIndex] = useState(0);
  const [autoCycle, setAutoCycle] = useState(frames.length > 1);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    setFrameIndex(0);
    setAutoCycle(frames.length > 1);
  }, [frames]);

  useEffect(() => {
    if (!autoCycle || frames.length <= 1) return;
    const timer = setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % frames.length);
    }, 1800);
    return () => clearInterval(timer);
  }, [autoCycle, frames.length]);

  useEffect(() => {
    let cancelled = false;
    const payload = frames[frameIndex] ?? frames[0];
    if (!payload) return;

    QRCode.toDataURL(payload, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'L',
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [frames, frameIndex]);

  const isHindi = language === 'hi';

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#0F4C81]">
            <QrCode className="h-4 w-4 shrink-0" />
            <span>
              {isHindi ? 'जीरो-नॉलेज प्रूफ QR कार्ड' : 'Zero-Knowledge Proof QR'}
            </span>
          </div>
          <h3 className="mt-1 text-base font-semibold text-slate-900">
            {envelope.predicateLabel}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {envelope.trustTier === 'self_declared'
              ? isHindi
                ? 'स्वयं अपलोड की गई रिपोर्ट (Self-Declared)'
                : 'Self-Declared Upload · Local Commitment'
              : isHindi
                ? `अस्पताल द्वारा प्रमाणित · ${envelope.issuerName}`
                : `HIP-Attested · ${envelope.issuerName}`}
          </p>
        </div>
        {frames.length > 1 && (
          <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
            {frameIndex + 1}/{frames.length}
          </span>
        )}
      </div>

      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4">
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt={`Zero-Knowledge Proof QR code ${frameIndex + 1} of ${frames.length}`}
            className="h-60 w-60 rounded-lg bg-white p-2 border border-slate-200"
          />
        ) : (
          <div className="flex h-60 w-60 items-center justify-center rounded-lg bg-white text-xs text-slate-400">
            Generating QR...
          </div>
        )}

        {frames.length > 1 && (
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAutoCycle(false);
                setFrameIndex((prev) => (prev - 1 + frames.length) % frames.length);
              }}
              aria-label="Previous QR frame"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setAutoCycle((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {autoCycle ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>
                {autoCycle
                  ? isHindi
                    ? 'ऑटो बदल रहा है'
                    : 'Auto-Cycling'
                  : isHindi
                    ? 'रोका गया'
                    : 'Paused'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoCycle(false);
                setFrameIndex((prev) => (prev + 1) % frames.length);
              }}
              aria-label="Next QR frame"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <p className="text-xs leading-relaxed text-slate-600">
        {isHindi
          ? 'क्लिनिक या ऑफिस इसे स्कैन करके सिर्फ "Verified" देखेगा। आपकी असली रिपोर्ट और नंबर कभी नहीं दिखेंगे।'
          : 'The verifier scans this QR to confirm eligibility. Your raw values, ABHA ID, and doctor notes are never included.'}
      </p>

      {onOpenInVerifier && (
        <button
          type="button"
          onClick={() => onOpenInVerifier(envelope)}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0c3e69] transition-colors"
        >
          <ShieldCheck className="h-4 w-4" />
          <span>
            {isHindi ? 'HIU Verifier में टेस्ट करें' : 'Test Scan in HIU Verifier'}
          </span>
        </button>
      )}
    </div>
  );
}
