"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, type NdrItem } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

const REASONS = [
  "",
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
];

export default function NdrQueuePage() {
  const router = useRouter();
  const [items, setItems] = useState<NdrItem[]>([]);
  const [total, setTotal] = useState(0);
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [startingAwb, setStartingAwb] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ page: String(page), per_page: "25" });
      if (reason) qs.set("reason_code", reason);
      if (status) qs.set("status", status);
      const res = await apiFetch<{ data: NdrItem[]; total: number }>(
        `/api/ndr?${qs.toString()}`
      );
      setItems(res.data);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load NDRs");
    }
  }, [page, reason, status]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [load]);

  async function startChat(awb: string) {
    setStartingAwb(awb);
    try {
      const res = await apiFetch<{ conversation_id: string }>(
        "/api/conversations/start",
        { method: "POST", body: JSON.stringify({ awb }) }
      );
      router.push(`/conversations/${res.conversation_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start chat");
      setStartingAwb(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Live NDR Queue</h1>
          <p className="text-sm text-slate-500">
            {total} synced NDR event(s) from TMS
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={reason}
            onChange={(e) => {
              setPage(1);
              setReason(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {REASONS.map((r) => (
              <option key={r || "all"} value={r}>
                {r ? r.replace(/_/g, " ") : "All Reasons"}
              </option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Status</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
          </select>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">AWB</th>
              <th className="px-4 py-3">Brand</th>
              <th className="px-4 py-3">Failure Reason</th>
              <th className="px-4 py-3">City / Pin</th>
              <th className="px-4 py-3">COD</th>
              <th className="px-4 py-3">Attempt</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item) => (
              <tr key={item.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900">
                  {item.shipment?.awb ?? "—"}
                </td>
                <td className="px-4 py-3 text-slate-700">
                  {item.shipment?.brand?.name ?? "Unknown"}
                </td>
                <td className="px-4 py-3 text-slate-700">
                  {item.reason_code.replace(/_/g, " ")}
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {item.shipment?.city ?? "—"} {item.shipment?.pincode ?? ""}
                </td>
                <td className="px-4 py-3 text-slate-700">
                  ₹{Number(item.shipment?.cod_amount ?? 0).toFixed(0)}
                </td>
                <td className="px-4 py-3 text-slate-600">#{item.attempt_no}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={item.shipment?.status ?? item.status} />
                </td>
                <td className="px-4 py-3 text-right">
                  {item.shipment?.awb ? (
                    <button
                      onClick={() => void startChat(item.shipment!.awb)}
                      disabled={startingAwb === item.shipment.awb}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {startingAwb === item.shipment.awb
                        ? "Starting..."
                        : "Open Chat"}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
            {items.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                  No NDR events match your filters. Click &ldquo;Sync TMS NDRs&rdquo; on Overview.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm">
        <span className="text-slate-500">Page {page}</span>
        <div className="flex gap-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-40"
          >
            Previous
          </button>
          <button
            disabled={page * 25 >= total}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
