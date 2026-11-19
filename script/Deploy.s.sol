// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {AgentRep} from "../src/AgentRep.sol";

/// @title Deploy AgentRep
/// @notice Deploys AgentRep on BNB Chain mainnet (chain id 56).
/// @dev The deployer private key is read ONLY from the DEPLOYER_PRIVATE_KEY
///      environment variable. Never hardcode it, never print it, never commit
///      a .env file containing it. This script performs no other action and
///      moves no user funds: the only cost is the deployment gas itself.
contract DeployAgentRep is Script {
    /// @notice Agent ID (ERC-721) contract on BNB Chain mainnet.
    address public constant AGENT_ID = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        console.log("Deployer:", deployer);
        console.log("Agent ID contract:", AGENT_ID);
        console.log("Chain id:", block.chainid);
        require(block.chainid == 56, "DeployAgentRep: expected BNB Chain mainnet (56)");

        vm.startBroadcast(deployerKey);
        AgentRep agentRep = new AgentRep(AGENT_ID);
        vm.stopBroadcast();

        console.log("AgentRep deployed at:", address(agentRep));
    }
}
