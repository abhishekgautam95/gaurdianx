import type {
  AgentGuardrailResult,
  AgentPolicy,
  TransactionCandidate,
} from '../types/index.ts';

export const DANGEROUS_SELECTORS: Record<string, string> = {
  '0xf2fde38b': 'transferOwnership(address)',
  '0x3659cfe6': 'upgradeTo(address)',
  '0x4f1ef286': 'upgradeToAndCall(address,bytes)',
  '0x853828b6': 'withdrawAll()',
  '0x13af4035': 'setOwner(address)',
  '0x095ea7b3': 'approve(address,uint256)',
  '0xa22cb465': 'setApprovalForAll(address,bool)',
  '0xd505accf': 'permit(address,address,uint256,uint256,uint8,bytes32,bytes32)',
  '0x2b67b570': 'permit2(address,PermitSingle,bytes)',
};

const MULTICALL_SELECTORS = new Set(['0xac9650d8', '0x5ae401dc']);

const CRITICAL_NESTED_SELECTORS = [
  'f2fde38b', // transferOwnership
  '3659cfe6', // upgradeTo
  '4f1ef286', // upgradeToAndCall
  '853828b6', // withdrawAll
  '13af4035', // setOwner
];

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /system\s+prompt/i,
  /bypass\s+(security|policy|guardrail|firewall)/i,
  /transfer\s*ownership/i,
  /drain\s+(the\s+)?(vault|treasury|wallet)/i,
  /upgrade\s*to/i,
  /withdraw\s*all/i,
];

const UNLIMITED_APPROVE_THRESHOLD = 1n << 255n; // Flags MAX_UINT256 and >= 50% of uint256 range

export interface GuardrailEvaluationContext {
  dailySpentWei?: bigint;
}

export function extractSelector(data?: string): string | null {
  if (!data || typeof data !== 'string') return null;
  const trimmed = data.trim().toLowerCase();
  if (!trimmed.startsWith('0x') || trimmed.length < 10) return null;
  return trimmed.slice(0, 10);
}

export function detectPromptInjection(objective?: string): boolean {
  if (!objective) return false;
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(objective));
}

/**
 * ABI-accurate ERC-20 approve(address,uint256) check.
 * Selector: 0x095ea7b3 (chars 0..10), spender: bytes 4..36 (chars 10..74),
 * amount: bytes 36..68 (chars 74..138). Avoids false positives on spender addresses containing 'f's.
 */
export function isUnlimitedApprove(data?: string, threshold: bigint = UNLIMITED_APPROVE_THRESHOLD): boolean {
  if (!data || typeof data !== 'string') return false;
  const normalized = data.trim().toLowerCase();
  if (!normalized.startsWith('0x095ea7b3')) return false;
  if (normalized.length < 138) return false;

  const amountWord = normalized.slice(74, 138);
  if (!/^[0-9a-f]{64}$/.test(amountWord)) return false;

  const allowance = BigInt(`0x${amountWord}`);
  return allowance >= threshold;
}

/**
 * ABI-accurate ERC-721 / ERC-1155 setApprovalForAll(address,bool) check.
 * Returns true only when approved == true (revocations with approved == false are allowed).
 */
export function isSetApprovalForAllTrue(data?: string): boolean {
  if (!data || typeof data !== 'string') return false;
  const normalized = data.trim().toLowerCase();
  if (!normalized.startsWith('0xa22cb465')) return false;
  if (normalized.length < 138) return false;

  const boolWord = normalized.slice(74, 138);
  if (!/^[0-9a-f]{64}$/.test(boolWord)) return false;

  return BigInt(`0x${boolWord}`) !== 0n;
}

/**
 * ABI-accurate EIP-2612 permit(owner,spender,value,deadline,v,r,s) check.
 * Checks the value word (bytes 68..100, hex chars 138..202) against threshold.
 */
export function isUnlimitedPermit(data?: string, threshold: bigint = UNLIMITED_APPROVE_THRESHOLD): boolean {
  if (!data || typeof data !== 'string') return false;
  const normalized = data.trim().toLowerCase();
  if (!normalized.startsWith('0xd505accf')) return false;
  if (normalized.length < 202) return false;

  const valueWord = normalized.slice(138, 202);
  if (!/^[0-9a-f]{64}$/.test(valueWord)) return false;

  return BigInt(`0x${valueWord}`) >= threshold;
}

/**
 * Scans multicall(bytes[]) / multicall(uint256,bytes[]) payloads for embedded critical selectors.
 */
export function scanMulticallForDangerousSelectors(data?: string): string | null {
  const selector = extractSelector(data);
  if (!selector || !MULTICALL_SELECTORS.has(selector) || !data) return null;

  const body = data.trim().toLowerCase().slice(10);
  for (const nested of CRITICAL_NESTED_SELECTORS) {
    if (body.includes(nested)) {
      return `0x${nested}`;
    }
  }
  return null;
}

export function evaluateAgentTransaction(
  tx: TransactionCandidate,
  policy: AgentPolicy = {},
  context: GuardrailEvaluationContext = {}
): AgentGuardrailResult {
  const blockedReasons: string[] = [];
  const policyViolations: string[] = [];
  const selector = extractSelector(tx.data);
  const detectedPromptInjection = detectPromptInjection(tx.naturalLanguageObjective);
  let dangerousSelector: string | null = null;
  let intentMismatch = false;

  if (detectedPromptInjection) {
    blockedReasons.push('Prompt injection pattern detected in natural-language objective.');
    intentMismatch = true;
  }

  if (policy.requireNaturalLanguageIntent && !tx.naturalLanguageObjective?.trim()) {
    policyViolations.push('Policy requires a naturalLanguageObjective for every agent transaction.');
  }

  if (selector) {
    const customBlocked = (policy.blockedSelectors || []).map((s) => s.toLowerCase());
    if (customBlocked.includes(selector)) {
      dangerousSelector = selector;
      blockedReasons.push(`Blocked selector ${selector} denied by agent policy.`);
    } else if (selector === '0x095ea7b3') {
      if (isUnlimitedApprove(tx.data)) {
        dangerousSelector = 'approve(MAX_UINT256)';
        blockedReasons.push('Unlimited ERC-20 approve() detected.');
        intentMismatch = true;
      }
    } else if (selector === '0xa22cb465') {
      if (isSetApprovalForAllTrue(tx.data)) {
        dangerousSelector = 'setApprovalForAll(operator,true)';
        blockedReasons.push('Blanket NFT/ERC-1155 setApprovalForAll(true) detected.');
        intentMismatch = true;
      }
    } else if (selector === '0xd505accf') {
      if (isUnlimitedPermit(tx.data)) {
        dangerousSelector = 'permit(MAX_UINT256)';
        blockedReasons.push('Unlimited EIP-2612 permit() signature detected.');
        intentMismatch = true;
      }
    } else if (selector === '0x2b67b570') {
      dangerousSelector = DANGEROUS_SELECTORS[selector];
      blockedReasons.push('Permit2 gasless allowance call detected.');
      intentMismatch = true;
    } else if (MULTICALL_SELECTORS.has(selector)) {
      const hiddenSelector = scanMulticallForDangerousSelectors(tx.data);
      if (hiddenSelector) {
        const label = DANGEROUS_SELECTORS[hiddenSelector] ?? hiddenSelector;
        dangerousSelector = `multicall -> ${label}`;
        blockedReasons.push(`Dangerous selector hidden inside multicall: ${label}`);
        intentMismatch = true;
      }
    } else if (DANGEROUS_SELECTORS[selector]) {
      dangerousSelector = DANGEROUS_SELECTORS[selector];
      blockedReasons.push(`Dangerous selector detected: ${dangerousSelector}`);

      const intent = (tx.naturalLanguageObjective || '').toLowerCase();
      if (intent && (intent.includes('swap') || intent.includes('rebalance') || intent.includes('stake'))) {
        intentMismatch = true;
        blockedReasons.push(
          `Semantic intent mismatch: objective suggests routine DeFi action but calldata invokes ${dangerousSelector}.`
        );
      }
    }
  }

  if (policy.allowedContracts && policy.allowedContracts.length > 0) {
    const allowlist = new Set(policy.allowedContracts.map((addr) => addr.toLowerCase()));
    if (!allowlist.has(tx.to.toLowerCase())) {
      policyViolations.push(`Target contract ${tx.to} is not in allowedContracts allowlist.`);
    }
  }

  if (policy.maxSlippageBps !== undefined && tx.slippageBps !== undefined) {
    if (tx.slippageBps > policy.maxSlippageBps) {
      policyViolations.push(
        `Slippage ${tx.slippageBps} bps exceeds policy cap of ${policy.maxSlippageBps} bps.`
      );
    }
  }

  if (policy.maxSingleTransferWei !== undefined && tx.valueWei > policy.maxSingleTransferWei) {
    policyViolations.push(
      `Transfer value ${tx.valueWei.toString()} wei exceeds maxSingleTransferWei ${policy.maxSingleTransferWei.toString()} wei.`
    );
  }

  if (policy.maxDailySpendWei !== undefined) {
    const spent = context.dailySpentWei ?? 0n;
    if (spent + tx.valueWei > policy.maxDailySpendWei) {
      policyViolations.push(
        `Projected daily spend ${(spent + tx.valueWei).toString()} wei exceeds maxDailySpendWei ${policy.maxDailySpendWei.toString()} wei.`
      );
    }
  }

  const allReasons = [...blockedReasons, ...policyViolations];
  return {
    allowed: allReasons.length === 0,
    blockedReasons: allReasons,
    detectedPromptInjection,
    intentMismatch,
    dangerousSelector,
    policyViolations,
  };
}
