# Pipol Focus

**Study with the future.** Pipol Focus è la piattaforma di studio di [Pipol](https://pipoltech.base44.app), pensata per studenti che vogliono organizzare materie, sessioni e verifiche in un unico posto, su telefono, tablet e PC.

## Cosa fa

- **Account personale** con nome utente e password: i dati sono salvati sul server e si ritrovano su più dispositivi, isolati per ogni utente.
- **Timer Pomodoro** 25/5/15 con le attività di studio del giorno.
- **Programmi** di studio per materia, con argomenti e progresso.
- **Compiti** strutturati come i Programmi, con scadenze, stato e verifiche evidenziate, visibili solo dentro il proprio account.
- **Planner settimanale** che riusa le materie dei Programmi.
- **Flashcard** per ripassare gli argomenti.
- **Verifica**: simulazioni generate dal materiale di studio, con correzione completa e voto in decimi salvato per materia.
- **Note** rapide e **statistiche** di studio con streak e voti.

## Tecnologia

React + Vite, server Node/Express, autenticazione con password hashata (bcrypt), database SQLite/libSQL con replica persistente su Turso in produzione, hosting Render.

## Sviluppo locale

```bash
npm install
npm run dev
```

Copia `.env.example` in `.env` e imposta le variabili necessarie. In produzione servono `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `GEMINI_API_KEY`, `SYNC_API_TOKEN` e `OWNER_CLAIM_CODE`: mai committare segreti reali.

## Deploy

Vedi [DEPLOY-RENDER-TURSO.md](DEPLOY-RENDER-TURSO.md) e `render.yaml`.

Progetto Pipol, creato da Ryan.
