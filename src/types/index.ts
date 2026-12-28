export type SupportedChain =
  | 'ethereum'
  | 'arbitrum'
  | 'base'
  | 'optimism'
  | 'avalanche'
  | 'polygon'
  | 'solana';

export type RiskTier = 1 | 2 | 3;

export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';

export type MitigationAction = 'log' | 'throttle' | 'pause' | 'freezeVault' | 'sweepToSafeTreasury';

export type ReplayScenarioId = 'euler-2023' | 'curve-2023' | 'eip1967-hijack-2024';

export interface ContractTarget {
  name: string;
  address: string;
  maxDrainPercentPerBlock?: number;
  pausedSelector?: string;
}

export interface NetworkConfig {
  chain: SupportedChain;
  rpcUrl: string;
  fallbackRpcUrls?: string[];
  privateRelayUrl?: string;
}

export interface StorageSnapshot {
  [slot: string]: string;
}

export interface AccountStateSnapshot {
  balanceWei: bigint;
  storage?: StorageSnapshot;
  totalSupplyWei?: bigint;
  codeHash?: string;
}

export interface ChainStateSnapshot {
  blockNumber: number;
  timestamp: number;
  accounts: Record<string, AccountStateSnapshot>;
}

export interface TransactionCandidate {
  chain: SupportedChain;
  txHash?: string;
  from: string;
  to: string;
  data: string;
  valueWei: bigint;
  naturalLanguageObjective?: string;
  slippageBps?: number;
}

export interface InvariantViolation {
  invariantId: string;
  description: string;
  target: string;
  severity: Severity;
  details: string;
  preValue?: string;
  postValue?: string;
}

export interface InvariantRule {
  id: string;
  description: string;
  target: string;
  severity?: Severity;
  evaluate: (
    preState: ChainStateSnapshot,
    postState: ChainStateSnapshot,
    tx: TransactionCandidate
  ) => InvariantViolation | null;
}

export interface GuardianXConfig {
  network: NetworkConfig;
  contracts: ContractTarget[];
  invariants: InvariantRule[];
  safeTreasuryAddress?: string;
  tier2Threshold?: number;
  tier3Threshold?: number;
}

export interface ProofOfExploit {
  testName: string;
  fileName: string;
  soliditySource: string;
  targetContract: string;
  violatedInvariantIds: string[];
  generatedAt: string;
}

export interface SimulationResult {
  success: boolean;
  chain: SupportedChain;
  blockNumber: number;
  preState: ChainStateSnapshot;
  postState: ChainStateSnapshot;
  violations: InvariantViolation[];
  proofOfExploit: ProofOfExploit | null;
  gasUsedEstimate: number;
  mode: 'rpc-fork' | 'offline-simulation';
  durationMs: number;
}

export interface RelayBuilderStatus {
  builder: 'Flashbots Protect' | 'Titan Builder' | 'Beaverbuild' | 'MEV-Blocker';
  endpoint: string;
  latencyMs: number;
  status: 'ACCEPTED' | 'FAILED' | 'DRY_RUN';
  bundleId?: string;
  error?: string;
}

export interface MitigationResult {
  riskTier: RiskTier;
  triggered: boolean;
  actions: MitigationAction[];
  bundleHash: string | null;
  relayTelemetry: RelayBuilderStatus[];
  signerType: string;
  reason: string;
  dispatchedAt: string;
}

export interface AgentPolicy {
  maxSlippageBps?: number;
  maxSingleTransferWei?: bigint;
  maxDailySpendWei?: bigint;
  allowedContracts?: string[];
  blockedSelectors?: string[];
  requireNaturalLanguageIntent?: boolean;
}

export interface AgentGuardrailResult {
  allowed: boolean;
  blockedReasons: string[];
  detectedPromptInjection: boolean;
  intentMismatch: boolean;
  dangerousSelector: string | null;
  policyViolations: string[];
}

export interface AnalysisFlag {
  code: string;
  severity: Severity;
  points: number;
  message: string;
}

export interface ReplayBenchmark {
  id: ReplayScenarioId;
  name: string;
  date: string;
  historicalLossUsd: string;
  violatedInvariant: string;
  chain: SupportedChain;
  targetContract: string;
  txHash: string;
  txData: string;
  preReserveEth: string;
  unprotectedPostReserveEth: string;
  protectedReserveEth: string;
  summary: string;
}

export interface AnalysisReport {
  riskScore: number;
  riskTier: RiskTier;
  verdict: string;
  chain: SupportedChain;
  txHash: string | null;
  targetContract: string;
  flags: AnalysisFlag[];
  explanation: string;
  simulation: {
    violatedInvariants: InvariantViolation[];
    proofOfExploit: ProofOfExploit | null;
    mode: SimulationResult['mode'];
    durationMs: number;
  };
  agentFirewall: AgentGuardrailResult;
  mitigation: MitigationResult;
  benchmark?: ReplayBenchmark;
  mode: 'demo' | 'live';
  timestamp: string;
}

export interface AlertPayload {
  severity: Severity;
  title: string;
  summary: string;
  chain: SupportedChain;
  riskScore: number;
  riskTier: RiskTier;
  targetContract: string;
  bundleHash?: string | null;
  flags: string[];
  timestamp: string;
}
