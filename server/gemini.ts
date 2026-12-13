import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === "") {
    throw new Error(
      "Chiave Gemini API non configurata sul server. Controlla il pannello Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export interface GeneratedQuestion {
  id: string;
  type: "scelta_multipla" | "vero_falso" | "aperta";
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface GeneratedExamPayload {
  examDate: string;
  topic: string;
  formatDesc: string;
  durationMinutes: number;
  questions: GeneratedQuestion[];
}

export async function generateExamFromPrompt(params: {
  subjectName: string;
  promptText: string;
  todayISO: string;
}): Promise<GeneratedExamPayload> {
  const ai = getGeminiClient();

  const systemInstruction = `Sei un docente italiano preciso e chiaro che prepara simulazioni di verifica per studenti.
Oggi è ${params.todayISO} (fuso orario Europe/Rome).
La materia selezionata dallo studente è "${params.subjectName}". Non cambiarla mai e non dedurne un'altra dal testo.
Analizza l'unico prompt dello studente che contiene:
- il giorno della verifica (es. "venerdì", "domani", "18 dicembre", "2026-12-18"); se non specificato, usa ${params.todayISO};
- l'argomento della verifica;
- il formato richiesto (es. "10 domande, 6 a scelta multipla + 4 vero/falso", oppure domande aperte); se non specificato, genera 8 domande (5 a scelta multipla + 3 vero/falso);
- il materiale di studio incollato dallo studente.

Regole fondamentali:
1. Genera TUTTE le domande esclusivamente dal materiale di studio fornito dallo studente (non inventare concetti assenti dal testo, a meno che servano minime conoscenze di base per formulare distrattori plausibili).
2. Scrivi in italiano chiaro, diretto, adatto anche a chi legge lentamente.
3. Per domande "scelta_multipla" fornisci esattamente 4 opzioni, e "correctAnswer" deve essere IDENTICO a una delle 4 opzioni.
4. Per domande "vero_falso" fornisci esattamente le opzioni ["Vero", "Falso"], e "correctAnswer" deve essere esattamente "Vero" o "Falso".
5. Per domande "aperta" fornisci options: [] e in "correctAnswer" la risposta modello completa e sintetica.
6. Calcola examDate in formato YYYY-MM-DD in base alla data di oggi (${params.todayISO}).`;

  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: `Materia: ${params.subjectName}\n\nPrompt e materiale dello studente:\n${params.promptText}`,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          examDate: {
            type: Type.STRING,
            description: "Data della verifica in formato YYYY-MM-DD.",
          },
          topic: {
            type: Type.STRING,
            description: "Titolo sintetico dell'argomento della verifica.",
          },
          formatDesc: {
            type: Type.STRING,
            description: "Descrizione sintetica del formato generato.",
          },
          durationMinutes: {
            type: Type.INTEGER,
            description: "Durata consigliata in minuti (tra 5 e 60).",
          },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                type: {
                  type: Type.STRING,
                  description: "scelta_multipla, vero_falso, oppure aperta",
                },
                prompt: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctAnswer: { type: Type.STRING },
                explanation: { type: Type.STRING },
              },
              required: [
                "id",
                "type",
                "prompt",
                "options",
                "correctAnswer",
                "explanation",
              ],
            },
          },
        },
        required: [
          "examDate",
          "topic",
          "formatDesc",
          "durationMinutes",
          "questions",
        ],
      },
    },
  });

  const rawText = (response.text ?? "").trim();
  if (!rawText) {
    throw new Error("Il modello non ha restituito domande valide.");
  }

  const parsed = JSON.parse(rawText) as GeneratedExamPayload;
  if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    throw new Error(
      "Non è stato possibile generare domande dal materiale inserito. Aggiungi più testo di studio."
    );
  }

  const normalizedDate = /^\d{4}-\d{2}-\d{2}$/.test(parsed.examDate)
    ? parsed.examDate
    : params.todayISO;

  const normalizedQuestions: GeneratedQuestion[] = parsed.questions.map(
    (q, idx) => {
      const qType =
        q.type === "vero_falso" || q.type === "aperta"
          ? q.type
          : "scelta_multipla";
      let options = Array.isArray(q.options) ? q.options.map(String) : [];
      if (qType === "vero_falso") {
        options = ["Vero", "Falso"];
      } else if (qType === "aperta") {
        options = [];
      }
      return {
        id: q.id || `q${idx + 1}`,
        type: qType,
        prompt: String(q.prompt || "").trim(),
        options,
        correctAnswer: String(q.correctAnswer || "").trim(),
        explanation: String(q.explanation || "").trim(),
      };
    }
  );

  return {
    examDate: normalizedDate,
    topic: String(parsed.topic || "Verifica di " + params.subjectName).trim(),
    formatDesc: String(
      parsed.formatDesc || `${normalizedQuestions.length} domande`
    ).trim(),
    durationMinutes: Math.max(
      5,
      Math.min(60, Number(parsed.durationMinutes) || 15)
    ),
    questions: normalizedQuestions,
  };
}

export interface QuestionCorrection {
  questionId: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  pointsEarned: number;
  feedback: string;
}

export async function evaluateExamSubmission(params: {
  subjectName: string;
  topic: string;
  questions: GeneratedQuestion[];
  userAnswers: Record<string, string>;
}): Promise<{ corrections: QuestionCorrection[]; scoreTenths: number }> {
  const openQuestions = params.questions.filter((q) => q.type === "aperta");
  const openEvaluations = new Map<
    string,
    { pointsEarned: number; isCorrect: boolean; feedback: string }
  >();

  if (openQuestions.length > 0) {
    const ai = getGeminiClient();
    const payload = openQuestions.map((q) => ({
      questionId: q.id,
      prompt: q.prompt,
      modelAnswer: q.correctAnswer,
      studentAnswer: params.userAnswers[q.id] ?? "",
    }));

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: `Materia: ${params.subjectName}\nArgomento: ${params.topic}\nValuta queste risposte aperte dello studente (pointsEarned da 0 a 1):\n${JSON.stringify(
        payload
      )}`,
      config: {
        systemInstruction:
          "Sei un docente italiano giusto e chiaro. Valuta ogni risposta aperta confrontandola con la risposta modello. Assegna pointsEarned da 0.0 a 1.0 (es. 0, 0.5, 1), isCorrect true se pointsEarned >= 0.6, e scrivi un feedback chiaro e breve in italiano.",
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              questionId: { type: Type.STRING },
              pointsEarned: { type: Type.NUMBER },
              isCorrect: { type: Type.BOOLEAN },
              feedback: { type: Type.STRING },
            },
            required: ["questionId", "pointsEarned", "isCorrect", "feedback"],
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? "[]").trim()) as Array<{
      questionId: string;
      pointsEarned: number;
      isCorrect: boolean;
      feedback: string;
    }>;
    for (const item of parsed) {
      openEvaluations.set(item.questionId, {
        pointsEarned: Math.max(0, Math.min(1, Number(item.pointsEarned) || 0)),
        isCorrect: Boolean(item.isCorrect),
        feedback: String(item.feedback || "").trim(),
      });
    }
  }

  let totalEarned = 0;
  const corrections: QuestionCorrection[] = params.questions.map((q) => {
    const userAnswer = (params.userAnswers[q.id] ?? "").trim();
    if (q.type === "aperta") {
      if (!userAnswer) {
        return {
          questionId: q.id,
          userAnswer: "Nessuna risposta",
          correctAnswer: q.correctAnswer,
          isCorrect: false,
          pointsEarned: 0,
          feedback: q.explanation || "Risposta non inserita.",
        };
      }
      const evalRes = openEvaluations.get(q.id);
      const pts = evalRes ? evalRes.pointsEarned : 0;
      totalEarned += pts;
      return {
        questionId: q.id,
        userAnswer,
        correctAnswer: q.correctAnswer,
        isCorrect: evalRes ? evalRes.isCorrect : false,
        pointsEarned: pts,
        feedback: evalRes?.feedback || q.explanation,
      };
    }

    const isCorrect =
      userAnswer.toLowerCase() === q.correctAnswer.trim().toLowerCase();
    const pts = isCorrect ? 1 : 0;
    totalEarned += pts;
    return {
      questionId: q.id,
      userAnswer: userAnswer || "Nessuna risposta",
      correctAnswer: q.correctAnswer,
      isCorrect,
      pointsEarned: pts,
      feedback: q.explanation,
    };
  });

  const rawTenths =
    params.questions.length > 0
      ? (totalEarned / params.questions.length) * 10
      : 0;
  const scoreTenths = Math.round(rawTenths * 2) / 2;

  return { corrections, scoreTenths };
}

export async function generateFlashcardsWithGemini(params: {
  subjectName: string;
  topicTitle: string;
  material: string;
}): Promise<Array<{ front: string; back: string }>> {
  const ai = getGeminiClient();

  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: `Materia: ${params.subjectName}\nArgomento: ${params.topicTitle}\nMateriale o note aggiuntive:\n${
      params.material || "Genera flashcard chiare e utili sull'argomento indicato."
    }`,
    config: {
      systemInstruction:
        "Sei un tutor scolastico italiano. Crea da 6 a 8 flashcard sintetiche, chiare e adatte a uno studente. Ogni flashcard ha 'front' (domanda o concetto breve) e 'back' (risposta o spiegazione chiara in 1-3 frasi).",
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            front: { type: Type.STRING },
            back: { type: Type.STRING },
          },
          required: ["front", "back"],
        },
      },
    },
  });

  const parsed = JSON.parse((response.text ?? "[]").trim()) as Array<{
    front: string;
    back: string;
  }>;

  return parsed
    .filter((c) => c.front && c.back)
    .map((c) => ({
      front: String(c.front).trim(),
      back: String(c.back).trim(),
    }));
}

export async function generateWeekRecapText(summary: string): Promise<string> {
  const ai = getGeminiClient();
  const r = await ai.models.generateContent({ model: "gemini-4-hydrogen", contents: `Scrivi in italiano un Week Recap simpatico e incoraggiante, massimo 90 parole, basato SOLO su questi dati reali di studio settimanale. Niente numeri inventati, niente elenchi lunghi, tono carino per uno studente.\n${summary}`, config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } });
  return (r.text || "").trim();
}
