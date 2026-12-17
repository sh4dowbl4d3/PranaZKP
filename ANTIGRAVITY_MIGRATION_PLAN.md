# PranaZK — Antigravity Migration & From-Scratch Build Plan

A complete step-by-step guide to rebuilding **PranaZK** (Dual-Mode Installable PWA Web & Mobile Health Locker with `secp256k1` Zero-Knowledge Proofs) from scratch in **Antigravity** with clean Git commits.

---

## Tech Stack Overview

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react` |
| **PWA** | `vite-plugin-pwa`, Workbox runtime caching, Web App Manifest + PNG/SVG icons |
| **Cryptography (Client-Only)** | `@noble/curves` (`secp256k1`), `@noble/hashes` (`sha256`), Pedersen Commitments, 12-bit Range OR-Proofs & Schnorr Set-Membership OR-Proofs |
| **QR Transport** | `qrcode` (encoder), `jsqr` (camera + image scanner), custom `PZK1:` / `PZKM:` compact frames |
| **Backend (Stateless Proxy)** | Express + `dotenv` + `@google/genai` (`server.ts`, zero PHI stored on server) |
| **External APIs** | Google Gemini API (structured FHIR parsing, DPDP privacy audit, Hindi/English TTS) + U.S. NLM Clinical Tables LOINC API |
| **Testing** | Node built-in test runner (`node:test`) executed via `tsx --test` |

---

## Target Project Structure

```text
pranazk/
├── .env.example
├── .gitignore
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── server.ts
├── public/
│   ├── icon.svg
│   ├── apple-touch-icon.png         # 180x180
│   ├── pwa-192x192.png              # 192x192
│   ├── pwa-512x512.png              # 512x512
│   └── pwa-maskable-512x512.png     # 512x512 maskable
└── src/
    ├── App.tsx
    ├── main.tsx
    ├── index.css
    ├── types/
    │   └── abdm.ts
    ├── crypto/
    │   ├── zkpEngine.ts
    │   └── zkpEngine.test.ts
    ├── data/
    │   ├── sampleVaultRecords.ts
    │   └── enigmaAuditData.ts
    ├── hooks/
    │   ├── useOnlineStatus.ts
    │   └── usePWAInstall.ts
    ├── utils/
    │   ├── qrProofCodec.ts
    │   ├── qrProofCodec.test.ts
    │   └── voicePlayer.ts
    └── components/
        ├── HealthLockerView.tsx
        ├── ZkpStudioView.tsx
        ├── HiuVerifierView.tsx
        ├── AiIngestView.tsx
        ├── EnigmaAuditView.tsx
        ├── CitizenModeView.tsx
        ├── QrProofCard.tsx
        ├── PWAInstallButton.tsx
        └── OfflineIndicator.tsx
```

---

## Phase 0 — Repository Bootstrap & Configuration

### 1. Initialize Git & Install Dependencies

```bash
mkdir pranazk && cd pranazk
git init
npm init -y

# Runtime dependencies
npm install react react-dom express dotenv @google/genai @noble/curves @noble/hashes qrcode jsqr lucide-react @tailwindcss/vite @vitejs/plugin-react vite vite-plugin-pwa

# Dev dependencies
npm install -D typescript tsx tailwindcss @types/node @types/express @types/react @types/react-dom @types/qrcode
```

### 2. Configure `package.json`

Set `"type": "module"` and configure scripts:

```json
{
  "type": "module",
  "scripts": {
    "dev": "tsx server.ts",
    "build": "vite build",
    "start": "NODE_ENV=production tsx server.ts",
    "preview": "vite preview",
    "lint": "tsc --noEmit",
    "test": "tsx --test src/crypto/zkpEngine.test.ts src/utils/qrProofCodec.test.ts"
  }
}
```

### 3. Configure `tsconfig.json`, `src/index.css`, and `.env.example`

- **`tsconfig.json`**:
  - `"target": "ES2022"`, `"module": "ESNext"`, `"moduleResolution": "bundler"`, `"jsx": "react-jsx"`, `"noEmit": true`
  - `"types": ["vite/client", "vite-plugin-pwa/client"]`
- **`src/index.css`**:
  - Import `@import "tailwindcss";`
  - Define `@theme` font tokens:
    - `--font-display: "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif;`
    - `--font-sans: "DM Sans", ui-sans-serif, system-ui, sans-serif;`
    - `--font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;`
- **`.env.example`**:
  ```env
  GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
  PORT=3000
  ```

### Commit 1
```bash
git add .
git commit -m "chore: bootstrap React 19, Vite, Express, Tailwind v4, and TypeScript"
```

---

## Phase 1 — Core Types, Seed Data & `secp256k1` ZKP Engine

### 1. `src/types/abdm.ts`
Define shared types:
- `AbdmResourceType` (`'DiagnosticReportLab' | 'Observation' | 'Immunization'`)
- `ValueKind` (`'numeric' | 'categorical'`)
- `TrustTier` (`'hip_attested' | 'self_declared'`)
- `AppMode` (`'citizen' | 'inspector'`) & `AppLanguage` (`'en' | 'hi'`)
- `VaultRecord`, `ZkProofEnvelope`, `BitOrProof`, `SetBranchProof`, `ZkVerificationResult`, `VerificationReceipt`, `AiParsedFhir`, `LoincSearchResult`, `PrivacyAuditResult`

### 2. `src/crypto/zkpEngine.ts`
Implement pure client-side cryptography using `@noble/curves/secp256k1` and `@noble/hashes/sha256`:
- Deterministic secondary generator `H` derived via hash-to-curve so discrete log `log_G(H)` is unknown.
- `issueCommittedCredential`: creates Pedersen Commitment $C = v \cdot G + r \cdot H$ and signs `loincCode | issuedDate | C` with the simulated ABDM HIP ECDSA key.
- `generateZkProof`:
  - Numeric `lte` / `gte` via 12-bit Bit-Decomposition OR-Proofs (`BitOrProof[]`) over shifted non-negative difference $d$.
  - Categorical `eq` / `in_set` via 1-out-of-$M$ Schnorr Disjunctive OR-Proofs (`SetBranchProof[]`).
  - Propagates `trustTier` (`'hip_attested'` vs. `'self_declared'`).
- `verifyZkProofEnvelope`: verifies HIP signature + Fiat-Shamir challenge sums + bit/branch curve equations, returning a step-by-step `VerificationStepTrace[]`.
- `tamperProofEnvelope`: flips 1 bit in commitment, signature, or proof transcript for soundness demos.

### 3. `src/data/sampleVaultRecords.ts` & `src/data/enigmaAuditData.ts`
- `buildAbdmFhirBundle`: builds valid ABDM NRCeS HL7 FHIR R4 Bundle JSON.
- `createInitialVaultRecords`: seeds 5 signed records (HbA1c `4548-4`, TB IGRA `71773-6`, ABO Blood Group `882-1`, Immunization `30954-2`, Hemoglobin `718-7`) with `trustTier: 'hip_attested'` and bilingual `citizenSummaryEn` / `citizenSummaryHi`.

### 4. `src/crypto/zkpEngine.test.ts`
Write unit tests (`node:test`) covering `lte`/`gte` range proofs, soundness failure on false claims, 1-bit tamper rejection, `in_set` categorical OR-proofs, and `trustTier` propagation.

```bash
npm test
git add .
git commit -m "feat(crypto): implement secp256k1 Pedersen commitments, ZKP range/set proofs, and tests"
```

---

## Phase 2 — Stateless Express Server & AI/LOINC Proxies (`server.ts`)

### 1. HTTP Server & Vite Integration
- Wrap `express()` inside `http.createServer(app)` so Vite 8 middleware attaches cleanly (`ws: { server: httpServer }`, `allowedHosts: true`, `hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer }`).
- Serve static files from `dist/` in production (`NODE_ENV=production`).

### 2. Stateless API Endpoints
- **`GET /api/health`** — returns `{ ok: true, timestamp }`.
- **`GET /api/loinc/search?q=...`** — proxies `https://clinicaltables.nlm.nih.gov/api/loinc_items/v3/search` for live canonical LOINC codes.
- **`POST /api/ai/parse-fhir`** — accepts `{ rawText, reportText, imageBase64, imageMimeType }`; invokes Gemini structured JSON extraction to return `AiParsedFhir` including `citizenSummaryEn` and `citizenSummaryHi`.
- **`POST /api/ai/privacy-audit`** — compares raw FHIR bundle exposure against ZKP minimal disclosure under India's DPDP Act.
- **`POST /api/ai/tts`** — generates spoken Hindi (`hi-IN`) / English (`en-IN`) WAV audio (`audioBase64`, `mimeType: 'audio/wav'`).

> **Important Note for Standard Public Gemini API Keys:**
> In Antigravity using a standard Google AI Studio `GEMINI_API_KEY`, use public Gemini model IDs rather than internal preview aliases:
> - Structured extraction & DPDP audit: `gemini-2.5-flash` (using `ai.models.generateContent` with `responseMimeType: 'application/json'` and `responseSchema`)
> - Speech synthesis (TTS): `gemini-2.5-flash-preview-tts` (with `responseModalities: ['AUDIO']` and `speechConfig`)

### Commit 3
```bash
git add server.ts
git commit -m "feat(server): add Express API proxy for Gemini FHIR parsing, DPDP audit, TTS, and LOINC lookup"
```

---

## Phase 3 — Compact QR Codec, QR Card & Voice Player

### 1. `src/utils/qrProofCodec.ts` & `src/utils/qrProofCodec.test.ts`
- `encodeProofToQrFrames(envelope)`:
  - Compresses fields via short-key JSON + base64url.
  - Emits `PZK1:<base64url>` when `<= 1900` chars (categorical proofs fit in 1 QR).
  - Automatically chunks larger 12-bit numeric range proofs (~3.5 KB) into `PZKM:<proofId>:<index>/<total>:<slice>` (2 frames).
- `decodeQrFrame(rawText, frameStore)`: reassembles single JSON, `PZK1:`, and multi-frame `PZKM:` scans.

### 2. `src/components/QrProofCard.tsx`
- Generates high-contrast QR PNG data URLs via `qrcode` (`errorCorrectionLevel: 'L'`).
- Auto-cycles multi-frame QR codes with manual Previous / Pause / Next buttons and an optional `Test Scan in HIU Verifier` trigger.

### 3. `src/utils/voicePlayer.ts`
- `speakSummary(text, language, onDone)`: calls `/api/ai/tts` when online and plays WAV audio; falls back seamlessly to browser `window.speechSynthesis` (`hi-IN` / `en-IN`) when offline.
- `stopSpeaking()`: stops active audio and clears queued speech.

### Commit 4
```bash
npm test
git add src/utils src/components/QrProofCard.tsx
git commit -m "feat(qr-voice): add single/multi-frame QR proof codec and bilingual TTS voice helper"
```

---

## Phase 4 — Inspector Console Views

Build the 5 technical workspaces in `src/components/`:
1. **`HealthLockerView.tsx`**: Searchable FHIR ledger, `HIP-Attested` vs. `Self-Declared` status text, DPDP exposure inspector, Pedersen commitment + ECDSA signature viewer, and raw FHIR R4 JSON view.
2. **`ZkpStudioView.tsx`**: Predicate configurator (`<=`, `>=`, categorical `in_set`), proof envelope output, `Show QR Code` toggle (`<QrProofCard />`), clipboard copy, and tamper buttons.
3. **`HiuVerifierView.tsx`**:
   - Rear-camera QR scanner (`navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })` + `<canvas>` + `jsQR`) supporting `PZK1:` and multi-frame `PZKM:` accumulation.
   - `Upload QR Image` fallback (`FileReader` + `jsQR`).
   - Direct JSON / `PZK1:` paste verification, 4-step mathematical trace, explicit `HIP-Attested` vs. `Self-Declared` banner, tamper simulation, and `localStorage` audit ledger.
4. **`AiIngestView.tsx`**: Lab report text/photo upload -> `/api/ai/parse-fhir` -> NLM LOINC code search -> saves to local vault explicitly tagged `trustTier: 'self_declared'`.
5. **`EnigmaAuditView.tsx`**: ENIGMA 2.0 reference matrix.

### Commit 5
```bash
npm run lint
git add src/components
git commit -m "feat(inspector): build Health Locker, ZKP Studio, HIU QR Verifier, and AI Report Ingest"
```

---

## Phase 5 — Citizen Mode & Dual-Mode App Shell

### 1. `src/components/CitizenModeView.tsx`
- **4 Thumb-Zone Tabs (`My Locker`, `Share QR`, `Scan Report`, `Verifier`):**
  - Mobile bottom nav (`h-16`) + compact sticky top header (`h-12`) keeping sticky mobile chrome under 15% of viewport height, with `>= 44x44px` touch targets.
  - Expands cleanly into multi-column grids on desktop (`md:grid-cols-2 lg:grid-cols-3`).
- **Bilingual Switch (`English / हिन्दी`)**: persists in `localStorage` (`pranazk_app_lang_v1`).
- **1-Tap Purpose Presets**:
  - Job / Travel TB Check (`71773-6` Negative `eq`)
  - Health Insurance HbA1c Check (`4548-4` `<= 6.4%` `lte`)
  - Emergency Blood Group (`882-1` `{O+, O-}` `in_set`)
- **Voice Read-Aloud & Camera Report Scan**: Every health card and proof confirmation includes a Listen/Stop button; scanned reports save as `trustTier: 'self_declared'`.

### 2. `src/App.tsx`
- Persists `records` (`pranazk_abdm_vault_v1`), `receipts` (`pranazk_hiu_receipts_v1`), `appMode` (`pranazk_app_mode_v1`), and `language` (`pranazk_app_lang_v1`) purely in `localStorage` (Zero-PHI server architecture).
- Provides 1-click switching between **Citizen Mode** and **Inspector Mode**, stopping any active speech on switch.

### Commit 6
```bash
npm run lint
git add src/App.tsx src/components/CitizenModeView.tsx
git commit -m "feat(citizen): add bilingual Hindi/English Citizen Mode and dual-mode switcher"
```

---

## Phase 6 — PWA Manifest, Icons & Final Verification

### 1. Assets & PWA Configuration
- Generate PNG icons in `public/` from `public/icon.svg`:
  - `pwa-192x192.png` (192x192)
  - `pwa-512x512.png` (512x512)
  - `pwa-maskable-512x512.png` (512x512 with safe-zone padding)
  - `apple-touch-icon.png` (180x180)
- Configure `VitePWA` in `vite.config.ts`:
  - `registerType: 'autoUpdate'`
  - `display: 'standalone'`, `short_name: 'PranaZK'`, `theme_color: '#0F4C81'`
  - Separate `purpose: 'any'` and `purpose: 'maskable'` icon entries
  - `workbox.maximumFileSizeToCacheInBytes: 5 * 1024 * 1024`
  - `workbox.navigateFallbackDenylist: [/^\/api\//]`
- Update `index.html` with `theme-color`, `apple-mobile-web-app-*` meta tags, and `apple-touch-icon`.
- Add `src/hooks/usePWAInstall.ts`, `src/hooks/useOnlineStatus.ts`, `src/components/PWAInstallButton.tsx`, and `src/components/OfflineIndicator.tsx`, and mount them in `App.tsx` / `CitizenModeView.tsx`.

### 2. Full Verification Checklist

```bash
# 1. Unit tests (ZKP soundness, tampering, QR frame round-trips)
npm test

# 2. TypeScript typecheck
npm run lint

# 3. Production Vite + PWA bundle build
npm run build

# 4. Run dev server and test manually or with Playwright
npm run dev
```

Verify in browser:
- `GET /manifest.webmanifest` returns valid standalone manifest JSON and PNG icons load (`200 OK`).
- **Inspector Mode (`1440x900`)**: ZKP Studio -> Generate Proof -> Show QR Code -> Verify in HIU Desk -> Flip Bit rejects with `FAIL`.
- **Citizen Mode (`390x844` & `1440x900`)**: Switch to `हिन्दी`, play voice summary, tap a 1-tap QR preset, test in Verifier, confirm zero horizontal overflow and `>= 44px` touch targets.
- Toggle browser network **Offline**: confirm `<OfflineIndicator />` appears and local vault, ZKP generation, QR rendering, and offline `speechSynthesis` still work.

### Commit 7
```bash
git add .
git commit -m "feat(pwa): configure standalone PWA manifest, icons, offline service worker, and install UI"
```
