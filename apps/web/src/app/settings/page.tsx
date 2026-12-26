"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, type BrandItem } from "@/lib/api";

const ALL_ACTIONS = ["reattempt", "address_update", "prepaid", "rto", "opt_out"];
const ALL_LANGS = ["en", "hinglish", "hi", "ta"];
const TONES = ["warm_helpful", "friendly_polite", "casual_concise", "professional_clear"];

export default function BrandSettingsPage() {
  const [brands, setBrands] = useState<BrandItem[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ data: BrandItem[] }>("/api/brands");
      setBrands(res.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load brands");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function updateLocal(id: string, patch: Partial<BrandItem>) {
    setBrands((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  }

  function toggleArrayItem(list: string[], value: string): string[] {
    if (list.includes(value)) {
      if (list.length === 1) return list;
      return list.filter((x) => x !== value);
    }
    return [...list, value];
  }

  async function saveBrand(b: BrandItem) {
    setSavingId(b.id);
    setNotice(null);
    try {
      await apiFetch(`/api/brands/${b.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          tone: b.tone,
          allowed_actions: b.allowed_actions,
          languages: b.languages,
          reminder_delay_seconds: b.reminder_delay_seconds,
          is_active: b.is_active,
        }),
      });
      setNotice(`Saved settings for ${b.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save brand config");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Brand Configuration</h1>
        <p className="text-sm text-slate-500">
          Per-brand tone, allowed recovery actions, supported languages, and reminder delay
        </p>
      </div>

      {notice ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {brands.map((b) => (
          <div
            key={b.id}
            className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">{b.name}</h2>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={b.is_active}
                  onChange={(e) => updateLocal(b.id, { is_active: e.target.checked })}
                />
                Active
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Tone</label>
                <select
                  value={b.tone}
                  onChange={(e) => updateLocal(b.id, { tone: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                >
                  {TONES.map((t) => (
                    <option key={t} value={t}>
                      {t.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  Reminder Delay (sec)
                </label>
                <input
                  type="number"
                  min={10}
                  max={86400}
                  value={b.reminder_delay_seconds}
                  onChange={(e) =>
                    updateLocal(b.id, {
                      reminder_delay_seconds: Number(e.target.value) || 1800,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                />
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 mb-1">Allowed Actions</div>
              <div className="flex flex-wrap gap-2">
                {ALL_ACTIONS.map((a) => (
                  <label
                    key={a}
                    className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={b.allowed_actions.includes(a)}
                      onChange={() =>
                        updateLocal(b.id, {
                          allowed_actions: toggleArrayItem(b.allowed_actions, a),
                        })
                      }
                    />
                    {a}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 mb-1">Languages</div>
              <div className="flex flex-wrap gap-2">
                {ALL_LANGS.map((l) => (
                  <label
                    key={l}
                    className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs uppercase"
                  >
                    <input
                      type="checkbox"
                      checked={b.languages.includes(l)}
                      onChange={() =>
                        updateLocal(b.id, {
                          languages: toggleArrayItem(b.languages, l),
                        })
                      }
                    />
                    {l}
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-1 flex justify-end">
              <button
                onClick={() => void saveBrand(b)}
                disabled={savingId === b.id}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {savingId === b.id ? "Saving..." : "Save Config"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
