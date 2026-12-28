<div align="center">

# GuardianX `v2.3`

### **Fullstack Web3 Circuit Breaker, Proof-of-Exploit (PoE) Fork Simulator & AI Agent Runtime Firewall**

[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/UI-React_18_%2B_Vite-61DAFB?logo=react&logoColor=0f172a)](https://vitejs.dev/)
[![Solidity](https://img.shields.io/badge/Solidity-0.8.20_Safe_Module-363636?logo=solidity)](./contracts/GuardianXSafeModule.sol)
[![Tests](https://img.shields.io/badge/Test_Suite-35%2F35_Passing-10B981)](./tests/guardianx.test.ts)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E.svg)](./LICENSE)

*Simulate candidate EVM transactions against state invariants, generate runnable Foundry `.t.sol` Proof-of-Exploit harnesses, intercept prompt-injected or obfuscated AI agent calls before signing, manage contract monitors and policies from a frosted liquid-glass command center, and dispatch emergency Safe module bundles across private MEV builders.*

</div>

---

## Table of Contents

- [Core Architecture](#core-architecture)
- [Fullstack Request & Defense Flow](#fullstack-request--defense-flow)
- [Quickstart](#quickstart)
- [REST API Reference](#rest-api-reference)
- [Historical Exploit Replay Benchmarks](#historical-exploit-replay-benchmarks)
- [Safe{Wallet} Module & Verified Selectors](#safewallet-module--verified-selectors)
- [AI Agent Firewall SDK](#ai-agent-firewall-sdk)
- [Configuration](#configuration)
- [CLI & GitHub Action](#cli--github-action)
- [Project Structure](#project-structure)
- [Verification & Security Notes](#verification--security-notes)
- [License](#license)

---

## Core Architecture

| Pillar | Capability | Implementation |
| :--- | :--- | :--- |
| **1. Proof-of-Exploit (PoE) Simulator** | Evaluates pre/post state diffs against balance-drain, EIP-1967 storage-slot, and `totalSupply` invariants; emits tailored Foundry `.t.sol` tests with resolved fork block numbers. | [`SimulationRunner`](./src/core/simulationRunner.ts) · [`EvmRpcForkAdapter`](./src/core/evmRpcForkAdapter.ts) |
| **2. Multi-Builder Private Circuit Breaker** | Classifies Tier-1/2/3 responses (confirmed PoE escalates to `>= 85`), ABI-encodes Safe module calldata, guards live relays with raw-hex validation, and fans out `eth_sendBundle` across **Flashbots**, **Titan Builder**, **Beaverbuild**, and **MEV-Blocker**. | [`ActiveMitigationEngine`](./src/core/circuitBreaker.ts) · [`privateRelay.ts`](./src/relays/privateRelay.ts) · [`MultiBuilderBroadcaster`](./src/relays/multiBuilderBroadcaster.ts) |
| **3. Non-Custodial Safe{Wallet} Module** | Solidity `0.8.20` module with cancelable 2-step ownership, per-selector & per-asset cooldowns, atomic `pauseAndSweepNative()`, safe ERC-20 `staticcall` sweeps, and `immutable SAFE_TREASURY`. | [`GuardianXSafeModule.sol`](./contracts/GuardianXSafeModule.sol) · [`GuardianXSafeModule.t.sol`](./tests/contracts/GuardianXSafeModule.t.sol) |
| **4. AI Agent Runtime Firewall** | ABI-accurate checks for `approve()`, `setApprovalForAll(true)`, EIP-2612 `permit()`, Permit2, recursive ABI-decoded `multicall` / `Multicall3.aggregate3`, prompt injection, and race-safe 24h rolling spend caps. | [`guardrailMiddleware.ts`](./src/agents/guardrailMiddleware.ts) · [`createGuardianWallet.ts`](./src/agents/createGuardianWallet.ts) · [`frameworkAdapters.ts`](./src/agents/frameworkAdapters.ts) |
| **5. Fullstack Command Center & Store** | Zero-dependency Node HTTP server (`node:http`) with atomic disk persistence (`scans`, `monitors`, `policies`), optional `X-API-Key` auth, strict payload validation, bounded rate limiting, and a liquid-glass React UI with shareable `/result?id=` links. | [`server/index.ts`](./server/index.ts) · [`server/store.ts`](./server/store.ts) · [`Monitors.tsx`](./src/pages/Monitors.tsx) |
| **6. Enterprise Signers & RPC Failover** | `IKeySigner` adapters (`LocalPrivateKeySigner`, `KmsSignerAdapter`, `MultisigSafeSignerAdapter`), multi-RPC health cooldowns with bounded mempool ring buffer, and isolated alert webhooks (Discord, Slack, Telegram, PagerDuty). | [`src/signers`](./src/signers/index.ts) · [`ResilientRpcManager`](./src/providers/resilientRpcManager.ts) · [`IncidentNotifier`](./src/alerts/incidentNotifier.ts) |

---

## Fullstack Request & Defense Flow

```mermaid
flowchart LR
  UI["React Liquid-Glass UI<br/>(Home · Sandbox · Monitors · Result)"] -->|"/api/*"| SRV["Node Server / Vercel API<br/>(server/index.ts · api/)"]
  SRV --> SEC["Validation, CORS,<br/>Rate Limit & X-API-Key"]
  SEC --> ENG["TransactionAnalyzer<br/>(Firewall + Invariant Engine)"]
  ENG --> RPC["ResilientRpcManager<br/>+ EvmRpcForkAdapter"]
  ENG --> CB["ActiveMitigationEngine<br/>(Safe Calldata + 4 MEV Builders)"]
  SEC --> DB["Atomic File Store<br/>(server/store.ts)"]
  CB --> ALERT["IncidentNotifier<br/>(Discord · Slack · Telegram · PagerDuty)"]
```

---

## Quickstart

Requires **Node.js 22.6+** (tested on **Node 24**).

```bash
# 1. Install dependencies
npm install

# 2. Run fullstack development mode
#    Vite UI on http://localhost:5173 + Node API on http://localhost:3001 (/api proxied)
npm run dev:full

# Or run frontend-only offline demo mode
npm run dev
```

### Production Build & Self-Hosted Fullstack Server

```bash
# Builds SDK (dist-sdk/), React UI (dist/), and serves everything on http://localhost:3001
npm start
```

### Docker Self-Hosted Deployment

```bash
docker compose up --build -d
# Serves fullstack app + persistent /data volume on http://localhost:3001
```

### Vercel Deployment

[`vercel.json`](./vercel.json) configures SPA fallback rewrites for `/analyze`, `/monitors`, and `/result?id=...` while keeping `/api/*` routed to serverless functions.

### Verification Suite

```bash
# ESLint, strict TypeScript (app + node + server + api), 35 unit/E2E tests, SDK + UI builds
npm run lint && npm run typecheck && npm test && npm run build
```

---

## REST API Reference

All routes are served identically by [`server/index.ts`](./server/index.ts) (supports dynamic `:id` segments) and Vercel serverless functions (`api/`). Mutating routes enforce `X-API-Key` when `GUARDIANX_API_KEY` is configured.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service status, version, `liveRpcChains`, `authRequired`, MEV builders, and DB counts. |
| `POST` | `/api/analyze` | Analyze `{ chain, from, to/targetContract, valueWei, txHash, txData, blockTag, naturalLanguageObjective, slippageBps, policy }` or `{ scenario }`. Persists scan and returns `scanId`. |
| `GET` | `/api/scans` | List persisted scan reports (supports `?limit=`, `?chain=`, `?tier=`) with aggregate stats. |
| `GET` | `/api/scans/:id` | Retrieve a single saved report (powers shareable `/result?id=<scanId>` links). |
| `DELETE` | `/api/scans` / `/api/scans/:id` | Clear all scans or delete a single scan *(API key protected when set)*. |
| `GET` | `/api/monitors` | List protected contract monitors with auto-updated `lastRiskTier` and `lastCheckedAt`. |
| `POST` | `/api/monitors` | Create or update `{ name, chain, address, maxDrainPercentPerBlock, enabled }` *(API key protected when set)*. |
| `DELETE` | `/api/monitors/:id` | Remove a contract monitor *(API key protected when set)*. |
| `GET` | `/api/policies` | List saved reusable AI Agent Firewall policies. |
| `POST` | `/api/policies` | Save `{ name, maxSlippageBps, maxSingleTransferWei, maxDailySpendWei, allowedContracts, blockedSelectors, requireNaturalLanguageIntent }` *(API key protected when set)*. |
| `DELETE` | `/api/policies/:id` | Remove a saved policy *(API key protected when set)*. |
| `GET` | `/api/stats` | Aggregate metrics: total scans, Tier-1/2/3 breakdown, critical rate %, active monitors, alerts count, and chain counts. |
| `GET` | `/api/alerts` | List persisted Tier-2/3 alert records (supports `?limit=`, `?severity=`, `?chain=`). |
| `DELETE` | `/api/alerts` | Clear alert history *(API key protected when set)*. |
| `GET` | `/api/events` | Real-time Server-Sent Events (`text/event-stream`) feed broadcasting scan, monitor, policy, and alert events live. |

---

## Historical Exploit Replay Benchmarks

Offline deterministic replays in [`MockAttackEngine`](./src/core/mockAttackEngine.ts):

| Exploit Scenario | Historical Loss | Violated Invariant | Pre-Attack Reserve | Unprotected | GuardianX Protected |
| :--- | :---: | :--- | :---: | :---: | :---: |
| **Euler Finance Flash-Loan (`2023-03`)** | `$197.0M` | `vault-max-drain-15pct` | `1,000.00 ETH` | `0.00 ETH` | **`1,000.00 ETH`** |
| **Curve Vyper Reentrancy (`2023-07`)** | `$61.7M` | `vault-max-drain-15pct` | `1,000.00 ETH` | `80.00 ETH` | **`1,000.00 ETH`** |
| **EIP-1967 Proxy Hijack (`2024-01`)** | `$28.4M` | `eip1967-impl-slot-immutable` | `1,000.00 ETH` | `0.00 ETH` | **`1,000.00 ETH`** |

---

## Safe{Wallet} Module & Verified Selectors

[`contracts/GuardianXSafeModule.sol`](./contracts/GuardianXSafeModule.sol) restricts emergency operators exclusively to allowlisted calls and sweeps to the immutable `SAFE_TREASURY` — zero arbitrary calldata and zero `DelegateCall` operations.

| Function | Verified Keccak-256 Selector |
| :--- | :---: |
| `pause()` | `0x8456cb59` |
| `freezeVault()` | `0xe9aa774f` |
| `triggerEmergencyPause(address)` | `0x3a671993` |
| `triggerFreezeVault(address)` | `0x05c75718` |
| `pauseAndSweepNative(address,uint256)` | `0xf1c77042` |
| `sweepNativeToSafeTreasury(uint256)` | `0x19db51be` |
| `sweepERC20ToSafeTreasury(address)` | `0x8895fd56` |

Generate a deterministic CREATE2 deployment manifest:

```bash
npm run deploy:safe-module
```

---

## AI Agent Firewall SDK

Wrap any wallet client or agent tool (Viem, Ethers, LangChain, Coinbase AgentKit, ElizaOS):

```ts
import { createGuardianWallet, withGuardianToolGuardrails } from './src/index.ts';

const safeWallet = createGuardianWallet({
  client: walletClient,
  chain: 'ethereum',
  policy: {
    maxSlippageBps: 75,
    maxSingleTransferWei: 1n * 10n ** 18n,
    maxDailySpendWei: 5n * 10n ** 18n,
    allowedContracts: ['0x7a250d5630b4cf539739df2c5dacb4c659f2488d'],
    blockedSelectors: ['0xf2fde38b', '0x3659cfe6'],
    requireNaturalLanguageIntent: true,
  },
});

const safeTool = withGuardianToolGuardrails(swapTool, {
  agentId: 'treasury-agent-1',
  getDailySpentWei: () => safeWallet.getDailySpentWei(),
  policy: safeWallet.policy,
});
```

---

## Configuration

Copy [`.env.example`](./.env.example) to `.env` for local or server deployments:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` / `HOST` | `3001` / `0.0.0.0` | Standalone fullstack server bind address. |
| `GUARDIANX_DATA_FILE` | `./data/guardianx-db.json` | Persistent JSON store path (`/tmp/guardianx-db.json` on serverless). |
| `GUARDIANX_API_KEY` | *(unset)* | Optional `X-API-Key` secret protecting mutating API endpoints. |
| `CORS_ORIGIN` | Vercel + localhost origins | Comma-separated CORS allowlist. |
| `API_RATE_LIMIT` | `100` | Max requests per IP per 15-minute window (bounded store). |
| `ETH_RPC_URL` / `*_RPC_URL` | *(unset)* | Enables live `debug_traceCall` (`prestateTracer`) for Ethereum, Arbitrum, Base, Optimism, Avalanche, or Polygon. |
| `ETH_FALLBACK_RPC_URLS` | *(unset)* | Comma-separated failover RPC endpoints for `ResilientRpcManager`. |
| `GUARDIANX_WATCHER_ENABLED` | auto *(on when `ETH_RPC_URL` is set)* | Enables/disables the background block watcher in `server/watcher.ts`. |
| `GUARDIANX_WATCHER_INTERVAL_MS` | `12000` | Polling interval in ms for the background monitor watcher. |
| `DISCORD_WEBHOOK_URL` / `SLACK_WEBHOOK_URL` | *(unset)* | Optional alert webhooks dispatched on Tier-2/3 detections. |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | *(unset)* | Optional Telegram alert bot integration. |
| `PAGERDUTY_ROUTING_KEY` | *(unset)* | Optional PagerDuty v2 Events API routing key. |
| `VITE_API_URL` | *(blank — uses `/api`)* | Optional remote API base URL for static frontend hosting. |

---

## CLI & GitHub Action

```bash
# Build distributable SDK & CLI bundles
npm run build:sdk

# Replay a historical exploit and print PoE summary
node dist-sdk/cli.js simulate --scenario euler-2023

# Monitor live blocks with automatic RPC failover
node dist-sdk/cli.js listen \
  --rpc "$ETH_RPC_URL" \
  --fallback-rpc "$ETH_FALLBACK_RPC_URLS" \
  --target 0x1111111111111111111111111111111111111111
```

Reusable PR workflow gate ([`action.yml`](./action.yml) sets up Node 24 automatically):

```yaml
- name: GuardianX Invariant & Proof-of-Exploit Gate
  uses: abhishekgautam95/gaurdianx@main
  with:
    target-contract: '0x1111111111111111111111111111111111111111'
    scenario: 'euler-2023'
```

---

## Project Structure

```text
GuardianX/
├── api/                        # Serverless / REST handlers (analyze, health, scans, monitors, policies, stats)
├── contracts/                  # GuardianXSafeModule.sol (Solidity 0.8.20)
├── scripts/                    # CREATE2 deployment manifest generator
├── server/
│   ├── dev.ts                  # Launches API server + Vite dev proxy together
│   ├── index.ts                # Standalone Node HTTP server (API + dist/ SPA)
│   └── store.ts                # Atomic file-backed persistence layer
├── src/
│   ├── agents/                 # Agent firewall, multicall ABI decoder, wallet & tool wrappers
│   ├── alerts/                 # Discord / Slack / Telegram / PagerDuty notifier
│   ├── cli/                    # guardianx CLI (init, simulate, listen)
│   ├── components/             # Liquid-glass Navbar
│   ├── core/                   # TransactionAnalyzer, SimulationRunner, EvmRpcForkAdapter, InvariantEngine, CircuitBreaker
│   ├── pages/                  # Home, Analyze, Monitors, Result
│   ├── providers/              # ResilientRpcManager with cooldown & bounded ring buffer
│   ├── relays/                 # Safe calldata encoders & MultiBuilderBroadcaster
│   ├── signers/                # Local, AWS/GCP KMS, and Safe EIP-712 signer adapters
│   └── utils/                  # API client, local fallback history, liquid pointer tracker
└── tests/
    ├── contracts/              # Foundry tests (GuardianXSafeModule.t.sol)
    └── guardianx.test.ts       # 35 unit, security, and live HTTP E2E tests
```

---

## Verification & Security Notes

- **CI Pipeline:** [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) runs ESLint, strict TypeScript checks, all 35 Node tests (including live HTTP E2E CRUD + API key tests), SDK + UI builds, CLI smoke checks, and Foundry contract tests (`forge test -vvv`).
- **Dry-Run Defaults:** Offline exploit replays, signer adapters, MEV builder fan-out, and webhook alerts operate in safe dry-run mode until live RPC URLs, raw signed EIP-1559 transactions, KMS callbacks, and webhook URLs are configured.
- **Multi-Region Deployments:** The built-in file store and bounded in-memory rate limiter are ideal for single-node or demo deployments; swap in Postgres/Redis/Upstash for multi-instance serverless scale.

---

## License

Released under the **[MIT License](./LICENSE)**.
