/* Fixed addresses on Robinhood Chain (4663), read with eth_call on 24 Dec 2026. */

/** USDG, 6 decimals. An upgradeable token its issuer can pause; it can also freeze an address or wipe its balance. */
export const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as const;
/** The modular exponentiation precompile. The escrow computes sig^65537 mod n with it. */
export const MODEXP = "0x0000000000000000000000000000000000000005" as const;
