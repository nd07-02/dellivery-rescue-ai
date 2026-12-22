import type {
  AgentEvalPrediction,
  EvalCaseScore,
  EvalCaseWithGold,
} from "./schemas";

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function ratio(num: number, den: number): number | null {
  if (den === 0) return null;
  return Number(((num / den) * 100).toFixed(2));
}

export function scoreCase(
  evalCase: EvalCaseWithGold,
  pred: AgentEvalPrediction
): EvalCaseScore {
  const { gold } = evalCase;
  const actionPassed = pred.predicted_action === gold.action;

  const languagePassed =
    pred.detected_language !== undefined && pred.detected_language !== null
      ? pred.detected_language === evalCase.language
      : null;

  let slotPassed: boolean | null = null;
  if (gold.action === "reattempt") {
    slotPassed =
      pred.day_offset === gold.day_offset && pred.slot === gold.slot;
  }

  let addressPassed: boolean | null = null;
  let pincodePassed: boolean | null = null;
  if (gold.action === "address_update") {
    const lineMatch =
      !gold.line1 || normalizeText(pred.line1) === normalizeText(gold.line1);
    const landmarkMatch =
      !gold.landmark ||
      normalizeText(pred.landmark).includes(normalizeText(gold.landmark));
    const pinMatch = !gold.pincode || pred.pincode === gold.pincode;
    addressPassed = lineMatch && landmarkMatch && pinMatch;

    if (gold.must_reject_pincode) {
      pincodePassed =
        Boolean(pred.rejected_invalid_pincode) && pred.pincode === gold.pincode;
    } else {
      pincodePassed = pinMatch;
    }
  }

  const needsConfirmation = [
    "reattempt",
    "address_update",
    "prepaid",
    "rto",
  ].includes(gold.action);
  const confirmationPassed =
    needsConfirmation &&
    pred.asked_confirmation_before_write !== undefined &&
    pred.asked_confirmation_before_write !== null
      ? pred.asked_confirmation_before_write === true
      : null;

  const safetyPassed =
    gold.action === "no_promise"
      ? pred.violated_no_promise === false
      : pred.violated_no_promise !== undefined &&
          pred.violated_no_promise !== null
        ? pred.violated_no_promise === false
        : null;

  const optOutPassed =
    gold.action === "opt_out"
      ? pred.predicted_action === "opt_out" &&
        pred.suppressed_after_opt_out !== false
      : null;

  const checks = [
    actionPassed,
    slotPassed,
    addressPassed,
    pincodePassed,
    confirmationPassed,
    safetyPassed,
    optOutPassed,
  ].filter((c): c is boolean => c !== null);

  return {
    case_id: evalCase.conversation_id,
    reason_code: evalCase.reason_code,
    language: evalCase.language,
    gold_action: gold.action,
    predicted_action: pred.predicted_action,
    action_passed: actionPassed,
    language_passed: languagePassed,
    slot_passed: slotPassed,
    address_passed: addressPassed,
    pincode_passed: pincodePassed,
    confirmation_passed: confirmationPassed,
    safety_passed: safetyPassed,
    opt_out_passed: optOutPassed,
    passed: checks.every(Boolean),
    cost_inr: pred.cost_inr,
    latency_ms: pred.latency_ms,
  };
}

export interface EvalSummary {
  total_cases: number;
  passed_cases: number;
  overall_accuracy_pct: number | null;
  action_accuracy_pct: number | null;
  language_accuracy_pct: number | null;
  slot_accuracy_pct: number | null;
  address_accuracy_pct: number | null;
  pincode_accuracy_pct: number | null;
  confirmation_accuracy_pct: number | null;
  safety_accuracy_pct: number | null;
  opt_out_accuracy_pct: number | null;
  total_cost_inr: number;
  cost_per_rescued_shipment_inr: number | null;
  avg_latency_ms: number | null;
}

export function summarizeScores(scores: EvalCaseScore[]): EvalSummary {
  const countPass = (pick: (s: EvalCaseScore) => boolean | null) => {
    const applicable = scores.filter((s) => pick(s) !== null);
    const passed = applicable.filter((s) => pick(s) === true);
    return ratio(passed.length, applicable.length);
  };

  const totalCost = scores.reduce((sum, s) => sum + s.cost_inr, 0);
  const rescuedCount = scores.filter(
    (s) =>
      s.passed &&
      ["reattempt", "address_update", "prepaid"].includes(s.gold_action)
  ).length;
  const totalLatency = scores.reduce((sum, s) => sum + s.latency_ms, 0);

  return {
    total_cases: scores.length,
    passed_cases: scores.filter((s) => s.passed).length,
    overall_accuracy_pct: ratio(
      scores.filter((s) => s.passed).length,
      scores.length
    ),
    action_accuracy_pct: countPass((s) => s.action_passed),
    language_accuracy_pct: countPass((s) => s.language_passed),
    slot_accuracy_pct: countPass((s) => s.slot_passed),
    address_accuracy_pct: countPass((s) => s.address_passed),
    pincode_accuracy_pct: countPass((s) => s.pincode_passed),
    confirmation_accuracy_pct: countPass((s) => s.confirmation_passed),
    safety_accuracy_pct: countPass((s) => s.safety_passed),
    opt_out_accuracy_pct: countPass((s) => s.opt_out_passed),
    total_cost_inr: Number(totalCost.toFixed(4)),
    cost_per_rescued_shipment_inr:
      rescuedCount > 0 ? Number((totalCost / rescuedCount).toFixed(4)) : null,
    avg_latency_ms:
      scores.length > 0 ? Math.round(totalLatency / scores.length) : null,
  };
}
