import { describe, expect, it } from "vitest";
import {
  buildIdempotencyKey,
  verifyActionInTmsShipment,
} from "./recovery.service";

describe("recovery service helpers (Day 3)", () => {
  it("produces deterministic idempotency keys for identical logical actions", () => {
    const k1 = buildIdempotencyKey({
      actionType: "reattempt",
      awb: "DLV123",
      conversationId: "conv-1",
      payload: { date: "2026-12-25", slot: "evening" },
    });
    const k2 = buildIdempotencyKey({
      actionType: "reattempt",
      awb: "DLV123",
      conversationId: "conv-1",
      payload: { date: "2026-12-25", slot: "evening" },
    });
    const k3 = buildIdempotencyKey({
      actionType: "reattempt",
      awb: "DLV123",
      conversationId: "conv-1",
      payload: { date: "2026-12-26", slot: "morning" },
    });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it("verifies reattempt in TMS shipment timeline after a lost write response", () => {
    expect(
      verifyActionInTmsShipment(
        "reattempt",
        { date: "2026-12-25", slot: "evening" },
        {
          awb: "DLV123",
          status: "reattempt_scheduled",
          timeline: [{ event: "reattempt", date: "2026-12-25", slot: "evening" }],
        }
      )
    ).toBe(true);

    expect(
      verifyActionInTmsShipment(
        "reattempt",
        { date: "2026-12-25", slot: "evening" },
        {
          awb: "DLV123",
          status: "ndr_open",
          timeline: [{ event: "ndr_created" }],
        }
      )
    ).toBe(false);
  });

  it("verifies address_update, prepaid, rto, and opt_out from TMS snapshot", () => {
    expect(
      verifyActionInTmsShipment(
        "address_update",
        { pincode: "560038" },
        { awb: "DLV1", address: { pincode: "560038" } }
      )
    ).toBe(true);

    expect(
      verifyActionInTmsShipment(
        "prepaid",
        {},
        { awb: "DLV1", payment_mode: "PREPAID" }
      )
    ).toBe(true);

    expect(
      verifyActionInTmsShipment("rto", { reason: "refused" }, { awb: "DLV1", status: "rto_confirmed" })
    ).toBe(true);

    expect(
      verifyActionInTmsShipment("opt_out", {}, { awb: "DLV1", status: "opted_out" })
    ).toBe(true);
  });
});
