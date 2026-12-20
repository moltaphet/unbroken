// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script} from "forge-std/Script.sol";
import {AccountProof} from "../src/AccountProof.sol";
import {Challenge, IERC20} from "../src/Challenge.sol";
import {BondedVault} from "../src/BondedVault.sol";
import {DemoToken} from "../src/demo/DemoToken.sol";
import {DemoVenue} from "../src/demo/DemoVenue.sol";

/// Deploys Unbroken to BNB Smart Chain TESTNET with the real Primus attestor.
/// Test dollars (tUSD, public mint) and a demo venue: no real money anywhere.
/// The wallet that runs it becomes treasury, curator and venue operator. Its key is typed into
/// forge's own hidden prompt and never stored:
///   forge script script/Testnet.s.sol --rpc-url https://bsc-testnet.nodereal.io/v1/e9a36765eb8a40b9bd12e680a1fd2bc5 --broadcast --interactives 1
/// Times are short so a visitor can walk the whole flow in one sitting.
contract Testnet is Script {
    /// Primus's production attestor; recovered from real attestations in test/RealHyperliquid.t.sol.
    address constant PRIMUS = 0x5Ed3176045F68617B0958a61ac1868875C98C14d;
    /// Exactly the text Primus signed in the real attestation.
    string constant CONDITIONS =
        '[{"op":"REVEAL_STRING","field":"$.marginSummary.accountValue","reveal_id":"accountValue"},{"op":"REVEAL_STRING","field":"$.time","reveal_id":"time"}]';
    string constant PARAMS = '{"algorithmType":"proxytls"}';

    function run() external {
        require(block.chainid == 97, "BSC testnet only");
        vm.startBroadcast();
        address me = msg.sender;
        DemoToken token = new DemoToken();
        Challenge ch = new Challenge(
            Challenge.Config({
                token: IERC20(address(token)),
                beneficiary: me,
                spec: AccountProof.Spec(PRIMUS, keccak256(bytes(CONDITIONS)), keccak256(bytes(PARAMS))),
                maxLossBps: 1000,
                targetBps: 1000,
                bondBps: 1000,
                rewardBps: 1000,
                startWindow: 1 hours,
                minDuration: 15 minutes,
                maxDuration: 30 days,
                disputeWindow: 15 minutes
            })
        );
        DemoVenue venue = new DemoVenue(token);
        BondedVault vault = new BondedVault(
            BondedVault.Config({
                asset: IERC20(address(token)),
                challenge: ch,
                venue: venue,
                treasury: me,
                curator: me,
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
        vm.serializeUint(j, "block", block.number);
        vm.serializeAddress(j, "operator", me);
        vm.serializeAddress(j, "token", address(token));
        vm.serializeAddress(j, "challenge", address(ch));
        vm.serializeAddress(j, "vault", address(vault));
        vm.serializeAddress(j, "venue", address(venue));
        string memory out = vm.serializeAddress(j, "attestor", PRIMUS);
        vm.writeJson(out, "../app/src/deployments/97.json");
    }
}
