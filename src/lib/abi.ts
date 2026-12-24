import { parseAbi, type Abi } from "viem";
import escrowAbi from "@/lib/contracts/escrow-abi.json";

/** PegionEscrow, from the forge build (scripts/contracts-artifacts.mjs). */
export const ESCROW_ABI = escrowAbi as Abi;
export const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function paused() view returns (bool)",
  "function isFrozen(address) view returns (bool)",
]) as Abi;
