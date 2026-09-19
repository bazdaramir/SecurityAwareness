import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, type ReactNode } from "react";
import { ApiError, get, post, setCsrfToken } from "./client";

export type Permission =
  | "practice:self"
  | "reports:team"
  | "reports:program"
  | "reports:leadership"
  | "reports:executive"
  | "authoring:view"
  | "authoring:edit"
  | "authoring:review"
  | "authoring:publish"
  | "campaigns:manage"
  | "users:manage"
  | "individual:view"
  | "program:manage"
  | "audit:view";

export interface Me {
  user: { id: string; email: string; displayName: string; departmentName: string | null; jobRole: string; audienceSegments: string[] };
  roles: string[];
  permissions: Permission[];
  csrfToken: string;
}

interface AuthValue {
  me: Me | null;
  loading: boolean;
  can: (permission: Permission) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        const me = await get<Me>("/auth/me");
        setCsrfToken(me.csrfToken);
        return me;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });

  const value: AuthValue = {
    me: meQuery.data ?? null,
    loading: meQuery.isLoading,
    can: (permission) => meQuery.data?.permissions.includes(permission) ?? false,
    login: async (email, password) => {
      await post("/auth/login", { email, password });
      dropCachedData(queryClient);
      await meQuery.refetch();
    },
    logout: async () => {
      await post("/auth/logout");
      setCsrfToken(null);
      // The session query stays mounted, so it is reset rather than cleared: queryClient.clear()
      // detaches the observer and the app would keep rendering the signed-in view.
      queryClient.setQueryData(["me"], null);
      dropCachedData(queryClient);
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function dropCachedData(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
