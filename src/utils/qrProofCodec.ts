import type { BitOrProof, SetBranchProof, ZkProofEnvelope } from '../types/abdm';

const SINGLE_QR_CHAR_LIMIT = 1900;

interface CompactPayload {
  v: '1';
  id: string;
  ts: string;
  n: string;
  nul: string;
  pl: string;
  op: ZkProofEnvelope['operator'];
  lc: string;
  ld: string;
  dt: string;
  iid: string;
  inm: string;
  ipk: string;
  isig: string;
  c: string;
  ti?: number;
  sm?: number;
  u?: string;
  bp?: Array<[number, string, string, string, string, string, string, string]>;
  sb?: Array<[number, string, string, string, string]>;
  wf: string[];
  dc: string[];
  tt?: 'hip_attested' | 'self_declared';
}

function toCompact(env: ZkProofEnvelope): CompactPayload {
  return {
    v: '1',
    id: env.proofId,
    ts: env.createdAt,
    n: env.nonceHex,
    nul: env.nullifierHex,
    pl: env.predicateLabel,
    op: env.operator,
    lc: env.loincCode,
    ld: env.loincDisplay,
    dt: env.issuedDate,
    iid: env.issuerId,
    inm: env.issuerName,
    ipk: env.issuerPubKeyHex,
    isig: env.issuerSigHex,
    c: env.commitmentHex,
    ...(env.thresholdInt !== undefined ? { ti: env.thresholdInt } : {}),
    ...(env.scaleMultiplier !== undefined ? { sm: env.scaleMultiplier } : {}),
    ...(env.unit !== undefined ? { u: env.unit } : {}),
    ...(env.bitProofs
      ? {
          bp: env.bitProofs.map((b) => [
            b.bitIndex,
            b.bitCommitmentHex,
            b.r0Hex,
            b.r1Hex,
            b.c0Hex,
            b.c1Hex,
            b.s0Hex,
            b.s1Hex,
          ]),
        }
      : {}),
    ...(env.setBranches
      ? {
          sb: env.setBranches.map((s) => [
            s.candidateInt,
            s.candidateLabel,
            s.rHex,
            s.cHex,
            s.sHex,
          ]),
        }
      : {}),
    wf: env.withheldFields,
    dc: env.disclosedClaims,
    tt: env.trustTier ?? 'hip_attested',
  };
}

function fromCompact(p: CompactPayload): ZkProofEnvelope {
  const bitProofs: BitOrProof[] | undefined = p.bp
    ? p.bp.map(([bitIndex, bitCommitmentHex, r0Hex, r1Hex, c0Hex, c1Hex, s0Hex, s1Hex]) => ({
        bitIndex,
        bitCommitmentHex,
        r0Hex,
        r1Hex,
        c0Hex,
        c1Hex,
        s0Hex,
        s1Hex,
      }))
    : undefined;

  const setBranches: SetBranchProof[] | undefined = p.sb
    ? p.sb.map(([candidateInt, candidateLabel, rHex, cHex, sHex]) => ({
        candidateInt,
        candidateLabel,
        rHex,
        cHex,
        sHex,
      }))
    : undefined;

  return {
    version: 'PranaZK-secp256k1-v1',
    proofId: p.id,
    createdAt: p.ts,
    nonceHex: p.n,
    nullifierHex: p.nul,
    predicateLabel: p.pl,
    operator: p.op,
    loincCode: p.lc,
    loincDisplay: p.ld,
    issuedDate: p.dt,
    issuerId: p.iid,
    issuerName: p.inm,
    issuerPubKeyHex: p.ipk,
    issuerSigHex: p.isig,
    commitmentHex: p.c,
    ...(p.ti !== undefined ? { thresholdInt: p.ti } : {}),
    ...(p.sm !== undefined ? { scaleMultiplier: p.sm } : {}),
    ...(p.u !== undefined ? { unit: p.u } : {}),
    ...(bitProofs ? { bitProofs } : {}),
    ...(setBranches ? { setBranches } : {}),
    withheldFields: p.wf,
    disclosedClaims: p.dc,
    trustTier: p.tt ?? 'hip_attested',
  };
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64u: string): string {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encodes a ZkProofEnvelope into 1 or more QR-safe string frames.
 * Format:
 * - Single frame: PZK1:<base64url>
 * - Multi frame:  PZKM:<proofId>:<index>/<total>:<base64urlSlice>
 */
export function encodeProofToQrFrames(envelope: ZkProofEnvelope): string[] {
  const encoded = toBase64Url(JSON.stringify(toCompact(envelope)));
  if (`PZK1:${encoded}`.length <= SINGLE_QR_CHAR_LIMIT) {
    return [`PZK1:${encoded}`];
  }

  const total = Math.ceil(encoded.length / SINGLE_QR_CHAR_LIMIT);
  const frames: string[] = [];
  for (let i = 0; i < total; i++) {
    const slice = encoded.slice(i * SINGLE_QR_CHAR_LIMIT, (i + 1) * SINGLE_QR_CHAR_LIMIT);
    frames.push(`PZKM:${envelope.proofId}:${i + 1}/${total}:${slice}`);
  }
  return frames;
}

export type QrDecodeStatus =
  | { status: 'complete'; envelope: ZkProofEnvelope }
  | { status: 'partial'; proofId: string; received: number; total: number }
  | { status: 'invalid'; error: string };

/**
 * Parses a scanned QR string or accumulated frame map back into a ZkProofEnvelope.
 */
export function decodeQrFrame(
  rawText: string,
  frameStore: Map<string, string[]>
): QrDecodeStatus {
  const text = rawText.trim();
  if (!text) {
    return { status: 'invalid', error: 'Empty QR payload.' };
  }

  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as ZkProofEnvelope;
      if (parsed.commitmentHex && parsed.issuerSigHex) {
        return { status: 'complete', envelope: parsed };
      }
    } catch {
      return { status: 'invalid', error: 'Malformed JSON in QR payload.' };
    }
  }

  if (text.startsWith('PZK1:')) {
    try {
      const json = fromBase64Url(text.slice(5));
      const compact = JSON.parse(json) as CompactPayload;
      return { status: 'complete', envelope: fromCompact(compact) };
    } catch {
      return { status: 'invalid', error: 'Corrupted PranaZK single-frame QR payload.' };
    }
  }

  if (text.startsWith('PZKM:')) {
    const parts = text.split(':');
    if (parts.length < 4) {
      return { status: 'invalid', error: 'Malformed multi-frame PranaZK QR header.' };
    }
    const proofId = parts[1];
    const [idxStr, totalStr] = parts[2].split('/');
    const idx = Number(idxStr);
    const total = Number(totalStr);
    const slice = parts.slice(3).join(':');

    if (!Number.isInteger(idx) || !Number.isInteger(total) || idx < 1 || idx > total || total > 10) {
      return { status: 'invalid', error: 'Invalid multi-frame QR index.' };
    }

    const existing = frameStore.get(proofId) ?? new Array<string>(total).fill('');
    if (existing.length !== total) {
      return { status: 'invalid', error: 'Mismatched QR frame count for proof.' };
    }
    existing[idx - 1] = slice;
    frameStore.set(proofId, existing);

    const received = existing.filter((s) => s.length > 0).length;
    if (received < total) {
      return { status: 'partial', proofId, received, total };
    }

    try {
      const fullB64 = existing.join('');
      const compact = JSON.parse(fromBase64Url(fullB64)) as CompactPayload;
      frameStore.delete(proofId);
      return { status: 'complete', envelope: fromCompact(compact) };
    } catch {
      return { status: 'invalid', error: 'Corrupted multi-frame PranaZK QR payload.' };
    }
  }

  return { status: 'invalid', error: 'Unrecognized QR format (expected PranaZK proof QR).' };
}
