import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, getToken, setToken } from "./api.ts";

interface Me {
  user: { id: string; email: string; first_name: string; last_name: string; role: string } | null;
  activeCompany: string;
  memberships: { company_id: string; role: string; name: string; slug: string }[];
}

interface AuthState {
  me: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, companyName: string, fullName: string) => Promise<void>;
  logout: () => void;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    if (!getToken()) {
      setMe(null);
      setLoading(false);
      return;
    }
    try {
      setMe(await api<Me>("/me"));
    } catch {
      setToken(null);
      setMe(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function login(email: string, password: string) {
    const { token } = await api<{ token: string }>("/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    });
    setToken(token);
    await refresh();
  }

  async function signup(email: string, password: string, companyName: string, fullName: string) {
    const { token } = await api<{ token: string }>("/auth/signup", {
      method: "POST",
      body: { email, password, companyName, fullName },
      auth: false,
    });
    setToken(token);
    await refresh();
  }

  function logout() {
    setToken(null);
    setMe(null);
  }

  return (
    <Ctx.Provider value={{ me, loading, login, signup, logout }}>{children}</Ctx.Provider>
  );
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside provider");
  return v;
}
