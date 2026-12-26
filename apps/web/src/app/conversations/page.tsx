"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiFetch, type ConversationSummary } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

function ConversationsContent() {
  const searchParams = useSearchParams();
  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [language, setLanguage] = useState(searchParams.get("language") ?? "");
  const [takeoverOnly, setTakeoverOnly] = useState(
    searchParams.get("human_takeover") === "true"
  );
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (status) qs.set("status", status);
      if (language) qs.set("language", language);
      if (takeoverOnly) qs.set("human_takeover", "true");
      const res = await apiFetch<{ data: ConversationSummary[] }>(
        `/api/conversations?${qs.toString()}`
      );
      setItems(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load conversations");
    }
  }, [status, language, takeoverOnly]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Conversations</h1>
          <p className="text-sm text-slate-500">
            Monitor active chats, AI decisions, and human takeovers
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Status</option>
            <option value="active">Active</option>
            <option value="awaiting_confirmation">Awaiting Confirmation</option>
            <option value="resolved">Resolved</option>
            <option value="escalated">Escalated</option>
            <option value="no_reply_escalated">No-reply Escalated</option>
            <option value="opted_out">Opted Out</option>
            <option value="closed_abuse">Closed (Abuse)</option>
          </select>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Languages</option>
            <option value="en">English</option>
            <option value="hinglish">Hinglish</option>
            <option value="hi">Hindi (Devanagari)</option>
            <option value="ta">Tamil</option>
          </select>
          <label className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={takeoverOnly}
              onChange={(e) => setTakeoverOnly(e.target.checked)}
            />
            Human takeover
          </label>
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
              <th className="px-4 py-3">Reason</th>
              <th className="px-4 py-3">Lang</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Control</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-mono text-xs font-medium">
                  {c.shipment?.awb ?? "—"}
                </td>
                <td className="px-4 py-3 text-slate-700">
                  {c.shipment?.brand?.name ?? "Unknown"}
                </td>
                <td className="px-4 py-3 text-slate-700">
                  {c.ndrEvent?.reason_code.replace(/_/g, " ") ?? "—"}
                </td>
                <td className="px-4 py-3 uppercase text-xs font-semibold text-slate-600">
                  {c.language}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={c.status} />
                </td>
                <td className="px-4 py-3 text-xs">
                  {c.human_takeover ? (
                    <span className="font-semibold text-rose-700">Human Ops</span>
                  ) : (
                    <span className="text-emerald-700">AI Agent</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right space-x-2">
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
            {items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No conversations match these filters. Try clearing filters or open one from Live NDRs.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ConversationsPage() {
  return (
    <Suspense fallback={<div className="text-sm text-slate-500">Loading conversations...</div>}>
      <ConversationsContent />
    </Suspense>
  );
}
