import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SEED = !process.argv.includes("--no-seed");
const MIN_NODE = [22, 13];

const say = (text = "") => process.stdout.write(`${text}\n`);
const step = (n, text) => say(`\n\x1b[1m${n}. ${text}\x1b[0m`);
const fail = (text) => {
  say(`\n\x1b[31mx ${text}\x1b[0m`);
  process.exit(1);
};

function run(command, args, { quiet = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: quiet ? "pipe" : "inherit",
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  return {
    ok: result.status === 0,
    out: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim(),
  };
}

say("Grovia Platform - setup");

step(1, "Node.js");
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < MIN_NODE[0] || (major === MIN_NODE[0] && minor < MIN_NODE[1])) {
  fail(`Node ${MIN_NODE.join(".")} or newer is needed (this is ${process.versions.node}).
  Install the LTS from https://nodejs.org, or run \`nvm use\`.`);
}

say(`✓ Node ${process.versions.node}`);

step(2, "pnpm");
let pnpm = run("pnpm", ["--version"], { quiet: true });
if (!pnpm.ok) {
  say(
    "pnpm isn't installed: turning it on through Corepack, which comes with Node.",
  );
  run("corepack", ["enable"]);
  pnpm = run("pnpm", ["--version"], { quiet: true });
  if (!pnpm.ok)
    fail(
      "pnpm still isn't available. Install it with `npm install -g pnpm`, then run `node setup.mjs` again.",
    );
}

say(`✓ pnpm ${pnpm.out.split("\n").pop()}`);

step(3, "Docker");
const docker = run("docker", ["info", "--format", "{{.ServerVersion}}"], {
  quiet: true,
});
if (!docker.ok)
  fail(
    "Docker isn't running. Install Docker Desktop (https://www.docker.com/products/docker-desktop), start it, then run `node setup.mjs` again.",
  );

say(`✓ Docker ${docker.out}`);

step(4, "Installing the workspace's packages (a few minutes the first time)");
if (!run("pnpm", ["install"]).ok)
  fail("pnpm install failed: see the output above.");

step(5, "The .env file");
const env = join(ROOT, ".env");
if (existsSync(env)) say("✓ .env already exists: kept as it is.");
else {
  copyFileSync(join(ROOT, "_env.example"), env);
  say(
    "✓ Created .env from _env.example. Every value has a working default for this machine; add your Stripe test key later to take card payments.",
  );
}

step(7, "Building the shared contracts and messaging packages");
if (!run("pnpm", ["run", "build:contracts"]).ok)
  fail("Building the contracts failed: see the output above.");

step(8, "Creating every service's tables (Prisma migrations)");
if (!run("pnpm", ["run", "db:deploy"]).ok)
  fail(
    "A migration failed: see the output above. Is the stack up (`docker compose ps`)?",
  );

if (SEED) {
  step(
    9,
    "Loading the demo store (platform, 3 shops, aisles, 55 products, delivery windows, coupons, plans, content)",
  );
  if (!run("pnpm", ["run", "seed"]).ok)
    fail("Seeding failed: see the output above.");
} else say("\n9. Skipped the demo store (--no-seed).");

say(`
\x1b[32m✓ Grovia Platform is set up.\x1b[0m

Next:
  pnpm run dev                      every service, the gateway, the console and the web shop
    → gateway  http://localhost:4000/api/health
    → console  http://localhost:3003   (first visit: create your administrator at /setup)
    → web shop http://localhost:3004
    → emails   http://localhost:8025   (Mailpit catches every email)
  pnpm run dev:app                  the iOS and Android app (Expo), in a second terminal

Optional:
  pnpm run seed:demo --password='choose-one'   demo staff, a seller and a shopper
    (README.md → Demo accounts)
  pnpm run smoke                    walk every scenario through the gateway
    (needs pnpm run dev)
`);
