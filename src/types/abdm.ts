export type AbdmResourceType = 'DiagnosticReportLab' | 'Observation' | 'Immunization';

export type ValueKind = 'numeric' | 'categorical';

export type TrustTier = 'hip_attested' | 'self_declared';

export type AppMode = 'citizen' | 'inspector';

export type AppLanguage = 'en' | 'hi';

export interface HipAuthority {
  id: string;
  name: string;
  city: string;
  facilityId: string;
  pubKeyHex: string;
}

export interface VaultRecord {
  id: string;
  abhaAddress: string;
  resourceType: AbdmResourceType;
  title: string;
  category: string;
  loincCode: string;
  loincDisplay: string;
  valueType: ValueKind;
  /** Integer representation committed inside Pedersen Commitment (e.g. HbA1c 5.7% -> 57 with scale 10) */
  committedInt: number;
  scaleMultiplier: number;
  rawDisplayValue: string;
  unit: string;
  /** Allowed categorical domain labels when valueType === 'categorical' */
  categoricalDomain?: string[];
  issuedDate: string;
  issuerId: string;
  issuerName: string;
  issuerPubKeyHex: string;
  issuerSigHex: string;
  commitmentHex: string;
  blindingHex: string;
  narrativeNote: string;
  trustTier?: TrustTier;
  citizenSummaryEn?: string;
  citizenSummaryHi?: string;
  fhirBundle: Record<string, unknown>;
}

export type PredicateOperator = 'lte' | 'gte' | 'eq' | 'in_set';

export interface BitOrProof {
  bitIndex: number;
  bitCommitmentHex: string;
  r0Hex: string;
  r1Hex: string;
  c0Hex: string;
  c1Hex: string;
  s0Hex: string;
  s1Hex: string;
}

export interface SetBranchProof {
  candidateInt: number;
  candidateLabel: string;
  rHex: string;
  cHex: string;
  sHex: string;
}

export interface ZkProofEnvelope {
  version: 'PranaZK-secp256k1-v1';
  proofId: string;
  createdAt: string;
  nonceHex: string;
  nullifierHex: string;
  predicateLabel: string;
  operator: PredicateOperator;
  loincCode: string;
  loincDisplay: string;
  issuedDate: string;
  issuerId: string;
  issuerName: string;
  issuerPubKeyHex: string;
  issuerSigHex: string;
  commitmentHex: string;
  /** For numeric range proofs (lte / gte) */
  thresholdInt?: number;
  scaleMultiplier?: number;
  unit?: string;
  bitProofs?: BitOrProof[];
  /** For categorical equality / set-membership OR-proofs */
  setBranches?: SetBranchProof[];
  /** Explicitly documents what was withheld vs disclosed */
  withheldFields: string[];
  disclosedClaims: string[];
  trustTier?: TrustTier;
}

export interface VerificationStepTrace {
  step: string;
  passed: boolean;
  detail: string;
}

export interface ZkVerificationResult {
  valid: boolean;
  cryptographicValid: boolean;
  issuerSigValid: boolean;
  predicateSatisfied: boolean;
  trustTier: TrustTier;
  elapsedMs: number;
  errorReason?: string;
  traces: VerificationStepTrace[];
}

export interface VerificationReceipt {
  receiptId: string;
  proofId: string;
  predicateLabel: string;
  loincCode: string;
  issuerName: string;
  verifierOrg: string;
  verifiedAt: string;
  valid: boolean;
  trustTier?: TrustTier;
  elapsedMs: number;
}

export interface LoincSearchResult {
  code: string;
  component: string;
  display: string;
  system: string;
  property: string;
}

export interface PrivacyAuditResult {
  dpdpRiskLevel: 'High' | 'Moderate' | 'Low';
  standardAbdmExposure: string[];
  zkpDisclosureSummary: string[];
  dpdpActComplianceNote: string;
}

export interface AiParsedFhir {
  resourceType: AbdmResourceType;
  title: string;
  category: string;
  loincSearchHint: string;
  suggestedLoincCode: string;
  valueType: ValueKind;
  numericValue?: number;
  scaleMultiplier?: number;
  unit?: string;
  categoricalValue?: string;
  issuedDate: string;
  hospitalName: string;
  doctorName?: string;
  patientNameFound?: string;
  narrativeSummary: string;
  citizenSummaryEn?: string;
  citizenSummaryHi?: string;
  sensitiveFieldsFound: string[];
}

export type EnigmaTrackId =
  | '01'
  | '02'
  | '03'
  | '04'
  | '05'
  | '06'
  | '07'
  | '08'
  | '09';

export interface EnigmaProblemAudit {
  id: string;
  trackId: EnigmaTrackId;
  trackName: string;
  title: string;
  objective: string;
  primaryDomain: string;
  pureSoftwareFeasible: boolean;
  hardwareDependency: string;
  gapStatus: 'Unbuilt' | 'Partial' | 'Solved';
  existingSolutions: string;
  noveltyScore: number;
  selectedWinner?: boolean;
}
