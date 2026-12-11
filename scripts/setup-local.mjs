import { randomBytes } from "node:crypto";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(root, ".env.local");
function command(commandName, args, cwd = root) {
  return new Promise((resolve, reject) => {
    const child = spawn(commandName, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

function safeDiagnostics(output) {
  return output
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .filter((line) => !/(?:ANON_KEY|SERVICE_ROLE_KEY|SECRET_KEY|JWT_SECRET|PUBLISHABLE_KEY|service_role key|anon key)/i.test(line))
    .filter((line) => !/(?:sb_secret_|eyJ[A-Za-z0-9_-]{20,})/.test(line))
    .slice(-12)
    .map((line) => `  ${line}`)
    .join("\n");
}

async function run(commandName, args, label) {
  let result;
  try {
    result = await command(commandName, args);
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`${commandName} was not found. Install the required tool and run this command again.`);
    }
    throw error;
  }
  if (result.code !== 0) {
    const details = safeDiagnostics(`${result.stdout}\n${result.stderr}`);
    throw new Error(`${label} failed.${details ? `\n${details}` : ""}`);
  }
  return result.stdout;
}

function envValue(content, name) {
  const pattern = new RegExp(`^[\\t ]*${name}[\\t ]*=[\\t ]*(.*)$`, "gm");
  let value;
  for (const match of content.matchAll(pattern)) value = match[1].trim();
  if (value?.startsWith('"')) {
    try {
      value = JSON.parse(value);
    } catch {
      value = value.slice(1, -1);
    }
  } else if (value?.startsWith("'") && value.endsWith("'")) {
    value = value.slice(1, -1);
  }
  return value || "";
}

function writeEnvValue(content, name, value) {
  const matchPattern = new RegExp(`^\\s*${name}\\s*=.*$`, "m");
  const replacePattern = new RegExp(`^\\s*${name}\\s*=.*$`, "gm");
  const assignment = `${name}=${JSON.stringify(value)}`;
  return matchPattern.test(content)
    ? content.replace(replacePattern, assignment)
    : `${content.trimEnd()}\n${assignment}\n`;
}

function isPlaceholder(value) {
  const normalized = value.trim();
  return !normalized
    || normalized.startsWith("#")
    || /^<.*>$/.test(normalized)
    || /^(?:placeholder|change[-_ ]?me|your[-_ ])/i.test(normalized);
}

function parseStatusEnv(content) {
  const values = Object.fromEntries(content.split(/\r?\n/).map((line) => {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    return match ? [match[1], match[2].replace(/^['"]|['"]$/g, "")] : [];
  }));
  const url = values.API_URL;
  const key = values.SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase did not return its local API URL and service key. Run `npx supabase@3 status -o env` to inspect local Supabase status.");
  return { url, key };
}

async function checkDocker() {
  try {
    const version = await command("docker", ["--version"]);
    if (version.code !== 0) throw new Error(version.stderr.trim() || "Docker CLI could not run.");
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error("Docker was not found. Install Docker Desktop (or a Docker-compatible runtime), start it, then run `npm run dev` again: https://docs.docker.com/get-started/get-docker/");
    }
    throw new Error(`Docker is installed but its command failed. Check the Docker installation, then retry.\n${error.message}`);
  }

  const daemon = await command("docker", ["info"]);
  if (daemon.code !== 0) {
    const details = safeDiagnostics(`${daemon.stdout}\n${daemon.stderr}`);
    throw new Error(
      "Docker is installed, but its engine is not responding. Start Docker Desktop (or your Docker service), wait until it is ready, then run `npm run dev` again."
      + (details ? `\n${details}` : ""),
    );
  }
}

async function main() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major !== 22 || minor < 12) {
    throw new Error(`This project requires Node.js 22.12 or later in the 22.x series. You have ${process.versions.node}. Install a supported Node.js 22 release, then retry.`);
  }

  try {
    await readFile(path.join(root, "supabase", "config.toml"));
  } catch {
    throw new Error("Run this command from the RAG Portfolio Starter repository. Its `supabase/config.toml` file was not found.");
  }

  await checkDocker();
  console.log("Starting local Supabase. The first start may take a few minutes...");
  await run("npx", ["--yes", "supabase@3", "start"], "Starting local Supabase");

  const status = await run("npx", ["--yes", "supabase@3", "status", "-o", "env"], "Reading local Supabase settings");
  const localSupabase = parseStatusEnv(status);

  let content;
  try {
    content = await readFile(envPath, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    content = await readFile(path.join(root, ".env.example"), "utf8");
  }

  const existingAdminPassword = envValue(content, "ADMIN_SECRET");
  const validAdminPassword = !isPlaceholder(existingAdminPassword) && Array.from(existingAdminPassword).length <= 64;
  const generatedAdminPassword = !validAdminPassword;
  const sessionSecret = envValue(content, "ADMIN_SESSION_SECRET");
  const ipHashSalt = envValue(content, "IP_HASH_SALT");
  const values = {
    SUPABASE_URL: localSupabase.url,
    SUPABASE_SERVICE_ROLE_KEY: localSupabase.key,
    ADMIN_SECRET: generatedAdminPassword ? randomBytes(24).toString("base64url") : existingAdminPassword,
    ADMIN_SESSION_SECRET: !isPlaceholder(sessionSecret) && Buffer.byteLength(sessionSecret) >= 32 ? sessionSecret : randomBytes(32).toString("hex"),
    IP_HASH_SALT: !isPlaceholder(ipHashSalt) && Buffer.byteLength(ipHashSalt) >= 32 ? ipHashSalt : randomBytes(32).toString("hex"),
  };

  for (const [name, value] of Object.entries(values)) content = writeEnvValue(content, name, value);
  await writeFile(envPath, content.endsWith("\n") ? content : `${content}\n`, { mode: 0o600 });
  await chmod(envPath, 0o600);

  console.log(`Local settings are ready in ${path.relative(root, envPath)}.`);
  if (generatedAdminPassword) {
    console.log("A new local admin password was generated.");
  } else {
    console.log("Your existing local admin password was preserved; missing or placeholder secrets were generated.");
  }

  console.log("Applying database migrations...");
  await run("npx", ["--yes", "supabase@3", "migration", "up"], "Applying local database migrations");
  console.log([
    "",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "  LOCAL ADMIN SIGN-IN",
    "  Open this page: http://localhost:3000/admin/sign-in",
    "",
    "  ↓↓↓ COPY THIS PASSWORD ↓↓↓",
    `  ${values.ADMIN_SECRET}`,
    "  ↑↑↑ PASTE IT INTO THE ADMIN SIGN-IN FORM ↑↑↑",
    "",
    "  Also saved in .env.local as ADMIN_SECRET.",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "",
    "Local setup is ready.",
  ].join("\n"));
}

main().catch((error) => {
  console.error(`\nLocal setup stopped: ${error.message}`);
  console.error("Fix the issue above, then retry with `npm run setup:local` or `npm run dev`.");
  process.exitCode = 1;
});
