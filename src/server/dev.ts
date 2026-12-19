import { createServer } from "vite";
import { createApp } from "./app.ts";
import { dbPath } from "./config.ts";
import { openStore } from "./store.ts";

const host = "127.0.0.1";
const port = 5173;
const db = openStore(dbPath);
const api = createApp(db, `http://${host}:${port}`).listen(0, host);
await new Promise<void>((resolve, reject) => {
  api.once("listening", resolve);
  api.once("error", reject);
});
const address = api.address();
if (!address || typeof address === "string")
  throw new Error("Не удалось запустить API.");
try {
  const web = await createServer({
    plugins: [
      {
        name: "cutroom-local-origin",
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (
              req.headers.host === `localhost:${port}` &&
              req.method === "GET" &&
              req.headers.accept?.includes("text/html")
            ) {
              res.writeHead(302, {
                Location: `http://${host}:${port}${req.url ?? "/"}`,
              });
              res.end();
              return;
            }
            next();
          });
        },
      },
    ],
    server: {
      host,
      port,
      strictPort: true,
      fs: {
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem}",
          "**/.git/**",
          "**/data/**",
          dbPath,
          `${dbPath}-*`,
        ],
      },
      proxy: { "/api": `http://${host}:${address.port}` },
    },
  });
  await web.listen();
  web.printUrls();
} catch (error) {
  api.close();
  db.close();
  throw error;
}
