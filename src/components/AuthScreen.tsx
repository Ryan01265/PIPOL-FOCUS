import React, { useState } from "react";
import { apiFetch, ApiError } from "../lib/api";
import type { UserProfile } from "../types";

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile, mondayResetOccurred: boolean) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [ownerClaimCode, setOwnerClaimCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError("Inserisci nome utente e password per continuare.");
      return;
    }

    setLoading(true);
    try {
      const endpoint =
        mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const data = await apiFetch<{
        user: UserProfile;
        mondayResetOccurred: boolean;
      }>(endpoint, {
        method: "POST",
        body: JSON.stringify({ username: trimmedUser, password, ownerClaimCode: ownerClaimCode.trim() || undefined }),
      });
      onAuthenticated(data.user, Boolean(data.mondayResetOccurred));
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Impossibile contattare il server. Riprova tra poco.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[#F4F9FF] flex flex-col justify-center px-4 py-8 sm:px-6">
      <div className="w-full max-w-md mx-auto">
        <div className="mb-8 text-center">
          <p className="text-sm font-semibold tracking-wide text-sky-700 mb-2">
            Pipol
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight">
            Pipol Focus
          </h1>
          <p className="mt-3 text-base text-slate-600 leading-relaxed">
            Il tuo spazio personale per studiare, organizzare i compiti e
            preparare le verifiche su telefono, tablet e computer.
          </p>
        </div>

        <div className="bg-white rounded-3xl border border-sky-100 shadow-sm p-6 sm:p-8">
          <div
            className="grid grid-cols-2 gap-1 p-1 bg-sky-50 rounded-xl mb-6"
            role="tablist"
            aria-label="Modalità account"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`min-h-[44px] rounded-lg text-base font-semibold transition-colors whitespace-nowrap ${
                mode === "login"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Accedi
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`min-h-[44px] rounded-lg text-base font-semibold transition-colors whitespace-nowrap ${
                mode === "register"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Crea account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label
                htmlFor="auth-username"
                className="block text-base font-semibold text-slate-800 mb-2"
              >
                Nome utente
              </label>
              <input
                id="auth-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Es. Marco"
                className="w-full min-h-[48px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-base font-semibold text-slate-800 mb-2"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Almeno 8 caratteri"
                className="w-full min-h-[48px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
              />
            </div>

            {mode === "register" && username.trim().toLowerCase() === "ryan" && (
              <div>
                <label htmlFor="auth-owner-code" className="block text-base font-semibold text-slate-800 mb-2">
                  Codice proprietario
                </label>
                <input
                  id="auth-owner-code"
                  type="password"
                  autoComplete="off"
                  value={ownerClaimCode}
                  onChange={(e) => setOwnerClaimCode(e.target.value)}
                  placeholder="Solo per l'account Ryan"
                  className="w-full min-h-[48px] px-4 rounded-xl border border-sky-200 bg-sky-50/40 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600 focus:bg-white"
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-base text-red-800 font-medium"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[50px] px-6 py-3 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-base font-semibold transition-colors cursor-pointer"
            >
              {loading
                ? "Attendere..."
                : mode === "login"
                ? "Entra in Pipol Focus"
                : "Crea account e inizia"}
            </button>
          </form>

          <p className="mt-5 text-sm text-slate-500 text-center leading-relaxed">
            I tuoi programmi, compiti e voti restano privati nel tuo account e
            sincronizzati su tutti i tuoi dispositivi.
          </p>
        </div>
      </div>
    </div>
  );
}
