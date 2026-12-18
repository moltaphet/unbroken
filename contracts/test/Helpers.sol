// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {
    AccountProof,
    Attestation,
    AttNetworkRequest,
    AttNetworkResponseResolve,
    Attestor
} from "../src/AccountProof.sol";

/// Exposes the library so attestations reach it as calldata, as they will on chain.
contract Harness {
    function hash(Attestation calldata a) external pure returns (bytes32) {
        return AccountProof.hash(a);
    }

    function recover(bytes32 h, bytes calldata sig) external pure returns (address) {
        return AccountProof.recover(h, sig);
    }

    function verify(Attestation calldata a, AccountProof.Spec memory s, address account)
        external
        pure
        returns (AccountProof.Reading memory)
    {
        return AccountProof.verify(a, s, account);
    }

    function parse(bytes memory d) external pure returns (AccountProof.Reading memory) {
        return AccountProof.parseData(d);
    }
}

contract MockToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function decimals() external pure returns (uint8) {
        return 18;
    }

    function mint(address to, uint256 v) external {
        balanceOf[to] += v;
    }

    function approve(address s, uint256 v) external returns (bool) {
        allowance[msg.sender][s] = v;
        return true;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        balanceOf[msg.sender] -= v;
        balanceOf[to] += v;
        return true;
    }

    function transferFrom(address f, address to, uint256 v) external returns (bool) {
        allowance[f][msg.sender] -= v;
        balanceOf[f] -= v;
        balanceOf[to] += v;
        return true;
    }
}

/// Builds attestations the way the spike's account.js expects them, signed by a test attestor.
abstract contract Attest is Test {
    string internal constant CONDITIONS =
        '[{"op":"REVEAL_STRING","field":"$.marginSummary.accountValue","reveal_id":"accountValue"},{"op":"REVEAL_STRING","field":"$.time","reveal_id":"time"}]';
    string internal constant PARAMS = '{"algorithmType":"proxytls"}';

    uint256 internal attestorKey = 0xA77E5707;
    address internal attestorAddr = vm.addr(0xA77E5707);

    function spec() internal view returns (AccountProof.Spec memory) {
        return AccountProof.Spec(attestorAddr, keccak256(bytes(CONDITIONS)), keccak256(bytes(PARAMS)));
    }

    function dataFor(string memory value, uint64 timeMs) internal pure returns (string memory) {
        return string.concat('{"accountValue":"', value, '","time":', vm.toString(timeMs), "}");
    }

    /// An unsigned attestation of `account` holding `value` at `timeMs`.
    function draft(address account, string memory value, uint64 timeMs, address recipient)
        internal
        pure
        returns (Attestation memory a)
    {
        a.recipient = recipient;
        a.request = AttNetworkRequest(
            "https://api.hyperliquid.xyz/info", "", "POST", string(AccountProof.bodyFor(account))
        );
        a.reponseResolve = new AttNetworkResponseResolve[](2);
        a.reponseResolve[0] = AttNetworkResponseResolve("accountValue", "", "$.marginSummary.accountValue");
        a.reponseResolve[1] = AttNetworkResponseResolve("time", "", "$.time");
        a.data = dataFor(value, timeMs);
        a.attConditions = CONDITIONS;
        a.timestamp = timeMs + 1500;
        a.additionParams = PARAMS;
        a.attestors = new Attestor[](1);
        a.attestors[0] = Attestor(address(0), "https://primuslabs.xyz");
    }

    function sign(Attestation memory a, Harness h) internal view returns (Attestation memory) {
        return signWith(a, h, attestorKey);
    }

    function signWith(Attestation memory a, Harness, uint256 key) internal pure returns (Attestation memory) {
        // No external call here, so vm.prank and vm.expectRevert still apply to the call under test.
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, hashMem(a));
        a.signatures = new bytes[](1);
        a.signatures[0] = abi.encodePacked(r, s, v);
        return a;
    }

    /// The same hash as AccountProof.hash, written separately for memory. Checked against the
    /// library in AccountProofTest, and the library is checked against a real Primus signature.
    function hashMem(Attestation memory a) internal pure returns (bytes32) {
        bytes memory resolves;
        for (uint256 i; i < a.reponseResolve.length; ++i) {
            AttNetworkResponseResolve memory r = a.reponseResolve[i];
            resolves = bytes.concat(resolves, bytes(r.keyName), bytes(r.parseType), bytes(r.parsePath));
        }
        AttNetworkRequest memory q = a.request;
        return keccak256(
            abi.encodePacked(
                a.recipient,
                keccak256(abi.encodePacked(q.url, q.header, q.method, q.body)),
                keccak256(resolves),
                a.data,
                a.attConditions,
                a.timestamp,
                a.additionParams
            )
        );
    }
}
