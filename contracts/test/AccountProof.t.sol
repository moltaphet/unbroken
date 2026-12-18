// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Attest, Harness} from "./Helpers.sol";
import {
    AccountProof,
    Attestation,
    AttNetworkRequest,
    AttNetworkResponseResolve,
    Attestor
} from "../src/AccountProof.sol";

contract AccountProofTest is Attest {
    Harness h = new Harness();
    address acct = 0xdfc24b077bc1425AD1DEA75bCB6f8158E10Df303; // the HLP vault, a public account
    uint64 constant T = 1_800_000_000_000;

    function good() internal view returns (Attestation memory) {
        return sign(draft(acct, "1234.5", T, address(this)), h);
    }

    function expectFail(Attestation memory a, bytes4 err) internal {
        vm.expectRevert(err);
        h.verify(a, spec(), acct);
    }

    // ---- The encoder against a REAL Primus signature -------------------------------------
    // Public BSC testnet tx 0x661c3c8f…d4d8 (block 143845402): a Binance attestation made with
    // the Primus extension. If our hash differs from Primus's by one byte, the signer differs.
    function realAttestation() internal pure returns (Attestation memory a) {
        a.recipient = 0xA17CBCC5247856d538290DE3bf2016189dCef259;
        a.request = AttNetworkRequest(
            "https://www.binance.com/bapi/accounts/v1/private/vip/vip-portal/vip-fee/vip-fee-summary", "", "GET", ""
        );
        a.reponseResolve = new AttNetworkResponseResolve[](4);
        a.reponseResolve[0] = AttNetworkResponseResolve("userId", "", "$.data.userId");
        a.reponseResolve[1] = AttNetworkResponseResolve("vipLevel", "", "$.data.vipLevel");
        a.reponseResolve[2] = AttNetworkResponseResolve("spot30dVol", "", "$.data.spot30dVol");
        a.reponseResolve[3] = AttNetworkResponseResolve("futures30dVol", "", "$.data.futures30dVol");
        a.data =
            '{"spot30dVol":"0.00000000","futures30dVol":"0.00000000","vipLevel":"0","SHA256($.data.userId)":"11713853c249e24143005001d914fb8b837e103d3f6c6f3729b2b5fff33bbab0"}';
        a.attConditions =
            '[{"op":"SHA256","field":"$.data.userId","reveal_id":"userId"},{"op":"REVEAL_STRING","field":"$.data.vipLevel","reveal_id":"vipLevel"},{"op":"REVEAL_STRING","field":"$.data.spot30dVol","reveal_id":"spot30dVol"},{"op":"REVEAL_STRING","field":"$.data.futures30dVol","reveal_id":"futures30dVol"}]';
        a.timestamp = 1795184493545;
        a.additionParams = '{"algorithmType":"proxytls"}';
        a.attestors = new Attestor[](1);
        a.attestors[0] = Attestor(0x5Ed3176045F68617B0958a61ac1868875C98C14d, "https://primuslabs.xyz");
        a.signatures = new bytes[](1);
        a.signatures[0] =
            hex"e1a7e6fd53c4f6248b1d36fe75b08a88968b788ff2b3c7aaf6238ec3f68222eb724356460d7bb21e834c6803dab4a436454e611a2e5ac1b425d0aae15feb38cc1c";
    }

    function test_realPrimusSignatureRecoversProductionAttestor() public view {
        Attestation memory a = realAttestation();
        assertEq(h.recover(h.hash(a), a.signatures[0]), 0x5Ed3176045F68617B0958a61ac1868875C98C14d);
    }

    function test_realSignatureFailsIfOneByteChanges() public view {
        Attestation memory a = realAttestation();
        a.timestamp += 1;
        assertTrue(h.recover(h.hash(a), a.signatures[0]) != 0x5Ed3176045F68617B0958a61ac1868875C98C14d);
    }

    function testFuzz_testHashMatchesLibrary(string memory v, uint64 t, address who, string memory hdr) public view {
        Attestation memory a = draft(who, v, uint64(bound(t, 0, type(uint64).max - 2000)), who);
        a.request.header = hdr;
        assertEq(hashMem(a), h.hash(a));
    }

    // ---- Accepting ------------------------------------------------------------------------
    function test_readsValueAndTime() public view {
        AccountProof.Reading memory r = h.verify(good(), spec(), acct);
        assertEq(r.valueMicros, 1_234_500_000);
        assertEq(r.timeMs, T);
    }

    function test_bodyIsLowercaseHex() public view {
        assertEq(
            string(AccountProof.bodyFor(acct)),
            '{"type":"clearinghouseState","user":"0xdfc24b077bc1425ad1dea75bcb6f8158e10df303"}'
        );
    }

    function test_acceptsKnownHeaders() public view {
        string[3] memory hs = ["", "{}", '{"Content-Type":"application/json"}'];
        for (uint256 i; i < 3; ++i) {
            Attestation memory a = draft(acct, "1", T, address(this));
            a.request.header = hs[i];
            h.verify(sign(a, h), spec(), acct);
        }
    }

    function test_acceptsJsonParseType() public view {
        Attestation memory a = draft(acct, "1", T, address(this));
        a.reponseResolve[0].parseType = "json";
        a.reponseResolve[1].parseType = "json";
        h.verify(sign(a, h), spec(), acct);
    }

    // ---- Signature --------------------------------------------------------------------------
    function test_rejectsOtherSigner() public {
        expectFail(signWith(draft(acct, "1", T, address(this)), h, 0xBAD), AccountProof.WrongAttestor.selector);
    }

    function test_rejectsSignatureCount() public {
        Attestation memory a = good();
        bytes[] memory two = new bytes[](2);
        two[0] = a.signatures[0];
        two[1] = a.signatures[0];
        a.signatures = two;
        expectFail(a, AccountProof.SignatureCount.selector);
        a.signatures = new bytes[](0);
        expectFail(a, AccountProof.SignatureCount.selector);
    }

    function test_rejectsMalleableTwin() public {
        Attestation memory a = good();
        bytes memory s = a.signatures[0];
        bytes32 r;
        bytes32 sv;
        assembly {
            r := mload(add(s, 32))
            sv := mload(add(s, 64))
        }
        uint256 n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141;
        uint8 v = uint8(s[64]) == 27 ? 28 : 27;
        a.signatures[0] = abi.encodePacked(r, bytes32(n - uint256(sv)), v);
        expectFail(a, AccountProof.BadSignature.selector);
    }

    function test_rejectsShortSignature() public {
        Attestation memory a = good();
        a.signatures[0] = hex"1234";
        expectFail(a, AccountProof.BadSignature.selector);
    }

    // ---- Every pinned field: re-signed, so only the pin can catch it -----------------------
    function test_rejectsOtherAccount() public {
        // A valid proof of a different account must not count for `acct`.
        expectFail(sign(draft(address(0xBEEF), "1", T, address(this)), h), AccountProof.WrongBody.selector);
    }

    function test_rejectsChecksumCaseBody() public {
        Attestation memory a = draft(acct, "1", T, address(this));
        a.request.body = '{"type":"clearinghouseState","user":"0xdfc24b077bc1425AD1DEA75bCB6f8158E10Df303"}';
        expectFail(sign(a, h), AccountProof.WrongBody.selector);
    }

    function test_bytesMovedBetweenFieldsHashTheSameButAreRejected() public {
        Attestation memory a = good();
        Attestation memory b = draft(acct, "1234.5", T, address(this));
        b.request.header = "P";
        b.request.method = "OST";
        assertEq(h.hash(a), h.hash(b)); // the attestor's signature cannot tell them apart
        b.signatures = a.signatures;
        expectFail(b, AccountProof.WrongMethod.selector); // the first pinned field it reaches
    }

    function test_rejectsUrl() public {
        Attestation memory a = draft(acct, "1", T, address(this));
        a.request.url = "https://api.hyperliquid-testnet.xyz/info";
        expectFail(sign(a, h), AccountProof.WrongUrl.selector);
    }

    function test_rejectsMethod() public {
        Attestation memory a = draft(acct, "1", T, address(this));
        a.request.method = "GET";
        expectFail(sign(a, h), AccountProof.WrongMethod.selector);
    }

    function test_rejectsHeader() public {
        Attestation memory a = draft(acct, "1", T, address(this));
        a.request.header = '{"X":"1"}';
        expectFail(sign(a, h), AccountProof.WrongHeader.selector);
    }

    function test_rejectsResolves() public {
        Attestation memory a = draft(acct, "1", T, address(this));
        a.reponseResolve[0].parsePath = "$.crossMarginSummary.accountValue";
        expectFail(sign(a, h), AccountProof.WrongResolves.selector);
        a = draft(acct, "1", T, address(this));
        a.reponseResolve[1].parseType = "html";
        expectFail(sign(a, h), AccountProof.WrongResolves.selector);
        a = draft(acct, "1", T, address(this));
        a.reponseResolve = new AttNetworkResponseResolve[](1);
        a.reponseResolve[0] = AttNetworkResponseResolve("accountValue", "", "$.marginSummary.accountValue");
        expectFail(sign(a, h), AccountProof.WrongResolves.selector);
    }

    function test_rejectsConditions() public {
        Attestation memory a = draft(acct, "1", T, address(this));
        a.attConditions = "";
        expectFail(sign(a, h), AccountProof.WrongConditions.selector);
    }

    function test_rejectsParams() public {
        Attestation memory a = draft(acct, "1", T, address(this));
        a.additionParams = '{"algorithmType":"mpctls"}';
        expectFail(sign(a, h), AccountProof.WrongParams.selector);
    }

    function test_rejectsSkew() public {
        Attestation memory a = draft(acct, "1", T, address(this));
        a.timestamp = T + 120_001;
        expectFail(sign(a, h), AccountProof.TimeMismatch.selector);
        a.timestamp = T - 120_001;
        expectFail(sign(a, h), AccountProof.TimeMismatch.selector);
    }

    // ---- Data parser --------------------------------------------------------------------------
    function test_parsesBothKeyOrdersAndQuotedTime() public view {
        string[4] memory ok = [
            '{"accountValue":"1.5","time":1800000000000}',
            '{"time":1800000000000,"accountValue":"1.5"}',
            '{"accountValue":"1.5","time":"1800000000000"}',
            '{"time":"1800000000000","accountValue":"1.5"}'
        ];
        for (uint256 i; i < 4; ++i) {
            AccountProof.Reading memory r = h.parse(bytes(ok[i]));
            assertEq(r.valueMicros, 1_500_000);
            assertEq(r.timeMs, 1_800_000_000_000);
        }
    }

    function test_rejectsMalformedData() public {
        string[17] memory bad = [
            "",
            "{}",
            '{"accountValue":"1.5"}',
            '{"accountValue":"1.5","time":1800000000000,"x":"1"}',
            '{"accountValue":"1.5","accountValue":"2"}',
            '{"time":1800000000000,"time":1800000000000}',
            '{ "accountValue":"1.5","time":1800000000000}',
            '{"accountValue":"1.5", "time":1800000000000}',
            '{"accountValue":"1.5","time":180000000000}',
            '{"accountValue":"1.5","time":18000000000000}',
            '{"accountValue":"1.5","time":"1800000000000}',
            '{"accountValue":"1e5","time":1800000000000}',
            '{"accountValue":".5","time":1800000000000}',
            '{"accountValue":"5.","time":1800000000000}',
            '{"accountValue":"+5","time":1800000000000}',
            '{"accountValue":"1.0000000000000000001","time":1800000000000}',
            '{"accountValue":"1000000000000000000000000","time":1800000000000}'
        ];
        for (uint256 i; i < bad.length; ++i) {
            vm.expectRevert(AccountProof.BadData.selector);
            h.parse(bytes(bad[i]));
        }
    }

    function test_roundsLossesDown() public view {
        assertEq(h.parse(bytes(dataFor("-0.0000001", T))).valueMicros, -1);
        assertEq(h.parse(bytes(dataFor("-1.000000", T))).valueMicros, -1_000_000);
        assertEq(h.parse(bytes(dataFor("0.0000009", T))).valueMicros, 0);
        assertEq(h.parse(bytes(dataFor("123456789012345678901234.123456789012345678", T))).valueMicros,
            123456789012345678901234123456);
    }

    function testFuzz_decimalRoundTrip(uint64 whole, uint32 frac, bool neg) public view {
        frac %= 1_000_000;
        string memory f = vm.toString(uint256(frac) + 1_000_000); // zero padded to 6 digits
        string memory s = string.concat(neg ? "-" : "", vm.toString(whole), ".", _slice(f, 1, 7));
        int256 want = int256(uint256(whole) * 1e6 + frac);
        assertEq(h.parse(bytes(dataFor(s, T))).valueMicros, neg ? -want : want);
    }

    function _slice(string memory s, uint256 a, uint256 b) private pure returns (string memory) {
        bytes memory out = new bytes(b - a);
        for (uint256 i = a; i < b; ++i) out[i - a] = bytes(s)[i];
        return string(out);
    }
}
