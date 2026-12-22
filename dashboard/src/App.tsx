import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { Layout } from "./components/Layout";
import { useAuth } from "./lib/auth";
import { Campaigns } from "./pages/Campaigns";
import { Conversations } from "./pages/Conversations";
import { Finance } from "./pages/Finance";
import { Leads } from "./pages/Leads";
import { Login } from "./pages/Login";
import { Overview } from "./pages/Overview";
import { Settings } from "./pages/Settings";
import { Sites } from "./pages/Sites";

function RequireAuth({ children }: { children: ReactNode }) {
  const { tokens } = useAuth();
  return tokens ? <>{children}</> : <Navigate to="/login" replace />;
}

export function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<RequireAuth><Layout /></RequireAuth>}>
          <Route index element={<Overview />} />
          <Route path="campanhas" element={<Campaigns />} />
          <Route path="leads" element={<Leads />} />
          <Route path="conversas" element={<Conversations />} />
          <Route path="sites" element={<Sites />} />
          <Route path="financeiro" element={<Finance />} />
          <Route path="configuracoes" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}
