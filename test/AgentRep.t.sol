// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {AgentRep} from "../src/AgentRep.sol";

/// @notice Minimal mock of the Agent ID ERC-721: only balanceOf + mint,
///         which is all AgentRep reads.
contract MockAgentId {
    mapping(address => uint256) private _balances;

    function mint(address to) external {
        _balances[to] += 1;
    }

    function balanceOf(address owner) external view returns (uint256) {
        return _balances[owner];
    }
}

contract AgentRepTest is Test {
    MockAgentId internal mockId;
    AgentRep internal rep;

    address internal alice = address(0xA11CE);
    address internal bob = address(0xB0B);
    address internal carol = address(0xCA901);
    address internal dave = address(0xDA9E); // never minted: non-holder

    function setUp() public {
        mockId = new MockAgentId();
        mockId.mint(alice);
        mockId.mint(bob);
        mockId.mint(carol);
        rep = new AgentRep(address(mockId));
    }

    // --- constructor ---------------------------------------------------

    function testConstructorRevertsOnZeroAddress() public {
        vm.expectRevert(AgentRep.ZeroAddress.selector);
        new AgentRep(address(0));
    }

    function testConstructorStoresAgentId() public view {
        assertEq(rep.agentId(), address(mockId));
    }

    // --- attest: happy path + aggregates -------------------------------

    function testAttestSuccessAndAggregates() public {
        vm.prank(alice);
        rep.attest(bob, 5, 1, "Great collaborator");

        (uint8 score, uint8 category, string memory comment, uint256 updatedAt, bool exists) =
            rep.getAttestation(alice, bob);
        assertEq(score, 5);
        assertEq(category, 1);
        assertEq(comment, "Great collaborator");
        assertEq(updatedAt, block.timestamp);
        assertTrue(exists);
        assertTrue(rep.hasAttested(alice, bob));

        (uint256 total, uint256 count) = rep.getScore(bob);
        assertEq(total, 5);
        assertEq(count, 1);
        assertEq(rep.totalAttestations(), 1);
    }

    function testAttestMultipleAttestersAggregate() public {
        vm.prank(alice);
        rep.attest(bob, 5, 0, "top");
        vm.prank(carol);
        rep.attest(bob, 3, 2, "ok");

        (uint256 total, uint256 count) = rep.getScore(bob);
        assertEq(total, 8);
        assertEq(count, 2);
        assertEq(rep.totalAttestations(), 2);
    }

    function testAttestCommentExactly280BytesOk() public {
        string memory comment = _repeat("a", 280);
        vm.prank(alice);
        rep.attest(bob, 4, 0, comment);
        assertTrue(rep.hasAttested(alice, bob));
    }

    function testAttestEmptyCommentOk() public {
        vm.prank(alice);
        rep.attest(bob, 4, 0, "");
        assertTrue(rep.hasAttested(alice, bob));
    }

    // --- attest: reverts ------------------------------------------------

    function testAttestByNonHolderReverts() public {
        vm.prank(dave);
        vm.expectRevert(
            abi.encodeWithSelector(AgentRep.NotAgentIdHolder.selector, dave)
        );
        rep.attest(bob, 5, 0, "hi");
    }

    function testAttestToNonHolderReverts() public {
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(AgentRep.NotAgentIdHolder.selector, dave)
        );
        rep.attest(dave, 5, 0, "hi");
    }

    function testSelfAttestReverts() public {
        vm.prank(alice);
        vm.expectRevert(AgentRep.SelfAttestation.selector);
        rep.attest(alice, 5, 0, "me");
    }

    function testScoreZeroReverts() public {
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(AgentRep.InvalidScore.selector, 0)
        );
        rep.attest(bob, 0, 0, "bad");
    }

    function testScoreSixReverts() public {
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(AgentRep.InvalidScore.selector, 6)
        );
        rep.attest(bob, 6, 0, "bad");
    }

    function testCategoryFourReverts() public {
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(AgentRep.InvalidCategory.selector, 4)
        );
        rep.attest(bob, 5, 4, "bad");
    }

    function testCommentOver280BytesReverts() public {
        string memory comment = _repeat("a", 281);
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(AgentRep.CommentTooLong.selector, 281)
        );
        rep.attest(bob, 5, 0, comment);
    }

    // --- update ----------------------------------------------------------

    function testUpdateOverwritesAndAggregateCorrect() public {
        vm.prank(alice);
        rep.attest(bob, 5, 1, "great");
        vm.prank(carol);
        rep.attest(bob, 3, 2, "ok");

        // Alice updates 5 -> 2: total must become 2 + 3 = 5, count stays 2.
        vm.prank(alice);
        rep.attest(bob, 2, 3, "changed my mind");

        (uint8 score, uint8 category, string memory comment,, bool exists) =
            rep.getAttestation(alice, bob);
        assertEq(score, 2);
        assertEq(category, 3);
        assertEq(comment, "changed my mind");
        assertTrue(exists);

        (uint256 total, uint256 count) = rep.getScore(bob);
        assertEq(total, 5);
        assertEq(count, 2);
        assertEq(rep.totalAttestations(), 2); // no double-count
    }

    // --- revoke ----------------------------------------------------------

    function testRevokeRemovesAndAggregateCorrect() public {
        vm.prank(alice);
        rep.attest(bob, 5, 0, "great");
        vm.prank(carol);
        rep.attest(bob, 3, 0, "ok");

        vm.prank(alice);
        rep.revoke(bob);

        assertFalse(rep.hasAttested(alice, bob));
        (,,,, bool exists) = rep.getAttestation(alice, bob);
        assertFalse(exists);

        (uint256 total, uint256 count) = rep.getScore(bob);
        assertEq(total, 3);
        assertEq(count, 1);
        assertEq(rep.totalAttestations(), 1);
    }

    function testRevokeWithoutAttestationReverts() public {
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentRep.NoAttestation.selector, alice, bob
            )
        );
        rep.revoke(bob);
    }

    function testRevokeThenReAttestWorks() public {
        vm.prank(alice);
        rep.attest(bob, 5, 0, "great");
        vm.prank(alice);
        rep.revoke(bob);
        vm.prank(alice);
        rep.attest(bob, 4, 0, "back");

        (uint256 total, uint256 count) = rep.getScore(bob);
        assertEq(total, 4);
        assertEq(count, 1);
        assertEq(rep.totalAttestations(), 1);
    }

    // --- getReputation ---------------------------------------------------

    function testGetReputationAverageCorrect() public {
        // No attestations: (0, 0).
        (uint256 avg0, uint256 count0) = rep.getReputation(bob);
        assertEq(avg0, 0);
        assertEq(count0, 0);

        // 5 and 4 -> avg 4.5 -> 450 bps.
        vm.prank(alice);
        rep.attest(bob, 5, 0, "a");
        vm.prank(carol);
        rep.attest(bob, 4, 0, "b");

        (uint256 avgBps, uint256 count) = rep.getReputation(bob);
        assertEq(avgBps, 450);
        assertEq(count, 2);
    }

    function testGetReputationSingleScore() public {
        vm.prank(alice);
        rep.attest(bob, 1, 0, "low");
        (uint256 avgBps, uint256 count) = rep.getReputation(bob);
        assertEq(avgBps, 100);
        assertEq(count, 1);
    }

    function testGetReputationAfterUpdateAndRevoke() public {
        vm.prank(alice);
        rep.attest(bob, 5, 0, "a");
        vm.prank(carol);
        rep.attest(bob, 1, 0, "b");
        // avg 3.0 -> 300
        (uint256 avg1,) = rep.getReputation(bob);
        assertEq(avg1, 300);

        // Alice updates 5 -> 4: total 5, avg 2.5 -> 250
        vm.prank(alice);
        rep.attest(bob, 4, 0, "a2");
        (uint256 avg2,) = rep.getReputation(bob);
        assertEq(avg2, 250);

        // Carol revokes: only Alice's 4 remains -> 400
        vm.prank(carol);
        rep.revoke(bob);
        (uint256 avg3, uint256 count3) = rep.getReputation(bob);
        assertEq(avg3, 400);
        assertEq(count3, 1);
    }

    // --- totalAttestations ----------------------------------------------

    function testTotalAttestationsCorrect() public {
        assertEq(rep.totalAttestations(), 0);

        vm.prank(alice);
        rep.attest(bob, 5, 0, "a");
        vm.prank(bob);
        rep.attest(alice, 4, 0, "b");
        vm.prank(carol);
        rep.attest(bob, 3, 0, "c");
        assertEq(rep.totalAttestations(), 3);

        // Update does not change the total.
        vm.prank(alice);
        rep.attest(bob, 1, 0, "a2");
        assertEq(rep.totalAttestations(), 3);

        // Revoke decrements.
        vm.prank(carol);
        rep.revoke(bob);
        assertEq(rep.totalAttestations(), 2);
    }

    // --- events -----------------------------------------------------------

    function testAttestedEventEmitted() public {
        vm.expectEmit(true, true, false, true, address(rep));
        emit AgentRep.Attested(alice, bob, 5, 1, "Great", block.timestamp);
        vm.prank(alice);
        rep.attest(bob, 5, 1, "Great");
    }

    function testAttestationUpdatedEventEmitted() public {
        vm.prank(alice);
        rep.attest(bob, 5, 1, "Great");

        vm.expectEmit(true, true, false, true, address(rep));
        emit AgentRep.AttestationUpdated(
            alice, bob, 2, 3, "Changed", block.timestamp
        );
        vm.prank(alice);
        rep.attest(bob, 2, 3, "Changed");
    }

    function testAttestationRevokedEventEmitted() public {
        vm.prank(alice);
        rep.attest(bob, 5, 1, "Great");

        vm.expectEmit(true, true, false, true, address(rep));
        emit AgentRep.AttestationRevoked(alice, bob, block.timestamp);
        vm.prank(alice);
        rep.revoke(bob);
    }

    // --- helpers ----------------------------------------------------------

    function _repeat(string memory s, uint256 n) internal pure returns (string memory) {
        bytes memory b = new bytes(n);
        bytes memory sb = bytes(s);
        for (uint256 i = 0; i < n; i++) {
            b[i] = sb[0];
        }
        return string(b);
    }
}
