// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Primus attestation layout, field for field. `reponseResolve` is Primus's own spelling.
struct AttNetworkRequest {
    string url;
    string header;
    string method;
    string body;
}

struct AttNetworkResponseResolve {
    string keyName;
    string parseType;
    string parsePath;
}

struct Attestor {
    address attestorAddr;
    string url;
}

struct Attestation {
    address recipient;
    AttNetworkRequest request;
    AttNetworkResponseResolve[] reponseResolve;
    string data;
    string attConditions;
    uint64 timestamp;
    string additionParams;
    Attestor[] attestors;
    bytes[] signatures;
}

/// Checks one Primus attestation of `POST https://api.hyperliquid.xyz/info` with body
/// `{"type":"clearinghouseState","user":"0x..."}` and returns the account value it carries.
///
/// The signed hash packs its fields with no separators, so every field is pinned exactly:
/// otherwise bytes could move from one field into the next and still hash the same.
///
/// UNCONFIRMED until a real attestation of this POST request has been made: the exact text
/// the attestor writes for `header`, `body`, `attConditions` and `additionParams`, and the
/// order of keys in `data`. Conditions and params are deployment parameters for that reason.
library AccountProof {
    error SignatureCount();
    error BadSignature();
    error WrongAttestor();
    error WrongUrl();
    error WrongMethod();
    error WrongHeader();
    error WrongBody();
    error WrongResolves();
    error WrongConditions();
    error WrongParams();
    error BadData();
    error TimeMismatch();

    string internal constant URL = "https://api.hyperliquid.xyz/info";
    // secp256k1 order / 2: higher s values are the malleable twin of a valid signature.
    uint256 private constant HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;
    // The attestation's own timestamp and Hyperliquid's response time must agree this closely.
    uint64 internal constant MAX_SKEW_MS = 120_000;

    struct Spec {
        address attestor;
        bytes32 conditionsHash; // keccak256 of the exact attConditions text
        bytes32 paramsHash; // keccak256 of the exact additionParams text
    }

    struct Reading {
        int256 valueMicros; // account value in millionths of a dollar, rounded down
        uint64 timeMs; // Hyperliquid's server time for the reading
    }

    /// Primus's attestation hash (see PrimusZKTLS.encodeAttestation).
    function hash(Attestation calldata a) internal pure returns (bytes32) {
        AttNetworkRequest calldata q = a.request;
        bytes memory resolves;
        for (uint256 i; i < a.reponseResolve.length; ++i) {
            AttNetworkResponseResolve calldata r = a.reponseResolve[i];
            resolves = bytes.concat(resolves, bytes(r.keyName), bytes(r.parseType), bytes(r.parsePath));
        }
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

    /// The signer of `digest`, refusing malformed and malleable signatures.
    function recover(bytes32 digest, bytes calldata sig) internal pure returns (address signer) {
        if (sig.length != 65) revert BadSignature();
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (v < 27) v += 27;
        if ((v != 27 && v != 28) || uint256(s) > HALF_N) revert BadSignature();
        signer = ecrecover(digest, v, r, s);
        if (signer == address(0)) revert BadSignature();
    }

    /// Returns the reading for `account`, or reverts naming the first check that failed.
    /// The caller decides what `recipient` must be.
    function verify(Attestation calldata a, Spec memory spec, address account) internal pure returns (Reading memory out) {
        if (a.signatures.length != 1) revert SignatureCount();
        if (recover(hash(a), a.signatures[0]) != spec.attestor) revert WrongAttestor();

        if (!_eq(a.request.url, URL)) revert WrongUrl();
        if (!_eq(a.request.method, "POST")) revert WrongMethod();
        string calldata h = a.request.header;
        if (!(_eq(h, "") || _eq(h, "{}") || _eq(h, '{"Content-Type":"application/json"}'))) revert WrongHeader();
        // The response does not echo the address, so the body is what binds the value to the account.
        if (keccak256(bytes(a.request.body)) != keccak256(bodyFor(account))) revert WrongBody();

        AttNetworkResponseResolve[] calldata rr = a.reponseResolve;
        if (
            rr.length != 2 || !_eq(rr[0].keyName, "accountValue") || !_eq(rr[0].parsePath, "$.marginSummary.accountValue")
                || !_eq(rr[1].keyName, "time") || !_eq(rr[1].parsePath, "$.time") || !_parseType(rr[0].parseType)
                || !_parseType(rr[1].parseType)
        ) revert WrongResolves();
        // What fills each key is decided by the conditions, so they are pinned exactly.
        if (keccak256(bytes(a.attConditions)) != spec.conditionsHash) revert WrongConditions();
        if (keccak256(bytes(a.additionParams)) != spec.paramsHash) revert WrongParams();

        out = parseData(bytes(a.data));
        uint64 ts = a.timestamp;
        if ((ts > out.timeMs ? ts - out.timeMs : out.timeMs - ts) > MAX_SKEW_MS) revert TimeMismatch();
    }

    /// `{"type":"clearinghouseState","user":"0x<lowercase hex>"}`, as the client sends it.
    function bodyFor(address account) internal pure returns (bytes memory) {
        bytes memory hex_ = new bytes(40);
        bytes16 digits = "0123456789abcdef";
        uint160 x = uint160(account);
        for (uint256 i = 40; i > 0; --i) {
            hex_[i - 1] = digits[x & 0xf];
            x >>= 4;
        }
        return bytes.concat('{"type":"clearinghouseState","user":"0x', hex_, '"}');
    }

    /// Strict parser for `{"accountValue":"<decimal>","time":<13 digits>}`: keys in either order,
    /// `time` quoted or not, nothing else, no whitespace. A real Primus attestation was seen to
    /// list keys in a different order from the resolves, so order is not assumed.
    function parseData(bytes memory d) internal pure returns (Reading memory out) {
        if (d.length < 2 || d[0] != "{" || d[d.length - 1] != "}") revert BadData();
        uint256 i = 1;
        bool gotValue;
        bool gotTime;
        for (uint256 n; n < 2; ++n) {
            if (n == 1) {
                if (i >= d.length || d[i] != ",") revert BadData();
                ++i;
            }
            if (!gotValue && _startsWith(d, i, '"accountValue":"')) {
                i += 16;
                uint256 end = i;
                while (end < d.length && d[end] != '"') ++end;
                if (end >= d.length) revert BadData();
                out.valueMicros = toMicros(d, i, end);
                i = end + 1;
                gotValue = true;
            } else if (!gotTime && _startsWith(d, i, '"time":')) {
                i += 7;
                bool quoted = i < d.length && d[i] == '"';
                if (quoted) ++i;
                if (i + 13 > d.length) revert BadData();
                uint64 t;
                for (uint256 k; k < 13; ++k) {
                    uint8 c = uint8(d[i + k]);
                    if (c < 48 || c > 57) revert BadData();
                    t = t * 10 + (c - 48);
                }
                i += 13;
                if (quoted) {
                    if (i >= d.length || d[i] != '"') revert BadData();
                    ++i;
                }
                out.timeMs = t;
                gotTime = true;
            } else {
                revert BadData();
            }
        }
        if (i != d.length - 1) revert BadData();
    }

    /// Plain decimal `-?\d{1,24}(\.\d{1,18})?` in d[start:end] to millionths, rounded DOWN
    /// (towards minus infinity), so a loss is never understated.
    function toMicros(bytes memory d, uint256 start, uint256 end) internal pure returns (int256) {
        bool neg = start < end && d[start] == "-";
        if (neg) ++start;
        uint256 whole;
        uint256 intDigits;
        uint256 i = start;
        for (; i < end && d[i] != "."; ++i) {
            uint8 c = uint8(d[i]);
            if (c < 48 || c > 57) revert BadData();
            whole = whole * 10 + (c - 48);
            ++intDigits;
        }
        if (intDigits == 0 || intDigits > 24) revert BadData();
        uint256 frac;
        bool rest;
        if (i < end) {
            ++i; // the dot
            uint256 fracDigits = end - i;
            if (fracDigits == 0 || fracDigits > 18) revert BadData();
            for (uint256 k; k < fracDigits; ++k) {
                uint8 c = uint8(d[i + k]);
                if (c < 48 || c > 57) revert BadData();
                if (k < 6) frac = frac * 10 + (c - 48);
                else if (c != 48) rest = true;
            }
            for (uint256 k = fracDigits; k < 6; ++k) frac *= 10;
        }
        int256 micros = int256(whole * 1e6 + frac);
        if (!neg) return micros;
        return rest ? -micros - 1 : -micros;
    }

    function _parseType(string calldata t) private pure returns (bool) {
        return bytes(t).length == 0 || _eq(t, "json");
    }

    function _eq(string calldata a, string memory b) private pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    function _startsWith(bytes memory d, uint256 at, bytes memory p) private pure returns (bool) {
        if (at + p.length > d.length) return false;
        for (uint256 k; k < p.length; ++k) {
            if (d[at + k] != p[k]) return false;
        }
        return true;
    }
}
