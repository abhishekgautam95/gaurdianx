// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface ISafeAvatar {
    enum Operation {
        Call,
        DelegateCall
    }

    function execTransactionFromModule(
        address to,
        uint256 value,
        bytes calldata data,
        Operation operation
    ) external returns (bool success);
}

interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 value) external returns (bool);
}

/**
 * @title GuardianXSafeModule
 * @notice Non-custodial Safe{Wallet} module restricting emergency operators to:
 *         1. Calling pause() (0x8456cb59) or freezeVault() (0xe9aa774f) on registered contracts.
 *         2. Sweeping native ETH or ERC-20 tokens strictly to the immutable SAFE_TREASURY.
 *         3. Per-action guardian cooldowns, atomic pause-and-sweep, and cancelable 2-step ownership transfer.
 *         Zero arbitrary calldata or DelegateCall operations are permitted.
 */
contract GuardianXSafeModule {
    bytes4 public constant SELECTOR_PAUSE = 0x8456cb59; // pause()
    bytes4 public constant SELECTOR_FREEZE_VAULT = 0xe9aa774f; // freezeVault()
    uint256 public constant MAX_COOLDOWN_SECONDS = 7 days;

    address public immutable AVATAR;
    address public immutable SAFE_TREASURY;
    address public owner;
    address public pendingOwner;
    uint256 public actionCooldownSeconds;

    mapping(address => bool) public isGuardian;
    mapping(address => bool) public isProtectedTarget;
    mapping(address => mapping(bytes4 => uint256)) public lastActionAt;
    mapping(address => uint256) public lastSweepAt;

    event GuardianUpdated(address indexed guardian, bool enabled);
    event TargetUpdated(address indexed target, bool enabled);
    event ActionCooldownUpdated(uint256 previousCooldown, uint256 newCooldown);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferCancelled(address indexed previousOwner, address indexed cancelledPendingOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event EmergencyActionExecuted(address indexed target, bytes4 indexed selector, address indexed caller);
    event NativeSweptToTreasury(uint256 amount, address indexed caller);
    event ERC20SweptToTreasury(address indexed token, uint256 amount, address indexed caller);

    error Unauthorized();
    error ZeroAddress();
    error ZeroAmount();
    error ZeroBalance();
    error InsufficientBalance(uint256 available, uint256 requested);
    error TargetNotProtected();
    error InvalidSelector();
    error InvalidCooldown(uint256 provided, uint256 maxAllowed);
    error CooldownActive(uint256 availableAt);
    error TokenBalanceReadFailed();
    error ExecutionFailed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier onlyGuardianOrOwner() {
        if (!isGuardian[msg.sender] && msg.sender != owner) revert Unauthorized();
        _;
    }

    constructor(address _avatar, address _safeTreasury, address _owner, address _initialGuardian) {
        if (_avatar == address(0) || _safeTreasury == address(0) || _owner == address(0)) {
            revert ZeroAddress();
        }
        AVATAR = _avatar;
        SAFE_TREASURY = _safeTreasury;
        owner = _owner;

        if (_initialGuardian != address(0)) {
            isGuardian[_initialGuardian] = true;
            emit GuardianUpdated(_initialGuardian, true);
        }
    }

    // -------------------------------------------------------------------------
    // Governance (Owner)
    // -------------------------------------------------------------------------

    function setGuardian(address guardian, bool enabled) external onlyOwner {
        if (guardian == address(0)) revert ZeroAddress();
        isGuardian[guardian] = enabled;
        emit GuardianUpdated(guardian, enabled);
    }

    function setProtectedTarget(address target, bool enabled) external onlyOwner {
        if (target == address(0)) revert ZeroAddress();
        isProtectedTarget[target] = enabled;
        emit TargetUpdated(target, enabled);
    }

    function setActionCooldown(uint256 newCooldownSeconds) external onlyOwner {
        if (newCooldownSeconds > MAX_COOLDOWN_SECONDS) {
            revert InvalidCooldown(newCooldownSeconds, MAX_COOLDOWN_SECONDS);
        }
        emit ActionCooldownUpdated(actionCooldownSeconds, newCooldownSeconds);
        actionCooldownSeconds = newCooldownSeconds;
    }

    /// @notice Step 1 of 2-step ownership transfer.
    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    /// @notice Cancels a pending ownership transfer.
    function cancelOwnershipTransfer() external onlyOwner {
        address cancelled = pendingOwner;
        pendingOwner = address(0);
        emit OwnershipTransferCancelled(owner, cancelled);
    }

    /// @notice Step 2 of 2-step ownership transfer.
    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert Unauthorized();
        address previousOwner = owner;
        owner = pendingOwner;
        pendingOwner = address(0);
        emit OwnershipTransferred(previousOwner, owner);
    }

    // -------------------------------------------------------------------------
    // Emergency Circuit Breaker Actions (Guardian or Owner)
    // -------------------------------------------------------------------------

    function triggerEmergencyPause(address target) external onlyGuardianOrOwner {
        _executeAllowlisted(target, SELECTOR_PAUSE);
    }

    function triggerFreezeVault(address target) external onlyGuardianOrOwner {
        _executeAllowlisted(target, SELECTOR_FREEZE_VAULT);
    }

    function triggerSelector(address target, bytes4 selector) external onlyGuardianOrOwner {
        if (selector != SELECTOR_PAUSE && selector != SELECTOR_FREEZE_VAULT) {
            revert InvalidSelector();
        }
        _executeAllowlisted(target, selector);
    }

    /// @notice Atomically pauses a protected target and sweeps native ETH to SAFE_TREASURY.
    function pauseAndSweepNative(address target, uint256 amount) external onlyGuardianOrOwner {
        _executeAllowlisted(target, SELECTOR_PAUSE);
        _sweepNative(amount);
    }

    function sweepNativeToSafeTreasury(uint256 amount) external onlyGuardianOrOwner {
        _sweepNative(amount);
    }

    /// @notice Sweeps full ERC-20 balance held by AVATAR to immutable SAFE_TREASURY.
    ///         Uses staticcall for balanceOf validation and raw transfer calldata so
    ///         non-standard tokens (e.g. USDT not returning bool) work safely via Safe.
    function sweepERC20ToSafeTreasury(address token) external onlyGuardianOrOwner {
        if (token == address(0)) revert ZeroAddress();
        _enforceSweepCooldown(token);

        (bool okRead, bytes memory ret) = token.staticcall(
            abi.encodeWithSelector(IERC20Minimal.balanceOf.selector, AVATAR)
        );
        if (!okRead || ret.length < 32) revert TokenBalanceReadFailed();

        uint256 balance = abi.decode(ret, (uint256));
        if (balance == 0) revert ZeroBalance();

        lastSweepAt[token] = block.timestamp;

        bytes memory data = abi.encodeWithSelector(
            IERC20Minimal.transfer.selector,
            SAFE_TREASURY,
            balance
        );
        bool ok = ISafeAvatar(AVATAR).execTransactionFromModule(
            token,
            0,
            data,
            ISafeAvatar.Operation.Call
        );
        if (!ok) revert ExecutionFailed();
        emit ERC20SweptToTreasury(token, balance, msg.sender);
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _enforceSweepCooldown(address asset) internal view {
        if (msg.sender != owner && actionCooldownSeconds > 0) {
            uint256 last = lastSweepAt[asset];
            if (last != 0 && block.timestamp < last + actionCooldownSeconds) {
                revert CooldownActive(last + actionCooldownSeconds);
            }
        }
    }

    function _executeAllowlisted(address target, bytes4 selector) internal {
        if (!isProtectedTarget[target]) revert TargetNotProtected();

        if (msg.sender != owner && actionCooldownSeconds > 0) {
            uint256 last = lastActionAt[target][selector];
            if (last != 0 && block.timestamp < last + actionCooldownSeconds) {
                revert CooldownActive(last + actionCooldownSeconds);
            }
        }

        lastActionAt[target][selector] = block.timestamp;

        bool ok = ISafeAvatar(AVATAR).execTransactionFromModule(
            target,
            0,
            abi.encodeWithSelector(selector),
            ISafeAvatar.Operation.Call
        );
        if (!ok) revert ExecutionFailed();
        emit EmergencyActionExecuted(target, selector, msg.sender);
    }

    function _sweepNative(uint256 amount) internal {
        if (amount == 0) revert ZeroAmount();
        _enforceSweepCooldown(address(0));
        uint256 available = AVATAR.balance;
        if (available < amount) revert InsufficientBalance(available, amount);

        lastSweepAt[address(0)] = block.timestamp;

        bool ok = ISafeAvatar(AVATAR).execTransactionFromModule(
            SAFE_TREASURY,
            amount,
            "",
            ISafeAvatar.Operation.Call
        );
        if (!ok) revert ExecutionFailed();
        emit NativeSweptToTreasury(amount, msg.sender);
    }
}
