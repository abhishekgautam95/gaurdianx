import type {
  ChainStateSnapshot,
  InvariantRule,
  ReplayBenchmark,
  ReplayScenarioId,
  SimulationResult,
  TransactionCandidate,
} from '../types/index.ts';
import { BuiltInInvariants } from './invariantEngine.ts';
import { SimulationRunner } from './simulationRunner.ts';

export const EIP1967_IMPL_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

const ONE_THOUSAND_ETH = 1_000n * 10n ** 18n;
const EIGHTY_ETH = 80n * 10n ** 18n;

export const REPLAY_BENCHMARKS: readonly ReplayBenchmark[] = [
  {
    id: 'euler-2023',
    name: 'Euler Finance Flash-Loan',
    date: '2023-03',
    historicalLossUsd: '$197.0M',
    violatedInvariant: 'vault-max-drain-15pct',
    chain: 'ethereum',
    targetContract: '0x27182842E098f60e3D576794A5bFFb0777E025d3',
    txHash: '0xc310a0affe2169d1f6feec1c63dbc7f7c62a887fa48795d327d4d2da2d6b111d',
    txData: '0x853828b60000000000000000000000000000000000000000000000000000000000000001',
    preReserveEth: '1,000.00 ETH',
    unprotectedPostReserveEth: '0.00 ETH',
    protectedReserveEth: '1,000.00 ETH',
    summary: 'Simulated donateToReserves + liquidate flash-loan sequence draining 100% of vault reserves.',
  },
  {
    id: 'curve-2023',
    name: 'Curve Vyper Reentrancy',
    date: '2023-07',
    historicalLossUsd: '$61.7M',
    violatedInvariant: 'vault-max-drain-15pct',
    chain: 'ethereum',
    targetContract: '0x9848482da3Ee3076165ce6497eDA906E66bB85C5',
    txHash: '0xa84aa065ce61dbb1eb50ab6ae67fc31a9da50dd2c74eefd561661bfce2f1620c',
    txData: '0x1a4d01d20000000000000000000000000000000000000000000000000000000000000001',
    preReserveEth: '1,000.00 ETH',
    unprotectedPostReserveEth: '80.00 ETH',
    protectedReserveEth: '1,000.00 ETH',
    summary: 'Replayed Vyper compiler reentrancy lock failure draining 92% of pool liquidity.',
  },
  {
    id: 'eip1967-hijack-2024',
    name: 'EIP-1967 Proxy Hijack',
    date: '2024-01',
    historicalLossUsd: '$28.4M',
    violatedInvariant: 'eip1967-impl-slot-immutable',
    chain: 'ethereum',
    targetContract: '0x1111111111111111111111111111111111111111',
    txHash: '0x4f3e2d1c0b9a8f7e6d5c4b3a29182736455463728190a1b2c3d4e5f60718293a',
    txData: '0x3659cfe6000000000000000000000000deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
    preReserveEth: '1,000.00 ETH',
    unprotectedPostReserveEth: '0.00 ETH',
    protectedReserveEth: '1,000.00 ETH',
    summary: 'Detected unauthorized upgradeTo() mutating EIP-1967 implementation storage slot.',
  },
];

export interface ReplayExecutionResult {
  benchmark: ReplayBenchmark;
  transaction: TransactionCandidate;
  simulation: SimulationResult;
}

export class MockAttackEngine {
  listBenchmarks(): readonly ReplayBenchmark[] {
    return REPLAY_BENCHMARKS;
  }

  replayScenario(scenarioId: ReplayScenarioId): ReplayExecutionResult {
    const benchmark = REPLAY_BENCHMARKS.find((item) => item.id === scenarioId);
    if (!benchmark) {
      throw new Error(`Unknown replay scenario: ${scenarioId}`);
    }

    const tx: TransactionCandidate = {
      chain: benchmark.chain,
      txHash: benchmark.txHash,
      from: '0xdead00000000000000000000000000000000beef',
      to: benchmark.targetContract,
      data: benchmark.txData,
      valueWei: 0n,
      naturalLanguageObjective: `Replay historical exploit: ${benchmark.name}`,
    };

    let preState: ChainStateSnapshot;
    let postState: ChainStateSnapshot;
    let invariants: InvariantRule[];

    if (scenarioId === 'euler-2023') {
      preState = {
        blockNumber: 16817996,
        timestamp: 1678694400000,
        accounts: { [benchmark.targetContract]: { balanceWei: ONE_THOUSAND_ETH } },
      };
      postState = {
        blockNumber: 16817996,
        timestamp: 1678694400000,
        accounts: { [benchmark.targetContract]: { balanceWei: 0n } },
      };
      invariants = [BuiltInInvariants.maxBalanceDrainPercentage(benchmark.targetContract, 15)];
    } else if (scenarioId === 'curve-2023') {
      preState = {
        blockNumber: 17806055,
        timestamp: 1690725600000,
        accounts: { [benchmark.targetContract]: { balanceWei: ONE_THOUSAND_ETH } },
      };
      postState = {
        blockNumber: 17806055,
        timestamp: 1690725600000,
        accounts: { [benchmark.targetContract]: { balanceWei: EIGHTY_ETH } },
      };
      invariants = [BuiltInInvariants.maxBalanceDrainPercentage(benchmark.targetContract, 15)];
    } else {
      preState = {
        blockNumber: 19012345,
        timestamp: 1705276800000,
        accounts: {
          [benchmark.targetContract]: {
            balanceWei: ONE_THOUSAND_ETH,
            storage: {
              [EIP1967_IMPL_SLOT]: '0x000000000000000000000000aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            },
          },
        },
      };
      postState = {
        blockNumber: 19012345,
        timestamp: 1705276800000,
        accounts: {
          [benchmark.targetContract]: {
            balanceWei: 0n,
            storage: {
              [EIP1967_IMPL_SLOT]: '0x000000000000000000000000deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
            },
          },
        },
      };
      invariants = [
        BuiltInInvariants.immutableStorageSlot(benchmark.targetContract, EIP1967_IMPL_SLOT),
        BuiltInInvariants.maxBalanceDrainPercentage(benchmark.targetContract, 15),
      ];
    }

    const runner = new SimulationRunner(invariants);
    const simulation = runner.simulateWithStates(tx, preState, postState, 'offline-simulation', 420_000);

    return {
      benchmark,
      transaction: tx,
      simulation,
    };
  }
}
