// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Harness} from "./Helpers.sol";
import {AccountProof, Attestation, AttNetworkRequest, AttNetworkResponseResolve, Attestor} from "../src/AccountProof.sol";

/// A real Primus attestation of the exact Hyperliquid request the contracts expect,
/// made with spike/hyperliquid/prove.js on 19 Dec 2026 (HLP vault, production attestor).
contract RealHyperliquidTest is Test {
    Harness h = new Harness();
    address constant HLP = 0xdfc24b077bc1425AD1DEA75bCB6f8158E10Df303;
    address constant PRIMUS = 0x5Ed3176045F68617B0958a61ac1868875C98C14d;

    function real() internal pure returns (Attestation memory a) {
        a.recipient = 0xA17CBCC5247856d538290DE3bf2016189dCef259;
        a.request = AttNetworkRequest('https://api.hyperliquid.xyz/info', '', 'POST', '{"type":"clearinghouseState","user":"0xdfc24b077bc1425ad1dea75bcb6f8158e10df303"}');
        a.reponseResolve = new AttNetworkResponseResolve[](2);
        a.reponseResolve[0] = AttNetworkResponseResolve('accountValue', '', '$.marginSummary.accountValue');
        a.reponseResolve[1] = AttNetworkResponseResolve('time', '', '$.time');
        a.data = '{"accountValue":"3186152.6545520001","time":"1797709077333"}';
        a.attConditions = '[{"op":"REVEAL_STRING","field":"$.marginSummary.accountValue","reveal_id":"accountValue"},{"op":"REVEAL_STRING","field":"$.time","reveal_id":"time"}]';
        a.timestamp = 1797709088344;
        a.additionParams = '{"algorithmType":"proxytls"}';
        a.attestors = new Attestor[](1);
        a.attestors[0] = Attestor(PRIMUS, 'https://primuslabs.xyz');
        a.signatures = new bytes[](1);
        a.signatures[0] = hex"8caad67d097c2f46bc25e29f6f4efa8268e9d4cbf4803b52280d1cdc15edf01c60fa4125827483bd7b49088378d02fd562c20b17f6b8f4ec19384da379ee57d41b";
    }

    function spec(Attestation memory a) internal pure returns (AccountProof.Spec memory) {
        return AccountProof.Spec(PRIMUS, keccak256(bytes(a.attConditions)), keccak256(bytes(a.additionParams)));
    }

    function test_realAttestationPassesVerify() public view {
        Attestation memory a = real();
        AccountProof.Reading memory r = h.verify(a, spec(a), HLP);
        assertEq(r.valueMicros, 3186152654552);
        assertEq(r.timeMs, 1797709077333);
    }

    function test_realAttestationRejectedForAnotherAccount() public {
        Attestation memory a = real();
        AccountProof.Spec memory s = spec(a);
        vm.expectRevert();
        h.verify(a, s, address(0xBEEF));
    }

    function test_realAttestationRejectedIfValueEdited() public {
        Attestation memory a = real();
        AccountProof.Spec memory s = spec(a);
        a.data = '{"accountValue":"9186152.6545520001","time":"1797709077333"}';
        vm.expectRevert();
        h.verify(a, s, HLP);
    }
}
