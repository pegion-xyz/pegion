// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
}

/// @dev Nitro precompile at 0x64. On Robinhood Chain `block.number` is the parent chain's number, so the chain's own
///      block number has to be asked for.
interface IArbSys {
    function arbBlockNumber() external view returns (uint256);
}

/// @title RSA public operation through the modexp precompile (0x05), exponent fixed at 65537.
/// @dev Not a signature scheme: only `s^65537 mod n` on big-endian byte strings whose length is a multiple of 32.
library PegionRsa {
    error PrecompileFailed();

    /// @return out s^65537 mod n, exactly n.length bytes.
    function publicOp(bytes memory n, bytes memory s) internal view returns (bytes memory out) {
        uint256 len = n.length;
        bytes memory input = abi.encodePacked(s.length, uint256(3), len, s, hex"010001", n);
        out = new bytes(len);
        bool ok;
        uint256 size;
        assembly ("memory-safe") {
            ok := staticcall(gas(), 0x05, add(input, 32), mload(input), add(out, 32), len)
            size := returndatasize()
        }
        // A missing precompile answers success with no data, and out of gas answers failure. Neither is an answer about s.
        if (!ok || size != len) revert PrecompileFailed();
    }

    /// @return true when a < b as big-endian integers. Both must have the same length, a multiple of 32.
    function lt(bytes memory a, bytes memory b) internal pure returns (bool) {
        uint256 len = a.length;
        for (uint256 i = 32; i <= len; i += 32) {
            uint256 x;
            uint256 y;
            assembly ("memory-safe") {
                x := mload(add(a, i))
                y := mload(add(b, i))
            }
            if (x != y) return x < y;
        }
        return false;
    }
}

/// @title PegionEscrow: USDG held per order, released only against valid RSA blind signatures (RFC 9474 blind step).
/// @notice A buyer pays for up to ten credits by sending blinded messages. Anyone may submit the seller's blind signatures;
///         the contract checks sig^65537 mod n == blinded message for every credit with the modexp precompile and pays the
///         seller in the same transaction. An order that is not fulfilled within 24 hours can only be refunded to its buyer.
/// @dev No owner, no fee, no pause, no upgrade. The contract cannot see credits, only blinded messages and blind
///      signatures, and it does not know whether a credit was ever used.
contract PegionEscrow {
    using PegionRsa for bytes;

    enum Status {
        None,
        Ordered,
        Fulfilled,
        Refunded
    }

    struct Service {
        address seller; // receives the USDG; fixed
        uint96 price; // USDG units (6 decimals) per credit; fixed, because every credit under a key must be worth the same
        uint40 currentKey;
        uint40 nextKey; // announced key, 0 when none
        uint40 createdAt;
        bool open; // false = no new orders; open orders are not affected
    }

    struct Key {
        uint40 serviceId;
        uint40 activeFrom; // timestamp
        uint40 previousKey; // 0 for the first key of a service
        uint40 sold; // credits signed and paid under this key
        uint40 buyers; // different wallets among those orders
        bool cancelled; // announced, then withdrawn before it became active
    }

    struct Order {
        address buyer;
        uint40 orderedAt;
        uint40 serviceId;
        uint8 count;
        Status status;
        uint96 amount;
        uint40 keyId; // the key this order was blinded for; a later rotation does not change it
        uint56 orderedBlock; // chain block holding the Ordered event (blinded messages)
        uint56 closedBlock; // chain block holding the Fulfilled event (blind signatures) or Refunded
        bytes32 blindedHash; // keccak256 of the concatenated blinded messages
    }

    uint256 public constant MODULUS_BYTES = 256;
    uint256 public constant MAX_CREDITS = 10;
    uint256 public constant REFUND_AFTER = 24 hours;
    uint256 public constant KEY_DELAY = 48 hours;
    uint256 public constant MIN_PRICE = 10_000; // 0.01 USDG
    uint256 public constant MAX_PRICE = 10_000e6; // 10,000 USDG
    uint256 public constant MAX_URL_BYTES = 128;
    IArbSys internal constant ARB_SYS = IArbSys(address(0x64));

    address public immutable usdg;

    uint40 public serviceCount;
    uint40 public keyCount;
    uint40 public orderCount;
    /// @notice Sum of `amount` over orders in status Ordered. The USDG balance is never below it while USDG itself keeps
    ///         balances (its issuer can freeze or wipe an address).
    uint128 public openAmount;

    mapping(uint256 => Service) internal _services;
    mapping(uint256 => string) public urlOf;
    mapping(uint256 => Key) internal _keys;
    mapping(uint256 => bytes) internal _modulus;
    mapping(uint256 => Order) internal _orders;
    /// @notice keccak256(modulus) => the one key id it was registered under, 0 when never. A modulus is accepted once in the life
    ///         of this contract: with one key behind two services, a credit bought at the cheaper one would work at the other.
    mapping(bytes32 => uint256) public keyIdOf;
    mapping(uint256 => mapping(address => bool)) public boughtUnderKey;

    bool private transient _entered;

    event ServiceAdded(uint256 indexed serviceId, address indexed seller, uint256 price, uint256 keyId, string url);
    event ServiceOpenChanged(uint256 indexed serviceId, bool open);
    event ServiceUrlChanged(uint256 indexed serviceId, string url);
    event KeyAnnounced(uint256 indexed serviceId, uint256 indexed keyId, uint256 activeFrom);
    event KeyCancelled(uint256 indexed serviceId, uint256 indexed keyId);
    event Ordered(
        uint256 indexed orderId,
        uint256 indexed serviceId,
        address indexed buyer,
        uint256 keyId,
        uint256 amount,
        bytes[] blindedMessages
    );
    event Fulfilled(uint256 indexed orderId, uint256 indexed serviceId, address indexed seller, bytes[] blindSignatures);
    event Refunded(uint256 indexed orderId, uint256 indexed serviceId, address indexed buyer, uint256 amount);

    error BadToken();
    error BadPrice();
    error BadUrl();
    error BadModulus();
    error ModulusAlreadyUsed();
    error NoSuchService();
    error NoSuchKey();
    error NoSuchOrder();
    error NotSeller();
    error ServiceClosed();
    error KeyAlreadyPending();
    error NothingPending();
    error KeyChanged(uint256 activeKey);
    error BadCount();
    error BadLength();
    error BadBlindedMessage(uint256 index);
    error BadSignature(uint256 index);
    error SignatureMismatch();
    error NotOpen(Status status);
    error TooLate(uint256 deadline);
    error TooEarly(uint256 refundableFrom);
    error TransferFailed();
    /// @dev The escrow holds less USDG than it owes. Only USDG's issuer can cause that, by wiping the balance.
    error EscrowShort(uint256 held, uint256 owed);
    error Reentered();

    modifier nonReentrant() {
        if (_entered) revert Reentered();
        _entered = true;
        _;
        _entered = false;
    }

    constructor(address usdg_) {
        if (usdg_.code.length == 0 || IERC20Minimal(usdg_).decimals() != 6) revert BadToken();
        usdg = usdg_;
    }

    // ---------------------------------------------------------------- sellers

    /// @notice Registers a service sold by the caller. Price and seller can never change; the key can, after 48 hours.
    /// @param price USDG units (6 decimals) for one credit.
    /// @param modulus RSA-2048 modulus, 256 bytes big-endian. The public exponent is always 65537.
    /// @param url Where the service is; written by the seller and checked by nobody.
    function addService(uint96 price, bytes calldata modulus, string calldata url)
        external
        returns (uint256 serviceId, uint256 keyId)
    {
        if (price < MIN_PRICE || price > MAX_PRICE) revert BadPrice();
        _checkUrl(url);
        serviceId = ++serviceCount;
        keyId = _storeKey(uint40(serviceId), 0, uint40(block.timestamp), modulus);
        _services[serviceId] = Service({
            seller: msg.sender,
            price: price,
            currentKey: uint40(keyId),
            nextKey: 0,
            createdAt: uint40(block.timestamp),
            open: true
        });
        urlOf[serviceId] = url;
        emit ServiceAdded(serviceId, msg.sender, price, keyId, url);
    }

    /// @notice Announces the next key. It becomes the only active key 48 hours later, by itself.
    function announceKey(uint256 serviceId, bytes calldata modulus) external returns (uint256 keyId) {
        Service storage s = _sellerService(serviceId);
        if (s.nextKey != 0) {
            if (block.timestamp < _keys[s.nextKey].activeFrom) revert KeyAlreadyPending();
            s.currentKey = s.nextKey;
        }
        uint256 activeFrom = block.timestamp + KEY_DELAY;
        keyId = _storeKey(uint40(serviceId), s.currentKey, uint40(activeFrom), modulus);
        s.nextKey = uint40(keyId);
        emit KeyAnnounced(serviceId, keyId, activeFrom);
    }

    /// @notice Withdraws an announced key before it becomes active.
    function cancelKey(uint256 serviceId) external {
        Service storage s = _sellerService(serviceId);
        uint256 keyId = s.nextKey;
        if (keyId == 0 || block.timestamp >= _keys[keyId].activeFrom) revert NothingPending();
        _keys[keyId].cancelled = true;
        s.nextKey = 0;
        emit KeyCancelled(serviceId, keyId);
    }

    /// @notice Stops or resumes new orders. Orders already open are fulfilled or refunded as usual.
    function setOpen(uint256 serviceId, bool open) external {
        _sellerService(serviceId).open = open;
        emit ServiceOpenChanged(serviceId, open);
    }

    function setUrl(uint256 serviceId, string calldata url) external {
        _sellerService(serviceId);
        _checkUrl(url);
        urlOf[serviceId] = url;
        emit ServiceUrlChanged(serviceId, url);
    }

    // ----------------------------------------------------------------- orders

    /// @notice Pays for `blindedMessages.length` credits. The USDG stays here until fulfill or refund.
    /// @param keyId The key the messages were blinded for. Reverts if another key has become active since.
    /// @dev Reverts while the balance does not cover the orders already open, so a new buyer never pays for a loss that happened
    ///      earlier. Nobody but USDG's issuer can lower the balance without closing an order of the same amount, and anybody can
    ///      end the state by sending the missing USDG here.
    function buy(uint256 serviceId, uint256 keyId, bytes[] calldata blindedMessages)
        external
        nonReentrant
        returns (uint256 orderId)
    {
        Service storage s = _services[serviceId];
        if (s.seller == address(0)) revert NoSuchService();
        if (!s.open) revert ServiceClosed();
        uint256 active = activeKeyOf(serviceId);
        if (keyId != active) revert KeyChanged(active);
        uint256 count = blindedMessages.length;
        if (count == 0 || count > MAX_CREDITS) revert BadCount();
        uint256 before = IERC20Minimal(usdg).balanceOf(address(this));
        if (before < openAmount) revert EscrowShort(before, openAmount);

        bytes memory n = _modulus[keyId];
        bytes memory all;
        for (uint256 i; i < count; ++i) {
            bytes memory m = blindedMessages[i];
            if (!_inRange(m, n)) revert BadBlindedMessage(i);
            all = bytes.concat(all, m);
        }

        uint96 amount = uint96(uint256(s.price) * count);
        orderId = ++orderCount;
        openAmount += amount;
        _orders[orderId] = Order({
            buyer: msg.sender,
            orderedAt: uint40(block.timestamp),
            serviceId: uint40(serviceId),
            count: uint8(count),
            status: Status.Ordered,
            amount: amount,
            keyId: uint40(keyId),
            orderedBlock: _chainBlock(),
            closedBlock: 0,
            blindedHash: keccak256(all)
        });

        _callToken(abi.encodeWithSelector(0x23b872dd, msg.sender, address(this), uint256(amount)));
        if (IERC20Minimal(usdg).balanceOf(address(this)) != before + amount) revert TransferFailed();
        emit Ordered(orderId, serviceId, msg.sender, keyId, amount, blindedMessages);
    }

    /// @notice Delivers every blind signature of an order and pays the seller. Anyone may send it; only the holder of the
    ///         private key can produce the signatures, and the money can only go to the seller.
    /// @dev Valid strictly before orderedAt + 24 h. sig^65537 mod n is recomputed for each credit and the concatenation
    ///      must hash to what the buyer sent.
    function fulfill(uint256 orderId, bytes[] calldata blindSignatures) external nonReentrant {
        Order storage o = _openOrder(orderId);
        uint256 deadline = uint256(o.orderedAt) + REFUND_AFTER;
        if (block.timestamp >= deadline) revert TooLate(deadline);
        uint256 count = o.count;
        if (blindSignatures.length != count) revert BadCount();

        uint256 keyId = o.keyId;
        bytes memory n = _modulus[keyId];
        bytes memory all;
        for (uint256 i; i < count; ++i) {
            bytes memory sig = blindSignatures[i];
            if (sig.length != MODULUS_BYTES || !sig.lt(n)) revert BadSignature(i);
            all = bytes.concat(all, n.publicOp(sig));
        }
        if (keccak256(all) != o.blindedHash) revert SignatureMismatch();

        uint256 amount = o.amount;
        address seller = _services[o.serviceId].seller;
        o.status = Status.Fulfilled;
        o.closedBlock = _chainBlock();
        openAmount -= uint128(amount);
        Key storage k = _keys[keyId];
        k.sold += uint40(count);
        if (!boughtUnderKey[keyId][o.buyer]) {
            boughtUnderKey[keyId][o.buyer] = true;
            k.buyers += 1;
        }
        _callToken(abi.encodeWithSelector(0xa9059cbb, seller, amount));
        emit Fulfilled(orderId, o.serviceId, seller, blindSignatures);
    }

    /// @notice Returns the USDG of an order that was not fulfilled, from orderedAt + 24 h on. Anyone may send it; the money
    ///         always goes to the buyer.
    function refund(uint256 orderId) external nonReentrant {
        Order storage o = _openOrder(orderId);
        uint256 from = uint256(o.orderedAt) + REFUND_AFTER;
        if (block.timestamp < from) revert TooEarly(from);
        uint256 amount = o.amount;
        address buyer = o.buyer;
        o.status = Status.Refunded;
        o.closedBlock = _chainBlock();
        openAmount -= uint128(amount);
        _callToken(abi.encodeWithSelector(0xa9059cbb, buyer, amount));
        emit Refunded(orderId, o.serviceId, buyer, amount);
    }

    // ------------------------------------------------------------------ views

    /// @notice The one key new orders must use right now.
    function activeKeyOf(uint256 serviceId) public view returns (uint256) {
        Service storage s = _services[serviceId];
        uint256 next = s.nextKey;
        if (next != 0 && block.timestamp >= _keys[next].activeFrom) return next;
        return s.currentKey;
    }

    function getService(uint256 serviceId)
        external
        view
        returns (Service memory service, uint256 activeKey, string memory url)
    {
        service = _services[serviceId];
        if (service.seller == address(0)) revert NoSuchService();
        return (service, activeKeyOf(serviceId), urlOf[serviceId]);
    }

    function getKey(uint256 keyId) external view returns (Key memory key, bytes memory modulus) {
        key = _keys[keyId];
        if (key.serviceId == 0) revert NoSuchKey();
        return (key, _modulus[keyId]);
    }

    function getOrder(uint256 orderId) external view returns (Order memory) {
        return _orders[orderId];
    }

    /// @notice Orders `first` .. `first + max - 1`, cut at orderCount. Order ids start at 1.
    function getOrders(uint256 first, uint256 max) external view returns (Order[] memory list) {
        uint256 last = orderCount;
        if (first == 0 || first > last || max == 0) return list;
        uint256 size = last - first + 1;
        if (size > max) size = max;
        list = new Order[](size);
        for (uint256 i; i < size; ++i) list[i] = _orders[first + i];
    }

    /// @notice The same check fulfill makes, for one credit.
    function checkBlindSignature(uint256 keyId, bytes calldata blindedMessage, bytes calldata blindSignature)
        external
        view
        returns (bool)
    {
        bytes memory n = _modulus[keyId];
        if (n.length == 0) revert NoSuchKey();
        return blindedMessage.length == MODULUS_BYTES && _matches(n, blindSignature, blindedMessage);
    }

    /// @notice The same arithmetic for any modulus of 2048 to 4096 bits, so published test vectors can be run against this
    ///         contract. Never used for payments.
    function checkRaw(bytes calldata modulus, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool)
    {
        uint256 len = modulus.length;
        if (len < 256 || len > 512 || len % 32 != 0 || message.length != len) revert BadLength();
        return _matches(modulus, signature, message);
    }

    // --------------------------------------------------------------- internal

    function _matches(bytes memory n, bytes memory sig, bytes memory m) private view returns (bool) {
        if (sig.length != n.length || !sig.lt(n)) return false;
        return keccak256(n.publicOp(sig)) == keccak256(m);
    }

    /// @dev Exact length and 1 < m < n - 1. The values 0, 1 and n - 1 have signatures anybody can write down.
    function _inRange(bytes memory m, bytes memory n) private pure returns (bool) {
        if (m.length != MODULUS_BYTES || !m.lt(n)) return false;
        uint256 rest; // any bit set above the last word
        uint256 low;
        uint256 lowN;
        uint256 diff; // any difference to n above the last word
        for (uint256 i = 32; i < MODULUS_BYTES; i += 32) {
            assembly ("memory-safe") {
                let w := mload(add(m, i))
                rest := or(rest, w)
                diff := or(diff, xor(w, mload(add(n, i))))
            }
        }
        assembly ("memory-safe") {
            low := mload(add(m, MODULUS_BYTES))
            lowN := mload(add(n, MODULUS_BYTES))
        }
        if (rest == 0 && low < 2) return false;
        return !(diff == 0 && low == lowN - 1); // n is odd, so lowN is at least 1
    }

    /// @dev Length, top bit and parity. Whether the modulus is a product of two good primes cannot be seen here; a seller
    ///      with a bad modulus only makes its own credits forgeable or its orders impossible to fulfil (then refundable).
    function _storeKey(uint40 serviceId, uint40 previousKey, uint40 activeFrom, bytes calldata modulus)
        private
        returns (uint256 keyId)
    {
        if (
            modulus.length != MODULUS_BYTES || uint8(modulus[0]) < 0x80 || uint8(modulus[MODULUS_BYTES - 1]) & 1 == 0
        ) revert BadModulus();
        bytes32 hash = keccak256(modulus);
        if (keyIdOf[hash] != 0) revert ModulusAlreadyUsed();
        keyId = ++keyCount;
        keyIdOf[hash] = keyId;
        _keys[keyId] = Key({
            serviceId: serviceId,
            activeFrom: activeFrom,
            previousKey: previousKey,
            sold: 0,
            buyers: 0,
            cancelled: false
        });
        _modulus[keyId] = modulus;
    }

    function _sellerService(uint256 serviceId) private view returns (Service storage s) {
        s = _services[serviceId];
        if (s.seller == address(0)) revert NoSuchService();
        if (s.seller != msg.sender) revert NotSeller();
    }

    function _openOrder(uint256 orderId) private view returns (Order storage o) {
        o = _orders[orderId];
        if (o.status == Status.None) revert NoSuchOrder();
        if (o.status != Status.Ordered) revert NotOpen(o.status);
    }

    function _checkUrl(string calldata url) private pure {
        uint256 len = bytes(url).length;
        if (len == 0 || len > MAX_URL_BYTES) revert BadUrl();
        // Printable ASCII only: no control characters and no look-alike letters.
        for (uint256 i; i < len; ++i) {
            uint8 c = uint8(bytes(url)[i]);
            if (c < 0x21 || c > 0x7e) revert BadUrl();
        }
    }

    function _chainBlock() private view returns (uint56) {
        return uint56(ARB_SYS.arbBlockNumber());
    }

    function _callToken(bytes memory data) private {
        (bool ok, bytes memory ret) = usdg.call(data);
        if (!ok || (ret.length != 0 && (ret.length < 32 || abi.decode(ret, (uint256)) != 1))) revert TransferFailed();
    }
}
