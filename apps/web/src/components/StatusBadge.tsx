"use client";

export function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    resolved: "bg-emerald-100 text-emerald-800",
    VERIFIED: "bg-emerald-100 text-emerald-800",
    reattempt_scheduled: "bg-emerald-100 text-emerald-800",
    active: "bg-sky-100 text-sky-800",
    open: "bg-sky-100 text-sky-800",
    awaiting_confirmation: "bg-amber-100 text-amber-800",
    PENDING: "bg-amber-100 text-amber-800",
    IN_PROGRESS: "bg-amber-100 text-amber-800",
    UNKNOWN: "bg-orange-100 text-orange-800",
    escalated: "bg-rose-100 text-rose-800",
    no_reply_escalated: "bg-rose-100 text-rose-800",
    REQUIRES_HUMAN: "bg-rose-100 text-rose-800",
    FAILED: "bg-rose-100 text-rose-800",
    opted_out: "bg-slate-200 text-slate-700",
    closed_abuse: "bg-slate-200 text-slate-700",
    closed: "bg-slate-200 text-slate-700",
    rto_confirmed: "bg-purple-100 text-purple-800",
  };
  const cls = styles[status] ?? "bg-slate-100 text-slate-700";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${cls}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
}
