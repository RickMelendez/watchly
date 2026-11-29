import { HttpError } from "./http.ts";

// shortcut: PBKDF2 rounds stay low so register and login fit the Workers Free
// 10ms CPU cap. Raise the count if the plan CPU limit goes up.
const PBKDF2_ITERATIONS = 10_000;
const HASH_BITS = 256;
const SALT_BYTES = 16;
const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;
export const MIN_JWT_SECRET_LENGTH = 32;

export type AuthUser = { id: number; email: string };

type TokenPayload = AuthUser & { exp: number };

export function requireJwtSecret(secret: string | undefined): string {
  const value = secret?.trim() ?? "";
  if (value.length < MIN_JWT_SECRET_LENGTH) {
    throw new HttpError(
      500,
      "JWT_SECRET is not configured. Set a secret of at least 32 characters with: wrangler secret put JWT_SECRET",
    );
  }
  return value;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await deriveBits(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1) return false;
  const salt = base64UrlToBytes(parts[2]);
  const expected = base64UrlToBytes(parts[3]);
  const actual = await deriveBits(password, salt, iterations);
  return timingSafeEqual(actual, expected);
}

export async function signToken(user: AuthUser, secret: string, nowSeconds = unixSeconds()): Promise<string> {
  const header = bytesToBase64Url(encodeJson({ alg: "HS256", typ: "JWT" }));
  const payload = bytesToBase64Url(encodeJson({
    user_id: user.id,
    email: user.email,
    exp: nowSeconds + TOKEN_TTL_SECONDS,
  }));
  const signingInput = `${header}.${payload}`;
  const signature = await hmac(secret, signingInput);
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

export async function verifyToken(token: string, secret: string, nowSeconds = unixSeconds()): Promise<AuthUser | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const header = parseJson(parts[0]);
    if (!header || header.alg !== "HS256" || header.typ !== "JWT") return null;
    const signature = base64UrlToBytes(parts[2]);
    const valid = await hmacVerify(secret, `${parts[0]}.${parts[1]}`, signature);
    if (!valid) return null;
    const payload = parseJson(parts[1]);
    if (!isTokenPayload(payload) || payload.exp <= nowSeconds) return null;
    return { id: payload.user_id, email: payload.email };
  } catch {
    return null;
  }
}

async function deriveBits(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encodeText(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    HASH_BITS,
  );
  return new Uint8Array(bits);
}

async function hmac(secret: string, value: string): Promise<Uint8Array> {
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, encodeText(value));
  return new Uint8Array(signature);
}

async function hmacVerify(secret: string, value: string, signature: Uint8Array): Promise<boolean> {
  const key = await hmacKey(secret);
  return crypto.subtle.verify("HMAC", key, signature as BufferSource, encodeText(value));
}

function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encodeText(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function timingSafeEqual(actual: Uint8Array, expected: Uint8Array): boolean {
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

function isTokenPayload(value: unknown): value is { user_id: number; email: string; exp: number } {
  if (!value || typeof value !== "object") return false;
  const payload = value as TokenPayload & { user_id?: unknown };
  return typeof payload.user_id === "number"
    && Number.isSafeInteger(payload.user_id)
    && payload.user_id > 0
    && typeof payload.email === "string"
    && typeof payload.exp === "number";
}

function parseJson(segment: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment))) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function encodeJson(value: unknown): Uint8Array {
  return encodeText(JSON.stringify(value));
}

function encodeText(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function unixSeconds(): number {
  return Math.floor(Date.now() / 1000);
}
