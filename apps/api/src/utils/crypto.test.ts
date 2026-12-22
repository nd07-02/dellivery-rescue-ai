import { describe, expect, it } from "vitest";
import { decryptString, encryptString, hashSensitive, maskPhone } from "./crypto";

describe("crypto utils", () => {
  const key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  it("encrypts and decrypts strings using AES-256-GCM", () => {
    const plain = "tms_secret_key_example";
    const enc = encryptString(plain, key);
    expect(enc).not.toBe(plain);
    expect(enc.split(":")).toHaveLength(3);
    expect(decryptString(enc, key)).toBe(plain);
  });

  it("produces deterministic hashes", () => {
    expect(hashSensitive("abc")).toBe(hashSensitive(" abc "));
  });

  it("masks phone numbers", () => {
    expect(maskPhone("9876543210")).toBe("******3210");
    expect(maskPhone(null)).toBe("[REDACTED_PHONE]");
  });
});
