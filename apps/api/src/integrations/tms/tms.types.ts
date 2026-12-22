import { z } from "zod";

export const TmsNdrReasonSchema = z.enum([
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
]);

export type TmsNdrReason = z.infer<typeof TmsNdrReasonSchema>;

export const TmsDeliverySlotSchema = z.enum(["morning", "afternoon", "evening"]);
export type TmsDeliverySlot = z.infer<typeof TmsDeliverySlotSchema>;

export const TmsNdrEventSchema = z.object({
  ndr_id: z.string(),
  awb: z.string(),
  brand: z.string().optional().default("Unknown"),
  reason_code: z.string(),
  courier_remark: z.string().nullable().optional(),
  attempt_no: z.number().int().optional().default(1),
  attempted_at: z.string(),
  payment_mode: z.string().optional().default("COD"),
  cod_amount: z.coerce.number().optional().default(0),
  customer: z
    .object({
      name: z.string().nullable().optional(),
      phone: z.string().nullable().optional(),
      preferred_language: z.string().nullable().optional(),
    })
    .optional(),
  address: z
    .object({
      line1: z.string().nullable().optional(),
      landmark: z.string().nullable().optional(),
      city: z.string().nullable().optional(),
      pincode: z.string().nullable().optional(),
    })
    .optional(),
  items: z
    .array(
      z.object({
        sku: z.string(),
        name: z.string(),
        qty: z.number().int(),
      })
    )
    .optional()
    .default([]),
  status: z.string().optional(),
});

export type TmsNdrEvent = z.infer<typeof TmsNdrEventSchema>;

export const TmsPaginatedNdrSchema = z.object({
  data: z.array(TmsNdrEventSchema),
  page: z.number().int().optional(),
  per_page: z.number().int().optional(),
  total: z.number().int().optional(),
  next_page: z.number().int().nullable().optional().default(null),
});

export type TmsPaginatedNdr = z.infer<typeof TmsPaginatedNdrSchema>;

export interface TmsShipmentResponse {
  awb: string;
  status?: string;
  payment_mode?: string;
  cod_amount?: number;
  brand?: string;
  reason_code?: string;
  address?: {
    line1?: string;
    landmark?: string;
    city?: string;
    pincode?: string;
  };
  timeline?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface TmsPincodeResponse {
  pincode: string;
  serviceable: boolean;
  city?: string;
  state?: string;
  cod_available?: boolean;
  [key: string]: unknown;
}

export interface ReattemptRequest {
  date: string;
  slot: TmsDeliverySlot;
  note?: string;
}

export interface AddressUpdateRequest {
  line1: string;
  landmark: string;
  city: string;
  pincode: string;
}

export interface TmsErrorContext {
  status?: number;
  retryAfterMs?: number;
  isTimeout?: boolean;
  isNetworkError?: boolean;
  isWrite?: boolean;
}

export class TmsApiError extends Error {
  public readonly status?: number;
  public readonly retryAfterMs?: number;
  public readonly isTimeout: boolean;
  public readonly isNetworkError: boolean;
  public readonly isWrite: boolean;
  public readonly responseBody?: unknown;

  constructor(message: string, ctx: TmsErrorContext & { responseBody?: unknown } = {}) {
    super(message);
    this.name = "TmsApiError";
    this.status = ctx.status;
    this.retryAfterMs = ctx.retryAfterMs;
    this.isTimeout = Boolean(ctx.isTimeout);
    this.isNetworkError = Boolean(ctx.isNetworkError);
    this.isWrite = Boolean(ctx.isWrite);
    this.responseBody = ctx.responseBody;
  }

  get isAmbiguousWrite(): boolean {
    if (!this.isWrite) return false;
    if (this.isTimeout || this.isNetworkError) return true;
    return this.status !== undefined && this.status >= 500;
  }

  get isRetryable(): boolean {
    if (this.status === 429) return true;
    if (this.status !== undefined && this.status >= 500) return true;
    if (this.isTimeout || this.isNetworkError) return true;
    return false;
  }
}
