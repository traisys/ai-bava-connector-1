# AI Bava Connector — Agent Development Instructions

## 0. Strategic Mission and Primary Product Objective

### Primary Mission

AI Bava Connector is a standalone desktop application and local unified LLM gateway designed to centralize connections to cloud, local, and LAN AI models, manage providers and credentials once, and expose a reliable OpenAI-compatible API to all applications and agents in the AI BavaAgents ecosystem (including AI Bava Coder).

The primary strategic objective of the application is **reliable, uninterrupted, and transparent model connectivity** for external client applications and agents.

All architectural decisions, internal mechanisms, UI modules, and development activities must support this objective.

AI Bava Connector is developed as an independent desktop product and as the foundational connectivity core for the future **AI Bava Gateway**.

### Uninterrupted Gateway & Continuous Request Serving

Client agents (such as AI Bava Coder) rely on AI Bava Connector for long-running autonomous software development tasks. Therefore, the connector must never become an artificial bottleneck or premature point of failure:

- Do not introduce arbitrary application-level ceilings on request count, session duration, streaming length, tool-call payloads, or token volume.
- Maintain stable long-lived SSE streaming and tool-calling pass-through without premature truncation.
- Handle transient upstream provider failures (network blips, HTTP `429` rate limits, `5xx` errors) with controlled recovery/backoff where appropriate, while preserving cancellation responsiveness.
- Propagate client disconnects and explicit user `Abort` actions from the Live Connections Monitor cleanly via `AbortSignal` so upstream resources are released immediately.
- Never silently switch a request to a paid model when a free or requested model fails.
- Enforce explicit user-configured boundaries deterministically (such as **Paid Lock / Free-Only Mode**, model visibility curation, loopback/host binding, and **Client Profile** token authorization).

### Observability Without Payload Intrusion

Metrics, live connection monitoring, and usage statistics are strictly observational mechanisms:

- Track active connections, request counts, client profiles, providers, models, HTTP statuses, latency (`TTFT`, total duration), retries, token consumption, and estimated cost when reported by the provider.
- Do **not** log or persist user prompt contents or model response bodies inside the Live Connections Monitor or usage statistics.
- Never expose API keys or client tokens in logs, diagnostics, error messages, UI notifications, or exported reports.
- Failures in statistics persistence or UI telemetry must never interrupt active API requests.

## 1. Project Context

AI Bava Connector is a standalone desktop application within the **AI BavaAgents** ecosystem.

- **Primary platform:** Windows 10/11 x64.
- **Desktop runtime:** Electron + Node.js + TypeScript.
- **Frontend stack:** React, TypeScript, Vite, Material UI (MUI).
- **External API:** Local HTTP REST + SSE server (`node:http`), OpenAI-compatible (`/v1/models`, `/v1/chat/completions`, `/v1/embeddings`, `/health`).
- **Foundation:** Reuses and evolves the proven provider registry, catalog, discovery, DPAPI key storage, and SSE transport originally built in AI BavaAgents, while remaining completely independent of AI Bava Coder's user profile (`%APPDATA%\AI-Bava-Connector`, `com.bavastudio.aibavaconnector`).

Prefer free, open-source, local-first, and cost-effective solutions. Introduce new npm dependencies only when practically justified.

## 2. Engineering Principles

- Prefer simple, reliable, and maintainable solutions.
- Implement only the agreed functionality for the current milestone.
- Develop incrementally through small, verifiable checkpoints (`0.1.0` → `0.1.1` → `0.1.2`).
- Reuse and adapt working `providers` and storage mechanisms rather than rewriting them without reason.
- Keep `ConnectorCore` and `UnifiedApiServer` independent of Electron and the React UI so the backend can later run headless inside **AI Bava Gateway**.
- Avoid overengineering for future ecosystem systems (`BavaNET`, `BavaGuard`, `BavaWiki`, `BavaAtlas`) beyond keeping clean configuration and adapter boundaries.

## 3. Task Execution

Before implementation:

- Inspect the relevant existing files.
- Understand actual dependencies before removing legacy AI Bava Coder modules or refactoring shared types.
- Determine the minimum clean scope of changes for the current step.

During implementation:

- Stay within the requested milestone or task.
- Do not perform unsolicited broad audits or unrelated refactoring.
- Keep module sizes focused and readable (target up to ~300–400 lines per file; split cleanly when growing larger).
- Ask the user before making major unagreed architectural changes or adding heavy third-party dependencies.

## 4. Architecture Boundaries

Maintain strict separation between three root layers under `src/`:

1. **`src/shared/`** — Pure TypeScript types, IPC contracts, OpenAI API schemas, and pure helper utilities (no `electron`, `node:fs`, `node:http`, or DOM/React imports).
2. **`src/backend/`** —
   - `providers/` — Provider registry (`add`/`update`/`remove`), model catalog & curation, discovery (including native Ollama `/api/tags` and `/api/ps` enrichment and 1-click model `Probe`), quota checks, encrypted key store (`KeyEncryption`), and upstream LLM adapters (cloud HTTPS + local/LAN HTTP with optional API keys).
   - `connector/` — UI-agnostic `ConnectorCore` (model resolution, `bava/*` Model Aliases, Paid Lock guard, active connection tracking & `AbortController` registry, `ResourceUsageStore`) and `UnifiedApiServer` (`node:http` server).
   - `chat/` — Lightweight diagnostic `TestChatService` built on top of `ConnectorCore`.
   - `storage/` — Atomic JSON persistence for connector settings, aliases, client profiles, and usage metrics.
   - `app/` — The **only** backend layer allowed to import `electron` (main window, System Tray lifecycle, `app://` protocol / Vite integration, `preload`, DPAPI `safeStorage` wiring, validated IPC handlers).
3. **`src/frontend/`** — React + TypeScript + Vite + Material UI control console communicating exclusively through the typed `window.connector` / preload adapter.

Keep business logic outside React visual components.

## 5. Frontend Guidelines (React + Vite + Material UI)

- Build a purpose-built **infrastructure & gateway control console** that is visually distinct from AI Bava Coder.
- Use standard **Material UI** components and theming (supporting both dark and light themes) before adding extra UI libraries.
- Maintain a clear layout:
  - **Gateway Top Bar:** Local API server status (`host:port`), Start/Stop toggle, Quick Copy Base URL, Paid Lock indicator, active streams counter, theme switch.
  - **Left Navigation & Provider Status Rail:** Primary sections (`Dashboard`, `Providers`, `Models & Aliases`, `Test Chat`, `Client Apps`, `Settings`) plus live provider health indicators.
  - **Center Workspace:** Section views where `Dashboard` / `Providers` lead, while `Test Chat` serves as a convenient diagnostic and direct-access tool rather than the mandatory landing screen.
  - **Right Live Connections Monitor:** Collapsible/resizable connection-level monitor ("mini-Wireshark" for LLM traffic) displaying active streams with `Abort` controls, recent request metadata (client profile, endpoint, provider/model, status, latency, tokens, retries — without prompt/response bodies), and cumulative usage metrics.

## 6. Providers, Local Engines, and LLM Usage

- Remain vendor-neutral across cloud and local inference servers.
- Support cloud HTTPS providers (OpenRouter, NVIDIA NIM, Google Gemini, OpenAI, Groq, Mistral, Cerebras, DeepSeek, Together AI, Fireworks, xAI, Anthropic-compatible, custom HTTPS) and local/LAN HTTP servers (Ollama, LM Studio, llama.cpp Server, vLLM, Jan, KoboldCpp, LocalAI, custom LAN endpoints) with optional API keys and custom headers.
- Never invent model prices, token counts, or capabilities; distinguish verified probe results from heuristic metadata.
- **Do not perform paid LLM API requests during development or automated testing without explicit user authorization.** Use mocked `fetch` / local test servers for automated tests.
- Never expose API keys or client bearer tokens in logs, source code, or reports.

## 7. Security Requirements

- Encrypt stored provider API keys on Windows via DPAPI (`safeStorage` behind `KeyEncryption`).
- Bind the local Unified API Server to loopback (`127.0.0.1`) by default; binding to LAN interfaces (`0.0.0.0` or specific LAN IP) must require explicit user configuration and clear UI indication.
- Support named **Client Profiles** (Bearer token authentication) and validate all incoming HTTP payloads and Electron IPC calls.
- Respect **System Tray** background mode when enabled, and perform graceful shutdown of active HTTP streams and the API server when the user quits the application.

## 8. Development and Testing Policy

Minimize development time, token consumption, and unnecessary operations.

### SMOKE — Default Mode

Use for UI development, minor improvements, documentation updates, and intermediate steps:

- TypeScript validation (`npm run check`).
- Successful build (`npm run build`).
- Minimal smoke checks directly related to the modified module.

### TARGETED — Functional Changes

Use when modifying core behavior (`providers`, `ConnectorCore`, `UnifiedApiServer`, key storage, Paid Lock, aliases, client auth, IPC contracts, usage persistence):

- Perform `SMOKE` checks plus targeted unit/integration tests directly covering the changed modules (using mocked upstream servers).
- Do not run unrelated test suites or escalate to full packaging unless requested.

### FULL — Explicit Authorization Only

Run the full test suite and end-to-end distribution verification only when explicitly requested by the user.

## 9. Build, Versioning, and Release Policy

- Treat source compilation/Vite build, automated tests, and `electron-builder` packaging as separate operations.
- Do **not** build Windows Installer (NSIS) or Portable EXE during intermediate steps unless explicitly requested (e.g., at the `0.1.2` release milestone).
- Use the exact version specified by the user (`0.1.0`, `0.1.1`, `0.1.2`); do not bump versions for documentation-only changes.
- Keep `appId` (`com.bavastudio.aibavaconnector`) and `productName` (`AI-Bava-Connector`) isolated so existing AI Bava Coder installations and user profiles are never touched or modified.

## 10. Documentation Policy

- Keep documentation concise, accurate, and synchronized with actual behavior.
- Clearly distinguish implemented & verified features from planned milestone items — never document planned work as already shipped.
- Use **English** for source code, identifiers, types, and technical comments.
- Provide user-facing communication and completion reports in **Russian** unless requested otherwise.

## 11. Git Policy

The user manages commits, tags, branches, and repository history.

Do **not** execute without explicit user authorization:

- `git add`, `git commit`, `git push`, `git tag`
- `git reset`, `git clean`, `git checkout`, branch switching, or rebase

Read-only Git inspection (`git status`, `git diff`, `git log`) is permitted. Preserve uncommitted user changes.

## 12. Completion Report

At the end of each task or checkpoint, provide a concise technical report in Russian containing:

- Implemented changes.
- Key architectural or implementation decisions.
- Checks performed and their actual results.
- Known limitations or remaining work for the next checkpoint.
- Paths to build artifacts (when packaging was requested).
