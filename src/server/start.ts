import { createApp } from "./app.ts";
import { dbPath, host, origin, port } from "./config.ts";
import { openStore } from "./store.ts";

const db = openStore(dbPath);
createApp(db, origin, true).listen(port, host, () =>
  console.log(`Cutroom: ${origin}`),
);
