<div align="center">

# GuardianX `v2.2`

### **Autonomous Web3 Circuit Breaker, Proof-of-Exploit (PoE) Fork Simulator & AI Agent Runtime Firewall**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.6_Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Solidity](https://img.shields.io/badge/Solidity-0.8.20_Safe_Module-363636?logo=solidity)](./contracts/GuardianXSafeModule.sol)
[![Tests](https://img.shields.io/badge/Test_Suite-27%2F27_Passing-10B981)](./tests/guardianx.test.ts)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E.svg)](./LICENSE)

*Simulate pending transactions in ephemeral forks, prove state invariant violations deterministically with tailored Foundry `.t.sol` harnesses, intercept prompt-injected AI agent tool calls before signing, and fan out emergency mitigation bundles across private MEV builders.*

</div>

---

## Core Architecture

| Pillar | Capability | Implementation |
| :--- | :--- | :--- |
| **1. Deterministic Proof-of-Exploit (PoE)** | Evaluates state diffs against invariants and generates tailored Foundry `.t.sol` assertions (`assertLt`, `vm.load` + `assertNotEq`, `totalSupply()`). | [`SimulationRunner`](./src/core/simulationRunner.ts) & [`EvmRpcForkAdapter`](./src/core/evmRpcForkAdapter.ts) |
| **2. Multi-Builder Private Circuit Breaker** | Routes Tier-1/2/3 responses (confirmed PoE aligns to `>= 85`) and fans out `eth_sendBundle` calls across **Flashbots**, **Titan Builder**, **Beaverbuild**, and **MEV-Blocker**. | [`ActiveMitigationEngine`](./src/core/circuitBreaker.ts) & [`MultiBuilderBroadcaster`](./src/relays/multiBuilderBroadcaster.ts) |
| **3. Non-Custodial Safe{Wallet} Module** | Solidity `0.8.20` module with 2-step ownership, guardian cooldowns, atomic `pauseAndSweepNative()`, safe ERC-20 `staticcall` sweeps, and `immutable SAFE_TREASURY`. | [`GuardianXSafeModule.sol`](./contracts/GuardianXSafeModule.sol) |
| **4. AI Agent Runtime Firewall** | ABI-accurate checks for `approve()`, `setApprovalForAll(true)`, EIP-2612 `permit()`, Permit2, hidden `multicall` selectors, prompt injection, and 24h rolling spend caps. | [`guardrailMiddleware`](./src/agents/guardrailMiddleware.ts) & [`createGuardianWallet`](./src/agents/createGuardianWallet.ts) |
| **5. Enterprise KMS & RPC Resilience** | `IKeySigner` adapters (`LocalPrivateKeySigner`, `KmsSignerAdapter`, `MultisigSafeSignerAdapter`) + multi-RPC failover with bounded mempool ring buffer. | [`src/signers`](./src/signers/index.ts) & [`ResilientRpcManager`](./src/providers/resilientRpcManager.ts) |

> **Demo / Dry-Run Note:** Offline replay simulations, signer adapters, MEV builder fan-out, and webhook alerts default to deterministic dry-run mode until live RPC URLs, KMS callbacks, `createHttpBundleSubmitter`, and webhook URLs are injected.

---

## Quickstart & Verification

```bash
npm install

# Start Dark Command Center UI (http://localhost:5173)
npm run dev

# Build distributable SDK (dist-sdk/index.js + cli.js + .d.ts)
npm run build:sdk

# Run CLI exploit simulator or live block listener
node dist-sdk/cli.js simulate --scenario euler-2023
node dist-sdk/cli.js listen --rpc "$ETH_RPC_URL" --target 0x1111111111111111111111111111111111111111

# Generate Safe{Wallet} module CREATE2 deployment manifest
npm run deploy:safe-module

# Full verification gate (ESLint, strict TypeScript, 27 tests, SDK + UI build)
npm run lint && npm run typecheck && npm test && npm run build
```

---

## Historical Exploit Replay Benchmarks

Offline replays in [`MockAttackEngine`](./src/core/mockAttackEngine.ts):

| Exploit Scenario | Historical Loss | Violated Invariant | Pre-Attack Reserve | Unprotected | GuardianX Protected |
| :--- | :---: | :--- | :---: | :---: | :---: |
| **Euler Finance Flash-Loan (`2023-03`)** | `$197.0M` | `vault-max-drain-15pct` | `1,000.00 ETH` | `0.00 ETH` | **`1,000.00 ETH`** |
| **Curve Vyper Reentrancy (`2023-07`)** | `$61.7M` | `vault-max-drain-15pct` | `1,000.00 ETH` | `80.00 ETH` | **`1,000.00 ETH`** |
| **EIP-1967 Proxy Hijack (`2024-01`)** | `$28.4M` | `eip1967-impl-slot-immutable` | `1,000.00 ETH` | `0.00 ETH` | **`1,000.00 ETH`** |

---

## Serverless API (Unified with `src/`)

- `GET /api/health` — Engine status, version (`2.2.0`), supported chains, and MEV builder endpoints ([`api/health.ts`](./api/health.ts)).
- `POST /api/analyze` — Shared `TransactionAnalyzer` endpoint supporting `{ chain, txHash, txData, targetContract, naturalLanguageObjective, slippageBps, policy }` or `{ scenario }`, with strict validation, CORS allowlisting, security headers, and rate limiting ([`api/analyze.ts`](./api/analyze.ts)).

---

## CI/CD

- **Repository CI**: [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) runs lint, typecheck, tests, SDK + UI builds, CLI smoke test, and Foundry contract tests (`forge test -vvv`).
- **PR Action**: [`action.yml`](./action.yml)

```yaml
- name: GuardianX Invariant & Proof-of-Exploit Gate
  uses: abhishekgautam95/gaurdianx@v2.2.0
  with:
    target-contract: '0x1111111111111111111111111111111111111111'
    scenario: 'euler-2023'
```

---

## License

Released under the **[MIT License](./LICENSE)**.
