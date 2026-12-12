import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { Client } from "pg";
import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });
async function main() {
  if (!process.env.TEST_DATABASE_URL)
    throw new Error("TEST_DATABASE_URL is required.");
  const admin = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  const name = `esim_e2e_${randomUUID().replaceAll("-", "")}`;
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  let created = false;
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${name}"`);
    created = true;
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: url.toString() }, stdio: "pipe" },
    );
    execFileSync(
      process.execPath,
      ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2).filter(arg => arg !== "--mock")],
      {
        env: { ...process.env, E2E_DATABASE_URL: url.toString(), E2E_DATABASE_NAME: name, E2E_PAYMENT_PROVIDER: process.argv.includes("--mock") ? "mock" : "yookassa-test" },
        stdio: "inherit",
      },
    );
  } finally {
    if (process.env.E2E_PRODUCTION_IMAGE && created) {
      const containers = execFileSync("docker", ["ps", "-aq", "--filter", `label=leto.e2e.database=${name}`], { encoding: "utf8" }).trim().split(/\s+/).filter(Boolean);
      if (containers.length) execFileSync("docker", ["rm", "-f", ...containers], { stdio: "pipe" });
    }
    if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    await admin.end();
  }
}
main().catch(() => {
  console.error("Browser checks failed. See test output above.");
  process.exitCode = 1;
});
