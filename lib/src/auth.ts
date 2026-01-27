import { randomBytes, createHash } from "crypto";
import { TOKEN_URL, CLIENT_ID, REDIRECT_URI } from "./constants";
import { TokenResult, JWTPayload } from "./types";

// Helper to encode buffer to base64url (RFC 4648)
function base64URLEncode(buffer: Buffer): string {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

export function generateState(): string {
  return randomBytes(16).toString("hex");
}

export async function generatePKCE() {
  const verifier = base64URLEncode(randomBytes(32));
  const challenge = base64URLEncode(
    createHash("sha256").update(verifier).digest(),
  );
  return { verifier, challenge };
}

export function decodeJWT(token: string): JWTPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = Buffer.from(parts[1], "base64").toString("utf-8");
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

export async function exchangeCodeForToken(
  code: string,
  verifier: string,
): Promise<TokenResult> {
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: CLIENT_ID,
    code,
    code_verifier: verifier,
    redirect_uri: REDIRECT_URI,
  });

  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
    });

    if (!res.ok) {
      // console.error('Token exchange failed', await res.text());
      return { type: "failed" };
    }

    const data = (await res.json()) as any;
    return {
      type: "success",
      access: data.access_token,
      refresh: data.refresh_token,
      expires: Date.now() + data.expires_in * 1000,
    };
  } catch (e) {
    // console.error('Token exchange error', e);
    return { type: "failed" };
  }
}

export async function refreshAccessToken(
  refreshToken: string,
): Promise<TokenResult> {
  const params = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: CLIENT_ID,
  });

  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
    });

    if (!res.ok) {
      return { type: "failed" };
    }

    const data = (await res.json()) as any;
    return {
      type: "success",
      access: data.access_token,
      refresh: data.refresh_token,
      expires: Date.now() + data.expires_in * 1000,
    };
  } catch {
    return { type: "failed" };
  }
}
