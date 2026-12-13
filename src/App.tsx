import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckSquare,
  Clock,
  FileCheck2,
  Layers,
  LogOut,
  Menu,
  NotebookPen,
  RefreshCw,
  X,
} from "lucide-react";
import { AuthScreen } from "./components/AuthScreen";
import { TimerView } from "./components/TimerView";
import { ProgrammiView } from "./components/ProgrammiView";
import { CompitiView } from "./components/CompitiView";
import { SettimanaView } from "./components/SettimanaView";
import { FlashcardView } from "./components/FlashcardView";
import { VerificaView } from "./components/VerificaView";
import { NoteView } from "./components/NoteView";
import { StatisticheView } from "./components/StatisticheView";
import { AdminSyncView } from "./components/AdminSyncView";
import { apiFetch } from "./lib/api";
import { migrateLegacyLocalStorageIfPresent } from "./lib/legacyMigration";
import type {
  ExamItem,
  Flashcard,
  NavSection,
  NoteItem,
  PlannerSession,
  StatsData,
  Subject,
  TaskItem,
  UserProfile,
} from "./types";

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof Clock;
}> = [
  { id: "timer", label: "Timer", icon: Clock },
  { id: "programmi", label: "Programmi", icon: BookOpen },
  { id: "compiti", label: "Compiti", icon: CheckSquare },
  { id: "settimana", label: "Settimana", icon: CalendarDays },
  { id: "flashcard", label: "Flashcard", icon: Layers },
  { id: "verifica", label: "Verifica", icon: FileCheck2 },
  { id: "note", label: "Note", icon: NotebookPen },
  { id: "statistiche", label: "Statistiche", icon: BarChart3 },
];

const MOBILE_PRIMARY_TABS: NavSection[] = [
  "timer",
  "programmi",
  "compiti",
  "settimana",
];

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>("timer");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mondayResetNotice, setMondayResetNotice] = useState(false);
  const [migrationBanner, setMigrationBanner] = useState<string | null>(null);

  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [plannerSessions, setPlannerSessions] = useState<PlannerSession[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [stats, setStats] = useState<StatsData | null>(null);

  const loadAllUserData = useCallback(async () => {
    const [
      subjRes,
      taskRes,
      planRes,
      fcRes,
      examRes,
      noteRes,
      statsRes,
    ] = await Promise.all([
      apiFetch<{ subjects: Subject[]; mondayResetOccurred?: boolean }>(
        "/api/subjects"
      ),
      apiFetch<{ tasks: TaskItem[] }>("/api/tasks"),
      apiFetch<{ sessions: PlannerSession[] }>("/api/planner"),
      apiFetch<{ flashcards: Flashcard[] }>("/api/flashcards"),
      apiFetch<{ exams: ExamItem[]; mondayResetOccurred?: boolean }>(
        "/api/exams"
      ),
      apiFetch<{ notes: NoteItem[] }>("/api/notes"),
      apiFetch<StatsData>("/api/stats"),
    ]);

    setSubjects(subjRes.subjects);
    setTasks(taskRes.tasks);
    setPlannerSessions(planRes.sessions);
    setFlashcards(fcRes.flashcards);
    setExams(examRes.exams);
    setNotes(noteRes.notes);
    setStats(statsRes);

    if (subjRes.mondayResetOccurred || examRes.mondayResetOccurred) {
      setMondayResetNotice(true);
    }
  }, []);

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
    setSubjects([]);
    setTasks([]);
    setPlannerSessions([]);
    setFlashcards([]);
    setExams([]);
    setNotes([]);
    setStats(null);
    setActiveSection("timer");
    setMobileMenuOpen(false);
    setMondayResetNotice(false);
    setMigrationBanner(null);
  }

  async function handleTogglePlannerSession(session: PlannerSession) {
    await apiFetch(`/api/planner/${session.id}`, {
      method: "PATCH",
      body: JSON.stringify({ completed: !session.completed }),
    });
    await loadAllUserData();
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

  const allNavItems = user.isOwner
    ? [
        ...NAV_ITEMS,
        { id: "admin_sync" as NavSection, label: "Admin Sync", icon: RefreshCw },
      ]
    : NAV_ITEMS;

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
      <header className="md:hidden sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-sky-100 px-4 flex items-center justify-between">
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
            <TimerView
              subjects={subjects}
              plannerSessions={plannerSessions}
              onTogglePlannerSession={handleTogglePlannerSession}
              onSessionCompleted={loadAllUserData}
            />
          )}

          {activeSection === "programmi" && (
            <ProgrammiView
              subjects={subjects}
              mondayResetNotice={mondayResetNotice}
              onRefresh={loadAllUserData}
            />
          )}

          {activeSection === "compiti" && (
            <CompitiView
              tasks={tasks}
              subjects={subjects}
              onRefresh={loadAllUserData}
            />
          )}

          {activeSection === "settimana" && (
            <SettimanaView
              subjects={subjects}
              plannerSessions={plannerSessions}
              exams={exams}
              tasks={tasks}
              onRefresh={loadAllUserData}
            />
          )}

          {activeSection === "flashcard" && (
            <FlashcardView
              subjects={subjects}
              flashcards={flashcards}
              onRefresh={loadAllUserData}
            />
          )}

          {activeSection === "verifica" && (
            <VerificaView
              subjects={subjects}
              exams={exams}
              mondayResetNotice={mondayResetNotice}
              onGoToProgrammi={() => selectSection("programmi")}
              onRefresh={loadAllUserData}
            />
          )}

          {activeSection === "note" && (
            <NoteView
              notes={notes}
              subjects={subjects}
              onRefresh={loadAllUserData}
            />
          )}

          {activeSection === "statistiche" && <StatisticheView stats={stats} />}

          {activeSection === "admin_sync" && user.isOwner && (
            <AdminSyncView onTasksSynced={loadAllUserData} />
          )}
        </div>
      </main>

      {/* Navigazione fissa in basso su mobile */}
      <nav
        aria-label="Navigazione mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-sky-100 pb-safe"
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

      {/* Sheet mobile per Flashcard, Verifica, Note, Statistiche, Admin Sync e Esci */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-end"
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
