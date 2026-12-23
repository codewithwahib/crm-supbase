// src/lib/auth.ts
// Simple cookie auth (JWT via jose, works in middleware / Edge runtime)
import { SignJWT, jwtVerify } from "jose";

export const COOKIE_NAME = "estimation_session";

export type Session = { sub: string; username: string };

function getSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is missing in environment variables");
  return new TextEncoder().encode(secret);
}

export async function signToken({ sub, username }: Session) {
  return new SignJWT({ username })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getSecret());
}

export async function verifyToken(token: string): Promise<Session | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret(), { algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.username !== "string") return null;
    return { sub: payload.sub, username: payload.username };
  } catch {
    return null;
  }
}
