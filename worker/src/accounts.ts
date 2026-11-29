import { hashPassword, requireJwtSecret, signToken, verifyPassword, verifyToken, type AuthUser } from "./auth.ts";
import type { AppEnv } from "./env.ts";
import { HttpError, json, readJson, textField } from "./http.ts";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 200;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function register(request: Request, env: AppEnv): Promise<Response> {
  const secret = requireJwtSecret(env.JWT_SECRET);
  const body = await readJson(request);
  const name = textField(body.name);
  const email = textField(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (!name || !email || !password) throw new HttpError(400, "Missing required fields");
  if (name.length > MAX_NAME_LENGTH) throw new HttpError(400, "Name must be 100 characters or fewer");
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    throw new HttpError(400, "Enter a valid email address");
  }
  if (password.length < MIN_PASSWORD_LENGTH) throw new HttpError(400, "Password must be at least 8 characters");
  if (password.length > MAX_PASSWORD_LENGTH) throw new HttpError(400, "Password must be 128 characters or fewer");

  const passwordHash = await hashPassword(password);
  let userId: number;
  try {
    const inserted = await env.DB.prepare(
      "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
    ).bind(name, email, passwordHash).run();
    userId = inserted.meta.last_row_id;
  } catch (error) {
    if (String(error).includes("UNIQUE")) throw new HttpError(409, "Email already exists");
    throw error;
  }
  const user = { id: userId, email };
  const accessToken = await signToken(user, secret);
  return json({
    message: "User registered successfully",
    access_token: accessToken,
    user: { id: user.id, name, email },
  }, 201);
}

export async function login(request: Request, env: AppEnv): Promise<Response> {
  const secret = requireJwtSecret(env.JWT_SECRET);
  const body = await readJson(request);
  const email = textField(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) throw new HttpError(400, "Missing email or password");
  if (email.length > MAX_EMAIL_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new HttpError(401, "Invalid email or password");
  }
  const row = await env.DB.prepare(
    "SELECT id, password_hash FROM users WHERE email = ?",
  ).bind(email).first<{ id: number; password_hash: string }>();
  // shortcut: a missing user still runs PBKDF2 so login timing is closer.
  // This is not a shared rate limiter. The Free plan has no durable limiter that
  // an attacker could not also fill with D1 writes.
  const hash = row?.password_hash ?? await hashPassword(password);
  const matches = row ? await verifyPassword(password, hash) : false;
  if (!row || !matches) throw new HttpError(401, "Invalid email or password");
  const accessToken = await signToken({ id: row.id, email }, secret);
  return json({ message: "Login successful", access_token: accessToken });
}

export async function requireUser(request: Request, env: AppEnv): Promise<AuthUser> {
  const secret = requireJwtSecret(env.JWT_SECRET);
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (!token) throw new HttpError(401, "Token is missing");
  const user = await verifyToken(token, secret);
  if (!user) throw new HttpError(401, "Invalid token");
  const row = await env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(user.id).first<{ id: number }>();
  if (!row) throw new HttpError(401, "Invalid token");
  return user;
}
