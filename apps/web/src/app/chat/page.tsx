"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";

export default function ChatLauncherPage() {
  const router = useRouter();
  const [awb, setAwb] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    if (!awb.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ conversation_id: string }>(
        "/api/conversations/start",
        { method: "POST", body: JSON.stringify({ awb: awb.trim() }) }
      );
      router.push(`/chat/${res.conversation_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start chat");
      setLoading(false);
    }
  }

  return (
    <div className="max-w-lg mx-auto py-12">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            WhatsApp-Style Customer Chat
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Enter a synced shipment AWB to simulate the customer recovery experience in English, Hinglish, Hindi, or Tamil.
          </p>
        </div>
        <form onSubmit={(e) => void handleStart(e)} className="space-y-3">
          <input
            value={awb}
            onChange={(e) => setAwb(e.target.value)}
            placeholder="e.g. DLV..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          {error ? <div className="text-xs text-rose-600">{error}</div> : null}
          <button
            type="submit"
            disabled={loading || !awb.trim()}
            className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {loading ? "Opening Chat..." : "Start Customer Chat"}
          </button>
        </form>
      </div>
    </div>
  );
}
