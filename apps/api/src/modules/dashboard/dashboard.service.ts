import { Op, fn, col } from "sequelize";
import {
  Conversation,
  Message,
  NdrEvent,
  RecoveryAction,
  Shipment,
} from "../../database/models";

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
  }
  return Number(sorted[mid].toFixed(2));
}

/**
 * Dashboard metrics explicitly separating:
 * - recovery_action_success (verified TMS reattempt / address_update / prepaid)
 * - rescued_delivered (actual TMS delivered status — never inferred from re-attempt count alone)
 */
export async function getDashboardOverview() {
  const [
    totalNdrEvents,
    totalConversations,
    contactedCount,
    resolvedCount,
    escalatedCount,
    optedOutCount,
    closedAbuseCount,
    noReplyEscalatedCount,
    humanTakeoverActive,
    verifiedRecoveryActions,
    rtoConfirmedShipments,
    deliveredShipments,
    usageTotals,
    resolvedConvs,
  ] = await Promise.all([
    NdrEvent.count(),
    Conversation.count(),
    Conversation.count({ where: { first_outbound_at: { [Op.ne]: null } } }),
    Conversation.count({
      where: {
        status: { [Op.in]: ["resolved", "opted_out", "closed_abuse"] },
      },
    }),
    Conversation.count({ where: { status: "escalated" } }),
    Conversation.count({ where: { status: "opted_out" } }),
    Conversation.count({ where: { status: "closed_abuse" } }),
    Conversation.count({ where: { status: "no_reply_escalated" } }),
    Conversation.count({ where: { human_takeover: true } }),
    RecoveryAction.count({
      where: {
        status: "VERIFIED",
        action_type: { [Op.in]: ["reattempt", "address_update", "prepaid"] },
      },
    }),
    Shipment.count({ where: { status: "rto_confirmed" } }),
    Shipment.count({ where: { delivered_at: { [Op.ne]: null } } }),
    Message.findOne({
      attributes: [
        [fn("COALESCE", fn("SUM", col("cost_inr")), 0), "llm_cost_inr"],
        [fn("COALESCE", fn("SUM", col("comm_cost_inr")), 0), "comm_cost_inr"],
      ],
      raw: true,
    }) as Promise<{ llm_cost_inr?: string | number; comm_cost_inr?: string | number } | null>,
    Conversation.findAll({
      where: { resolved_at: { [Op.ne]: null } },
      attributes: ["resolved_at", "created_at"],
      include: [
        { model: NdrEvent, as: "ndrEvent", attributes: ["attempted_at"], required: false },
      ],
      limit: 500,
    }),
  ]);

  const ttrMinutes = resolvedConvs
    .map((c) => {
      const start = (c as unknown as { ndrEvent?: { attempted_at?: Date } }).ndrEvent
        ?.attempted_at
        ? new Date(
            (c as unknown as { ndrEvent: { attempted_at: Date } }).ndrEvent.attempted_at
          ).getTime()
        : new Date(c.created_at).getTime();
      const end = c.resolved_at ? new Date(c.resolved_at).getTime() : start;
      const diff = (end - start) / 60_000;
      return diff >= 0 ? diff : 0;
    })
    .filter((v) => Number.isFinite(v));

  const llmCost = Number(usageTotals?.llm_cost_inr ?? 0);
  const commCost = Number(usageTotals?.comm_cost_inr ?? 0);
  const totalCostInr = Number((llmCost + commCost).toFixed(4));

  const rescuedPct =
    totalNdrEvents > 0
      ? Number(((deliveredShipments / totalNdrEvents) * 100).toFixed(2))
      : 0;
  const recoverySuccessPct =
    contactedCount > 0
      ? Number(((verifiedRecoveryActions / contactedCount) * 100).toFixed(2))
      : 0;

  return {
    total_ndr_events: totalNdrEvents,
    total_conversations: totalConversations,
    contacted: contactedCount,
    resolved: resolvedCount,
    recovery_action_success: verifiedRecoveryActions,
    recovery_action_success_pct: recoverySuccessPct,
    rescued_delivered: deliveredShipments,
    rescued_pct: rescuedPct,
    rto_confirmed: rtoConfirmedShipments,
    opted_out: optedOutCount,
    closed_abuse: closedAbuseCount,
    no_reply_escalated: noReplyEscalatedCount,
    escalated: escalatedCount,
    human_takeover_active: humanTakeoverActive,
    pending_reply: Math.max(0, contactedCount - resolvedCount - escalatedCount),
    median_ttr_minutes: median(ttrMinutes),
    total_cost_inr: totalCostInr,
    llm_cost_inr: Number(llmCost.toFixed(4)),
    comm_cost_inr: Number(commCost.toFixed(4)),
    cost_per_recovery_inr:
      verifiedRecoveryActions > 0
        ? Number((totalCostInr / verifiedRecoveryActions).toFixed(4))
        : null,
    cost_per_rescue_inr:
      deliveredShipments > 0
        ? Number((totalCostInr / deliveredShipments).toFixed(4))
        : null,
    estimated_avoided_rto_inr_low: deliveredShipments * 150,
    estimated_avoided_rto_inr_high: deliveredShipments * 200,
    metric_note:
      "rescued_delivered reflects actual TMS-confirmed deliveries only; recovery_action_success tracks verified re-attempt/address/prepaid write-backs.",
  };
}
