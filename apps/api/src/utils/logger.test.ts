import { describe, expect, it, vi } from "vitest";
import { logger } from "./logger";

describe("PII-redacting logger", () => {
  it("redacts sensitive keys before writing to stdout", () => {
    const spy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      logger.info("customer event", {
        awb: "DLV123",
        phone: "9876543210",
        tms_api_key: "secret-key",
        address: { line1: "Flat 302", landmark: "SBI ATM" },
        nested: { text: "raw customer text" },
      });
      const written = String(spy.mock.calls[0]?.[0] ?? "");
      expect(written).toContain("DLV123");
      expect(written).not.toContain("9876543210");
      expect(written).not.toContain("secret-key");
      expect(written).not.toContain("Flat 302");
      expect(written).not.toContain("raw customer text");
      expect(written).toContain("[REDACTED]");
    } finally {
      spy.mockRestore();
    }
  });
});
