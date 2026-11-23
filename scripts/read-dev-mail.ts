import { config } from "dotenv";
import { readdir, readFile } from "node:fs/promises";
config({ path: [".env.local", ".env"], quiet: true });
async function main() {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.AUTH_MAIL_MODE !== "file"
  )
    throw new Error("Development mailbox is disabled.");
  const files = (await readdir(".local/mail"))
    .filter((file) => file.endsWith(".json"))
    .sort();
  const latest = files.at(-1);
  if (!latest)
    throw new Error("No local mail. Request a link on /login first.");
  const mail = JSON.parse(await readFile(`.local/mail/${latest}`, "utf8"));
  console.log(`To: ${mail.to}\nExpires: ${mail.expiresAt}\n${mail.link}`);
}
main().catch(() => {
  console.error(
    "No development mail available. Set AUTH_MAIL_MODE=file and request a link on /login.",
  );
  process.exitCode = 1;
});
