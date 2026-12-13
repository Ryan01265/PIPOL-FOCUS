# Deploy gratuito Pipol Focus: Render + Turso

Architettura: Render esegue il server Node gratis (il servizio dorme dopo
circa 15 minuti senza visite e si risveglia alla visita successiva, con
attesa iniziale). Il disco gratuito di Render e effimero, quindi account,
programmi, compiti e voti stanno su Turso/libSQL persistente; sul server
resta solo una replica cache sincronizzata.

## 1. Turso (database persistente)
1. Crea account su turso.tech con GitHub o email (nessuna carta per il piano free).
2. Crea un database chiamato `pipol-focus` in una regione europea.
3. Copia la URL del database (`libsql://...`) -> variabile `TURSO_DATABASE_URL`.
4. Crea un token di accesso completo per quel database -> `TURSO_AUTH_TOKEN`.
   Il token e un segreto: va solo nelle variabili Render, mai in chat/codice.

## 2. Render (sito web)
1. Crea account su render.com con GitHub (nessuna carta per Web Service free).
2. Metti questa cartella in un repository GitHub privato e su Render scegli
   New > Blueprint (usa `render.yaml`) oppure New > Web Service dal repo:
   Build `npm ci && npm run build`, Start `npm start`, piano Free.
3. Nome servizio: `pipol-focus` -> indirizzo atteso
   `https://pipol-focus.onrender.com` se il nome e libero (verificarlo in
   fase di creazione; se occupato Render propone un suffisso).
4. Variabili ambiente su Render (valori segreti solo li, mai in chat):
   - `NODE_ENV=production`
   - `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN` da Turso
   - `GEMINI_API_KEY` chiave Gemini di Ryan per Verifica/flashcard AI
   - `SYNC_API_TOKEN` token lungo casuale scelto per la sync compiti 14:00
   - `OWNER_CLAIM_CODE` codice scelto da Ryan per registrare l'account Ryan
5. Deploy, poi apri `/healthz`: deve rispondere ok con database turso.

## 3. Primo accesso Ryan
1. Apri il sito, Crea account, nome `Ryan`, password sua (almeno 8 caratteri),
   codice proprietario uguale a `OWNER_CLAIM_CODE`.
2. Senza login si vede solo login/registrazione: nessun compito pubblico.
3. Sync compiti 14:00: POST `/api/sync/tasks` con
   `Authorization: Bearer <SYNC_API_TOKEN>` e JSON
   `{"tasks":[{"titolo":"...","materia":"...","scadenza":"YYYY-MM-DD","tipo":"compito|verifica"}]}`.
   Aggiorna solo i compiti con origine sync dell'account Ryan.

## Note sicurezza
- Password con hash bcrypt lato server, sessioni HttpOnly, dati isolati per utente.
- Account `Ryan` protetto da codice proprietario; rate limit su login/registrazione/sync.
- Non mettere mai token/chiavi nel repository o nel frontend.
