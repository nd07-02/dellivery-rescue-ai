"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiFetch, type MessageItem } from "@/lib/api";

interface ChatDetail {
  conversation: {
    id: string;
    status: string;
    language: string;
    human_takeover: boolean;
    shipment?: {
      awb: string;
      brand?: { name: string } | null;
    };
    messages: MessageItem[];
  };
}

export default function CustomerChatPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const [data, setData] = useState<ChatDetail | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{ data: ChatDetail }>(`/api/conversations/${id}`);
      setData(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load chat");
    }
  }, [id]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [data?.conversation.messages.length]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const msg = text.trim();
    if (!msg || sending) return;
    setSending(true);
    setText("");
    try {
      await apiFetch(`/api/conversations/${id}/messages`, {
        method: "POST",
        body: JSON.stringify({ text: msg }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message");
    } finally {
      setSending(false);
    }
  }

  const brandName = data?.conversation.shipment?.brand?.name ?? "Dellivery";
  const awb = data?.conversation.shipment?.awb ?? "";
  const isClosed =
    data?.conversation.status === "opted_out" ||
    data?.conversation.status === "closed_abuse";

  return (
    <div className="min-h-screen flex items-center justify-center p-0 sm:p-6 bg-slate-200">
      <div className="w-full sm:max-w-md h-screen sm:h-[740px] bg-[#efeae2] sm:rounded-2xl shadow-xl flex flex-col overflow-hidden border border-slate-300">
        {/* WhatsApp-style header */}
        <div className="bg-[#075e54] text-white px-4 py-3 flex items-center justify-between">
          <div>
            <div className="font-semibold text-sm">{brandName} Delivery Support</div>
            <div className="text-[11px] text-emerald-100 font-mono">
              {awb} {data?.conversation.human_takeover ? "· Ops Agent" : "· RescueAI"}
            </div>
          </div>
          <Link
            href={`/conversations/${id}`}
            className="text-[11px] bg-white/15 hover:bg-white/25 rounded px-2 py-1"
          >
            Ops View
          </Link>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-2.5">
          {error ? (
            <div className="text-center text-xs bg-rose-100 text-rose-800 rounded-lg p-2">
              {error}
            </div>
          ) : null}
          {data?.conversation.messages.map((m) => {
            const isCustomer = m.sender === "customer";
            return (
              <div
                key={m.id}
                className={`flex ${isCustomer ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[82%] rounded-xl px-3 py-2 text-sm shadow-sm ${
                    isCustomer
                      ? "bg-[#d9fdd3] text-slate-900 rounded-tr-none"
                      : "bg-white text-slate-900 rounded-tl-none"
                  }`}
                >
                  {m.sender === "human_ops" ? (
                    <div className="text-[10px] font-semibold text-indigo-700 mb-0.5">
                      Dellivery Ops Team
                    </div>
                  ) : null}
                  <div className="whitespace-pre-wrap leading-relaxed">
                    {m.display_text}
                  </div>
                  <div className="text-[10px] text-slate-400 text-right mt-1">
                    {new Date(m.created_at).toLocaleTimeString("en-IN", {
                      timeZone: "Asia/Kolkata",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </div>
                </div>
              </div>
            );
          })}
          {sending ? (
            <div className="flex justify-start">
              <div className="bg-white rounded-xl px-3 py-2 text-xs text-slate-500 shadow-sm">
                Typing...
              </div>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => void handleSend(e)}
          className="bg-[#f0f2f5] px-3 py-2.5 flex items-center gap-2 border-t border-slate-300"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={isClosed}
            placeholder={
              isClosed
                ? "Conversation closed"
                : "Type in English, Hinglish, Hindi, or Tamil..."
            }
            className="flex-1 rounded-full bg-white px-4 py-2 text-sm border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-100"
          />
          <button
            type="submit"
            disabled={sending || isClosed || !text.trim()}
            className="rounded-full bg-[#075e54] px-4 py-2 text-sm font-medium text-white hover:bg-[#064e46] disabled:opacity-50"
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
