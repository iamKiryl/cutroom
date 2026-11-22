import { readFileSync } from "node:fs";
import { addUser } from "./auth.ts";
import { dbPath } from "./config.ts";
import { openStore } from "./store.ts";

const [email, name, role = "user"] = process.argv.slice(2);
if (!email || !name || (role !== "user" && role !== "admin")) {
  console.error(
    'Использование: npm run user:add -- email "Имя" [user|admin]. Пароль передайте через stdin.',
  );
  process.exit(1);
}
const db = openStore(dbPath);
try {
  addUser(db, email, name, readFileSync(0, "utf8").replace(/\r?\n$/, ""), role);
  console.log(`Учётная запись создана: ${email}`);
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Ошибка создания учётной записи.",
  );
  process.exitCode = 1;
} finally {
  db.close();
}
