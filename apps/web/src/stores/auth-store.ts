import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface OperadorSession {
  codigo: string; // login/código do operador (ex.: "ADM")
  nome: string; // nome de exibição
  isAdmin: boolean;
  descontoMaximo: number; // % permitido
  /** Banco/filial ativo escolhido pelo operador na tela inicial. */
  filialCodigo: "dss" | "br";
  filialNome?: string;
  raw?: any;
}

interface SavedCredential {
  operador: string;
  senha: string;
}

interface AuthState {
  session: OperadorSession | null;
  savedCredentials: SavedCredential[];
  setSession: (s: OperadorSession | null) => void;
  setFilial: (filial: "dss" | "br") => void;
  saveCredential: (c: SavedCredential) => void;
  removeCredential: (operador: string) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      session: null,
      savedCredentials: [],
      setSession: (session) => set({ session }),
      setFilial: (filial) =>
        set((state) => ({
          session: state.session
            ? { ...state.session, filialCodigo: filial, filialNome: filial.toUpperCase() }
            : null,
        })),
      saveCredential: (c) =>
        set((s) => ({
          savedCredentials: [
            ...s.savedCredentials.filter(
              (x) => x.operador.toUpperCase() !== c.operador.toUpperCase(),
            ),
            c,
          ],
        })),
      removeCredential: (op) =>
        set((s) => ({
          savedCredentials: s.savedCredentials.filter(
            (c) => c.operador.toUpperCase() !== op.toUpperCase(),
          ),
        })),
      logout: () => set({ session: null }),
    }),
    {
      name: "delta.auth",
      version: 2,
      migrate: (persisted: any) => {
        if (!persisted?.session) return persisted;
        const current = String(persisted.session.filialCodigo ?? "dss").toLowerCase();
        const filialCodigo = current === "br" || current === "2" ? "br" : "dss";
        return {
          ...persisted,
          session: {
            ...persisted.session,
            filialCodigo,
            filialNome: filialCodigo.toUpperCase(),
          },
        };
      },
    },
  ),
);
