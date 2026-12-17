import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  CheckSquare,
  Clock,
  FileCheck2,
  Layers,
  LogOut,
  Menu,
  NotebookPen,
  Pause,
  Play,
  X,
} from "lucide-react";
import { AuthScreen } from "./components/AuthScreen";
import { TimerView } from "./components/TimerView";
import { CompitiView } from "./components/CompitiView";
import { FlashcardView } from "./components/FlashcardView";
import { VerificaView } from "./components/VerificaView";
import { NoteView } from "./components/NoteView";
import { StatisticheView } from "./components/StatisticheView";
import { apiFetch } from "./lib/api";
import { usePersistentTimer } from "./lib/usePersistentTimer";
import { migrateLegacyLocalStorageIfPresent } from "./lib/legacyMigration";
import type {
  ExamItem,
  Flashcard,
  NavSection,
  NoteItem,
  StatsData,
  TaskItem,
  UserProfile,
} from "./types";

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Clock;
}> = [
  { id: "timer", label: "Timer", icon: Clock },
  { id: "compiti", label: "Compiti", icon: CheckSquare },
  { id: "flashcard", label: "Flashcard", icon: Layers },
  { id: "verifica", label: "Verifica", icon: FileCheck2 },
  { id: "note", label: "Appunti", icon: NotebookPen },
  { id: "statistiche", label: "Statistiche", icon: BarChart3 },
];

const MOBILE_PRIMARY_TABS: NavSection[] = [
  "timer",
  "compiti",
  "verifica",
  "flashcard",
];

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>("timer");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mondayResetNotice, setMondayResetNotice] = useState(false);
  const [migrationBanner, setMigrationBanner] = useState<string | null>(null);

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [stats, setStats] = useState<StatsData | null>(null);

  const loadAllUserData = useCallback(async () => {
    const [
      taskRes,
      fcRes,
      examRes,
      noteRes,
      statsRes,
    ] = await Promise.all([
      apiFetch<{ tasks: TaskItem[] }>("/api/tasks"),
      apiFetch<{ flashcards: Flashcard[] }>("/api/flashcards"),
      apiFetch<{ exams: ExamItem[]; mondayResetOccurred?: boolean }>(
        "/api/exams"
      ),
      apiFetch<{ notes: NoteItem[] }>("/api/notes"),
      apiFetch<StatsData>("/api/stats"),
    ]);

    setTasks(taskRes.tasks);
    setFlashcards(fcRes.flashcards);
    setExams(examRes.exams);
    setNotes(noteRes.notes);
    setStats(statsRes);

    if (examRes.mondayResetOccurred) {
      setMondayResetNotice(true);
    }
  }, []);

  const timer = usePersistentTimer(Boolean(user), loadAllUserData);
  const loadFlashcards = useCallback(async () => { const r=await apiFetch<{flashcards:Flashcard[]}>("/api/flashcards"); setFlashcards(r.flashcards); },[]);
  const loadExams = useCallback(async () => { const r=await apiFetch<{exams:ExamItem[]}>("/api/exams"); setExams(r.exams); },[]);
  const loadNotes = useCallback(async () => { const r=await apiFetch<{notes:NoteItem[]}>("/api/notes"); setNotes(r.notes); },[]);
  const handleSessionEstablished = useCallback(
    async (profile: UserProfile, resetOccurred: boolean) => {
      setUser(profile);
      if (resetOccurred) {
        setMondayResetNotice(true);
      }
      const importedCount = await migrateLegacyLocalStorageIfPresent(
        profile.id,
        profile.legacyImported
      );
      if (importedCount > 0) {
        setMigrationBanner(
          `Importati ${importedCount} elementi salvati in precedenza su questo dispositivo nel tuo account.`
        );
      }
      await loadAllUserData();
    },
    [loadAllUserData]
  );

  useEffect(() => {
    let active = true;
    apiFetch<{ user: UserProfile | null; mondayResetOccurred?: boolean }>(
      "/api/auth/me"
    )
      .then(async (res) => {
        if (!active) return;
        if (res.user) {
          await handleSessionEstablished(
            res.user,
            Boolean(res.mondayResetOccurred)
          );
        }
      })
      .catch(() => {
        // Utente non autenticato
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });

    return () => {
      active = false;
    };
  }, [handleSessionEstablished]);

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setTasks([]);
    setFlashcards([]);
    setExams([]);
    setNotes([]);
    setStats(null);
    setActiveSection("timer");
    setMobileMenuOpen(false);
    setMondayResetNotice(false);
    setMigrationBanner(null);
  }

  if (!authChecked) {
    return (
      <div className="min-h-dvh bg-[#F4F9FF] flex items-center justify-center px-4">
        <p className="text-lg font-semibold text-sky-800">
          Caricamento Pipol Focus...
        </p>
      </div>
    );
  }

  // Chi apre il sito senza login vede esclusivamente login/registrazione
  if (!user) {
    return <AuthScreen onAuthenticated={handleSessionEstablished} />;
  }

  const allNavItems = NAV_ITEMS;

  const secondaryNavItems = allNavItems.filter(
    (item) => !MOBILE_PRIMARY_TABS.includes(item.id)
  );

  function selectSection(section: NavSection) {
    setActiveSection(section);
    setMobileMenuOpen(false);
  }

  return (
    <div className="min-h-dvh bg-[#F4F9FF] text-slate-900 flex flex-col md:flex-row">
      {/* Barra superiore compatta solo mobile */}
      <header className="md:hidden sticky top-0 z-30 h-14 bg-white border-b border-sky-100 px-4 flex items-center justify-between">
        <span className="text-lg font-bold tracking-tight text-sky-700 whitespace-nowrap">
          Pipol
        </span>
        <span className="text-sm font-semibold text-slate-700 truncate max-w-[160px]">
          {user.username}
        </span>
      </header>

      {/* Sidebar laterale desktop */}
      <aside className="hidden md:flex md:flex-col md:w-64 lg:w-72 md:shrink-0 bg-white border-r border-sky-100 sticky top-0 h-dvh p-5 justify-between">
        <div className="space-y-6 overflow-y-auto">
          <div className="px-2">
            <p className="text-xs font-bold tracking-wide text-sky-700">
              Pipol
            </p>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Pipol Focus
            </h1>
          </div>

          <nav className="space-y-1.5" aria-label="Sezioni di studio">
            {allNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`w-full min-h-[46px] px-4 rounded-2xl text-base font-semibold flex items-center gap-3 transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "bg-sky-600 text-white"
                      : "text-slate-700 hover:bg-sky-50 hover:text-slate-900"
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-sky-100 space-y-3">
          <div className="px-2">
            <p className="text-xs font-medium text-slate-500">Account attivo</p>
            <p className="text-base font-bold text-slate-900 truncate">
              {user.username}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[44px] px-4 rounded-xl border border-sky-200 hover:bg-sky-50 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Esci dall'account</span>
          </button>
        </div>
      </aside>

      {/* Contenuto principale */}
      <main className="flex-1 min-w-0 px-4 py-6 sm:px-6 lg:px-10 lg:py-8 pb-24 md:pb-10">
        <div className="max-w-5xl mx-auto space-y-6">
          {migrationBanner && (
            <div
              role="status"
              className="rounded-2xl border border-sky-200 bg-white px-4 py-3 flex items-center justify-between gap-3 text-sm font-medium text-sky-900"
            >
              <span>{migrationBanner}</span>
              <button
                type="button"
                onClick={() => setMigrationBanner(null)}
                className="min-h-[36px] px-3 rounded-lg bg-sky-50 text-sky-800 font-semibold cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          )}

          {activeSection === "timer" && (
<TimerView tasks={tasks} timer={timer} />
          )}

          {activeSection === "compiti" && (
            <CompitiView
              tasks={tasks}
              recordedSessions={stats?.recentSessions ?? []}
              exams={exams}
              mondayResetNotice={mondayResetNotice}
              onRefresh={loadAllUserData}
            />
          )}


          {activeSection === "flashcard" && (
            <FlashcardView
              tasks={tasks}
              flashcards={flashcards}
              onRefresh={loadFlashcards}
            />
          )}

          {activeSection === "verifica" && (
            <VerificaView
              tasks={tasks}
              exams={exams}
              mondayResetNotice={mondayResetNotice}
              onGoToCompiti={() => selectSection("compiti")}
              onRefresh={loadExams}
            />
          )}

          {activeSection === "note" && (
            <NoteView
              notes={notes}
              tasks={tasks}
              onRefresh={loadNotes}
            />
          )}

          {activeSection === "statistiche" && <StatisticheView stats={stats} tasks={tasks} onRefresh={loadAllUserData} />}

        </div>
      </main>


      {activeSection !== "timer" && (timer.running || timer.secondsLeft < timer.totalSeconds) && (
        <div className="fixed top-16 md:top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 sm:gap-3 rounded-full bg-slate-900 text-white pl-4 pr-2 py-2 shadow-xl max-w-[94vw]" role="status" aria-label="Timer in corso">
          <button type="button" onClick={() => selectSection("timer")} className="flex items-center gap-2 min-w-0 cursor-pointer">
            <Clock className="w-4 h-4 shrink-0 text-sky-300" aria-hidden="true" />
            <span className="font-mono-num font-bold tabular-nums">{String(Math.floor(timer.secondsLeft/60)).padStart(2,"0")}:{String(timer.secondsLeft%60).padStart(2,"0")}</span>
            <span className="text-sm truncate">{timer.mode === "pausa" ? `Pausa · ${timer.breakType}` : (timer.selectedTask || "Studio")}{timer.running ? "" : " · in pausa"}</span>
          </button>
          <button type="button" onClick={timer.running ? timer.pause : timer.start} aria-label={timer.running ? "Metti in pausa il timer" : "Riprendi il timer"} className="min-h-[36px] min-w-[36px] rounded-full bg-sky-600 hover:bg-sky-500 inline-flex items-center justify-center cursor-pointer shrink-0">
            {timer.running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
        </div>
      )}

      {/* Navigazione fissa in basso su mobile */}
      <nav
        aria-label="Navigazione mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-sky-100 pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {MOBILE_PRIMARY_TABS.map((tabId) => {
            const item = NAV_ITEMS.find((n) => n.id === tabId)!;
            const Icon = item.icon;
            const active = activeSection === tabId && !mobileMenuOpen;
            return (
              <button
                key={tabId}
                type="button"
                onClick={() => selectSection(tabId)}
                className={`h-full flex flex-col items-center justify-center gap-1 cursor-pointer ${
                  active ? "text-sky-700 font-bold" : "text-slate-600"
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="text-[11px] leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className={`h-full flex flex-col items-center justify-center gap-1 cursor-pointer ${
              mobileMenuOpen ||
              !MOBILE_PRIMARY_TABS.includes(activeSection)
                ? "text-sky-700 font-bold"
                : "text-slate-600"
            }`}
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
            <span className="text-[11px] leading-none whitespace-nowrap">
              Altro
            </span>
          </button>
        </div>
      </nav>

      {/* Sheet mobile per Flashcard, Verifica, Appunti, Statistiche e Esci */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-900/40 flex items-end"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-5 pb-8 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Tutte le sezioni
              </h2>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] min-w-[44px] rounded-xl text-slate-600 inline-flex items-center justify-center cursor-pointer"
                aria-label="Chiudi menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {secondaryNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectSection(item.id)}
                    className={`min-h-[52px] px-4 rounded-2xl border text-base font-semibold flex items-center gap-2.5 cursor-pointer ${
                      active
                        ? "bg-sky-600 border-sky-600 text-white"
                        : "bg-sky-50/60 border-sky-100 text-slate-900"
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full min-h-[48px] px-4 rounded-2xl border border-red-200 bg-red-50 text-red-800 text-base font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-5 h-5" aria-hidden="true" />
              <span>Esci dall'account ({user.username})</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
