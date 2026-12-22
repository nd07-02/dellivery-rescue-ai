import crypto from "crypto";
import { getEnv } from "../config/env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

function resolveKey(rawKey?: string): Buffer {
  const source = rawKey ?? getEnv().ENCRYPTION_KEY;
  if (!source) {
    throw new Error(
      "ENCRYPTION_KEY is not configured. Provide a 32-byte hex or base64 key."
    );
  }
  if (/^[0-9a-fA-F]{64}$/.test(source)) {
    return Buffer.from(source, "hex");
  }
  const asBase64 = Buffer.from(source, "base64");
  if (asBase64.length === 32) {
    return asBase64;
  }
  // Fallback for dev/test passphrases: derive fixed 32-byte key via SHA-256
  return crypto.createHash("sha256").update(source).digest();
}

export function hashSensitive(value: string): string {
  return crypto.createHash("sha256").update(value.trim()).digest("hex");
}

export function encryptString(plaintext: string, rawKey?: string): string {
  const key = resolveKey(rawKey);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptString(ciphertext: string, rawKey?: string): string {
  const key = resolveKey(rawKey);
  const parts = ciphertext.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted payload format");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "[REDACTED_PHONE]";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "[REDACTED_PHONE]";
  return `******${digits.slice(-4)}`;
}
