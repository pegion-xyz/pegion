import { parseAbi } from "viem";

/** The parts of PegionEscrow the kit uses. The full ABI is in the site's src/lib/contracts/escrow-abi.json. */
export const ESCROW = parseAbi([
  "struct Service { address seller; uint96 price; uint40 currentKey; uint40 nextKey; uint40 createdAt; bool open; }",
  "struct Key { uint40 serviceId; uint40 activeFrom; uint40 previousKey; uint40 sold; uint40 buyers; bool cancelled; }",
  "struct Order { address buyer; uint40 orderedAt; uint40 serviceId; uint8 count; uint8 status; uint96 amount; uint40 keyId; uint56 orderedBlock; uint56 closedBlock; bytes32 blindedHash; }",
  "function usdg() view returns (address)",
  "function keyCount() view returns (uint40)",
  "function orderCount() view returns (uint40)",
  "function keyIdOf(bytes32 modulusHash) view returns (uint256)",
  "function getService(uint256) view returns (Service service, uint256 activeKey, string url)",
  "function getKey(uint256) view returns (Key key, bytes modulus)",
  "function getOrders(uint256 first, uint256 max) view returns (Order[])",
  "function getOrder(uint256) view returns (Order)",
  "function fulfill(uint256 orderId, bytes[] blindSignatures)",
  "event Ordered(uint256 indexed orderId, uint256 indexed serviceId, address indexed buyer, uint256 keyId, uint256 amount, bytes[] blindedMessages)",
]);

export const STATUS = { None: 0, Ordered: 1, Fulfilled: 2, Refunded: 3 } as const;
export const REFUND_AFTER = 24 * 3600;
