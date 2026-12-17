import test from 'node:test';
import assert from 'node:assert/strict';
import { HIP_AUTHORITIES, generateZkProof, issueCommittedCredential, verifyZkProofEnvelope } from '../crypto/zkpEngine';
import { decodeQrFrame, encodeProofToQrFrames } from './qrProofCodec';

test('encodes and decodes categorical proof into a single QR frame', () => {
  const hip = HIP_AUTHORITIES[2];
  const cred = issueCommittedCredential({
    committedInt: 0,
    loincCode: '882-1',
    issuedDate: '2026-08-14',
    issuerId: hip.id,
  });

  const env = generateZkProof({
    committedInt: 0,
    blindingHex: cred.blindingHex,
    commitmentHex: cred.commitmentHex,
    loincCode: '882-1',
    loincDisplay: 'ABO and Rh Blood Group',
    issuedDate: '2026-08-14',
    issuerId: hip.id,
    issuerName: cred.issuerName,
    issuerPubKeyHex: cred.issuerPubKeyHex,
    issuerSigHex: cred.issuerSigHex,
    operator: 'in_set',
    predicateLabel: 'Blood Group in {O+, O-}',
    allowedCandidates: [
      { intVal: 0, label: 'O+' },
      { intVal: 1, label: 'O-' },
    ],
    withheldFields: ['O+'],
    disclosedClaims: ['Blood Group in {O+, O-}'],
    trustTier: 'hip_attested',
  });

  const frames = encodeProofToQrFrames(env);
  assert.equal(frames.length, 1);

  const store = new Map<string, string[]>();
  const decoded = decodeQrFrame(frames[0], store);
  assert.equal(decoded.status, 'complete');
  if (decoded.status === 'complete') {
    assert.equal(decoded.envelope.proofId, env.proofId);
    assert.equal(verifyZkProofEnvelope(decoded.envelope).valid, true);
  }
});

test('encodes and reassembles 12-bit range proof across multi-frame QR', () => {
  const hip = HIP_AUTHORITIES[0];
  const cred = issueCommittedCredential({
    committedInt: 57,
    loincCode: '4548-4',
    issuedDate: '2026-11-18',
    issuerId: hip.id,
  });

  const env = generateZkProof({
    committedInt: 57,
    blindingHex: cred.blindingHex,
    commitmentHex: cred.commitmentHex,
    loincCode: '4548-4',
    loincDisplay: 'Hemoglobin A1c',
    issuedDate: '2026-11-18',
    issuerId: hip.id,
    issuerName: cred.issuerName,
    issuerPubKeyHex: cred.issuerPubKeyHex,
    issuerSigHex: cred.issuerSigHex,
    operator: 'lte',
    predicateLabel: 'HbA1c <= 6.4%',
    thresholdInt: 64,
    scaleMultiplier: 10,
    unit: '%',
    withheldFields: ['5.7%'],
    disclosedClaims: ['HbA1c <= 6.4%'],
    trustTier: 'self_declared',
  });

  const frames = encodeProofToQrFrames(env);
  assert.ok(frames.length >= 2);

  const store = new Map<string, string[]>();
  for (let i = 0; i < frames.length - 1; i++) {
    const partial = decodeQrFrame(frames[i], store);
    assert.equal(partial.status, 'partial');
  }
  const final = decodeQrFrame(frames[frames.length - 1], store);
  assert.equal(final.status, 'complete');
  if (final.status === 'complete') {
    assert.equal(final.envelope.trustTier, 'self_declared');
    const ver = verifyZkProofEnvelope(final.envelope);
    assert.equal(ver.valid, true);
    assert.equal(ver.trustTier, 'self_declared');
  }
});
