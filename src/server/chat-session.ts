import "server-only";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/server/auth/session";
import { randomToken, sha256Hex } from "@/server/crypto";
import { prisma } from "@/server/db";
import { claimGuestChat, type ChatOwner } from "@/server/services/live-chat";

const CHAT_COOKIE = "akr_chat";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

async function readGuestToken(): Promise<string | null> {
  const value = (await cookies()).get(CHAT_COOKIE)?.value;
  return value && TOKEN_PATTERN.test(value) ? value : null;
}

/**
 * Whose chat this request may see. Signed-in customers own theirs by user id; visitors are
 * recognised by a random token cookie (only its hash is stored). `create` gives a new visitor a
 * token, and may only be used in Route Handlers and Server Actions because it sets a cookie.
 */
export async function getChatOwner(options: { create?: boolean } = {}): Promise<ChatOwner> {
  const user = await getCurrentUser();
  if (user) return { kind: "user", id: user.id, name: user.name };
  const token = await readGuestToken();
  if (token) return { kind: "guest", tokenHash: sha256Hex(token) };
  if (!options.create) return { kind: "guest", tokenHash: null };

  const created = randomToken(32);
  (await cookies()).set(CHAT_COOKIE, created, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 60,
  });
  return { kind: "guest", tokenHash: sha256Hex(created) };
}

/** After signing in or registering, a chat started as a visitor continues in the account. */
export async function claimChatAfterLogin(userId: string) {
  const token = await readGuestToken();
  if (!token) return;
  await claimGuestChat(prisma, sha256Hex(token), userId).catch((error) => console.error("[live chat] could not move the visitor's chat:", error));
  (await cookies()).delete(CHAT_COOKIE);
}
