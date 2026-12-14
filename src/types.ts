export type NavSection =
  | "timer"
  | "compiti"
  | "flashcard"
  | "verifica"
  | "note"
  | "statistiche";

export interface UserProfile {
  id: string;
  username: string;
  isOwner: boolean;
  legacyImported: boolean;
}

export interface TaskItem {
  id: string;
  title: string;
  subjectName: string;
  dueDate: string;
  type: "compito" | "verifica";
  status: "da_fare" | "fatto";
  progress: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlannerSession {
  id: string;
  sessionDate: string;
  title: string;
  taskIds: string[];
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
  reviewChoice?: "known" | "unknown" | null;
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

