import { test } from "node:test";
import assert from "node:assert/strict";

// A store whose calls throw an error carrying a credential, and an RPC URL with a secret path that refuses connections.
const SECRET = "redis://user:secret@host:6379";
const failing = new Proxy({}, { get: (_t, k) => (k === "incrByEx" ? async () => 1 : async () => Promise.reject(new Error(`connect ECONNREFUSED ${SECRET}`))) });
(globalThis as Record<string, unknown>).__pegionStore = { connecting: null, cached: failing };
process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL = "http://127.0.0.1:9/key-SECRETRPC";
process.env.NEXT_PUBLIC_PEGION_LOCAL_ESCROW = "0x" + "ab".repeat(20);
process.env.NEXT_PUBLIC_PEGION_LOCAL_SERVICE = "1";
process.env.NEXT_PUBLIC_PEGION_SELLER_URL = "http://127.0.0.1:9";

test("no error text, URL or credential reaches the public routes", async () => {
  const logged = console.error;
  console.error = () => {};
  try {
    for (const path of ["proof", "health", "state", "seller"]) {
      const { GET } = (await import(`../../app/api/${path}/route`)) as { GET: (r: Request) => Promise<Response> };
      const res = await GET(new Request(`http://localhost/api/${path}`));
      const text = await res.text();
      assert.equal(res.status, 200, text.slice(0, 200));
      for (const leak of ["user:secret", "redis:", "user:", "ECONNREFUSED", "SECRETRPC", "127.0.0.1:9"]) assert.equal(text.includes(leak), false, `"${leak}" leaked from ${path}`);
      const j = JSON.parse(text);
      if (path === "state") assert.equal(j.counts, null, "a failed read must not look like zero");
      if (path === "seller") assert.deepEqual([j.configured, j.reachable, j.selling], [true, false, false]);
    }
  } finally {
    console.error = logged;
  }
});

test("public errors are fixed words", async () => {
  const { classify, publicError } = await import("./public-error");
  const logged = console.error;
  console.error = () => {};
  try {
    assert.equal(publicError("escrow", new Error(`boom ${SECRET}`)), "escrow: failed");
    assert.equal(classify(new Error("RPC 429: Too Many Requests")), "rpc busy");
  } finally {
    console.error = logged;
  }
});
