// HMAC-SHA256 request signing, shared by both directions of the n8n
// integration. The signed message binds the timestamp, method, path and raw
// body, so a captured signature cannot be replayed against another endpoint
// or after the replay window.
//
//   message   = `${timestamp}.${METHOD}.${path}.${body}`
//   signature = hex(HMAC_SHA256(secret, message))
//
// The n8n Code nodes implement the same format (see n8n/workflows).

export const REPLAY_WINDOW_SECONDS = 300;

const encoder = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function signedMessage(timestamp: string, method: string, path: string, body: string) {
  return `${timestamp}.${method.toUpperCase()}.${path}.${body}`;
}

export async function sign(
  secret: string,
  timestamp: string,
  method: string,
  path: string,
  body: string,
): Promise<string> {
  return hmacHex(secret, signedMessage(timestamp, method, path, body));
}

// Constant-time compare so the check does not leak how many leading
// characters of a forged signature were right.
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verify(opts: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  method: string;
  path: string;
  body: string;
  nowSeconds?: number;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { secret, timestamp, signature, method, path, body } = opts;
  if (!timestamp || !signature) return { ok: false, reason: "missing signature headers" };
  const ts = Number(timestamp);
  if (!Number.isInteger(ts)) return { ok: false, reason: "bad timestamp" };
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > REPLAY_WINDOW_SECONDS) return { ok: false, reason: "timestamp outside replay window" };
  const expected = await sign(secret, timestamp, method, path, body);
  if (!timingSafeEqual(expected, signature.toLowerCase())) return { ok: false, reason: "bad signature" };
  return { ok: true };
}
