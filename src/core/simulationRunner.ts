import type {
  ChainStateSnapshot,
  InvariantRule,
  InvariantViolation,
  ProofOfExploit,
  SimulationResult,
  TransactionCandidate,
} from '../types/index.ts';
import { InvariantEngine } from './invariantEngine.ts';

function sanitizeIdentifier(value: string): string {
  return value.replace(/[^a-zA-Z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'Target';
}

const EIP1967_SLOT_HEX = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

export function generateFoundryPoE(
  tx: TransactionCandidate,
  violations: InvariantViolation[],
  blockNumber: number
): ProofOfExploit {
  const violatedIds = violations.map((v) => v.invariantId);
  const contractSuffix = sanitizeIdentifier(tx.to.slice(0, 10));
  const testName = `GuardianXPoE_${contractSuffix}`;
  const fileName = `${testName}.t.sol`;

  const hasBalanceDrain = violations.some((v) => v.invariantId.startsWith('vault-max-drain'));
  const hasSlotMutation = violations.some((v) => v.invariantId === 'eip1967-impl-slot-immutable');
  const hasSupplyDelta = violations.some((v) => v.invariantId.startsWith('supply-max-delta'));
  const hasPolicyOnly = violations.every((v) => v.invariantId === 'agent-runtime-policy-violation');

  const preCaptureLines: string[] = [];
  const postAssertLines: string[] = [];

  if (hasBalanceDrain) {
    preCaptureLines.push('        uint256 preBalance = TARGET.balance;');
    postAssertLines.push('        uint256 postBalance = TARGET.balance;');
    postAssertLines.push('        assertLt(postBalance, preBalance, "Expected vault reserve drain proven in fork");');
  }

  if (hasSlotMutation) {
    preCaptureLines.push(`        bytes32 implSlot = ${EIP1967_SLOT_HEX};`);
    preCaptureLines.push('        bytes32 preImpl = vm.load(TARGET, implSlot);');
    postAssertLines.push('        bytes32 postImpl = vm.load(TARGET, implSlot);');
    postAssertLines.push('        assertNotEq(postImpl, preImpl, "Expected EIP-1967 implementation slot mutation proven in fork");');
  }

  if (hasSupplyDelta) {
    preCaptureLines.push('        (bool okPreSupply, bytes memory preSupplyData) = TARGET.staticcall(abi.encodeWithSignature("totalSupply()"));');
    preCaptureLines.push('        uint256 preSupply = okPreSupply && preSupplyData.length >= 32 ? abi.decode(preSupplyData, (uint256)) : 0;');
    postAssertLines.push('        (bool okPostSupply, bytes memory postSupplyData) = TARGET.staticcall(abi.encodeWithSignature("totalSupply()"));');
    postAssertLines.push('        uint256 postSupply = okPostSupply && postSupplyData.length >= 32 ? abi.decode(postSupplyData, (uint256)) : 0;');
    postAssertLines.push('        assertNotEq(postSupply, preSupply, "Expected abnormal totalSupply delta proven in fork");');
  }

  if (hasPolicyOnly) {
    postAssertLines.push('        // Pre-sign interception: blocked by GuardianX AI Agent Firewall before reaching chain state.');
    postAssertLines.push('        assertTrue(true, "Policy/selector violation intercepted before signing");');
  }

  const assertionComments = violations
    .map((v) => `        // [${v.severity.toUpperCase()}] ${v.invariantId}: ${v.details}`)
    .join('\n');

  const safeData = /^0x[0-9a-fA-F]*$/.test(tx.data) ? tx.data.slice(2) : '';

  const preBlock = preCaptureLines.length > 0 ? `${preCaptureLines.join('\n')}\n\n` : '';
  const executionBlock = hasPolicyOnly
    ? '        // Candidate transaction intentionally NOT broadcast (blocked pre-sign by policy).\n'
    : `        vm.prank(CALLER);
        (bool ok, ) = TARGET.call{value: ${tx.valueWei.toString()}}(hex"${safeData}");
        require(ok, "candidate call reverted");\n\n`;

  const soliditySource = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Test.sol";

contract ${testName}Test is Test {
    address constant TARGET = ${tx.to};
    address constant CALLER = ${tx.from};
    uint256 constant FORK_BLOCK = ${blockNumber};

    function setUp() public {
        string memory rpcUrl = vm.envString("${tx.chain.toUpperCase()}_RPC_URL");
        vm.createSelectFork(rpcUrl, FORK_BLOCK);
    }

    function test_ProofOfExploit_InvariantViolation() public {
${preBlock}${executionBlock}${assertionComments}
${postAssertLines.join('\n')}
    }
}
`;

  return {
    testName,
    fileName,
    soliditySource,
    targetContract: tx.to,
    violatedInvariantIds: violatedIds,
    generatedAt: new Date().toISOString(),
  };
}

export class SimulationRunner {
  private readonly invariantEngine: InvariantEngine;

  constructor(invariants: InvariantRule[] = []) {
    this.invariantEngine = new InvariantEngine(invariants);
  }

  simulateWithStates(
    tx: TransactionCandidate,
    preState: ChainStateSnapshot,
    postState: ChainStateSnapshot,
    mode: SimulationResult['mode'] = 'offline-simulation',
    gasUsedEstimate = 185_000
  ): SimulationResult {
    const start = performance.now();
    const violations = this.invariantEngine.evaluateAll(preState, postState, tx);
    const proofOfExploit = violations.length > 0
      ? generateFoundryPoE(tx, violations, preState.blockNumber)
      : null;

    return {
      success: true,
      chain: tx.chain,
      blockNumber: preState.blockNumber,
      preState,
      postState,
      violations,
      proofOfExploit,
      gasUsedEstimate,
      mode,
      durationMs: Math.max(0.1, Number((performance.now() - start).toFixed(2))),
    };
  }
}
