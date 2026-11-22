import {
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Request } from "express";
import type { Role, Viewer } from "../projects/types.ts";

const sessionDuration = 60 * 60 * 24 * 7;
export const sessionCookie = "cutroom_session";
export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const dummySalt = "0".repeat(32);

export function addUser(
  db: DatabaseSync,
  email: string,
  name: string,
  password: string,
  role: Role,
) {
  email = email.trim().toLowerCase();
  name = name.trim();
  if (
    !emailPattern.test(email) ||
    email.length > 254 ||
    !name ||
    name.length > 80 ||
    password.length < 12 ||
    password.length > 256
  ) {
    throw new Error(
      "Укажите email, имя до 80 символов и пароль от 12 до 256 символов.",
    );
  }
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  db.prepare("INSERT INTO users VALUES (?, ?, ?, ?, ?)").run(
    randomUUID(),
    email,
    name,
    `${salt}:${hash}`,
    role,
  );
}

export function authenticate(
  db: DatabaseSync,
  email: string,
  password: string,
) {
  const user = db
    .prepare("SELECT id, password_hash FROM users WHERE email = ?")
    .get(email) as { id: string; password_hash: string } | undefined;
  const [salt, expected] = user?.password_hash.split(":") ?? [
    dummySalt,
    "0".repeat(128),
  ];
  return timingSafeEqual(
    scryptSync(password, salt, 64),
    Buffer.from(expected, "hex"),
  )
    ? user?.id
    : undefined;
}

export function sessionOptions(origin: string) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: origin.startsWith("https:"),
    path: "/",
  };
}

export function startSession(db: DatabaseSync, userId: string) {
  const token = randomBytes(32).toString("hex");
  const maxAge = sessionDuration * 1000;
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
  db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(
    hashToken(token),
    userId,
    Date.now() + maxAge,
  );
  return { token, maxAge };
}

function getSessionHash(req: Request) {
  const match = req.headers.cookie?.match(
    /(?:^|;\s*)cutroom_session=([0-9a-f]{64})(?:;|$)/,
  );
  return match && hashToken(match[1]);
}

export function endSession(db: DatabaseSync, req: Request) {
  const hash = getSessionHash(req);
  if (hash) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash);
}

export function getViewer(db: DatabaseSync, req: Request) {
  const hash = getSessionHash(req);
  if (!hash) return null;
  return (
    (db
      .prepare(`
    SELECT u.id, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `)
      .get(hash, Date.now()) as Viewer | undefined) ?? null
  );
}

export function allowLogin(db: DatabaseSync, ip: string, email: string) {
  const now = Date.now();
  db.prepare("DELETE FROM login_attempts WHERE expires_at <= ?").run(now);
  const countAttempt = db.prepare(`
    INSERT INTO login_attempts VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = count + 1
    RETURNING count
  `);
  const expires = now + 15 * 60 * 1000;
  const address = countAttempt.get(`ip:${ip}`, expires);
  if (Number(address?.count) > 60) return false;
  return Number(countAttempt.get(`email:${email}`, expires)?.count) <= 10;
}
