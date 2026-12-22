import { describe, expect, it } from "vitest";
import { TmsNdrEventSchema } from "../../integrations/tms/tms.types";

describe("TMS NDR schema compatibility (sanitized fixture)", () => {
  it("parses the exact NDR event shape seen in the pilot pack", () => {
    const sample = {
      ndr_id: "NDR_FIXTURE_0001",
      awb: "DLV_FIXTURE_1000",
      brand: "Wakefit",
      reason_code: "ADDRESS_ISSUE",
      courier_remark: "Incomplete address",
      attempt_no: 2,
      attempted_at: "2026-12-21T10:00:00.000Z",
      payment_mode: "COD",
      cod_amount: 649,
      customer: {
        name: "Test Buyer",
        phone: "9000000000",
        preferred_language: null,
      },
      address: {
        line1: "100 Sample Road",
        city: "Bengaluru",
        pincode: "560038",
      },
      items: [{ sku: "SKU100", name: "Sample Item", qty: 1 }],
    };

    const parsed = TmsNdrEventSchema.parse(sample);
    expect(parsed.reason_code).toBe("ADDRESS_ISSUE");
    expect(parsed.customer?.preferred_language).toBeNull();
    expect(parsed.items).toHaveLength(1);
  });
});
