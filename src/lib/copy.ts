/* Shared wording. One place, so pages, /api/proof, llms.txt and the README say the same thing. */

/** Who can write down what. Shown on /how-it-works#logs. Keep it in step with seller-kit/src/http.ts and src/lib/ratelimit.ts. */
export const RECORDS: { who: string; what: string }[] = [
  { who: "This website", what: "Its server sees your IP address, the pages you open and when. Our code writes no log of visits. To limit the number of requests it keeps a scrambled form of the IP address for up to about ten minutes. It never receives your wallet address: reads that name a wallet, a transaction or an order are refused." },
  { who: "The first service", what: "Run by us too. Its server sees your IP address when you use a credit and holds it in memory for up to about two minutes to count requests. It stores the credit's number, its key, a fingerprint of your pass and the hour your access ends. No IP address and no wallet." },
  { who: "Host and network", what: "The companies that carry the connection to our servers see IP addresses and times, and can keep records under their own rules." },
  { who: "Public RPCs", what: "Your browser asks the chain's own RPC, then PublicNode or dRPC if it does not answer. They see your IP address with your wallet address and orders." },
  { who: "Outside sellers", what: "They decide for themselves what they record when you use a credit. We cannot check it." },
];

/** What stays visible or can go wrong. Shown before every purchase and on /how-it-works. */
export const LIMITS: { title: string; body: string }[] = [
  { title: "The purchase is public", body: "The chain shows which wallet bought from which service, how much, and when. Only the step from that purchase to the later use of a credit is cut." },
  { title: "Few buyers are easy to guess", body: "If one key has few buyers, or you use a credit right after buying it, the seller can guess that it was you. Wait, and prefer keys with many buyers." },
  { title: "Your IP address is visible to the service", body: "When you use a credit, the service sees the connection it came from, like any website does. PEGION does not hide it." },
  { title: "The team runs this website and the first service", body: "So we can see your IP address when you open these pages and again when you use a stock data credit. Our code writes no log of either, and our server refuses every read that names your wallet, but you cannot check that from outside. Another day and another network connection make a match harder." },
  { title: "A public RPC sees your wallet", body: "Your browser asks a public RPC of Robinhood Chain for your balance and your orders. Whoever runs it sees the wallet address together with your IP address." },
  { title: "A seller can refuse a valid credit", body: "Once the signatures are delivered the seller has been paid. If it then refuses your credit, the contract cannot force it. Start with a small order." },
  { title: "Credits are not money", body: "A credit cannot be sold back, cashed out, or sent as USDG. It is worth only what its service gives for it." },
  { title: "Your browser holds the credits", body: "The secrets stay in this browser until you use them. Clearing site data loses them. Save a backup file and keep it private: whoever has it can use the credits. A file saved while an order is waiting also shows which credits that order became." },
];

export const SELLER_LIMITS: string[] = [
  "A service has one key at a time, but a seller can register several services. If you are sent a link to a service nobody else buys from, its key marks you alone. Look at the number of buyers.",
  "Counts of credits and buyers can be raised by a seller who buys from itself, so read them as an upper limit on how many people you are hidden among.",
  "The contract cannot tell whether a key was generated honestly or whether its owner keeps it secret. Whoever holds the private key can make credits.",
  "A seller whose signing key leaks should close the service and announce a new key. The leaked key's credits cannot be told apart from bought ones.",
];

export const NOT_AFFILIATED = "Robinhood, Paxos, Chainlink and Cloudflare are not affiliated with PEGION.";
