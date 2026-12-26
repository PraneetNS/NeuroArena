# 🔒 NeuroArena: Privacy Policy & Data Integrity Statement
### *Effective Date: August 2026 | Version 2.0 (Stage 43 Compliance)*

**NeuroArena: Gradients of the Wild** is built upon a **Privacy-First Architecture** that works fully offline. This document explicitly discloses our data practices, local diagnostics scope, and verification standards.

---

## 1. No Transmission Without an Account
- **Zero Automatic Network Calls:** NeuroArena does NOT contain any network tracking SDKs, advertising frameworks, third-party analytics libraries, or automatic telemetry uploaders.
- **Airplane Mode Operation:** Full gameplay, including procedural world generation, machine learning optimization, daily seeded challenges, and ghost multiplayer duels, runs entirely locally on your device with no active internet connection required.
- **No User Account Requirement:** The game never needs an account and never asks for email addresses, passwords, phone numbers, or personally identifiable information (PII).

---

### Optional online account
Sites that run the online service (`apps/server`) offer an account. Nothing below happens unless you create one.
- **What it needs:** a public name of your choice. No email, no password. You get a recovery code; the service stores only its SHA-256 hash.
- **What is sent:** your save (settings, progress, collected pages, and as many models as fit in 6 MB) when a model finishes, when you leave the tab, or when you press Save; and the model results or scores you choose to enter in the rankings.
- **Also sent:** adapters you taught the Elder, your habits as Bit learned them, and memories of Bit that no longer fit into your browser (only when there are more than 400). Conversations are never sent.
- **What others see:** your name, and the results you entered. If you join the shared world, also where you are while you are in it.
- **Deleting:** "Delete account" removes all of it from the service at once.
- Network addresses are used in memory to limit abuse and are not stored by the service.

---

## 2. Opt-In Local Diagnostics Logging (Stage 43)

NeuroArena contains an optional, local-only diagnostics system designed to assist with manual bug reporting.

### A. Strict Opt-In & Explicit Consent
- Diagnostics logging is **DISABLED by default**.
- It is only activated after the player explicitly reviews and approves the in-game Consent Dialog (**Settings ➔ Logs**).

### B. What is Logged Locally (When Opted In)
1. **Session Metrics:** Application version, platform, and session elapsed playtime.
2. **Screen & Biome Context:** Navigation transitions (e.g. *Navigated to Formula Terminal in Biome #2*).
3. **Performance Spikes:** Frame durations exceeding $\ge 50$ms ($<20$ FPS drops) to pinpoint graphics bottlenecks.
4. **Local Exceptions & Crash Traces:** Unity/JS runtime errors and call stacks.

### C. What is NEVER Logged or Transmitted
- ❌ NO geographic location or GPS data.
- ❌ NO unique device identifiers (IMEI, MAC address, Android ID, IDFA).
- ❌ NO microphone, camera, or personal contact data.
- ❌ NO network communication or background uploads.

### D. Manual Export & Player Control
- All diagnostic entries are stored locally on your device in `neuroarena_diagnostics.log` / `neuroarena_diagnostics.txt`.
- Players have complete control to **View**, **Copy to Clipboard**, **Export/Download**, or permanently **Clear** the log file at any time.

---

## 3. Local Data Storage & Saves
- Game progress, custom-trained models, settings, and player profiles are serialized strictly to local device storage (`PlayerPrefs`, `Application.persistentDataPath`, or browser `localStorage`).
- Destructive actions (such as resetting progress or deleting profiles) enforce a mandatory **Confirm-Twice** security protocol with a 5-second countdown timer.

---

## 4. Store Listing & Real Device Screenshot Standards
- All store listing promotional assets and screenshots are captured directly from **real physical device hardware builds** (Android & WebGL targets) with genuine HUD and screen-safe margins, never from simulated or artificial mockups.

---

## 5. Privacy-Conscious Server Event Telemetry (Multiplayer & Live Services)
- **Zero Personally Identifiable Information (PII)**: Client telemetry never collects or stores emails, real names, precise location, or hardware serial numbers.
- **Anonymous Player & Session IDs**: Guest players are assigned ephemeral cryptographic random UUIDs (`anon_...`). Authenticated players use opaque Supabase IDs.
- **Opt-Out Control**: Players can disable telemetry at any time via in-game settings (`PrivacyConsentManager.cs` / `localStorage` opt-out).

