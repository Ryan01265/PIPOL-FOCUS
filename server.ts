import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { createApiRouter } from "./server/routes.ts";
import { DATABASE_MODE } from "./server/db.ts";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === "production";

  // Necessario dietro proxy HTTPS (Cloud Run / AI Studio) per leggere correttamente X-Forwarded-Proto e Host
  app.set("trust proxy", 1);

  app.use(express.json({ limit: "4mb" }));

  // Health check per Render: nessun dato utente, solo stato processo/database configurato.
  app.get(["/healthz", "/api/health"], (_req, res) => {
    res.json({ ok: true, service: "pipol-focus", database: DATABASE_MODE });
  });

  // Tutte le API backend di Pipol Focus
  app.use("/api", createApiRouter());

  if (!isProd && fs.existsSync(path.resolve(process.cwd(), "src"))) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Pipol Focus server attivo sulla porta ${PORT}`);
    console.log(`Database: ${DATABASE_MODE === "turso" ? "Turso/libSQL persistente" : "SQLite locale (test)"}`);
  });
}

startServer().catch((err) => {
  console.error("Errore avvio server Pipol Focus:", err);
  process.exit(1);
});
