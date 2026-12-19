// Opens a backup without either app:  node decrypt.mjs money-backup-....json > readable.json
// Needs only Node.js. The output is NOT encrypted, so delete it when you are done.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { readHeader, deriveKey, decryptBackup } from "./core.js";

if (!process.argv[2]) { console.error("Usage: node decrypt.mjs <backup file>"); process.exit(2); }
const backup = readHeader(readFileSync(process.argv[2], "utf8"));
const ask = createInterface({ input: process.stdin, output: process.stderr });
const password = await ask.question("Backup password (it will be visible): ");
ask.close();
try {
  console.log(JSON.stringify(await decryptBackup(backup, await deriveKey(password, backup.salt, backup.iterations)), null, 1));
} catch (e) { console.error(e.message); process.exitCode = 1; }
