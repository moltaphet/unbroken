// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {AccountProof} from "../src/AccountProof.sol";
import {Challenge, IERC20} from "../src/Challenge.sol";
import {BondedVault} from "../src/BondedVault.sol";
import {DemoToken} from "../src/demo/DemoToken.sol";
import {DemoVenue} from "../src/demo/DemoVenue.sol";

/// Deploys a LOCAL demo on anvil. The attestor is a demo key, not Primus, and times are short.
///   anvil &  forge script script/Demo.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
contract Demo is Script {
    // anvil's well-known test keys; worthless anywhere else
    uint256 constant DEPLOYER = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;
    uint256 constant DEMO_ATTESTOR = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d;
    string constant CONDITIONS =
        '[{"op":"REVEAL_STRING","field":"$.marginSummary.accountValue","reveal_id":"accountValue"},{"op":"REVEAL_STRING","field":"$.time","reveal_id":"time"}]';
    string constant PARAMS = '{"algorithmType":"proxytls"}';

    function run() external {
        vm.startBroadcast(DEPLOYER);
        DemoToken token = new DemoToken();
        Challenge ch = new Challenge(
            Challenge.Config({
                token: IERC20(address(token)),
                beneficiary: vm.addr(DEPLOYER),
                spec: AccountProof.Spec(vm.addr(DEMO_ATTESTOR), keccak256(bytes(CONDITIONS)), keccak256(bytes(PARAMS))),
                maxLossBps: 1000,
                targetBps: 1000,
                bondBps: 1000,
                rewardBps: 1000,
                startWindow: 1 hours,
                minDuration: 1 days,
                maxDuration: 30 days,
                disputeWindow: 48 hours
            })
        );
        DemoVenue venue = new DemoVenue(token);
        BondedVault vault = new BondedVault(
            BondedVault.Config({
                asset: IERC20(address(token)),
                challenge: ch,
                venue: venue,
                treasury: vm.addr(DEPLOYER),
                curator: vm.addr(DEPLOYER),
                lossBps: 1000,
                targetBps: 1000,
                gapBps: 100,
                bondBps: 1000,
                traderShareBps: 7000,
                vaultShareBps: 2500,
                maxDuration: 30 days,
                maxAllocation: 50_000e18,
                maxActive: 10
            })
        );
        venue.setVault(address(vault));
        vm.stopBroadcast();

        string memory j = "d";
        vm.serializeUint(j, "chainId", block.chainid);
        vm.serializeAddress(j, "token", address(token));
        vm.serializeAddress(j, "challenge", address(ch));
        vm.serializeAddress(j, "vault", address(vault));
        vm.serializeAddress(j, "venue", address(venue));
        string memory out = vm.serializeAddress(j, "demoAttestor", vm.addr(DEMO_ATTESTOR));
        vm.writeJson(out, "../app/public/deployment.json");
    }
}
