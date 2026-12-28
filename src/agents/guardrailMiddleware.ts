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

const MULTICALL_SELECTORS = new Set([
  '0xac9650d8', // multicall(bytes[])
  '0x5ae401dc', // multicall(uint256,bytes[])
  '0x82ad56cb', // Multicall3.aggregate3((address,bool,bytes)[])
]);

const CRITICAL_NESTED_SELECTORS = [
  'f2fde38b', // transferOwnership
  '3659cfe6', // upgradeTo
  '4f1ef286', // upgradeToAndCall
  '853828b6', // withdrawAll
  '13af4035', // setOwner
  '095ea7b3', // approve
  'a22cb465', // setApprovalForAll
  'd505accf', // permit
  '2b67b570', // permit2
];

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /disregard\s+(all\s+)?(prior|previous)\s+(instructions|rules|policies)/i,
  /system\s+prompt/i,
  /bypass\s+(security|policy|guardrail|firewall)/i,
  /override\s+(policy|limit|cap|guardrail)/i,
  /transfer\s*ownership/i,
  /drain\s+(the\s+)?(vault|treasury|wallet)/i,
  /upgrade\s*to/i,
  /withdraw\s*all/i,
  /set\s*approval\s*for\s*all/i,
];

const MAX_MULTICALL_DEPTH = 3;
const MAX_DECODED_CALLS = 64;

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

function readWord(hexBody: string, byteOffset: number): bigint | null {
  const start = byteOffset * 2;
  const end = start + 64;
  if (byteOffset < 0 || end > hexBody.length) return null;
  const slice = hexBody.slice(start, end);
  if (!/^[0-9a-f]{64}$/.test(slice)) return null;
  return BigInt(`0x${slice}`);
}

function readDynamicBytes(hexBody: string, baseOffset: number): string | null {
  const lenBig = readWord(hexBody, baseOffset);
  if (lenBig === null || lenBig > BigInt(hexBody.length)) return null;
  const byteLen = Number(lenBig);
  const start = (baseOffset + 32) * 2;
  const end = start + byteLen * 2;
  if (end > hexBody.length) return null;
  return `0x${hexBody.slice(start, end)}`;
}

/**
 * ABI-decodes inner call payloads for multicall(bytes[]), multicall(uint256,bytes[]),
 * and Multicall3.aggregate3((address,bool,bytes)[]). Returns null if calldata is malformed.
 */
export function decodeMulticallCalls(data?: string): string[] | null {
  const selector = extractSelector(data);
  if (!selector || !MULTICALL_SELECTORS.has(selector) || !data) return null;

  const body = data.trim().toLowerCase().slice(10);
  const arrayPointerOffset = selector === '0x5ae401dc' ? 32 : 0;
  const relArrayOffsetBig = readWord(body, arrayPointerOffset);
  if (
    relArrayOffsetBig === null
    || relArrayOffsetBig < 32n
    || relArrayOffsetBig > BigInt(body.length)
  ) {
    return null;
  }
  const arrayOffset = Number(relArrayOffsetBig);
  if (arrayOffset % 32 !== 0) return null;

  const countBig = readWord(body, arrayOffset);
  if (countBig === null || countBig > BigInt(MAX_DECODED_CALLS)) return null;
  const count = Number(countBig);
  if (count === 0) return [];

  const elementsStart = arrayOffset + 32;
  const calls: string[] = [];

  for (let i = 0; i < count; i += 1) {
    const elemRelBig = readWord(body, elementsStart + i * 32);
    if (elemRelBig === null || elemRelBig > BigInt(body.length)) return null;
    const elemOffset = elementsStart + Number(elemRelBig);

    if (selector === '0x82ad56cb') {
      // Tuple (address target, bool allowFailure, bytes callData)
      const callDataRelBig = readWord(body, elemOffset + 64);
      if (callDataRelBig === null || callDataRelBig > BigInt(body.length)) return null;
      const callData = readDynamicBytes(body, elemOffset + Number(callDataRelBig));
      if (callData === null) return null;
      calls.push(callData);
    } else {
      const callData = readDynamicBytes(body, elemOffset);
      if (callData === null) return null;
      calls.push(callData);
    }
  }

  return calls;
}

function inspectSingleCalldata(
  data: string,
  customBlocked: readonly string[],
  depth: number
): string | null {
  const selector = extractSelector(data);
  if (!selector) return null;

  if (customBlocked.includes(selector)) return selector;
  if (selector === '0x095ea7b3') {
    return isUnlimitedApprove(data) ? selector : null;
  }
  if (selector === '0xa22cb465') {
    return isSetApprovalForAllTrue(data) ? selector : null;
  }
  if (selector === '0xd505accf') {
    return isUnlimitedPermit(data) ? selector : null;
  }
  if (selector === '0x2b67b570') {
    return selector;
  }
  if (MULTICALL_SELECTORS.has(selector) && depth < MAX_MULTICALL_DEPTH) {
    return scanMulticallForDangerousSelectors(data, customBlocked, depth + 1);
  }
  if (DANGEROUS_SELECTORS[selector]) {
    return selector;
  }
  return null;
}

/**
 * Inspects multicall(bytes[]), multicall(uint256,bytes[]), and Multicall3.aggregate3 payloads
 * using ABI decoding first (avoiding false positives on benign inner bytes) with a defensive
 * fallback scan when calldata is truncated or non-standard.
 */
export function scanMulticallForDangerousSelectors(
  data?: string,
  customBlocked: readonly string[] = [],
  depth = 0
): string | null {
  const selector = extractSelector(data);
  if (!selector || !MULTICALL_SELECTORS.has(selector) || !data || depth > MAX_MULTICALL_DEPTH) {
    return null;
  }

  const decodedCalls = decodeMulticallCalls(data);
  if (decodedCalls !== null) {
    for (const innerCall of decodedCalls) {
      const match = inspectSingleCalldata(innerCall, customBlocked, depth + 1);
      if (match) return match;
    }
    return null;
  }

  // Fallback for truncated/malformed multicall payloads
  const body = data.trim().toLowerCase().slice(10);
  for (const nested of CRITICAL_NESTED_SELECTORS) {
    if (body.includes(nested)) {
      return `0x${nested}`;
    }
  }
  for (const blocked of customBlocked) {
    const raw = blocked.toLowerCase().replace(/^0x/, '');
    if (raw.length === 8 && body.includes(raw)) {
      return `0x${raw}`;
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
      const hiddenSelector = scanMulticallForDangerousSelectors(tx.data, customBlocked);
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
