export type NavSection =
  | "timer"
  | "programmi"
  | "compiti"
  | "settimana"
  | "flashcard"
  | "verifica"
  | "note"
  | "statistiche"
  | "admin_sync";

export interface UserProfile {
  id: string;
  username: string;
  isOwner: boolean;
  legacyImported: boolean;
}

export interface Topic {
  id: string;
  subjectId: string;
  title: string;
  progress: number;
  completed: boolean;
  position: number;
}

export interface Subject {
  id: string;
  name: string;
  progress: number;
  topics: Topic[];
  createdAt: string;
}

export interface TaskItem {
  id: string;
  title: string;
  subjectName: string;
  dueDate: string;
  type: "compito" | "verifica";
  status: "da_fare" | "fatto";
  progress: number;
  source: "sync" | "manuale";
  createdAt: string;
  updatedAt: string;
}

export interface PlannerSession {
  id: string;
  sessionDate: string;
  title: string;
  subjectIds: string[];
  topicIds: string[];
  durationMinutes: number;
  completed: boolean;
  createdAt: string;
}

export interface Flashcard {
  id: string;
  subjectId: string | null;
  subjectName: string;
  topicTitle: string;
  front: string;
  back: string;
  knownCount: number;
  unknownCount: number;
  lastReviewedAt: string | null;
  createdAt: string;
}

export interface ExamQuestion {
  id: string;
  type: "scelta_multipla" | "vero_falso" | "aperta";
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface ExamCorrection {
  questionId: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  pointsEarned: number;
  feedback: string;
}

export interface ExamItem {
  id: string;
  subjectId: string | null;
  subjectName: string;
  examDate: string;
  topic: string;
  formatDesc: string;
  material: string;
  questions: ExamQuestion[];
  answers: Record<string, string> | null;
  corrections: ExamCorrection[] | null;
  scoreTenths: number | null;
  durationSeconds: number;
  elapsedSeconds: number;
  status: "programmata" | "completata";
  createdAt: string;
  completedAt: string | null;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  subjectName: string;
  createdAt: string;
  updatedAt: string;
}

export interface StatsData {
  totalSessions: number;
  totalMinutes: number;
  streakDays: number;
  recentSessions: Array<{
    id: string;
    mode: "pomodoro" | "pausa_breve" | "pausa_lunga";
    durationMinutes: number;
    subjectName: string;
    studyDate: string;
    completedAt: string;
  }>;
  subjectGrades: Array<{
    subjectName: string;
    average: number;
    count: number;
    latestScore: number;
  }>;
  gradeHistory: Array<{
    id: string;
    subjectName: string;
    topic: string;
    examDate: string;
    scoreTenths: number;
    completedAt: string;
  }>;
}

export interface SyncLog {
  id: string;
  added: number;
  updated: number;
  removed: number;
  totalReceived: number;
  syncedAt: string;
}
