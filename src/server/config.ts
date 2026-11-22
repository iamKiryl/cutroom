export const dbPath = process.env.CUTROOM_DB_PATH ?? "data/cutroom.sqlite";
export const origin = new URL(
  process.env.CUTROOM_ORIGIN ?? "http://127.0.0.1:4173",
).origin;
export const host = process.env.CUTROOM_HOST ?? "127.0.0.1";
export const port = Number(process.env.CUTROOM_PORT ?? "4173");
