import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Tokens } from "./api";

/** Tokens ficam apenas em sessionStorage (nunca localStorage, nunca em logs). */
const STORAGE_KEY = "luminor.dashboard.tokens";

interface AuthValue {
  tokens: Tokens | null;
  login(tokens: Tokens): void;
  logout(): void;
}

const AuthContext = createContext<AuthValue | null>(null);

function readStored(): Tokens | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Tokens>;
    if (!parsed.operator || !parsed.admin) return null;
    return { operator: parsed.operator, admin: parsed.admin };
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [tokens, setTokens] = useState<Tokens | null>(readStored);

  const login = useCallback((next: Tokens) => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setTokens(next);
  }, []);

  const logout = useCallback(() => {
    sessionStorage.removeItem(STORAGE_KEY);
    setTokens(null);
  }, []);

  const value = useMemo(() => ({ tokens, login, logout }), [tokens, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth usado fora do AuthProvider");
  return value;
}
