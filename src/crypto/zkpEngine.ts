import { secp256k1, secp256k1_hasher } from '@noble/curves/secp256k1.js';
import { mod } from '@noble/curves/abstract/modular.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import type {
  BitOrProof,
  HipAuthority,
  PredicateOperator,
  SetBranchProof,
  TrustTier,
  VerificationStepTrace,
  ZkProofEnvelope,
  ZkVerificationResult,
} from '../types/abdm';

type CurvePoint = ReturnType<typeof secp256k1.Point.fromHex>;

const N = secp256k1.Point.CURVE().n;
const G = secp256k1.Point.BASE;
const H = secp256k1_hasher.hashToCurve(
  utf8ToBytes('PranaZK-ABDM-Pedersen-Independent-Generator-H-secp256k1-v1')
);

const RANGE_BITS = 12; // Supports difference delta in [0, 4095]

function mulPoint(point: CurvePoint, scalar: bigint): CurvePoint {
  const s = mod(scalar, N);
  if (s === 0n) {
    return secp256k1.Point.ZERO;
  }
  return point.multiplyUnsafe(s);
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  return BigInt('0x' + bytesToHex(bytes));
}

function scalarToHex(scalar: bigint): string {
  return mod(scalar, N).toString(16).padStart(64, '0');
}

function hexToScalar(hex: string): bigint {
  if (!/^[0-9a-fA-F]{1,64}$/.test(hex)) {
    throw new Error('Invalid scalar hex encoding.');
  }
  return mod(BigInt('0x' + hex), N);
}

function randomScalar(): bigint {
  while (true) {
    const candidate = mod(bytesToBigInt(randomBytes(32)), N);
    if (candidate !== 0n) return candidate;
  }
}

function hashToScalar(...parts: string[]): bigint {
  const joined = parts.join('|');
  const digest = sha256(utf8ToBytes(joined));
  return mod(bytesToBigInt(digest), N);
}

function pointToHex(pt: CurvePoint): string {
  if (pt.is0()) {
    return '00'.repeat(33);
  }
  return pt.toHex(true);
}

function hexToPoint(hex: string): CurvePoint {
  if (hex === '00'.repeat(33)) {
    return secp256k1.Point.ZERO;
  }
  const pt = secp256k1.Point.fromHex(hex);
  pt.assertValidity();
  return pt;
}

// Deterministic HIP Authority Registry (Health Information Providers signing commitments)
const HIP_SEEDS: Array<{
  id: string;
  name: string;
  city: string;
  facilityId: string;
  seedLabel: string;
}> = [
  {
    id: 'hip-aiims-del',
    name: 'AIIMS Clinical Pathology Lab',
    city: 'New Delhi',
    facilityId: 'IN-HIP-110029-AIIMS',
    seedLabel: 'PranaZK-HIP-Secret-AIIMS-New-Delhi-v1',
  },
  {
    id: 'hip-sms-jpr',
    name: 'SMS Medical Diagnostic Centre',
    city: 'Jaipur',
    facilityId: 'IN-HIP-302004-SMSH',
    seedLabel: 'PranaZK-HIP-Secret-SMS-Jaipur-v1',
  },
  {
    id: 'hip-apollo-jpr',
    name: 'Apollo Diagnostics Rajasthan',
    city: 'Jaipur',
    facilityId: 'IN-HIP-302015-APOL',
    seedLabel: 'PranaZK-HIP-Secret-Apollo-Jaipur-v1',
  },
  {
    id: 'hip-cowin-nha',
    name: 'CoWIN / NHA Immunization Registry',
    city: 'National Registry',
    facilityId: 'IN-HIP-000000-NHA',
    seedLabel: 'PranaZK-HIP-Secret-NHA-CoWIN-v1',
  },
];

function getHipSecretKey(seedLabel: string): Uint8Array {
  return sha256(utf8ToBytes(seedLabel));
}

export const HIP_AUTHORITIES: HipAuthority[] = HIP_SEEDS.map((hip) => {
  const sk = getHipSecretKey(hip.seedLabel);
  const pk = secp256k1.getPublicKey(sk, true);
  return {
    id: hip.id,
    name: hip.name,
    city: hip.city,
    facilityId: hip.facilityId,
    pubKeyHex: bytesToHex(pk),
  };
});

export function getHipById(id: string): HipAuthority {
  return HIP_AUTHORITIES.find((h) => h.id === id) ?? HIP_AUTHORITIES[0];
}

function buildAttestationDigest(
  loincCode: string,
  issuedDate: string,
  commitmentHex: string
): Uint8Array {
  return sha256(utf8ToBytes(`ABDM-HIP-ATTEST-v1|${loincCode}|${issuedDate}|${commitmentHex}`));
}

/**
 * Creates a Pedersen commitment C = v*G + r*H and obtains an ECDSA attestation signature
 * from the selected ABDM Health Information Provider (HIP) over (loincCode, issuedDate, C).
 */
export function issueCommittedCredential(params: {
  committedInt: number;
  loincCode: string;
  issuedDate: string;
  issuerId: string;
}): {
  commitmentHex: string;
  blindingHex: string;
  issuerSigHex: string;
  issuerPubKeyHex: string;
  issuerName: string;
} {
  if (!Number.isInteger(params.committedInt) || params.committedInt < 0) {
    throw new Error('Committed clinical value must be a non-negative integer.');
  }

  const hipSeed = HIP_SEEDS.find((h) => h.id === params.issuerId) ?? HIP_SEEDS[0];
  const sk = getHipSecretKey(hipSeed.seedLabel);
  const pk = secp256k1.getPublicKey(sk, true);

  const r = randomScalar();
  const v = BigInt(params.committedInt);
  const C = mulPoint(G, v).add(mulPoint(H, r));
  const commitmentHex = pointToHex(C);

  const digest = buildAttestationDigest(params.loincCode, params.issuedDate, commitmentHex);
  const sig = secp256k1.sign(digest, sk, { prehash: false });

  return {
    commitmentHex,
    blindingHex: scalarToHex(r),
    issuerSigHex: bytesToHex(sig),
    issuerPubKeyHex: bytesToHex(pk),
    issuerName: hipSeed.name,
  };
}

/**
 * Proves a bit commitment B = bit*G + r_b*H commits to 0 or 1 via 1-out-of-2 Schnorr OR-Proof.
 */
function proveBit(bit: 0 | 1, rBit: bigint, bitIndex: number, nonceHex: string): BitOrProof {
  const B = mulPoint(G, BigInt(bit)).add(mulPoint(H, rBit));
  const BHex = pointToHex(B);

  const P0 = B; // B - 0*G = r*H if bit === 0
  const P1 = B.subtract(G); // B - 1*G = r*H if bit === 1

  const k = randomScalar();
  const RReal = mulPoint(H, k);

  const cSim = randomScalar();
  const sSim = randomScalar();

  let R0: CurvePoint;
  let R1: CurvePoint;
  if (bit === 0) {
    R0 = RReal;
    R1 = mulPoint(H, sSim).subtract(mulPoint(P1, cSim));
  } else {
    R0 = mulPoint(H, sSim).subtract(mulPoint(P0, cSim));
    R1 = RReal;
  }

  const R0Hex = pointToHex(R0);
  const R1Hex = pointToHex(R1);

  const c = hashToScalar('BIT-OR-v1', nonceHex, String(bitIndex), BHex, R0Hex, R1Hex);

  let c0: bigint;
  let c1: bigint;
  let s0: bigint;
  let s1: bigint;

  if (bit === 0) {
    c1 = cSim;
    s1 = sSim;
    c0 = mod(c - c1, N);
    s0 = mod(k + c0 * rBit, N);
  } else {
    c0 = cSim;
    s0 = sSim;
    c1 = mod(c - c0, N);
    s1 = mod(k + c1 * rBit, N);
  }

  return {
    bitIndex,
    bitCommitmentHex: BHex,
    r0Hex: R0Hex,
    r1Hex: R1Hex,
    c0Hex: scalarToHex(c0),
    c1Hex: scalarToHex(c1),
    s0Hex: scalarToHex(s0),
    s1Hex: scalarToHex(s1),
  };
}

function verifyBitProof(proof: BitOrProof, nonceHex: string): boolean {
  const B = hexToPoint(proof.bitCommitmentHex);
  const R0 = hexToPoint(proof.r0Hex);
  const R1 = hexToPoint(proof.r1Hex);
  const c0 = hexToScalar(proof.c0Hex);
  const c1 = hexToScalar(proof.c1Hex);
  const s0 = hexToScalar(proof.s0Hex);
  const s1 = hexToScalar(proof.s1Hex);

  const cExpected = hashToScalar(
    'BIT-OR-v1',
    nonceHex,
    String(proof.bitIndex),
    proof.bitCommitmentHex,
    proof.r0Hex,
    proof.r1Hex
  );
  if (mod(c0 + c1, N) !== cExpected) {
    return false;
  }

  const P0 = B;
  const P1 = B.subtract(G);

  const lhs0 = mulPoint(H, s0);
  const rhs0 = R0.add(mulPoint(P0, c0));
  if (!lhs0.equals(rhs0)) return false;

  const lhs1 = mulPoint(H, s1);
  const rhs1 = R1.add(mulPoint(P1, c1));
  if (!lhs1.equals(rhs1)) return false;

  return true;
}

/**
 * Generates a real non-interactive Zero-Knowledge Proof over secp256k1 Pedersen Commitments.
 */
export function generateZkProof(params: {
  committedInt: number;
  blindingHex: string;
  commitmentHex: string;
  loincCode: string;
  loincDisplay: string;
  issuedDate: string;
  issuerId: string;
  issuerName: string;
  issuerPubKeyHex: string;
  issuerSigHex: string;
  operator: PredicateOperator;
  predicateLabel: string;
  thresholdInt?: number;
  scaleMultiplier?: number;
  unit?: string;
  allowedCandidates?: Array<{ intVal: number; label: string }>;
  withheldFields: string[];
  disclosedClaims: string[];
  trustTier?: TrustTier;
}): ZkProofEnvelope {
  const r = hexToScalar(params.blindingHex);
  const C = hexToPoint(params.commitmentHex);
  const checkC = mulPoint(G, BigInt(params.committedInt)).add(mulPoint(H, r));
  if (!C.equals(checkC)) {
    throw new Error('Vault blinding factor does not match the committed record.');
  }

  const nonceHex = bytesToHex(randomBytes(16));
  const nullifierHex = bytesToHex(
    sha256(utf8ToBytes(`PranaZK-Nullifier-v1|${params.commitmentHex}|${params.predicateLabel}|${nonceHex}`))
  ).slice(0, 32);

  const proofId = `zkp-${bytesToHex(randomBytes(6))}`;
  const createdAt = new Date().toISOString();

  if (params.operator === 'lte' || params.operator === 'gte') {
    if (params.thresholdInt === undefined) {
      throw new Error('Threshold integer is required for range proofs.');
    }

    const delta =
      params.operator === 'lte'
        ? params.thresholdInt - params.committedInt
        : params.committedInt - params.thresholdInt;

    if (delta < 0) {
      throw new Error(
        `Clinical record value does not satisfy "${params.predicateLabel}". Zero-knowledge soundness prevents generating a false proof.`
      );
    }
    if (delta >= 1 << RANGE_BITS) {
      throw new Error(`Value difference exceeds 12-bit range circuit limit (${1 << RANGE_BITS}).`);
    }

    // For lte: C_delta = T*G - C = (T - v)*G + (-r)*H -> r_delta = -r
    // For gte: C_delta = C - T*G = (v - T)*G + r*H   -> r_delta = r
    const rDelta = params.operator === 'lte' ? mod(-r, N) : r;

    const bitBlindings: bigint[] = [];
    let weightedSum = 0n;
    for (let b = 0; b < RANGE_BITS - 1; b++) {
      const rb = randomScalar();
      bitBlindings.push(rb);
      weightedSum = mod(weightedSum + rb * (1n << BigInt(b)), N);
    }
    // Solve r_last * 2^(RANGE_BITS-1) ≡ (rDelta - weightedSum) mod N
    const invLastWeight = mod(
      modPow(1n << BigInt(RANGE_BITS - 1), N - 2n, N),
      N
    );
    const rLast = mod((rDelta - weightedSum) * invLastWeight, N);
    bitBlindings.push(rLast);

    const bitProofs: BitOrProof[] = [];
    for (let b = 0; b < RANGE_BITS; b++) {
      const bitVal = ((delta >> b) & 1) as 0 | 1;
      bitProofs.push(proveBit(bitVal, bitBlindings[b], b, nonceHex));
    }

    return {
      version: 'PranaZK-secp256k1-v1',
      proofId,
      createdAt,
      nonceHex,
      nullifierHex,
      predicateLabel: params.predicateLabel,
      operator: params.operator,
      loincCode: params.loincCode,
      loincDisplay: params.loincDisplay,
      issuedDate: params.issuedDate,
      issuerId: params.issuerId,
      issuerName: params.issuerName,
      issuerPubKeyHex: params.issuerPubKeyHex,
      issuerSigHex: params.issuerSigHex,
      commitmentHex: params.commitmentHex,
      thresholdInt: params.thresholdInt,
      scaleMultiplier: params.scaleMultiplier,
      unit: params.unit,
      bitProofs,
      withheldFields: params.withheldFields,
      disclosedClaims: params.disclosedClaims,
      trustTier: params.trustTier ?? 'hip_attested',
    };
  }

  // Categorical Equality or Set-Membership Disjunctive Schnorr OR-Proof
  const candidates = params.allowedCandidates ?? [];
  if (candidates.length === 0) {
    throw new Error('At least one target candidate is required for categorical proof.');
  }

  const trueIndex = candidates.findIndex((c) => c.intVal === params.committedInt);
  if (trueIndex === -1) {
    throw new Error(
      `Clinical record does not match "${params.predicateLabel}". Soundness prevents generating a false membership proof.`
    );
  }

  const kTrue = randomScalar();
  const simC: bigint[] = new Array(candidates.length).fill(0n);
  const simS: bigint[] = new Array(candidates.length).fill(0n);
  const RPoints: string[] = new Array(candidates.length).fill('');

  for (let i = 0; i < candidates.length; i++) {
    if (i === trueIndex) {
      RPoints[i] = pointToHex(mulPoint(H, kTrue));
    } else {
      const ci = randomScalar();
      const si = randomScalar();
      simC[i] = ci;
      simS[i] = si;
      const Pi = C.subtract(mulPoint(G, BigInt(candidates[i].intVal)));
      const Ri = mulPoint(H, si).subtract(mulPoint(Pi, ci));
      RPoints[i] = pointToHex(Ri);
    }
  }

  const cMaster = hashToScalar(
    'SET-OR-v1',
    nonceHex,
    params.commitmentHex,
    ...candidates.map((c) => String(c.intVal)),
    ...RPoints
  );

  let sumOtherC = 0n;
  for (let i = 0; i < candidates.length; i++) {
    if (i !== trueIndex) {
      sumOtherC = mod(sumOtherC + simC[i], N);
    }
  }
  simC[trueIndex] = mod(cMaster - sumOtherC, N);
  simS[trueIndex] = mod(kTrue + simC[trueIndex] * r, N);

  const setBranches: SetBranchProof[] = candidates.map((cand, i) => ({
    candidateInt: cand.intVal,
    candidateLabel: cand.label,
    rHex: RPoints[i],
    cHex: scalarToHex(simC[i]),
    sHex: scalarToHex(simS[i]),
  }));

  return {
    version: 'PranaZK-secp256k1-v1',
    proofId,
    createdAt,
    nonceHex,
    nullifierHex,
    predicateLabel: params.predicateLabel,
    operator: params.operator,
    loincCode: params.loincCode,
    loincDisplay: params.loincDisplay,
    issuedDate: params.issuedDate,
    issuerId: params.issuerId,
    issuerName: params.issuerName,
    issuerPubKeyHex: params.issuerPubKeyHex,
    issuerSigHex: params.issuerSigHex,
    commitmentHex: params.commitmentHex,
    setBranches,
    withheldFields: params.withheldFields,
    disclosedClaims: params.disclosedClaims,
    trustTier: params.trustTier ?? 'hip_attested',
  };
}

function modPow(base: bigint, exp: bigint, m: bigint): bigint {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = mod(result * b, m);
    b = mod(b * b, m);
    e >>= 1n;
  }
  return result;
}

/**
 * Independently verifies a Zero-Knowledge Proof Envelope on secp256k1.
 * Returns detailed step-by-step verification trace.
 */
export function verifyZkProofEnvelope(envelope: ZkProofEnvelope): ZkVerificationResult {
  const start = performance.now();
  const traces: VerificationStepTrace[] = [];

  try {
    const C = hexToPoint(envelope.commitmentHex);
    traces.push({
      step: '1. Elliptic Curve Point Validity',
      passed: !C.is0(),
      detail: 'Pedersen commitment lies on secp256k1 prime-order subgroup.',
    });

    // 2. Verify HIP Authority ECDSA Signature over (loincCode, issuedDate, commitmentHex)
    const digest = buildAttestationDigest(
      envelope.loincCode,
      envelope.issuedDate,
      envelope.commitmentHex
    );
    const sigBytes = hexToBytes(envelope.issuerSigHex);
    const pubBytes = hexToBytes(envelope.issuerPubKeyHex);
    const issuerSigValid = secp256k1.verify(sigBytes, digest, pubBytes, { prehash: false });

    const trustTier: TrustTier = envelope.trustTier === 'self_declared' ? 'self_declared' : 'hip_attested';

    traces.push({
      step: '2. ABDM HIP Issuer Attestation (ECDSA)',
      passed: issuerSigValid,
      detail: issuerSigValid
        ? trustTier === 'self_declared'
          ? `Valid local secp256k1 signature (Self-Declared Patient Upload — not issued by an ABDM HIP).`
          : `Valid secp256k1 ECDSA signature by ${envelope.issuerName}.`
        : `Signature verification FAILED for ${envelope.issuerName} — commitment or metadata altered.`,
    });

    let cryptographicValid = false;

    if (envelope.operator === 'lte' || envelope.operator === 'gte') {
      if (envelope.thresholdInt === undefined || !envelope.bitProofs || envelope.bitProofs.length !== RANGE_BITS) {
        throw new Error('Missing 12-bit range decomposition proofs.');
      }

      // Recompute target delta commitment C_delta = T*G - C (lte) or C - T*G (gte)
      const TG = mulPoint(G, BigInt(envelope.thresholdInt));
      const cDelta = envelope.operator === 'lte' ? TG.subtract(C) : C.subtract(TG);

      // Check homomorphic sum: sum_{b=0..11} 2^b * B_b == C_delta
      let homomorphicSum = secp256k1.Point.ZERO;
      let allBitsValid = true;
      for (let b = 0; b < RANGE_BITS; b++) {
        const bp = envelope.bitProofs[b];
        if (bp.bitIndex !== b || !verifyBitProof(bp, envelope.nonceHex)) {
          allBitsValid = false;
        }
        const Bb = hexToPoint(bp.bitCommitmentHex);
        homomorphicSum = homomorphicSum.add(mulPoint(Bb, 1n << BigInt(b)));
      }

      const sumMatches = homomorphicSum.equals(cDelta);
      traces.push({
        step: '3. Homomorphic Bit-Sum Reconstruction',
        passed: sumMatches,
        detail: sumMatches
          ? 'Weighted sum ∑(2^b · B_b) matches C_δ = ±(C − threshold·G) on secp256k1.'
          : 'Homomorphic bit commitment sum mismatch — commitment or threshold tampered.',
      });

      traces.push({
        step: '4. 12-Bit Schnorr OR-Proofs (δ ∈ [0, 4095])',
        passed: allBitsValid,
        detail: allBitsValid
          ? 'All 12 bit commitments proved ∈ {0, 1} in zero knowledge.'
          : 'One or more bit OR-proof transcripts failed Fiat-Shamir verification.',
      });

      cryptographicValid = sumMatches && allBitsValid;
    } else {
      const branches = envelope.setBranches ?? [];
      if (branches.length === 0) {
        throw new Error('Missing categorical set-membership branches.');
      }

      const cExpected = hashToScalar(
        'SET-OR-v1',
        envelope.nonceHex,
        envelope.commitmentHex,
        ...branches.map((b) => String(b.candidateInt)),
        ...branches.map((b) => b.rHex)
      );

      let cSum = 0n;
      let allEqOk = true;
      for (const br of branches) {
        const R = hexToPoint(br.rHex);
        const ci = hexToScalar(br.cHex);
        const si = hexToScalar(br.sHex);
        cSum = mod(cSum + ci, N);

        const Pi = C.subtract(mulPoint(G, BigInt(br.candidateInt)));
        const lhs = mulPoint(H, si);
        const rhs = R.add(mulPoint(Pi, ci));
        if (!lhs.equals(rhs)) {
          allEqOk = false;
        }
      }

      const challengeSumOk = cSum === cExpected;
      traces.push({
        step: '3. Fiat-Shamir Disjunctive Challenge Sum',
        passed: challengeSumOk,
        detail: challengeSumOk
          ? `∑ c_i mod n matches Fiat-Shamir digest across ${branches.length} branch(es).`
          : 'Challenge sum mismatch — proof transcript or commitment tampered.',
      });

      traces.push({
        step: '4. Schnorr Branch Equations (s_i·H = R_i + c_i·(C − v_i·G))',
        passed: allEqOk,
        detail: allEqOk
          ? 'All disjunctive Schnorr curve equations verified without opening blinding factor.'
          : 'One or more Schnorr branch equations failed curve verification.',
      });

      cryptographicValid = challengeSumOk && allEqOk;
    }

    const valid = issuerSigValid && cryptographicValid;
    const elapsedMs = Math.max(1, Math.round((performance.now() - start) * 10) / 10);

    return {
      valid,
      cryptographicValid,
      issuerSigValid,
      predicateSatisfied: valid,
      trustTier,
      elapsedMs,
      traces,
      errorReason: valid ? undefined : 'Cryptographic or issuer signature verification failed.',
    };
  } catch (err) {
    const elapsedMs = Math.max(1, Math.round((performance.now() - start) * 10) / 10);
    const msg = err instanceof Error ? err.message : 'Malformed ZKP envelope.';
    traces.push({
      step: 'Structural & Curve Decode',
      passed: false,
      detail: msg,
    });
    return {
      valid: false,
      cryptographicValid: false,
      issuerSigValid: false,
      predicateSatisfied: false,
      trustTier: envelope.trustTier === 'self_declared' ? 'self_declared' : 'hip_attested',
      elapsedMs,
      errorReason: msg,
      traces,
    };
  }
}

/**
 * Flips 1 hex nibble in a proof envelope to demonstrate real cryptographic soundness failure.
 */
export function tamperProofEnvelope(
  envelope: ZkProofEnvelope,
  target: 'commitment' | 'signature' | 'proof_transcript'
): ZkProofEnvelope {
  const clone: ZkProofEnvelope = JSON.parse(JSON.stringify(envelope));
  const flipLastHex = (hex: string): string => {
    const last = hex.slice(-1).toLowerCase();
    const next = last === 'a' ? 'b' : 'a';
    return hex.slice(0, -1) + next;
  };

  if (target === 'commitment') {
    clone.commitmentHex = flipLastHex(clone.commitmentHex);
  } else if (target === 'signature') {
    clone.issuerSigHex = flipLastHex(clone.issuerSigHex);
  } else if (clone.bitProofs && clone.bitProofs.length > 0) {
    clone.bitProofs[0].s0Hex = flipLastHex(clone.bitProofs[0].s0Hex);
  } else if (clone.setBranches && clone.setBranches.length > 0) {
    clone.setBranches[0].sHex = flipLastHex(clone.setBranches[0].sHex);
  }
  return clone;
}
