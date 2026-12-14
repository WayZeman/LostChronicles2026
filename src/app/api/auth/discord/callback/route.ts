import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  OAUTH_LINK_COOKIE,
  OAUTH_NEXT_COOKIE,
  OAUTH_STATE_COOKIE,
  SESSION_COOKIE,
  authRequiredPath,
  getSessionUserIdFromCookies,
  sessionCookieOptions,
  signSessionToken,
  sanitizeOAuthNextPath,
} from "@/lib/auth-session";
import {
  discordDisplayName,
  exchangeDiscordCode,
  fetchDiscordMe,
} from "@/lib/discord-oauth";
import { buildDiscordRedirectUri } from "@/lib/discord-oauth";
import {
  linkDiscordAccount,
  upsertDiscordUser,
  userHasGameNickname,
} from "@/lib/proposals-queries";
import { profileSetupPath } from "@/lib/profile-setup-path";
import { getRequestOrigin } from "@/lib/site-base-url";

export const dynamic = "force-dynamic";

const clearCookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 0,
};

function clearOAuthStateCookie(res: NextResponse): void {
  res.cookies.set(OAUTH_STATE_COOKIE, "", clearCookie);
}

function clearOAuthNextCookie(res: NextResponse): void {
  res.cookies.set(OAUTH_NEXT_COOKIE, "", clearCookie);
}

function clearOAuthLinkCookie(res: NextResponse): void {
  res.cookies.set(OAUTH_LINK_COOKIE, "", clearCookie);
}

export async function GET(req: Request) {
  const base = getRequestOrigin(req);
  const redirectUri = buildDiscordRedirectUri(base);
  const jar = await cookies();
  const linking = jar.get(OAUTH_LINK_COOKIE)?.value === "discord";
  const fail = (error: string) => {
    const nextStored = jar.get(OAUTH_NEXT_COOKIE)?.value;
    const nextPath = sanitizeOAuthNextPath(nextStored) ?? "/proposals";
    const res = NextResponse.redirect(
      linking
        ? `${base}/profile?link=failed`
        : `${base}${authRequiredPath(nextPath, error)}`,
    );
    clearOAuthStateCookie(res);
    clearOAuthNextCookie(res);
    clearOAuthLinkCookie(res);
    return res;
  };

  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const stored = jar.get(OAUTH_STATE_COOKIE)?.value;

  if (!code || !state || !stored || state !== stored) {
    return fail("oauth");
  }

  try {
    const tokenRes = await exchangeDiscordCode(code, redirectUri);
    const me = await fetchDiscordMe(tokenRes.access_token);
    const display = discordDisplayName(me);
    if (linking) {
      const sessionUserId = await getSessionUserIdFromCookies();
      if (!sessionUserId) return fail("oauth");
      const linked = await linkDiscordAccount(sessionUserId, me.id);
      const res = NextResponse.redirect(
        `${base}/profile?link=${linked === "linked" ? "discord" : "taken"}`,
      );
      clearOAuthStateCookie(res);
      clearOAuthNextCookie(res);
      clearOAuthLinkCookie(res);
      return res;
    }
    const userId = await upsertDiscordUser({
      discordId: me.id,
      username: display.slice(0, 100),
      avatar: me.avatar,
    });
    const session = await signSessionToken(userId);
    const nextStored = jar.get(OAUTH_NEXT_COOKIE)?.value;
    const nextPath = sanitizeOAuthNextPath(nextStored) ?? "/proposals";
    const needsNick = !(await userHasGameNickname(userId));
    const dest = needsNick ? profileSetupPath(nextPath) : nextPath;
    const res = NextResponse.redirect(`${base}${dest}`);
    clearOAuthStateCookie(res);
    clearOAuthNextCookie(res);
    clearOAuthLinkCookie(res);
    res.cookies.set(SESSION_COOKIE, session, sessionCookieOptions());
    return res;
  } catch {
    return fail("discord");
  }
}
