import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { isValidPincodeFormat } from "../policies/opt-out.policy";
import { getValidReattemptDates } from "../../utils/ist-dates";
import type { DeliverySlot, PendingAction, ShipmentContext } from "../schemas/agent.schemas";

export interface ExecutionOutcome {
  status: "VERIFIED" | "UNKNOWN" | "FAILED" | "REQUIRES_HUMAN" | "SKIPPED";
  idempotencyKey?: string;
  response?: Record<string, unknown>;
  error?: string;
}

/**
 * Controlled backend tool port.
 * Day 3 implements full DB-locked, idempotent, read-after-write verified TMS execution.
 * No raw HTTP access is ever exposed to the LLM.
 */
export interface RecoveryToolPort {
  getShipmentDetails(): Promise<ShipmentContext>;
  getAvailableSlots(): Promise<{ dates: string[]; slots: DeliverySlot[] }>;
  checkPincodeServiceability(pincode: string): Promise<{
    pincode: string;
    serviceable: boolean;
    city?: string;
  }>;
  executeAction(action: PendingAction): Promise<ExecutionOutcome>;
  recordOptOut(reason: string): Promise<ExecutionOutcome>;
  requestHumanTakeover(reason: string): Promise<void>;
}

/**
 * LangChain tool definitions backed strictly by RecoveryToolPort.
 * Exposes all 10 controlled capabilities documented in ARCHITECTURE.md.
 */
export function buildControlledRecoveryTools(port: RecoveryToolPort) {
  return [
    tool(
      async () => JSON.stringify(await port.getShipmentDetails()),
      {
        name: "get_shipment_details",
        description: "Reads non-PII shipment details, brand policy, and NDR reason code.",
        schema: z.object({}),
      }
    ),
    tool(
      async () => JSON.stringify(await port.getAvailableSlots()),
      {
        name: "get_available_slots",
        description: "Returns valid IST re-attempt dates (today..+3, non-Sunday) and slots.",
        schema: z.object({}),
      }
    ),
    tool(
      async ({ pincode }) => {
        if (!isValidPincodeFormat(pincode)) {
          return JSON.stringify({ pincode, validFormat: false, serviceable: false });
        }
        const res = await port.checkPincodeServiceability(pincode);
        return JSON.stringify({ ...res, validFormat: true });
      },
      {
        name: "check_pincode_serviceability",
        description: "Checks if a 6-digit Indian pincode is serviceable in the TMS.",
        schema: z.object({ pincode: z.string() }),
      }
    ),
    tool(
      async (input) => {
        const missing: string[] = [];
        if (!input.line1.trim()) missing.push("line1");
        if (!input.landmark.trim()) missing.push("landmark");
        if (!isValidPincodeFormat(input.pincode)) missing.push("pincode");
        return JSON.stringify({ valid: missing.length === 0, missing });
      },
      {
        name: "validate_delivery_address",
        description: "Validates house/flat number, landmark, and 6-digit pincode.",
        schema: z.object({
          line1: z.string(),
          landmark: z.string(),
          city: z.string().optional(),
          pincode: z.string(),
        }),
      }
    ),
    tool(
      async ({ date, day_offset, slot, note }) =>
        JSON.stringify(
          await port.executeAction({ type: "reattempt", date, day_offset, slot, note })
        ),
      {
        name: "schedule_redelivery",
        description: "Schedules a confirmed re-attempt delivery in the TMS.",
        schema: z.object({
          date: z.string(),
          day_offset: z.number().int().min(0).max(3),
          slot: z.enum(["morning", "afternoon", "evening"]),
          note: z.string().optional(),
        }),
      }
    ),
    tool(
      async ({ line1, landmark, city, pincode }) =>
        JSON.stringify(
          await port.executeAction({ type: "address_update", line1, landmark, city, pincode })
        ),
      {
        name: "update_delivery_address",
        description: "Updates a confirmed, serviceable delivery address in the TMS.",
        schema: z.object({
          line1: z.string(),
          landmark: z.string(),
          city: z.string(),
          pincode: z.string(),
        }),
      }
    ),
    tool(
      async () => JSON.stringify(await port.executeAction({ type: "prepaid" })),
      {
        name: "switch_to_prepaid",
        description: "Switches a confirmed COD shipment to prepaid mode in the TMS.",
        schema: z.object({}),
      }
    ),
    tool(
      async ({ reason }) =>
        JSON.stringify(await port.executeAction({ type: "rto", reason })),
      {
        name: "confirm_rto",
        description: "Confirms a customer-approved return-to-origin (RTO) in the TMS.",
        schema: z.object({ reason: z.string() }),
      }
    ),
    tool(
      async ({ reason }) => {
        await port.requestHumanTakeover(reason);
        return JSON.stringify({ escalated: true });
      },
      {
        name: "request_human_takeover",
        description: "Escalates the conversation to Dellivery ops desk.",
        schema: z.object({ reason: z.string() }),
      }
    ),
    tool(
      async ({ reason }) => JSON.stringify(await port.recordOptOut(reason)),
      {
        name: "record_customer_opt_out",
        description: "Immediately opts the customer out locally and calls TMS /opt-out.",
        schema: z.object({ reason: z.string() }),
      }
    ),
  ];
}

export function buildIstDateOptions(now: Date = new Date()): Array<{
  date: string;
  dayOffset: number;
  label: string;
}> {
  const validDates = new Set(getValidReattemptDates(now));
  const out: Array<{ date: string; dayOffset: number; label: string }> = [];
  const labels = ["today", "tomorrow", "day after tomorrow", "in 3 days"];
  for (let offset = 0; offset <= 3; offset++) {
    const candidate = new Date(now.getTime() + offset * 86_400_000);
    const ymd = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(candidate);
    if (validDates.has(ymd)) {
      const weekday = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        weekday: "short",
      }).format(new Date(`${ymd}T12:00:00+05:30`));
      out.push({ date: ymd, dayOffset: offset, label: `${labels[offset]}, ${weekday}` });
    }
  }
  return out;
}
