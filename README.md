# Pipol Focus

**Study with the future.** Pipol Focus è la piattaforma di studio di [Pipol](https://pipoltech.base44.app), pensata per studenti che vogliono organizzare compiti, sessioni e verifiche in un unico posto, su telefono, tablet e PC.

## Cosa fa

- **Account personale** con nome utente e password: i dati sono salvati sul server e si ritrovano su più dispositivi, isolati per ogni utente.
- **Timer Timer studio/pausa 10 con durate modificabili e salvataggio sessione immediato** 25/5/15 con le attività di studio del giorno.
- **Compiti**: le materie e gli argomenti sono i compiti. Una sola lista di compiti con titolo, scadenza, tipo compito/verifica, progresso, stato ed evidenze Oggi/Domani/Scaduto, visibili solo dentro il proprio account. Nessuna materia o argomento separato da creare. I compiti completati si cancellano automaticamente dopo una settimana dal completamento, per non intasare il database.
- **Calendario integrato nei Compiti**: niente pagina Settimana separata; dentro Compiti c’è una vera vista a calendario mensile: tutti i compiti compaiono nel giorno della loro scadenza, con verifiche evidenziate e solo le sessioni di studio registrate, nessuna sessione da pianificare.
- **Timer, Flashcard, Verifica, Appunti e Statistiche** restano collegati agli stessi Compiti: generi flashcard e verifiche selezionando un compito, colleghi appunti e sessioni, vedi compiti e voti nelle statistiche. Modificare un compito si riflette nelle altre pagine.
- **Verifica**: simulazioni generate dal materiale di studio, con compito selezionato tra i Compiti (mai dedotto dal prompt), correzione completa e voto in decimi salvato per compito.
- **Appunti** rapidi e **statistiche** di studio con streak e voti.

## Tecnologia

React + Vite, server Node/Express, autenticazione con password hashata (bcrypt), database SQLite/libSQL con replica persistente su Turso in produzione, hosting Render.

## Sviluppo locale

```bash
npm install
npm run dev
```

Copia `.env.example` in `.env` e imposta le variabili necessarie. In produzione servono `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `GEMINI_API_KEY` e `OWNER_CLAIM_CODE`: mai committare segreti reali.

## Deploy

Vedi [DEPLOY-RENDER-TURSO.md](DEPLOY-RENDER-TURSO.md) e `render.yaml`.

Progetto Pipol, creato da Ryan.
