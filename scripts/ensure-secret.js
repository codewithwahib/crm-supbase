// Adds AUTH_SECRET to .env.local if it is missing (runs before "npm run dev")
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const file = path.join(__dirname, "..", ".env.local");
const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";

if (!/^[ \t]*AUTH_SECRET[ \t]*=[ \t]*\S+/m.test(text)) {
  const secret = crypto.randomBytes(32).toString("hex");
  fs.appendFileSync(file, `\nAUTH_SECRET=${secret}\n`);
  console.log("AUTH_SECRET added to .env.local");
}
