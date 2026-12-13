import { useEffect, useState } from "react";
import { Copy, KeyRound, Play, RefreshCw } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import type { SyncLog } from "../types";

interface AdminSyncViewProps {
  onTasksSynced: () => Promise<void>;
}

const EXAMPLE_JSON = JSON.stringify(
  {
    tasks: [
      {
        titolo: "Esercizi pagina 42 n. 1-5",
        materia: "Matematica",
        scadenza: "2026-12-14",
        tipo: "compito",
      },
      {
        titolo: "Verifica scritta sul Romanticismo",
        materia: "Italiano",
        scadenza: "2026-12-16",
        tipo: "verifica",
      },
    ],
  },
  null,
  2
);

export function AdminSyncView({ onTasksSynced }: AdminSyncViewProps) {
  const [hasToken, setHasToken] = useState(false);
  const [envTokenConfigured, setEnvTokenConfigured] = useState(false);
  const [logs, setLogs] = useState<SyncLog[]>([]);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [jsonInput, setJsonInput] = useState(EXAMPLE_JSON);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://...";
  const endpointUrl = `${origin}/api/sync/tasks`;

  async function loadInfo() {
    setLoading(true);
    try {
      const data = await apiFetch<{
        hasToken: boolean;
        envTokenConfigured: boolean;
        logs: SyncLog[];
      }>("/api/admin/sync-info");
      setHasToken(data.hasToken);
      setEnvTokenConfigured(data.envTokenConfigured);
      setLogs(data.logs);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Impossibile caricare le informazioni Admin Sync."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInfo();
  }, []);

  async function handleRotateToken() {
    setError(null);
    setCopied(false);
    try {
      const res = await apiFetch<{ token: string }>(
        "/api/admin/sync-token/rotate",
        { method: "POST" }
      );
      setGeneratedToken(res.token);
      setHasToken(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Errore generazione token."
      );
    }
  }

  async function handleCopyToken() {
    if (!generatedToken) return;
    await navigator.clipboard.writeText(generatedToken);
    setCopied(true);
  }

  async function handleTestImport() {
    setError(null);
    setTestResult(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonInput);
    } catch {
      setError("Il JSON inserito non è sintatticamente valido.");
      return;
    }
    try {
      const res = await apiFetch<{
        added: number;
        updated: number;
        removed: number;
        totalReceived: number;
      }>("/api/admin/sync-test", {
        method: "POST",
        body: JSON.stringify(parsed),
      });
      setTestResult(
        `Importazione riuscita: ${res.added} aggiunti, ${res.updated} aggiornati, ${res.removed} rimossi (su ${res.totalReceived} inviati). I compiti manuali non sono stati toccati.`
      );
      await loadInfo();
      await onTasksSynced();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Errore importazione JSON."
      );
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
          Admin Sync Compiti (Ryan)
        </h2>
        <p className="text-base text-slate-600 mt-1">
          Configurazione privata della sincronizzazione giornaliera automatica
          alle 14:00. Visibile solo all'account proprietario Ryan.
        </p>
      </div>

      <section className="bg-white rounded-3xl border border-sky-100 p-6 space-y-4">
        <div className="flex items-center gap-2 text-slate-900">
          <KeyRound className="w-5 h-5 text-sky-700" aria-hidden="true" />
          <h3 className="text-xl font-bold">Token privato di sincronizzazione</h3>
        </div>

        <p className="text-base text-slate-600 leading-relaxed">
          La sincronizzazione esterna delle 14:00 non usa mai la tua password:
          invia questo token segreto nell'header{" "}
          <code className="font-mono-num bg-sky-50 px-2 py-0.5 rounded">
            Authorization: Bearer &lt;TOKEN&gt;
          </code>
          .
        </p>

        <div className="text-sm font-medium text-slate-700">
          Stato token nel database:{" "}
          <strong>{hasToken ? "Attivo" : "Non ancora generato"}</strong>
          {envTokenConfigured && (
            <> · Variabile server SYNC_API_TOKEN configurata</>
          )}
        </div>

        <button
          type="button"
          onClick={handleRotateToken}
          className="min-h-[48px] px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-base font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>
            {hasToken
              ? "Rigenera token di sincronizzazione"
              : "Genera token di sincronizzazione"}
          </span>
        </button>

        {generatedToken && (
          <div className="rounded-2xl border border-sky-300 bg-sky-50 p-4 space-y-2">
            <p className="text-sm font-bold text-sky-900">
              Copia questo token ora (non sarà mostrato di nuovo in chiaro):
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <code className="flex-1 font-mono-num text-sm bg-white border border-sky-200 rounded-xl px-3 py-2.5 break-all text-slate-900">
                {generatedToken}
              </code>
              <button
                type="button"
                onClick={handleCopyToken}
                className="min-h-[44px] px-4 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Copy className="w-4 h-4" aria-hidden="true" />
                <span>{copied ? "Copiato" : "Copia token"}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="bg-white rounded-3xl border border-sky-100 p-6 space-y-4">
        <h3 className="text-xl font-bold text-slate-900">
          Specifiche endpoint esterno (ore 14:00)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-base">
          <div className="rounded-2xl bg-sky-50/70 border border-sky-100 p-4">
            <p className="text-sm font-semibold text-slate-600">Indirizzo</p>
            <p className="font-mono-num text-sm font-bold text-slate-900 break-all mt-1">
              {endpointUrl}
            </p>
          </div>
          <div className="rounded-2xl bg-sky-50/70 border border-sky-100 p-4">
            <p className="text-sm font-semibold text-slate-600">Metodo</p>
            <p className="font-mono-num text-sm font-bold text-slate-900 mt-1">
              POST (Content-Type: application/json)
            </p>
          </div>
        </div>
        <p className="text-base text-slate-600 leading-relaxed">
          Regole applicate automaticamente: i compiti con origine{" "}
          <strong>sync</strong> vengono aggiornati per corrispondenza su{" "}
          <strong>scadenza + titolo</strong>, i nuovi vengono aggiunti e quelli
          non più presenti vengono rimossi. I compiti creati a mano (origine{" "}
          <strong>manuale</strong>) non vengono mai toccati.
        </p>
        <pre className="rounded-2xl bg-slate-900 text-sky-100 p-4 text-sm font-mono-num overflow-x-auto">
          {EXAMPLE_JSON}
        </pre>
      </section>

      <section className="bg-white rounded-3xl border border-sky-100 p-6 space-y-4">
        <h3 className="text-xl font-bold text-slate-900">
          Test rapido importazione JSON
        </h3>
        <textarea
          rows={9}
          value={jsonInput}
          onChange={(e) => setJsonInput(e.target.value)}
          className="w-full p-4 rounded-2xl border border-sky-200 bg-sky-50/40 font-mono-num text-sm text-slate-900"
        />
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
          >
            {error}
          </div>
        )}
        {testResult && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900"
          >
            {testResult}
          </div>
        )}
        <button
          type="button"
          onClick={handleTestImport}
          className="min-h-[48px] px-6 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-base font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <Play className="w-4 h-4" aria-hidden="true" />
          <span>Esegui importazione di prova</span>
        </button>
      </section>

      <section className="bg-white rounded-3xl border border-sky-100 p-6 space-y-3">
        <h3 className="text-xl font-bold text-slate-900">
          Ultime sincronizzazioni
        </h3>
        {loading ? (
          <p className="text-base text-slate-600">Caricamento...</p>
        ) : logs.length === 0 ? (
          <p className="text-base text-slate-600">
            Nessuna sincronizzazione eseguita finora.
          </p>
        ) : (
          <ul className="divide-y divide-sky-100">
            {logs.map((log) => (
              <li
                key={log.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <span className="font-mono-num text-slate-700">
                  {new Date(log.syncedAt).toLocaleString("it-IT")}
                </span>
                <span className="font-mono-num font-semibold text-slate-900">
                  +{log.added} aggiunti · {log.updated} aggiornati · -
                  {log.removed} rimossi
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
