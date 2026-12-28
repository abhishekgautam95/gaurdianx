// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../../contracts/GuardianXSafeModule.sol";

contract MockSafeAvatar is ISafeAvatar {
    address public lastTo;
    uint256 public lastValue;
    bytes public lastData;
    Operation public lastOperation;
    uint256 public callCount;

    receive() external payable {}

    function execTransactionFromModule(
        address to,
        uint256 value,
        bytes calldata data,
        Operation operation
    ) external returns (bool) {
        lastTo = to;
        lastValue = value;
        lastData = data;
        lastOperation = operation;
        callCount += 1;

        if (data.length > 0) {
            (bool ok, ) = to.call{value: value}(data);
            return ok;
        }
        return true;
    }
}

contract MockStandardERC20 {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "insufficient");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract MockNonBoolERC20 {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    /// @notice Mimics USDT: returns no boolean value
    function transfer(address to, uint256 amount) external {
        require(balanceOf[msg.sender] >= amount, "insufficient");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
    }
}

contract GuardianXSafeModuleTest is Test {
    MockSafeAvatar avatar;
    GuardianXSafeModule module;
    MockStandardERC20 stdToken;
    MockNonBoolERC20 usdtStyleToken;

    address owner = address(0xA11CE);
    address newOwner = address(0xA11CF);
    address guardian = address(0xB0B);
    address attacker = address(0xDEAD);
    address treasury = address(0xCAFE);
    address vault = address(0x1111);

    function setUp() public {
        avatar = new MockSafeAvatar();
        vm.deal(address(avatar), 10 ether);
        module = new GuardianXSafeModule(address(avatar), treasury, owner, guardian);
        stdToken = new MockStandardERC20();
        usdtStyleToken = new MockNonBoolERC20();

        vm.prank(owner);
        module.setProtectedTarget(vault, true);
    }

    function test_GuardianCanPauseProtectedTarget() public {
        vm.prank(guardian);
        module.triggerEmergencyPause(vault);

        assertEq(avatar.lastTo(), vault);
        assertEq(avatar.lastValue(), 0);
        assertEq(uint256(avatar.lastOperation()), uint256(ISafeAvatar.Operation.Call));
        assertEq(bytes4(avatar.lastData()), module.SELECTOR_PAUSE());
    }

    function test_UnauthorizedCallerReverts() public {
        vm.prank(attacker);
        vm.expectRevert(GuardianXSafeModule.Unauthorized.selector);
        module.triggerEmergencyPause(vault);
    }

    function test_UnregisteredTargetReverts() public {
        vm.prank(guardian);
        vm.expectRevert(GuardianXSafeModule.TargetNotProtected.selector);
        module.triggerFreezeVault(address(0x9999));
    }

    function test_DisallowedSelectorReverts() public {
        vm.prank(guardian);
        vm.expectRevert(GuardianXSafeModule.InvalidSelector.selector);
        module.triggerSelector(vault, bytes4(0xf2fde38b)); // transferOwnership
    }

    function test_SweepNativeAlwaysGoesToImmutableTreasury() public {
        vm.prank(guardian);
        module.sweepNativeToSafeTreasury(5 ether);

        assertEq(avatar.lastTo(), treasury);
        assertEq(avatar.lastValue(), 5 ether);
    }

    function test_SweepNativeRejectsZeroAndExcessAmount() public {
        vm.prank(guardian);
        vm.expectRevert(GuardianXSafeModule.ZeroAmount.selector);
        module.sweepNativeToSafeTreasury(0);

        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(GuardianXSafeModule.InsufficientBalance.selector, 10 ether, 20 ether));
        module.sweepNativeToSafeTreasury(20 ether);
    }

    function test_AtomicPauseAndSweepNative() public {
        vm.prank(guardian);
        module.pauseAndSweepNative(vault, 4 ether);

        assertEq(avatar.callCount(), 2);
        assertEq(avatar.lastTo(), treasury);
        assertEq(avatar.lastValue(), 4 ether);
    }

    function test_TwoStepOwnershipTransfer() public {
        vm.prank(owner);
        module.transferOwnership(newOwner);
        assertEq(module.owner(), owner);
        assertEq(module.pendingOwner(), newOwner);

        vm.prank(attacker);
        vm.expectRevert(GuardianXSafeModule.Unauthorized.selector);
        module.acceptOwnership();

        vm.prank(newOwner);
        module.acceptOwnership();
        assertEq(module.owner(), newOwner);
        assertEq(module.pendingOwner(), address(0));
    }

    function test_CancelOwnershipTransfer() public {
        vm.prank(owner);
        module.transferOwnership(newOwner);
        assertEq(module.pendingOwner(), newOwner);

        vm.prank(owner);
        module.cancelOwnershipTransfer();
        assertEq(module.pendingOwner(), address(0));

        vm.prank(newOwner);
        vm.expectRevert(GuardianXSafeModule.Unauthorized.selector);
        module.acceptOwnership();
    }

    function test_GuardianCooldownEnforcedPerActionAndOwnerBypasses() public {
        vm.warp(1_000_000);
        vm.prank(owner);
        module.setActionCooldown(1 hours);

        vm.prank(guardian);
        module.triggerEmergencyPause(vault);

        // Same selector blocked during cooldown
        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(GuardianXSafeModule.CooldownActive.selector, 1_000_000 + 1 hours));
        module.triggerEmergencyPause(vault);

        // Different emergency selector (freezeVault) stays available
        vm.prank(guardian);
        module.triggerFreezeVault(vault);

        // Owner can bypass cooldown during emergencies
        vm.prank(owner);
        module.triggerEmergencyPause(vault);

        // After cooldown elapses, guardian succeeds again
        vm.warp(1_000_000 + 1 hours + 1);
        vm.prank(guardian);
        module.triggerEmergencyPause(vault);
    }

    function test_SweepCooldownEnforcedForGuardian() public {
        vm.warp(2_000_000);
        vm.prank(owner);
        module.setActionCooldown(30 minutes);

        vm.prank(guardian);
        module.sweepNativeToSafeTreasury(1 ether);

        vm.prank(guardian);
        vm.expectRevert(abi.encodeWithSelector(GuardianXSafeModule.CooldownActive.selector, 2_000_000 + 30 minutes));
        module.sweepNativeToSafeTreasury(1 ether);

        vm.prank(owner);
        module.sweepNativeToSafeTreasury(1 ether);
    }

    function test_VerifiedFreezeVaultSelector() public view {
        assertEq(module.SELECTOR_PAUSE(), bytes4(0x8456cb59));
        assertEq(module.SELECTOR_FREEZE_VAULT(), bytes4(0xe9aa774f));
    }

    function testFuzz_ArbitraryDisallowedSelectorReverts(bytes4 selector) public {
        vm.assume(selector != module.SELECTOR_PAUSE() && selector != module.SELECTOR_FREEZE_VAULT());
        vm.prank(guardian);
        vm.expectRevert(GuardianXSafeModule.InvalidSelector.selector);
        module.triggerSelector(vault, selector);
    }

    function testFuzz_SweepNativeWithinBalanceSucceeds(uint96 amount) public {
        vm.assume(amount > 0 && amount <= 10 ether);
        vm.prank(guardian);
        module.sweepNativeToSafeTreasury(amount);
        assertEq(avatar.lastTo(), treasury);
        assertEq(avatar.lastValue(), amount);
    }

    function testFuzz_SweepNativeAboveBalanceReverts(uint256 amount) public {
        vm.assume(amount > 10 ether);
        vm.prank(guardian);
        vm.expectRevert(
            abi.encodeWithSelector(GuardianXSafeModule.InsufficientBalance.selector, 10 ether, amount)
        );
        module.sweepNativeToSafeTreasury(amount);
    }

    function testFuzz_PerSelectorCooldownEnforced(uint32 warpDelta) public {
        vm.assume(warpDelta < 1 hours);
        vm.warp(1_000_000);
        vm.prank(owner);
        module.setActionCooldown(1 hours);

        vm.prank(guardian);
        module.triggerEmergencyPause(vault);

        vm.warp(1_000_000 + warpDelta);
        vm.prank(guardian);
        vm.expectRevert(
            abi.encodeWithSelector(GuardianXSafeModule.CooldownActive.selector, 1_000_000 + 1 hours)
        );
        module.triggerEmergencyPause(vault);
    }

    function test_SweepStandardAndNonBoolERC20() public {
        vm.prank(guardian);
        vm.expectRevert(GuardianXSafeModule.ZeroBalance.selector);
        module.sweepERC20ToSafeTreasury(address(stdToken));

        stdToken.mint(address(avatar), 500e18);
        vm.prank(guardian);
        module.sweepERC20ToSafeTreasury(address(stdToken));
        assertEq(stdToken.balanceOf(treasury), 500e18);
        assertEq(stdToken.balanceOf(address(avatar)), 0);

        usdtStyleToken.mint(address(avatar), 250e6);
        vm.prank(guardian);
        module.sweepERC20ToSafeTreasury(address(usdtStyleToken));
        assertEq(usdtStyleToken.balanceOf(treasury), 250e6);
        assertEq(usdtStyleToken.balanceOf(address(avatar)), 0);
    }
}
