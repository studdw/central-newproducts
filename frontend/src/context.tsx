import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { api, setCsrf, setUnauthorizedHandler } from "./api";
import { Meta, User } from "./types";

type Ctx = {
  user: User | null; meta: Meta | null; loading: boolean; alertCount: number;
  setUser: (u: User | null) => void; refreshMeta: () => Promise<void>; refreshAlerts: () => void; logout: () => Promise<void>;
};
const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loading, setLoading] = useState(true);
  const [alertCount, setAlertCount] = useState(0);

  const refreshMeta = useCallback(async () => {
    setMeta(await api.get<Meta>("/api/meta"));
  }, []);
  const refreshAlerts = useCallback(() => {
    api.get<any[]>("/api/alerts").then((a) => setAlertCount(a.filter((x) => x.level === "alta").length)).catch(() => {});
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    api.get<User>("/api/auth/me").then(setUser).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (user && !user.must_change_password) {
      refreshMeta().catch(() => {});
      refreshAlerts();
    }
  }, [user, refreshMeta, refreshAlerts]);

  const logout = async () => {
    try { await api.post("/api/auth/logout"); } catch { /* sessao ja expirada */ }
    setCsrf("");
    setUser(null);
    setMeta(null);
  };
  return <AppCtx.Provider value={{ user, meta, loading, alertCount, setUser, refreshMeta, refreshAlerts, logout }}>{children}</AppCtx.Provider>;
}
