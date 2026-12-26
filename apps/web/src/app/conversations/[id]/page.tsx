"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  apiFetch,
  type MessageItem,
  type RecoveryActionItem,
  type TimelineItem,
} from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";

interface ConversationDetailPayload {
  conversation: {
    id: string;
    status: string;
    language: string;
    script: string;
    channel: string;
    human_takeover: boolean;
    pending_action: Record<string, unknown> | null;
    reminder_sent_at: string | null;
    shipment?: {
      awb: string;
      status: string;
      payment_mode: string;
      cod_amount: number | string;
      city: string | null;
      pincode: string | null;
      opted_out: boolean;
      brand?: { name: string; tone: string } | null;
    };
    ndrEvent?: {
      reason_code: string;
      attempt_no: number;
      courier_remark: string | null;
    } | null;
    messages: MessageItem[];
  };
  timelines: TimelineItem[];
}

export default function ConversationDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const [detail, setDetail] = useState<ConversationDetailPayload | null>(null);
  const [actions, setActions] = useState<RecoveryActionItem[]>([]);
  const [replyText, setReplyText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{ data: ConversationDetailPayload }>(
        `/api/conversations/${id}`
      );
      setDetail(res.data);
      const awb = res.data.conversation.shipment?.awb;
      if (awb) {
        const rec = await apiFetch<{ actions: RecoveryActionItem[] }>(
          `/api/recovery/${encodeURIComponent(awb)}/status`
        );
        setActions(rec.actions);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load details");
    }
  }, [id]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function toggleTakeover(enabled: boolean) {
    setBusy(true);
    try {
      await apiFetch(`/api/conversations/${id}/takeover`, {
        method: "POST",
        body: JSON.stringify({ enabled }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Takeover update failed");
    } finally {
      setBusy(false);
    }
  }

  async function sendOpsReply(e: React.FormEvent) {
    e.preventDefault();
    if (!replyText.trim()) return;
    setBusy(true);
    try {
      await apiFetch(`/api/conversations/${id}/reply`, {
        method: "POST",
        body: JSON.stringify({ text: replyText.trim() }),
      });
      setReplyText("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reply");
    } finally {
      setBusy(false);
    }
  }

  async function resolveCase() {
    setBusy(true);
    try {
      await apiFetch(`/api/conversations/${id}/resolve`, { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to resolve");
    } finally {
      setBusy(false);
    }
  }

  if (!detail) {
    return (
      <div className="space-y-3">
        <Link href="/conversations" className="text-sm text-emerald-700 hover:underline">
          ← Back to Conversations
        </Link>
        {error ? (
          <div className="text-sm text-rose-700">{error}</div>
        ) : (
          <div className="text-sm text-slate-500">Loading conversation...</div>
        )}
      </div>
    );
  }

  const { conversation, timelines } = detail;
  const shipment = conversation.shipment;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/conversations" className="text-xs text-emerald-700 hover:underline">
            ← Conversations
          </Link>
          <div className="flex items-center gap-3 mt-1">
            <h1 className="text-xl font-bold font-mono text-slate-900">
              {shipment?.awb ?? conversation.id}
            </h1>
            <StatusBadge status={conversation.status} />
            {conversation.human_takeover ? (
              <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-medium text-white">
                Human Takeover Active
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/chat/${conversation.id}`}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Open Customer Chat
          </Link>
          <button
            disabled={busy}
            onClick={() => void toggleTakeover(!conversation.human_takeover)}
            className={`rounded-lg px-3 py-2 text-xs font-medium text-white disabled:opacity-50 ${
              conversation.human_takeover
                ? "bg-emerald-600 hover:bg-emerald-700"
                : "bg-rose-600 hover:bg-rose-700"
            }`}
          >
            {conversation.human_takeover
              ? "Return Control to AI"
              : "Take Over (Pause AI)"}
          </button>
          <button
            disabled={busy}
            onClick={() => void resolveCase()}
            className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Mark Resolved
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Chat History & Operator Composer */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col max-h-[75vh]">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-sm">
            <span className="font-semibold text-slate-900">Conversation Thread</span>
            <span className="text-xs text-slate-500 uppercase">
              {conversation.language} · {conversation.script}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
            {conversation.messages.map((m) => {
              const isCustomer = m.sender === "customer";
              const isOps = m.sender === "human_ops";
              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isCustomer ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-sm shadow-sm ${
                      isCustomer
                        ? "bg-emerald-600 text-white"
                        : isOps
                          ? "bg-indigo-600 text-white"
                          : "bg-white text-slate-900 border border-slate-200"
                    }`}
                  >
                    <div className="text-[10px] font-semibold uppercase opacity-75 mb-1">
                      {isCustomer ? "Customer" : isOps ? "Human Ops" : "RescueAI Agent"}
                    </div>
                    <div className="whitespace-pre-wrap">{m.display_text}</div>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap gap-2">
                    <span>
                      {new Date(m.created_at).toLocaleTimeString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {m.structured_output?.intent ? (
                      <span>intent: {m.structured_output.intent}</span>
                    ) : null}
                    {m.structured_output?.action_outcome ? (
                      <span>outcome: {m.structured_output.action_outcome}</span>
                    ) : null}
                    {m.cost_inr ? (
                      <span>₹{Number(m.cost_inr).toFixed(4)}</span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          <form
            onSubmit={(e) => void sendOpsReply(e)}
            className="p-3 border-t border-slate-200 bg-white flex gap-2"
          >
            <input
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder={
                conversation.human_takeover
                  ? "Send reply as Dellivery ops..."
                  : "Send operator note/reply (consider taking over first)..."
              }
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={busy || !replyText.trim()}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Send Ops Reply
            </button>
          </form>
        </div>

        {/* Right: Shipment Context, TMS Recovery Actions & Timeline */}
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2 text-sm">
            <h2 className="font-semibold text-slate-900">Shipment Details</h2>
            <div className="flex justify-between">
              <span className="text-slate-500">Brand</span>
              <span className="font-medium">{shipment?.brand?.name ?? "Unknown"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">NDR Reason</span>
              <span className="font-medium">
                {conversation.ndrEvent?.reason_code.replace(/_/g, " ") ?? "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Payment / COD</span>
              <span className="font-medium">
                {shipment?.payment_mode} · ₹{Number(shipment?.cod_amount ?? 0).toFixed(0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">City / Pin</span>
              <span className="font-medium">
                {shipment?.city ?? "—"} {shipment?.pincode ?? ""}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Opted Out</span>
              <span className="font-medium">
                {shipment?.opted_out ? "Yes (suppressed)" : "No"}
              </span>
            </div>
            {conversation.pending_action ? (
              <div className="pt-2 border-t border-slate-100">
                <div className="text-xs font-medium text-amber-700 mb-1">
                  Pending Confirmation
                </div>
                <pre className="text-xs bg-amber-50 rounded p-2 overflow-x-auto">
                  {JSON.stringify(conversation.pending_action, null, 2)}
                </pre>
              </div>
            ) : null}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2 text-sm">
            <h2 className="font-semibold text-slate-900">TMS Recovery Actions</h2>
            {actions.length === 0 ? (
              <div className="text-xs text-slate-500">No TMS write-backs yet.</div>
            ) : (
              <div className="space-y-2">
                {actions.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-lg border border-slate-200 p-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{a.action_type}</span>
                      <StatusBadge status={a.status} />
                    </div>
                    <div className="font-mono text-[10px] text-slate-500 break-all">
                      key: {a.idempotency_key}
                    </div>
                    <div className="text-slate-500">Attempts: {a.attempts}</div>
                    {a.last_error ? (
                      <div className="text-rose-600">{a.last_error}</div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Per-Shipment Timeline
            </h2>
            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {timelines.map((ev) => (
                <div
                  key={ev.id}
                  className="border-l-2 border-emerald-500 pl-3 py-0.5 text-xs"
                >
                  <div className="font-medium text-slate-800">{ev.summary}</div>
                  <div className="text-slate-400">
                    {ev.actor} ·{" "}
                    {new Date(ev.occurred_at).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
