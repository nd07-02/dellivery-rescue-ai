"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/ndr", label: "Live NDRs" },
  { href: "/conversations", label: "Conversations" },
  { href: "/chat", label: "Customer Chat" },
  { href: "/settings", label: "Brand Config" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isChatView = pathname?.startsWith("/chat/") && pathname.length > 6;

  if (isChatView) {
    return <div className="min-h-screen bg-slate-100">{children}</div>;
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <aside className="w-60 shrink-0 bg-slate-900 text-slate-100 flex flex-col">
        <div className="px-5 py-5 border-b border-slate-800">
          <div className="text-base font-semibold tracking-tight text-white">
            Dellivery RescueAI
          </div>
          <div className="text-xs text-emerald-400 mt-0.5">
            COD NDR Recovery Console
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/" || pathname === "/dashboard"
                : pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`block rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-emerald-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="px-5 py-4 border-t border-slate-800 text-xs text-slate-400">
          Polling live every 5s · IST slots
        </div>
      </aside>
      <main className="flex-1 min-w-0 p-6 max-w-7xl mx-auto">{children}</main>
    </div>
  );
}
