import { NextResponse } from "next/server";
import {
  OAUTH_LINK_COOKIE,
  OAUTH_NEXT_COOKIE,
  OAUTH_STATE_COOKIE,
  authRequiredPath,
  getSessionUserIdFromCookies,
  oauthStateCookieOptions,
  randomOAuthState,
  sanitizeOAuthNextPath,
} from "@/lib/auth-session";
import { buildDiscordAuthorizeUrl, buildDiscordRedirectUri } from "@/lib/discord-oauth";
import { getRequestOrigin } from "@/lib/site-base-url";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const origin = getRequestOrigin(req);
    const redirectUri = buildDiscordRedirectUri(origin);
    const state = randomOAuthState();
    const url = buildDiscordAuthorizeUrl(state, redirectUri);
    const link = new URL(req.url).searchParams.get("link") === "1";
    if (link && !(await getSessionUserIdFromCookies())) {
      return NextResponse.redirect(
        `${origin}${authRequiredPath("/profile")}`,
      );
    }
    const res = NextResponse.redirect(url);
    res.cookies.set(OAUTH_STATE_COOKIE, state, oauthStateCookieOptions());
    if (link) {
      res.cookies.set(OAUTH_LINK_COOKIE, "discord", oauthStateCookieOptions());
    } else {
      res.cookies.set(OAUTH_LINK_COOKIE, "", { ...oauthStateCookieOptions(), maxAge: 0 });
    }
    const next = sanitizeOAuthNextPath(
      new URL(req.url).searchParams.get("next"),
    );
    if (next) {
      res.cookies.set(OAUTH_NEXT_COOKIE, next, oauthStateCookieOptions());
    }
    return res;
  } catch {
    const base = getRequestOrigin(req);
    return NextResponse.redirect(
      `${base}${authRequiredPath("/", "discord_config")}`,
    );
  }
}
