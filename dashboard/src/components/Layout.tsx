import { useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/use-api";
import { Badge, Button, Spinner } from "./ui";

const NAV: Array<{ to: string; label: string; icon: ReactNode }> = [
  { to: "/", label: "Visão geral", icon: <Icon d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z" /> },
  { to: "/campanhas", label: "Campanhas", icon: <Icon d="M3 11v3l9 4V7l-9 4Zm9-4 6-3v15l-6-3" /> },
  { to: "/leads", label: "Leads e CRM", icon: <Icon d="M16 19a4 4 0 0 0-8 0M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3 19a3 3 0 0 1 5-2.2M21 19a3 3 0 0 0-5-2.2" /> },
  { to: "/conversas", label: "Conversas", icon: <Icon d="M4 5h16v10H9l-5 4V5Z" /> },
  { to: "/sites", label: "Sites", icon: <Icon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /> },
  { to: "/financeiro", label: "Financeiro", icon: <Icon d="M3 7h18v12H3zM3 7l3-3h12l3 3M16 13h3" /> },
  { to: "/configuracoes", label: "Configurações", icon: <Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0-12 1.5 2.5L16 4l.5 3 3 .5L18 10l1 2-2.5 1.5L17 16l-3 .5L12 19l-1.5-2.5L8 17l-.5-3-3-.5L6 10 4.5 8 8 7l.5-3 3 1L12 3Z" /> },
];

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const TITLES: Record<string, string> = {
  "/": "Visão geral",
  "/campanhas": "Campanhas",
  "/leads": "Leads e CRM",
  "/conversas": "Conversas WhatsApp",
  "/sites": "Sites demonstrativos",
  "/financeiro": "Financeiro e transferências",
  "/configuracoes": "Configurações",
};

export function Layout() {
  const { tokens, logout } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const settings = useApi(() => api.settings(tokens!), [tokens]);

  async function toggleAutomation() {
    if (!tokens || !settings.data) return;
    setBusy(true);
    try {
      if (settings.data.automation.paused) await api.resume(tokens);
      else await api.pause(tokens, "Pausa manual pelo painel");
      settings.reload();
    } finally {
      setBusy(false);
    }
  }

  const paused = settings.data?.automation.paused ?? false;
  const title = TITLES[location.pathname] ?? "Luminor";

  const sidebar = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-300">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-400 font-bold text-slate-950">L</div>
        <div>
          <p className="text-sm font-semibold text-white">Luminor</p>
          <p className="text-[11px] uppercase tracking-widest text-slate-500">Sales Autopilot</p>
        </div>
      </div>
      <nav className="mt-2 flex-1 space-y-1 px-3">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            onClick={() => setMenuOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${
                isActive ? "bg-white/10 font-semibold text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"
              }`
            }
          >
            {item.icon}
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 px-5 py-4 text-xs text-slate-500">
        <p>Sessão local protegida</p>
        <button type="button" onClick={logout} className="mt-2 font-semibold text-slate-300 hover:text-white">
          Sair
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-100">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">{sidebar}</aside>
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Fechar menu" className="absolute inset-0 bg-slate-950/60" onClick={() => setMenuOpen(false)} />
          <div className="relative h-full w-72">{sidebar}</div>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <button type="button" className="rounded-lg border border-slate-200 p-2 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Abrir menu">
                <Icon d="M4 6h16M4 12h16M4 18h16" />
              </button>
              <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={paused ? "amber" : "green"}>{paused ? "Automação pausada" : "Automação ativa"}</Badge>
              <Button variant="secondary" onClick={toggleAutomation} loading={busy}>
                {paused ? "Retomar" : "Pausar"}
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          {settings.loading && (
            <div className="mb-4 flex items-center gap-2 text-xs text-slate-400">
              <Spinner /> Carregando estado da automação…
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
