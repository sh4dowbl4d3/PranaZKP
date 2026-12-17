import { issueCommittedCredential } from '../crypto/zkpEngine';
import type { AbdmResourceType, ValueKind, VaultRecord } from '../types/abdm';

export function buildAbdmFhirBundle(params: {
  id: string;
  abhaAddress: string;
  patientName: string;
  resourceType: AbdmResourceType;
  title: string;
  category: string;
  loincCode: string;
  loincDisplay: string;
  valueType: ValueKind;
  rawDisplayValue: string;
  numericValue?: number;
  unit: string;
  issuedDate: string;
  issuerName: string;
  doctorName: string;
  narrativeNote: string;
}): Record<string, unknown> {
  const observationValue =
    params.valueType === 'numeric' && params.numericValue !== undefined
      ? {
          valueQuantity: {
            value: params.numericValue,
            unit: params.unit,
            system: 'http://unitsofmeasure.org',
          },
        }
      : {
          valueCodeableConcept: {
            text: params.rawDisplayValue,
          },
        };

  return {
    resourceType: 'Bundle',
    id: `abdm-bundle-${params.id}`,
    meta: {
      profile: [
        `https://nrces.in/ndhm/fhir/r4/StructureDefinition/${params.resourceType}`,
      ],
      lastUpdated: `${params.issuedDate}T09:30:00+05:30`,
    },
    type: 'document',
    timestamp: `${params.issuedDate}T09:30:00+05:30`,
    entry: [
      {
        resource: {
          resourceType: 'Patient',
          id: 'patient-1',
          identifier: [
            {
              system: 'https://healthid.ndhm.gov.in',
              value: params.abhaAddress,
            },
          ],
          name: [{ text: params.patientName }],
          address: [{ city: 'Jaipur', state: 'Rajasthan', country: 'IN' }],
        },
      },
      {
        resource: {
          resourceType: 'Organization',
          id: 'hip-org-1',
          name: params.issuerName,
        },
      },
      {
        resource: {
          resourceType: 'Practitioner',
          id: 'practitioner-1',
          name: [{ text: params.doctorName }],
        },
      },
      {
        resource: {
          resourceType: params.resourceType === 'Immunization' ? 'Immunization' : 'Observation',
          id: `obs-${params.id}`,
          status: params.resourceType === 'Immunization' ? 'completed' : 'final',
          code: {
            coding: [
              {
                system: 'http://loinc.org',
                code: params.loincCode,
                display: params.loincDisplay,
              },
            ],
            text: params.title,
          },
          subject: { reference: 'Patient/patient-1' },
          effectiveDateTime: params.issuedDate,
          performer: [{ reference: 'Organization/hip-org-1' }],
          ...observationValue,
          note: [{ text: params.narrativeNote }],
        },
      },
    ],
  };
}

export function createInitialVaultRecords(): VaultRecord[] {
  const definitions: Array<{
    id: string;
    abhaAddress: string;
    patientName: string;
    resourceType: AbdmResourceType;
    title: string;
    category: string;
    loincCode: string;
    loincDisplay: string;
    valueType: ValueKind;
    committedInt: number;
    scaleMultiplier: number;
    numericValue?: number;
    rawDisplayValue: string;
    unit: string;
    categoricalDomain?: string[];
    issuedDate: string;
    issuerId: string;
    doctorName: string;
    narrativeNote: string;
    citizenSummaryEn: string;
    citizenSummaryHi: string;
  }> = [
    {
      id: 'rec-hba1c-01',
      abhaAddress: 'arjun.mehta@abdm',
      patientName: 'Arjun Mehta',
      resourceType: 'DiagnosticReportLab',
      title: 'Glycated Hemoglobin (HbA1c)',
      category: 'Endocrinology & Metabolic',
      loincCode: '4548-4',
      loincDisplay: 'Hemoglobin A1c/Hemoglobin.total in Blood',
      valueType: 'numeric',
      committedInt: 57, // 5.7% * 10
      scaleMultiplier: 10,
      numericValue: 5.7,
      rawDisplayValue: '5.7%',
      unit: '%',
      issuedDate: '2026-11-18',
      issuerId: 'hip-aiims-del',
      doctorName: 'Dr. Kavita Deshmukh (MD Pathology)',
      narrativeNote:
        'Controlled glycemic profile. Patient previously screened for borderline pre-diabetes in 2024; routine annual follow-up normal.',
      citizenSummaryEn: 'Your blood sugar (HbA1c) test from AIIMS is in the safe range and safely locked on your phone.',
      citizenSummaryHi: 'AIIMS की आपकी शुगर (HbA1c) रिपोर्ट सामान्य सीमा में है और आपके फोन में सुरक्षित है।',
    },
    {
      id: 'rec-tb-02',
      abhaAddress: 'arjun.mehta@abdm',
      patientName: 'Arjun Mehta',
      resourceType: 'DiagnosticReportLab',
      title: 'Mycobacterium tuberculosis IGRA Screen',
      category: 'Infectious Disease Clearance',
      loincCode: '71773-6',
      loincDisplay: 'Mycobacterium tuberculosis stimulated gamma interferon panel',
      valueType: 'categorical',
      committedInt: 0, // 0 = Negative, 1 = Positive, 2 = Indeterminate
      scaleMultiplier: 1,
      rawDisplayValue: 'Negative',
      unit: 'Qual',
      categoricalDomain: ['Negative', 'Positive', 'Indeterminate'],
      issuedDate: '2026-12-02',
      issuerId: 'hip-sms-jpr',
      doctorName: 'Dr. Rajeshwar Rathore (Pulmonology)',
      narrativeNote:
        'Pre-employment and travel respiratory clearance. Nil active pulmonary lesions; mild seasonal allergic rhinitis noted.',
      citizenSummaryEn: 'Your TB lung screening test from SMS Hospital is clear (Negative). Ready for job or travel proof.',
      citizenSummaryHi: 'SMS अस्पताल की आपकी टीबी जांच रिपोर्ट बिल्कुल ठीक (नेगेटिव) है। नौकरी या यात्रा के लिए तैयार है।',
    },
    {
      id: 'rec-abo-03',
      abhaAddress: 'arjun.mehta@abdm',
      patientName: 'Arjun Mehta',
      resourceType: 'Observation',
      title: 'ABO and Rh Blood Group Typing',
      category: 'Hematology & Blood Bank',
      loincCode: '882-1',
      loincDisplay: 'ABO and Rh group [Type] in Blood',
      valueType: 'categorical',
      committedInt: 0, // 0=O+, 1=O-, 2=A+, 3=A-, 4=B+, 5=B-, 6=AB+, 7=AB-
      scaleMultiplier: 1,
      rawDisplayValue: 'O+',
      unit: 'Type',
      categoricalDomain: ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'],
      issuedDate: '2026-08-14',
      issuerId: 'hip-apollo-jpr',
      doctorName: 'Dr. Sunita Sharma (Transfusion Medicine)',
      narrativeNote:
        'Cross-match verified prior to minor orthopedic ligament repair surgery in August 2026.',
      citizenSummaryEn: 'Your verified blood group is saved from Apollo Diagnostics for emergencies.',
      citizenSummaryHi: 'आपातकाल के लिए आपका वेरिफाइड ब्लड ग्रुप अपोलो लैब से सुरक्षित सेव है।',
    },
    {
      id: 'rec-imm-04',
      abhaAddress: 'arjun.mehta@abdm',
      patientName: 'Arjun Mehta',
      resourceType: 'Immunization',
      title: 'Hepatitis B & Tetanus Booster Series',
      category: 'National Immunization',
      loincCode: '30954-2',
      loincDisplay: 'Relevant diagnostic tests/laboratory data Narrative',
      valueType: 'categorical',
      committedInt: 1, // 0 = Incomplete, 1 = Complete (3/3 Doses)
      scaleMultiplier: 1,
      rawDisplayValue: 'Complete (3/3 Doses)',
      unit: 'Status',
      categoricalDomain: ['Incomplete', 'Complete (3/3 Doses)'],
      issuedDate: '2026-10-09',
      issuerId: 'hip-cowin-nha',
      doctorName: 'NHA District Immunization Officer (Jaipur Urban)',
      narrativeNote:
        'Full 3-dose adult occupational immunization series recorded at Ward 14 Primary Health Centre.',
      citizenSummaryEn: 'All 3 doses of your Hepatitis B and Tetanus vaccination are complete.',
      citizenSummaryHi: 'आपके हेपेटाइटिस बी और टेटनस के सभी 3 टीके पूरे हो चुके हैं।',
    },
    {
      id: 'rec-hb-05',
      abhaAddress: 'arjun.mehta@abdm',
      patientName: 'Arjun Mehta',
      resourceType: 'Observation',
      title: 'Hemoglobin Concentration (Blood)',
      category: 'Complete Blood Count',
      loincCode: '718-7',
      loincDisplay: 'Hemoglobin [Mass/volume] in Blood',
      valueType: 'numeric',
      committedInt: 138, // 13.8 g/dL * 10
      scaleMultiplier: 10,
      numericValue: 13.8,
      rawDisplayValue: '13.8 g/dL',
      unit: 'g/dL',
      issuedDate: '2026-12-09',
      issuerId: 'hip-sms-jpr',
      doctorName: 'Dr. Meenakshi Goyal (Hematology)',
      narrativeNote:
        'Donor eligibility panel. Platelets 240,000/uL, mild borderline vitamin D deficiency flagged separately.',
      citizenSummaryEn: 'Your blood hemoglobin level is healthy and eligible for blood donation.',
      citizenSummaryHi: 'आपका हीमोग्लोबिन स्तर स्वस्थ है और आप रक्तदान के लिए योग्य हैं।',
    },
  ];

  return definitions.map((def) => {
    const cred = issueCommittedCredential({
      committedInt: def.committedInt,
      loincCode: def.loincCode,
      issuedDate: def.issuedDate,
      issuerId: def.issuerId,
    });

    const fhirBundle = buildAbdmFhirBundle({
      id: def.id,
      abhaAddress: def.abhaAddress,
      patientName: def.patientName,
      resourceType: def.resourceType,
      title: def.title,
      category: def.category,
      loincCode: def.loincCode,
      loincDisplay: def.loincDisplay,
      valueType: def.valueType,
      rawDisplayValue: def.rawDisplayValue,
      numericValue: def.numericValue,
      unit: def.unit,
      issuedDate: def.issuedDate,
      issuerName: cred.issuerName,
      doctorName: def.doctorName,
      narrativeNote: def.narrativeNote,
    });

    return {
      id: def.id,
      abhaAddress: def.abhaAddress,
      resourceType: def.resourceType,
      title: def.title,
      category: def.category,
      loincCode: def.loincCode,
      loincDisplay: def.loincDisplay,
      valueType: def.valueType,
      committedInt: def.committedInt,
      scaleMultiplier: def.scaleMultiplier,
      rawDisplayValue: def.rawDisplayValue,
      unit: def.unit,
      categoricalDomain: def.categoricalDomain,
      issuedDate: def.issuedDate,
      issuerId: def.issuerId,
      issuerName: cred.issuerName,
      issuerPubKeyHex: cred.issuerPubKeyHex,
      issuerSigHex: cred.issuerSigHex,
      commitmentHex: cred.commitmentHex,
      blindingHex: cred.blindingHex,
      narrativeNote: def.narrativeNote,
      trustTier: 'hip_attested',
      citizenSummaryEn: def.citizenSummaryEn,
      citizenSummaryHi: def.citizenSummaryHi,
      fhirBundle,
    };
  });
}
