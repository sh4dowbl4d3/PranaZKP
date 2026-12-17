import 'dotenv/config';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

let cachedAudioAi: GoogleGenAI | null = null;
function getAudioGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  if (!cachedAudioAi) {
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioAi;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Live U.S. NLM Clinical Tables API proxy for canonical LOINC codes
  app.get('/api/loinc/search', async (req, res) => {
    const query = String(req.query.q ?? '').trim();
    if (!query || query.length < 2) {
      res.status(400).json({ error: 'Query parameter q must be at least 2 characters.' });
      return;
    }

    try {
      const url = new URL('https://clinicaltables.nlm.nih.gov/api/loinc_items/v3/search');
      url.searchParams.set('terms', query);
      url.searchParams.set('maxList', '8');
      url.searchParams.set('df', 'LOINC_NUM,COMPONENT,LONG_COMMON_NAME,SYSTEM,PROPERTY');

      const upstream = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });

      if (!upstream.ok) {
        res.status(502).json({ error: `NLM LOINC directory returned HTTP ${upstream.status}` });
        return;
      }

      const payload = (await upstream.json()) as [number, string[], null, string[][]];
      const rows = Array.isArray(payload?.[3]) ? payload[3] : [];
      const items = rows.map((row) => ({
        code: row[0] || '',
        component: row[1] || '',
        display: row[2] || row[1] || '',
        system: row[3] || '',
        property: row[4] || '',
      }));

      res.json({ query, items });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to query NLM LOINC API';
      res.status(502).json({ error: message });
    }
  });

  // Gemini AI: Convert raw clinical text or lab report image into ABDM NRCeS FHIR R4 structured fields
  app.post('/api/ai/parse-fhir', async (req, res) => {
    const { rawText, reportText, imageBase64, imageMimeType } = req.body as {
      rawText?: string;
      reportText?: string;
      imageBase64?: string;
      imageMimeType?: string;
    };

    const clinicalText = (rawText ?? reportText ?? '').trim();

    if (!clinicalText && !imageBase64) {
      res.status(400).json({ error: 'Provide either clinical report text or an uploaded lab report image.' });
      return;
    }

    try {
      const promptText = [
        'Extract structured clinical fields from this medical or diagnostic report to construct an ABDM NRCeS HL7 FHIR R4 resource.',
        clinicalText ? `Report text:\n${clinicalText}` : 'Extract all details from the attached diagnostic report image.',
        'If numeric (e.g., HbA1c 5.8%, Hemoglobin 13.4 g/dL, Glucose 98 mg/dL), set valueType="numeric", numericValue to the decimal number, unit to the clinical unit, and scaleMultiplier to 10 (for 1 decimal place) or 1 (for integer).',
        'If categorical (e.g., TB Screening Negative, Hepatitis B Vaccinated, Blood Group O+), set valueType="categorical" and categoricalValue to the clean normalized finding.',
        'Also write citizenSummaryEn (1 simple reassuring sentence in plain English without medical jargon) and citizenSummaryHi (1 simple reassuring sentence in everyday Hindi Devanagari script for voice read-aloud).',
        'Also identify sensitive PII/PHI fields present in the raw input (e.g., patient name, ABHA ID, hospital location, doctor name, secondary remarks).',
      ].join('\n\n');

      const ai = getGeminiClient();
      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      if (imageBase64 && imageMimeType) {
        inputBlocks.push({
          type: 'image',
          mime_type: imageMimeType,
          data: imageBase64,
        });
      }

      inputBlocks.push({ type: 'text', text: promptText });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: inputBlocks,
        system_instruction:
          'You are a clinical health-informatics normalizer specializing in India ABDM NRCeS HL7 FHIR R4 profiles (DiagnosticReportLab, Observation, Immunization) and LOINC terminology. Extract accurate structured fields without inventing clinical facts.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              resourceType: {
                type: 'string',
                description: 'One of DiagnosticReportLab, Observation, Immunization',
              },
              title: { type: 'string' },
              category: { type: 'string' },
              loincSearchHint: {
                type: 'string',
                description: 'Short 1-3 word clinical analyte search term for LOINC lookup (e.g. Hemoglobin A1c)',
              },
              suggestedLoincCode: { type: 'string' },
              valueType: { type: 'string', description: 'numeric or categorical' },
              numericValue: { type: 'number' },
              scaleMultiplier: { type: 'integer' },
              unit: { type: 'string' },
              categoricalValue: { type: 'string' },
              issuedDate: { type: 'string' },
              hospitalName: { type: 'string' },
              doctorName: { type: 'string' },
              patientNameFound: { type: 'string' },
              narrativeSummary: { type: 'string' },
              citizenSummaryEn: { type: 'string' },
              citizenSummaryHi: { type: 'string' },
              sensitiveFieldsFound: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: [
              'resourceType',
              'title',
              'category',
              'loincSearchHint',
              'suggestedLoincCode',
              'valueType',
              'issuedDate',
              'hospitalName',
              'narrativeSummary',
              'citizenSummaryEn',
              'citizenSummaryHi',
              'sensitiveFieldsFound',
            ],
          },
        },
      });

      const jsonStr = interaction.output_text?.trim();
      if (!jsonStr) {
        res.status(502).json({ error: 'Gemini returned an empty response while parsing clinical report.' });
        return;
      }

      const parsed = JSON.parse(jsonStr);
      res.json({ parsed, engineUsed: 'gemini-4-hydrogen' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to parse clinical report with Gemini AI.';
      const status = message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') ? 403 : 500;
      res.status(status).json({ error: message });
    }
  });

  // Gemini TTS: Spoken Hindi or English voice summary for Citizen Mode
  app.post('/api/ai/tts', async (req, res) => {
    const { text, language } = req.body as {
      text?: string;
      language?: 'en' | 'hi';
    };

    const cleanText = text?.trim();
    if (!cleanText) {
      res.status(400).json({ error: 'Missing text for voice read-aloud.' });
      return;
    }

    try {
      const audioAi = getAudioGeminiClient();
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: cleanText,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Warm, clear, reassuring healthcare assistant',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: language === 'hi' ? 'hi-IN' : 'en-IN',
              voice: 'Kore',
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'TTS model returned no audio payload.' });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: 'audio/wav',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate voice audio.';
      const status = message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') ? 403 : 500;
      res.status(status).json({ error: message });
    }
  });

  // Gemini AI: Compare standard ABDM Consent exposure vs. Zero-Knowledge selective proof under India DPDP Act
  app.post('/api/ai/privacy-audit', async (req, res) => {
    const { fhirBundle, proposedPredicate } = req.body as {
      fhirBundle?: Record<string, unknown>;
      proposedPredicate?: string;
    };

    if (!fhirBundle) {
      res.status(400).json({ error: 'Missing fhirBundle for DPDP privacy audit.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: [
          'Audit the following ABDM HL7 FHIR R4 bundle for data-minimization and privacy risks under India DPDP Act Section 6 & ABDM Consent Manager workflows.',
          `Target selective proof predicate: ${proposedPredicate || 'Diagnostic threshold verification without raw value disclosure'}`,
          `FHIR R4 Bundle JSON:\n${JSON.stringify(fhirBundle, null, 2)}`,
        ].join('\n\n'),
        system_instruction:
          'You are a healthcare privacy engineer auditing HL7 FHIR R4 bundles against India Digital Personal Data Protection (DPDP) Act data minimization and Zero-Knowledge Proof selective disclosure.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              dpdpRiskLevel: { type: 'string', description: 'High, Moderate, or Low' },
              standardAbdmExposure: {
                type: 'array',
                items: { type: 'string' },
                description: 'Specific PII/PHI fields exposed if shared via standard ABDM Consent Manager',
              },
              zkpDisclosureSummary: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exact mathematical claims verified under ZKP without raw PHI exposure',
              },
              dpdpActComplianceNote: { type: 'string' },
            },
            required: [
              'dpdpRiskLevel',
              'standardAbdmExposure',
              'zkpDisclosureSummary',
              'dpdpActComplianceNote',
            ],
          },
        },
      });

      const jsonStr = interaction.output_text?.trim();
      if (!jsonStr) {
        res.status(502).json({ error: 'Gemini returned an empty response for privacy audit.' });
        return;
      }

      res.json({ audit: JSON.parse(jsonStr) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to run DPDP privacy audit.';
      const status = message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') ? 403 : 500;
      res.status(status).json({ error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`PranaZK server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PranaZK server:', err);
  process.exit(1);
});
