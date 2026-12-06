import { createRemoteJWKSet, jwtVerify, decodeProtectedHeader } from "jose";
import { AppError } from "./errors.js";

// Checks the login token the browser sends as "Authorization: Bearer <token>".
// Supabase signs these tokens; we verify the signature HERE with its public keys, so no extra
// call to Supabase is needed per request. (Public keys are fetched once and cached by jose.)
export function createAuth(config) {
  const issuer = `${config.SUPABASE_URL}/auth/v1`;
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), { cooldownDuration: 30_000 });
  const secret = config.SUPABASE_JWT_SECRET ? new TextEncoder().encode(config.SUPABASE_JWT_SECRET) : null;

  async function verify(token) {
    const { alg } = decodeProtectedHeader(token);
    // old-style projects sign with a shared secret (HS256); new ones use public/private keys
    const key = alg === "HS256" ? secret : jwks;
    if (!key) throw new Error("no key for this token type");
    const { payload } = await jwtVerify(token, key, { issuer, audience: "authenticated" });
    if (!payload.sub) throw new Error("token has no user");
    return { id: payload.sub, email: payload.email ?? null };
  }

  async function read(req) {
    const header = req.headers.authorization;
    if (!header) return null;
    const [scheme, token] = header.split(" ");
    if (scheme?.toLowerCase() !== "bearer" || !token) throw new AppError("Malformed Authorization header.", { code: "invalid_token", status: 401 });
    try {
      return await verify(token);
    } catch {
      // an expired or forged token is NOT treated as "guest": the frontend must sign in again
      throw new AppError("Your session has expired. Please sign in again.", { code: "invalid_token", status: 401 });
    }
  }

  return {
    // Guests allowed: req.user is the user, or null when no token was sent.
    optionalAuth: async (req, res, next) => {
      req.user = await read(req);
      next();
    },
    // Signed-in users only.
    requireAuth: async (req, res, next) => {
      req.user = await read(req);
      if (!req.user) throw new AppError("Please sign in to do that.", { code: "unauthorized", status: 401 });
      next();
    },
  };
}
