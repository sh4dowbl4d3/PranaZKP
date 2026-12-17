import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HIP_AUTHORITIES,
  generateZkProof,
  issueCommittedCredential,
  tamperProofEnvelope,
  verifyZkProofEnvelope,
} from './zkpEngine';

test('issues a Pedersen commitment and verifies numeric lte and gte range proofs', () => {
  const hip = HIP_AUTHORITIES[0];
  const cred = issueCommittedCredential({
    committedInt: 57, // e.g. 5.7% HbA1c
    loincCode: '4548-4',
    issuedDate: '2026-11-18',
    issuerId: hip.id,
  });

  const lteProof = generateZkProof({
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
  });

  const lteRes = verifyZkProofEnvelope(lteProof);
  assert.equal(lteRes.valid, true);
  assert.equal(lteRes.issuerSigValid, true);
  assert.equal(lteRes.cryptographicValid, true);

  const gteProof = generateZkProof({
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
    operator: 'gte',
    predicateLabel: 'HbA1c >= 5.7%',
    thresholdInt: 57,
    scaleMultiplier: 10,
    unit: '%',
    withheldFields: ['5.7%'],
    disclosedClaims: ['HbA1c >= 5.7%'],
  });

  const gteRes = verifyZkProofEnvelope(gteProof);
  assert.equal(gteRes.valid, true);
});

test('prevents generating false range proofs and detects tampered transcripts', () => {
  const hip = HIP_AUTHORITIES[1];
  const cred = issueCommittedCredential({
    committedInt: 138,
    loincCode: '718-7',
    issuedDate: '2026-12-09',
    issuerId: hip.id,
  });

  assert.throws(() => {
    generateZkProof({
      committedInt: 138,
      blindingHex: cred.blindingHex,
      commitmentHex: cred.commitmentHex,
      loincCode: '718-7',
      loincDisplay: 'Hemoglobin',
      issuedDate: '2026-12-09',
      issuerId: hip.id,
      issuerName: cred.issuerName,
      issuerPubKeyHex: cred.issuerPubKeyHex,
      issuerSigHex: cred.issuerSigHex,
      operator: 'lte',
      predicateLabel: 'Hemoglobin <= 12.0 g/dL',
      thresholdInt: 120,
      scaleMultiplier: 10,
      unit: 'g/dL',
      withheldFields: ['13.8 g/dL'],
      disclosedClaims: ['Hemoglobin <= 12.0 g/dL'],
    });
  }, /soundness/i);

  const validProof = generateZkProof({
    committedInt: 138,
    blindingHex: cred.blindingHex,
    commitmentHex: cred.commitmentHex,
    loincCode: '718-7',
    loincDisplay: 'Hemoglobin',
    issuedDate: '2026-12-09',
    issuerId: hip.id,
    issuerName: cred.issuerName,
    issuerPubKeyHex: cred.issuerPubKeyHex,
    issuerSigHex: cred.issuerSigHex,
    operator: 'gte',
    predicateLabel: 'Hemoglobin >= 12.0 g/dL',
    thresholdInt: 120,
    scaleMultiplier: 10,
    unit: 'g/dL',
    withheldFields: ['13.8 g/dL'],
    disclosedClaims: ['Hemoglobin >= 12.0 g/dL'],
  });

  assert.equal(verifyZkProofEnvelope(tamperProofEnvelope(validProof, 'signature')).valid, false);
  assert.equal(verifyZkProofEnvelope(tamperProofEnvelope(validProof, 'proof_transcript')).valid, false);
  assert.equal(verifyZkProofEnvelope(tamperProofEnvelope(validProof, 'commitment')).valid, false);
});

test('supports categorical equality and 1-out-of-M disjunctive OR-proofs', () => {
  const hip = HIP_AUTHORITIES[2];
  const cred = issueCommittedCredential({
    committedInt: 0, // O+
    loincCode: '882-1',
    issuedDate: '2026-08-14',
    issuerId: hip.id,
  });

  const setProof = generateZkProof({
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
  });

  assert.equal(verifyZkProofEnvelope(setProof).valid, true);
  assert.equal(verifyZkProofEnvelope(tamperProofEnvelope(setProof, 'proof_transcript')).valid, false);

  assert.throws(() => {
    generateZkProof({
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
      predicateLabel: 'Blood Group in {A+, A-}',
      allowedCandidates: [
        { intVal: 2, label: 'A+' },
        { intVal: 3, label: 'A-' },
      ],
      withheldFields: ['O+'],
      disclosedClaims: ['Blood Group in {A+, A-}'],
    });
  }, /soundness/i);
});

test('propagates hip_attested and self_declared trust tiers cleanly', () => {
  const hip = HIP_AUTHORITIES[0];
  const selfCred = issueCommittedCredential({
    committedInt: 102,
    loincCode: '1558-6',
    issuedDate: '2026-12-10',
    issuerId: hip.id,
  });

  const selfProof = generateZkProof({
    committedInt: 102,
    blindingHex: selfCred.blindingHex,
    commitmentHex: selfCred.commitmentHex,
    loincCode: '1558-6',
    loincDisplay: 'Fasting Glucose',
    issuedDate: '2026-12-10',
    issuerId: hip.id,
    issuerName: 'Patient Uploaded Lab Report',
    issuerPubKeyHex: selfCred.issuerPubKeyHex,
    issuerSigHex: selfCred.issuerSigHex,
    trustTier: 'self_declared',
    operator: 'lte',
    predicateLabel: 'Fasting Glucose <= 125 mg/dL',
    thresholdInt: 125,
    scaleMultiplier: 1,
    unit: 'mg/dL',
    withheldFields: ['102 mg/dL'],
    disclosedClaims: ['Fasting Glucose <= 125 mg/dL'],
  });

  const res = verifyZkProofEnvelope(selfProof);
  assert.equal(res.valid, true);
  assert.equal(res.trustTier, 'self_declared');
});

