"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  apiFetch,
  type ConversationSummary,
  type DashboardOverview,
} from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

function MetricCard({
  label,
  value,
  sub,
  href,
  accent = "text-slate-900",
}: {
  label: string;
  value: string | number;
  sub?: string;
  href?: string;
  accent?: string;
}) {
  const inner = (
    <div
      className={`bg-white rounded-xl border border-slate-200 p-4 shadow-sm h-full transition ${
        href ? "hover:border-emerald-400 hover:shadow-md cursor-pointer" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {label}
        </div>
        {href ? (
          <span className="text-xs text-slate-400">→</span>
        ) : null}
      </div>
      <div className={`text-2xl font-bold mt-1 ${accent}`}>{value}</div>
      {sub ? <div className="text-xs text-slate-500 mt-1">{sub}</div> : null}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block">
        {inner}
      </Link>
    );
  }
  return inner;
}

export default function OverviewPage() {
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [recent, setRecent] = useState<ConversationSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [overviewRes, convRes] = await Promise.all([
        apiFetch<{ data: DashboardOverview }>("/api/dashboard/overview"),
        apiFetch<{ data: ConversationSummary[] }>("/api/conversations"),
      ]);
      setData(overviewRes.data);
      setRecent(convRes.data.slice(0, 8));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load metrics");
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [load]);

  async function handleSync() {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        result: { eventsCreated: number; eventsDeduplicated: number; pagesFetched: number };
      }>("/api/ndr/sync", {
        method: "POST",
        body: JSON.stringify({ max_pages: 2 }),
      });
      setSyncMsg(
        `Synced ${res.result.pagesFetched} page(s): ${res.result.eventsCreated} new, ${res.result.eventsDeduplicated} deduped`
      );
      await load();
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Operations Overview
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Click any card to inspect the underlying NDRs or conversations
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void handleSync()}
            disabled={syncing}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {syncing ? "Syncing..." : "Sync TMS NDRs"}
          </button>
          <Link
            href="/conversations"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            View Conversations
          </Link>
        </div>
      </div>

      {syncMsg ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          {syncMsg}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          Could not reach API: {error}. Make sure `npm run dev:api` is running.
        </div>
      ) : null}

      {data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              label="Total NDR Events"
              value={data.total_ndr_events}
              sub={`${data.total_conversations} conversations created`}
              href="/ndr"
            />
            <MetricCard
              label="Customers Contacted"
              value={data.contacted}
              sub={`${data.pending_reply} awaiting reply`}
              accent="text-sky-700"
              href="/conversations"
            />
            <MetricCard
              label="Verified Recovery Actions"
              value={data.recovery_action_success}
              sub={`${data.recovery_action_success_pct}% of contacted (TMS-verified)`}
              accent="text-emerald-700"
              href="/conversations?status=resolved"
            />
            <MetricCard
              label="Rescued (Delivered)"
              value={data.rescued_delivered}
              sub={`${data.rescued_pct}% of NDRs (actual delivery)`}
              accent="text-emerald-800"
              href="/conversations?status=resolved"
            />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              label="Resolved Cases"
              value={data.resolved}
              sub={`Median TTR: ${
                data.median_ttr_minutes !== null
                  ? `${data.median_ttr_minutes} min`
                  : "—"
              }`}
              href="/conversations?status=resolved"
            />
            <MetricCard
              label="Human Takeover / Escalated"
              value={data.human_takeover_active}
              sub={`${data.escalated} escalated · ${data.no_reply_escalated} no-reply`}
              accent="text-rose-700"
              href="/conversations?human_takeover=true"
            />
            <MetricCard
              label="RTO / Opt-Out / Abuse"
              value={`${data.rto_confirmed} / ${data.opted_out} / ${data.closed_abuse}`}
              sub="RTO confirmed · STOP · polite close"
              href="/conversations"
            />
            <MetricCard
              label="Est. Avoided RTO Cost"
              value={`₹${data.estimated_avoided_rto_inr_low.toLocaleString("en-IN")}–₹${data.estimated_avoided_rto_inr_high.toLocaleString("en-IN")}`}
              sub="Based on ₹150–₹200 per delivered rescue"
              accent="text-emerald-700"
            />
          </div>

          {/* Live Recent Activity / Conversations Feed */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Recent Conversations &amp; Escalations
                </h2>
                <p className="text-xs text-slate-500">
                  Click &ldquo;Inspect&rdquo; to see the full chat, TMS recovery actions, and per-shipment timeline
                </p>
              </div>
              <Link
                href="/conversations"
                className="text-xs font-medium text-emerald-700 hover:underline"
              >
                See all →
              </Link>
            </div>
            {recent.length === 0 ? (
              <div className="px-5 py-6 text-sm text-slate-500 text-center">
                No conversations yet. Go to{" "}
                <Link href="/ndr" className="text-emerald-700 underline">
                  Live NDRs
                </Link>{" "}
                and click &ldquo;Open Chat&rdquo;.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">AWB</th>
                      <th className="px-4 py-2.5">Brand</th>
                      <th className="px-4 py-2.5">Reason</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Control</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recent.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono text-xs font-medium text-slate-900">
                          {c.shipment?.awb ?? "—"}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {c.shipment?.brand?.name ?? "Unknown"}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {c.ndrEvent?.reason_code.replace(/_/g, " ") ?? "—"}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={c.status} />
                        </td>
                        <td className="px-4 py-2.5 text-xs">
                          {c.human_takeover ? (
                            <span className="font-semibold text-rose-700">Human Ops</span>
                          ) : (
                            <span className="text-emerald-700">AI Agent</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right space-x-2">
                          <Link
                            href={`/conversations/${c.id}`}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                          >
                            Inspect
                          </Link>
                          <Link
                            href={`/chat/${c.id}`}
                            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Chat UI
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">
              Unit Cost Tracking (Target: &lt; ₹10 per rescued shipment)
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-3 text-sm">
              <div>
                <div className="text-slate-500">Total Operating Cost</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  ₹{data.total_cost_inr.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">LLM Cost</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  ₹{data.llm_cost_inr.toFixed(4)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Cost / Verified Recovery</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {data.cost_per_recovery_inr !== null
                    ? `₹${data.cost_per_recovery_inr.toFixed(2)}`
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Cost / Delivered Rescue</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {data.cost_per_rescue_inr !== null
                    ? `₹${data.cost_per_rescue_inr.toFixed(2)}`
                    : "—"}
                </div>
              </div>
            </div>
            <p className="text-xs text-slate-500 mt-3 border-t border-slate-100 pt-3">
              {data.metric_note}
            </p>
          </div>
        </>
      ) : !error ? (
        <div className="text-sm text-slate-500">Loading metrics...</div>
      ) : null}
    </div>
  );
}
