# PEGION

Paying a service from a wallet shows that service the wallet: what it holds, what it bought before, what it does next. PEGION puts a sealed credit between the payment and the visit. You pay USDG into a contract on Robinhood Chain, the seller signs your credits without seeing them, and you use them later without a wallet. The credit proves it is valid, not which payment it came from. With few buyers, the seller can still guess.

The signatures are RSA blind signatures from RFC 9474. The contract checks every one of them before the seller receives any money.

## Read this before anything else

This repository is the working code behind https://pegion.xyz.

- **What is built:** the `PegionEscrow` contract, the website (buy, use, refund, sell, keys, evidence), and a seller server that signs orders and keeps the list of used credits.
- **The contract is deployed.** PegionEscrow is deployed on Robinhood Chain at [`0xc904f781b68ec82acca8260099ea2b4686edaad2`](https://robinhoodchain.blockscout.com/address/0xc904f781b68ec82acca8260099ea2b4686edaad2?tab=contract) and its source is verified on Blockscout. The team's own service is not registered and its seller server is not running yet, so there is nothing to buy; the site says so.
- **What you can check today, without a wallet:** "Verify a credit" on the site. Your browser checks a finished credit from the RFC, then Robinhood Chain computes the signature check through `eth_call`, once as it is and once with one byte changed.
- **What a credit leaves out:** the wallet, the order and the time of the purchase. It names only the chain, the contract, the service and the key.
- **What stays visible:** the chain shows which wallet bought from which service, how much and when. A service sees the IP address that uses a credit. If a key has few buyers, or you use a credit right after buying it, the seller can guess that it was you.
- **Who runs it:** the same team runs this website and the first service, so it can see an IP address on both. The code writes no log of visits, no IP address and no wallet address. The browser asks a public RPC, never the site's server, for anything that names a wallet, a transaction or an order (`src/lib/neutral.ts`); that RPC sees the wallet together with the IP address. The host and the network in front of the servers may keep their own records.
- **What the contract cannot do:** force a seller to honour a credit after it has been paid. Credits cannot be sold back, cashed out or sent as money.
- **Planned, not built:** addresses for a single payment without connecting a wallet, and buying from several sellers at once.

## Layout

| Path | What it is |
|---|---|
| `contracts/` | `PegionEscrow.sol` and Foundry tests (unit, hostile, fuzz, invariant, fork). |
| `seller-kit/` | The seller server: signer, credit check, list of used credits, and one example resource (stock token data). |
| `src/app/` | Pages and API routes (Next.js App Router). |
| `src/components/` | Interface components. |
| `src/config/` | Name, addresses, rules, navigation. |
| `src/lib/` | Chain reads, the credit store in the browser, the RPC relay, rate limits, RFC 9474 vectors. |
| `scripts/` | `verify-deployment`, the explorer kit, contract artifacts, the fork setup and the browser suite. |
| `public/` | Images and wallet logos. |

## Run the tests

Node.js 24 or newer.

```
npm install
npm run typecheck
npm test
```

Contracts use [Foundry](https://book.getfoundry.sh/):

```
cd contracts
bash setup.sh
forge test --no-match-contract Fork
```

With real USDG on a fork: `FORK=1 forge test --fork-url <Robinhood Chain RPC> --match-contract Fork`.

### What was checked for this snapshot

2026-12-24, Node.js 25.8, Next.js 16.5.3, solc 0.8.30:

- `npm test`: 104 passed. The four published RFC 9474 vectors, the credit store, the relay rules, and the seller server: six processes racing for one credit, a killed process, 50 simultaneous uses of one credit, a lost or exchanged data folder, backup and restore, forged proxy headers, the refund margin, and key changes. Also: importing old and new backup files, and one credit used in many tabs at once.
- `forge test`: 36 passed (32 tests, 4 invariants). Fork suite: 3 passed with the real USDG, including its issuer pausing it, freezing the escrow and wiping its balance.
- Browser on an anvil fork, with the seller server running (54 checks): register a service, buy three credits, use one, refused second use, one credit used in two tabs at once, backup opened in another browser, refund after 24 hours, key change after 48 hours, a purchase under the new key, and an old service found by number after 61 others were registered. No request to the site carried the wallet address in the whole run.
- Browser on the normal build (31 checks): the credit check, the RFC vectors, wallet dialog, layout from 320 to 1440 px, reading without JavaScript, stillness under reduced motion.
- `verify-deployment` passed against the fork deployment.
- Known advisories in the packages that the site and the seller server ship, by npm: none. The WalletConnect dialog asks for an old `zod` 3; an override gives it version 4.

Not run: anything on mainnet that sends a transaction, the Docker images, and WalletConnect with a real project id.

## Look at the site

```
npm install
npm run build
npm start
```

Open http://localhost:7500. It works with no configuration.

## Contracts

| Contract | Address |
|---|---|
| PegionEscrow | [`0xc904f781b68ec82acca8260099ea2b4686edaad2`](https://robinhoodchain.blockscout.com/address/0xc904f781b68ec82acca8260099ea2b4686edaad2?tab=contract) |

- A seller registers a service with a fixed price and an RSA-2048 public key (exponent 65537). The contract takes each key once, for one service.
- `buy` takes USDG and up to ten sealed messages. The money stays in the contract. It refuses new orders while its USDG balance is below what it owes, which only the USDG issuer can cause, so a new buyer never pays for an old loss. Sending the missing USDG to the contract opens it again.
- `fulfill` takes one signature per message. The contract computes `signature^65537 mod n` with the precompile at `0x05` and compares. All must match, then the seller is paid in the same transaction. Anyone may send it.
- `refund` returns the full amount to the buyer from 24 hours after the order. From that second on, signatures are refused, so an order is never both paid and refunded.
- `announceKey` publishes the next key 48 hours before it counts. Open orders keep the key they were made for.

There is no owner, no fee, no pause and no upgrade. The USDG issuer can pause USDG, freeze an address, or wipe a frozen balance; the escrow cannot prevent that, and a wiped balance does not come back.

Gas measured on a fork with real USDG: deploy 2,876,435; register 369,861; buy one credit 193,845; sign one 144,749 to 182,796; sign ten 527,787; refund 69,171.

## Run a seller server

```
node seller-kit/keygen.ts keys/2026-12.pem
node seller-kit/server.ts --first-run
```

`keygen` writes a private key (never shared) and prints the public modulus for the seller page. `server.ts` watches the contract, signs paid orders, and answers `POST /redeem`. Replace `seller-kit/src/stocks.ts` with your own service. There is a `Dockerfile` in `seller-kit/`.

**One key, one service.** Never register or use a key for a second service, here or in another contract: a credit of the cheaper one would open the dearer one. The contract refuses a key it already knows, and the server does not start with a key of another service. Show the modulus to nobody before you have registered it.

| Variable | What it is for | Format |
|---|---|---|
| `PEGION_ESCROW` | the contract | 0x address |
| `PEGION_SERVICE_ID` | your service | number from the seller page |
| `PEGION_KEYS_DIR` | folder with your RSA keys | path, `.pem` files inside |
| `PEGION_WALLET_KEY_FILE` | wallet that pays gas; it never receives the USDG | path to a file with a 0x private key |
| `PEGION_DATA_DIR` | list of used credits; must survive restarts | path to a writable folder |
| `PEGION_RPC_URL` | optional | https URL |
| `PORT`, `HOST` | optional, default `8787`, `0.0.0.0` | number, address |
| `PEGION_PASS_SECONDS` | optional, how long one credit opens the service, default `86400` | seconds |
| `PEGION_POLL_MS`, `PEGION_RELEASE_MS` | optional, how often it looks and how long it waits before sending | milliseconds |
| `PEGION_PROXY_HOPS` | how many proxies you trust in front of the server; required when `NODE_ENV=production`, unless the next one is set | `0` to `9` |
| `PEGION_CLIENT_IP_HEADER` | a header to read the caller's address from instead; only when a proxy overwrites it and nobody can reach the server around that proxy | header name |
| `PEGION_FIRST_RUN` | the same as `--first-run`; remove it after the first start | `1` |
| `PEGION_ACCEPT_LOST_LIST` | the same as `--accept-lost-list=<n>`, see below | the number the server named |

Run one server per service. A signature transaction that lands after 24 hours is refused, but its signatures are public by then, so the server stops 4 hours earlier and tries each transaction before sending it. A chain outage longer than that can still make a seller lose an order.

**Client address.** The server limits requests per address. It takes the address from `X-Forwarded-For`, counted from the right by `PEGION_PROXY_HOPS`, or from the one header named in `PEGION_CLIENT_IP_HEADER`, and from no other. `0`: nothing in front. `1`: one proxy, such as Traefik. `2`: a network such as Cloudflare in front of that proxy, and the proxy is set to trust its address ranges. Do not set a number higher than the proxies you really have: a caller could then invent its address.

### The list of used credits

`spent.sqlite` in the data folder is what stops a credit from working twice. It belongs to one contract, service and set of keys, and also holds the numbers of the orders this server signed. At every start the server compares that with the contract.

- It refuses to start on an empty folder unless you pass `--first-run`, and refuses even then if the contract already shows signed orders.
- It refuses a list of another service, contract, chain or key, and a copy older than the last signed order.
- If the list is lost for good, the clean way is a new key without the old one. To go on anyway, start with `--accept-lost-list=<n>`, where `n` is the number of credits the server named. Any of them that was used before then works once more.

Back up while the server runs. Do not copy `spent.sqlite` by hand: the newest entries are in `spent.sqlite-wal`.

```
PEGION_DATA_DIR=<folder> node seller-kit/backup.ts <new file>
```

To restore: stop the server, move `spent.sqlite`, `spent.sqlite-wal` and `spent.sqlite-shm` away, copy the backup to `spent.sqlite`, and start without flags. **A restored copy does not know the credits used after it was made.** The server notices missing signed orders, but not missing uses, so make backups often and always restore the newest.

## Verify a deployment

```
npm run verify-deployment -- --escrow 0x… --tx 0x…
```

It checks the chain id, that the creation transaction carries this repository's code and created that address, that the argument is USDG, and that the deployed code equals what this input produces.

## Add the network to your wallet

| Field | Value |
|---|---|
| Network | Robinhood Chain |
| Chain ID | 4663 |
| Currency | ETH |
| RPC | https://rpc.mainnet.chain.robinhood.com |
| Explorer | https://robinhoodchain.blockscout.com |

The site offers to add it when you connect.

## Data sources and limits

- Everything about services, keys and orders is read from the contract. A source that does not answer shows as not read, never as a guess.
- Lists show the newest 60 services. Every other one opens by its number.
- Buyer counts can be raised by a seller buying from itself. Read them as an upper limit.
- The stock data comes from Chainlink feeds and token contracts on Robinhood Chain. Outside market hours a price can be hours old; its age is shown.
- Credits are stored in the browser. Clearing site data loses them unless you saved a backup file. A file saved while an order is waiting also shows which credits that order became; replace it when the credits are ready.

## Token

$PEGION is the PEGION token on Robinhood Chain. Its only address is `0x9649e0adc008a473ff42dc11d60c3c55b8ba73b8`, also shown on https://pegion.xyz/token; any other token with this name is not ours. Credits do not need it, and it has no promised value. Token features (Concept, not built): a larger seller kit with several services and statistics.

## Deploy your own

1. Build with the included `Dockerfile` (port 7500, health check `/api/health`) or any Next.js host.
2. Optional variables:

| Variable | What it is for | Format |
|---|---|---|
| `NEXT_PUBLIC_PEGION_SELLER_URL` | your seller server, read at build time | https origin, no path |
| `ROBINHOOD_RPC_URL`, `NEXT_PUBLIC_ROBINHOOD_RPC_URL` | server and browser reads | https URL, no secret in the second |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | shared store for rate limits | REST URL and token |
| `REDIS_URL` | the same over TCP | `redis://` or `rediss://` |
| `STORE_KEY_PREFIX` | key prefix in a shared store | text |
| `TRUST_PROXY_HEADERS`, `TRUSTED_PROXY_HOPS` | client address behind a proxy: believe `X-Forwarded-For`, and which entry from the right (default 1) | `1`, a number |
| `CLIENT_IP_HEADER` | a header to read instead of `X-Forwarded-For`; only when a proxy overwrites it and nobody can reach the server around that proxy | header name |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | WalletConnect | 32 hex characters |

3. Create the contract with Foundry from `contracts/` (`forge create src/PegionEscrow.sol:PegionEscrow --constructor-args <USDG address>`), then put its address, block and transaction in `DEPLOYED` in `src/config/contracts.ts` and run `verify-deployment`.

## Contributing

Fork the repository, branch from `main`, and run `npm run typecheck`, `npm test`, `npm run build` and `forge test --no-match-contract Fork` before opening a pull request. For a bug, open an issue with minimal steps. Keep private keys and environment values out of issues.

## Security

Please do not open a public issue for a suspected vulnerability. Open the **Security** tab of this repository and choose **Report a vulnerability**. In scope: the contract, the seller server, the credit store and the API routes. There is no bug bounty.

## Notices and license

The code is released under the [MIT License](LICENSE). Blind signatures come from `@cloudflare/blindrsa-ts` (Apache 2.0). Fonts are self-hosted under the SIL Open Font License 1.1 (license texts in `src/fonts/`). Wallet logos belong to their projects. Robinhood, Paxos, Chainlink and Cloudflare are not affiliated with PEGION. The PEGION name, logo and pictures belong to the project and are not licensed for reuse as a brand.
