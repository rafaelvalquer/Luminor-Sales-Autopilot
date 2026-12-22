import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Button, Input } from "../components/ui";
import { useAuth } from "../lib/auth";

export function Login() {
  const { tokens, login } = useAuth();
  const navigate = useNavigate();
  const [operator, setOperator] = useState("");
  const [admin, setAdmin] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (tokens) return <Navigate to="/" replace />;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (operator.trim().length < 16 || admin.trim().length < 16) {
      setError("Informe os dois tokens (mínimo de 16 caracteres cada).");
      return;
    }
    login({ operator: operator.trim(), admin: admin.trim() });
    navigate("/", { replace: true });
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-slate-950 p-12 text-white lg:block">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-amber-400/20 blur-3xl" />
        <div className="absolute -bottom-24 -left-24 h-96 w-96 rounded-full bg-teal-400/20 blur-3xl" />
        <div className="relative flex h-full flex-col justify-between">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-amber-400 text-lg font-bold text-slate-950">L</div>
            <div>
              <p className="font-semibold">Luminor Software</p>
              <p className="text-xs uppercase tracking-widest text-slate-400">Sales Autopilot</p>
            </div>
          </div>
          <div className="max-w-md">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-300">Painel administrativo local</p>
            <h1 className="mt-4 text-4xl font-semibold leading-tight">
              A operação comercial inteira, em um só lugar.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-slate-300">
              Campanhas, conversas comerciais, sites publicados, pagamentos informados e transferências para o
              Rafael. Os tokens ficam apenas nesta sessão do navegador.
            </p>
          </div>
          <p className="text-xs text-slate-500">Execução local no Windows · Codex como única IA</p>
        </div>
      </div>

      <div className="flex items-center justify-center px-6 py-12">
        <form onSubmit={submit} className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-amber-400 text-lg font-bold text-slate-950">L</div>
            <h1 className="mt-4 text-2xl font-semibold">Luminor Sales Autopilot</h1>
          </div>
          <h2 className="text-xl font-semibold tracking-tight">Entrar no painel</h2>
          <p className="mt-1 text-sm text-slate-500">
            Use os tokens do <code className="rounded bg-slate-100 px-1">.env</code> local. Eles não são enviados para
            nenhum servidor externo.
          </p>

          <div className="mt-6 space-y-4">
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Token operacional</span>
              <Input
                type="password"
                autoComplete="off"
                className="mt-1"
                value={operator}
                onChange={(event) => setOperator(event.target.value)}
                placeholder="x-operator-token"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Token administrativo</span>
              <Input
                type="password"
                autoComplete="off"
                className="mt-1"
                value={admin}
                onChange={(event) => setAdmin(event.target.value)}
                placeholder="x-admin-token"
              />
            </label>
          </div>

          {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}

          <Button type="submit" className="mt-6 w-full">
            Entrar
          </Button>
          <p className="mt-4 text-center text-xs text-slate-400">
            Sessão em memória do navegador (sessionStorage). Feche a aba para sair.
          </p>
        </form>
      </div>
    </div>
  );
}
