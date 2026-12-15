import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// The key ID is public and sent with every request. The secret signs requests and is shown once.
export function generateApiKey(env: "live" | "test") {
  return {
    keyId: `xb_${env}_${crypto.randomBytes(9).toString("base64url")}`,
    secret: `xbs_${crypto.randomBytes(32).toString("base64url")}`,
  };
}

type SecretName = "SESSION_SECRET" | "KEY_ENCRYPTION_SECRET";
const DEV_FILES: Record<SecretName, string> = {
  SESSION_SECRET: "session-secret",
  KEY_ENCRYPTION_SECRET: "key-encryption-secret",
};
const cache = new Map<SecretName, string>();

function appSecret(name: SecretName): string {
  const cached = cache.get(name);
  if (cached) return cached;

  let secret = process.env[name];
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(`${name} must be set to at least 32 characters in production`);
    }
    // Local dev: keep a generated secret next to the embedded database.
    const file = path.join(process.cwd(), ".data", DEV_FILES[name]);
    if (fs.existsSync(file)) {
      secret = fs.readFileSync(file, "utf8").trim();
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      secret = crypto.randomBytes(32).toString("hex");
      fs.writeFileSync(file, secret, { mode: 0o600 });
    }
  }
  cache.set(name, secret);
  return secret;
}

// Secrets that have to be read back (API signing secrets and authenticator
// secrets) are encrypted with AES-256-GCM rather than hashed. Losing
// KEY_ENCRYPTION_SECRET makes everything stored this way unusable.
function encryptionKey(): Buffer {
  return crypto.createHash("sha256").update(appSecret("KEY_ENCRYPTION_SECRET")).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
}

export function decryptSecret(stored: string): string | null {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== "v1" || !iv || !tag || !data) return null;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function signToken(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = crypto.createHmac("sha256", appSecret("SESSION_SECRET")).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verifyToken<T>(token: string | undefined): T | null {
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = crypto.createHmac("sha256", appSecret("SESSION_SECRET")).update(body).digest();
  const actual = Buffer.from(mac, "base64url");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

// A keyed hash for values that must be compared but never read back, such as
// the phone numbers counted by velocity limits. Without the key the hash of a
// phone number could be reversed by trying every number.
export function keyedHash(value: string): string {
  return crypto.createHmac("sha256", appSecret("KEY_ENCRYPTION_SECRET")).update(value).digest("hex");
}
