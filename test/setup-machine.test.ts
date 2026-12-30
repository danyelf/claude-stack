import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { fakeBin, run, tempDir } from "./helpers.ts";

const root = join(import.meta.dirname, "..");

const baseConfig = (extra = "") =>
  [
    "OWNER_NAME=Ada",
    "OWNER_LOGIN=ada",
    "BOT_LOGIN=ada-bot",
    "AUTHOR_NAME=Claude (for Ada)",
    "AUTHOR_EMAIL=ada+claude@example.com",
    "BOT_TOKEN_FILE=~/.config/claude-github/token",
    extra,
  ]
    .filter((line) => line !== "")
    .join("\n") + "\n";

type Setup = {
  gist?: string;
  gists?: { id: string; description: string | null; public: boolean }[];
  token?: boolean;
  login?: string;
  claudeFails?: boolean;
  origin?: string;
  settings?: string;
  configEnv?: string;
  brew?: boolean;
  npmFails?: boolean;
  npmPrefix?: string;
  npmElsewhere?: boolean;
};

function setup(opts: Setup = {}) {
  const dir = tempDir();
  const home = join(dir, "home");
  const bin = join(dir, "bin");
  const clone = join(dir, "clone");
  mkdirSync(home, { recursive: true });
  mkdirSync(bin);
  mkdirSync(join(clone, "scripts"), { recursive: true });
  cpSync(join(root, "scripts", "setup-machine"), join(clone, "scripts", "setup-machine"));
  cpSync(join(root, "lib"), join(clone, "lib"), { recursive: true });
  cpSync(join(root, "permissions.json"), join(clone, "permissions.json"));
  cpSync(join(root, "statusline.json"), join(clone, "statusline.json"));
  cpSync(join(root, ".claude-plugin"), join(clone, ".claude-plugin"), { recursive: true });
  run("git", ["init", "-q"], { cwd: clone });
  run("git", ["remote", "add", "origin", opts.origin ?? "https://github.com/ada/claude-stack.git"], { cwd: clone });

  const gist = opts.gist ?? baseConfig();
  writeFileSync(join(dir, "gist.txt"), gist);
  writeFileSync(join(dir, "gists.json"), JSON.stringify(opts.gists ?? []));
  if (opts.token !== false) {
    mkdirSync(join(home, ".config", "claude-github"), { recursive: true });
    writeFileSync(join(home, ".config", "claude-github", "token"), "t0k\n");
  }
  if (opts.settings !== undefined) {
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(join(home, ".claude", "settings.json"), opts.settings);
  }

  fakeBin(
    bin,
    "gh",
    `case "$1 $2" in
  "gist view") cat "${join(dir, "gist.txt")}" ;;
  "api gists") ${opts.gists ? `jq -r "\${@: -1}" "${join(dir, "gists.json")}"` : 'echo "not signed in" >&2; exit 1'} ;;
  "api user") echo "${opts.login ?? "ada-bot"}" ;;
  "auth setup-git") ;;
esac`,
  );
  const plugins = join(home, ".claude", "plugins");
  fakeBin(
    bin,
    "claude",
    `${opts.claudeFails ? 'echo "boom" >&2; exit 1' : ""}
mkdir -p "${plugins}"
case "$1 $2 $3" in
  "plugin marketplace add")
    echo '{"claude-stack":{}}' > "${plugins}/known_marketplaces.json" ;;
  "plugin install "*)
    f="${plugins}/installed_plugins.json"
    [ -f "$f" ] || echo '{"version":2,"plugins":{}}' > "$f"
    jq --arg k "$3" '.plugins[$k]=[{}]' "$f" > "$f.tmp" && mv "$f.tmp" "$f" ;;
esac`,
  );

  // Each npm installs into its own folder, as Homebrew's and a version switcher's do.
  const fakeNpm = (folder: string, prefix: string) => {
    mkdirSync(folder, { recursive: true });
    fakeBin(
      folder,
      "npm",
      `${opts.npmFails ? 'echo "no network" >&2; exit 1' : ""}
case "$*" in
  "install -g ccstatusline@latest") mkdir -p "${prefix}/bin" && touch "${prefix}/bin/ccstatusline" && chmod +x "${prefix}/bin/ccstatusline" ;;
  "prefix -g") echo "${prefix}${opts.npmElsewhere ? "-elsewhere" : ""}" ;;
esac`,
    );
  };
  const brew = join(dir, "brew");
  fakeNpm(bin, join(dir, opts.npmPrefix ?? "node"));
  if (opts.brew) fakeNpm(join(brew, "bin"), brew);
  fakeBin(bin, "brew", opts.brew ? `echo "${brew}"` : "exit 1");

  const exec = (args = ["ada-gist-id"]) =>
    run(join(clone, "scripts", "setup-machine"), args, {
      env: { HOME: home, PATH: `${bin}:${process.env.PATH}`, CLAUDE_STACK_CONFIG: opts.configEnv ?? "" },
    });
  const read = (path: string) => readFileSync(path, "utf8");
  const log = (name: string) => {
    const path = join(bin, `${name}.log`);
    return existsSync(path) ? read(path) : "";
  };
  return {
    dir, home, clone, exec, read, log,
    configPath: join(home, ".config", "claude-stack", "config"),
    settingsPath: join(home, ".claude", "settings.json"),
    layoutPath: join(home, ".config", "ccstatusline", "settings.json"),
    gist,
  };
}

test("writes the config", () => {
  const s = setup();
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(s.read(s.configPath), s.gist);
  assert.match(s.log("gh"), /gist view ada-gist-id --raw/);
});

const configGist = { id: "c0nf1g", description: "claude-stack config", public: false };
const otherGists = [
  { id: "n0tes", description: "notes on claude-stack config", public: false },
  { id: "bl4nk", description: null, public: false },
  { id: "sh4red", description: "claude-stack config", public: true },
];

test("finds the config gist when no id is given", () => {
  const s = setup({ gists: [...otherGists, configGist] });
  const r = s.exec([]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(s.read(s.configPath), s.gist);
  assert.match(s.log("gh"), /gist view c0nf1g --raw/);
});

for (const [name, gists, message] of [
  ["there is no config gist", otherGists, /⚠️.*no secret gist/],
  ["there are two config gists", [configGist, { ...configGist, id: "0ther" }], /⚠️.*more than one secret gist/],
  ["the gists can't be listed", undefined, /⚠️.*not signed in/],
] as const) {
  test(`stops when no id is given and ${name}`, () => {
    const s = setup({ gists: gists && [...gists] });
    const r = s.exec([]);
    assert.equal(r.code, 1);
    assert.match(r.stdout, message);
    assert.ok(!existsSync(s.configPath));
  });
}

test("writes the config where CLAUDE_STACK_CONFIG says", () => {
  const where = join(tempDir(), "elsewhere", "config");
  const s = setup({ configEnv: where });
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(s.read(where), s.gist);
  assert.ok(!existsSync(s.configPath));
});

test("stops without the bot token", () => {
  const s = setup({ token: false });
  const r = s.exec();
  assert.equal(r.code, 1);
  assert.match(r.stdout + r.stderr, /⚠️.*token/);
  assert.equal(s.log("claude"), "");
});

test("stops when the token isn't the bot", () => {
  const s = setup({ login: "someone-else" });
  const r = s.exec();
  assert.equal(r.code, 1);
  assert.match(r.stdout + r.stderr, /⚠️.*someone-else/);
  assert.equal(s.log("claude"), "");
});

test("installs the plugin from the clone's origin", () => {
  const s = setup({ origin: "git@github.com:ada/claude-stack.git" });
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const log = s.log("claude");
  assert.match(log, /^plugin marketplace add ada\/claude-stack$/m);
  assert.match(log, /^plugin install stack@claude-stack --scope user$/m);
});

test("turns on updates", () => {
  const s = setup();
  s.exec();
  const settings = JSON.parse(s.read(s.settingsPath));
  assert.deepEqual(settings.extraKnownMarketplaces["claude-stack"], {
    source: { source: "github", repo: "ada/claude-stack" },
    autoUpdate: true,
  });
});

test("installs extras", () => {
  const marker = join(tempDir(), "ran");
  const s = setup({
    gist: baseConfig(`EXTRA_PLUGINS=board@ada-tools notes@ada-tools\nEXTRA_COMMANDS=echo one >> ${marker};;echo two >> ${marker}`),
  });
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const log = s.log("claude");
  assert.match(log, /^plugin install board@ada-tools --scope user$/m);
  assert.match(log, /^plugin install notes@ada-tools --scope user$/m);
  assert.equal(readFileSync(marker, "utf8"), "one\ntwo\n");
});

const kit: string[] = JSON.parse(readFileSync(join(root, "permissions.json"), "utf8")).allow;

test("merges permissions and keeps other keys", () => {
  const s = setup({
    settings: JSON.stringify({ model: "x", permissions: { allow: ["Mine", kit[0]], deny: ["Nope"] } }, null, 2),
  });
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const settings = JSON.parse(s.read(s.settingsPath));
  assert.equal(settings.model, "x");
  assert.equal(settings.permissions.deny[0], "Nope");
  assert.equal(settings.permissions.allow[0], "Mine");
  for (const entry of kit) {
    assert.equal(settings.permissions.allow.filter((e: string) => e === entry).length, 1, entry);
  }
});

test("denies printing the bot's token", () => {
  const s = setup();
  s.exec();
  const deny: string[] = JSON.parse(s.read(s.settingsPath)).permissions.deny;
  assert.ok(deny.includes("Bash(gh auth token:*)"));
  assert.ok(deny.includes(`Read(/${join(s.home, ".config", "claude-github", "token")})`), deny.join(" "));
  assert.ok(deny.includes(`Read(/${join(s.home, ".config", "claude-stack", "gh")}/**)`), deny.join(" "));
});

test("allows file edits only under CODE_FOLDER", () => {
  const s = setup({ gist: baseConfig("CODE_FOLDER=~/code/") });
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const allow: string[] = JSON.parse(s.read(s.settingsPath)).permissions.allow;
  // The config reader expands ~, so the rule holds the absolute home path.
  assert.ok(allow.some((e) => /^Edit\(\/\/.+\/home\/code\/\*\*\)$/.test(e)), allow.join(" "));
  assert.ok(allow.some((e) => /^Write\(\/\/.+\/home\/code\/\*\*\)$/.test(e)), allow.join(" "));
  assert.ok(!allow.includes("Edit") && !allow.includes("Write"));
});

test("writes an absolute CODE_FOLDER with the double slash Claude Code expects", () => {
  const s = setup({ gist: baseConfig("CODE_FOLDER=/work/src") });
  s.exec();
  const allow: string[] = JSON.parse(s.read(s.settingsPath)).permissions.allow;
  assert.ok(allow.includes("Edit(//work/src/**)"), allow.join(" "));
});

test("sets how long session history is kept from HISTORY_DAYS", () => {
  const s = setup({ gist: baseConfig("HISTORY_DAYS=36500") });
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(s.read(s.settingsPath)).cleanupPeriodDays, 36500);
  assert.match(r.stdout, /Set session history to 36500 days/);
});

for (const bad of ["0", "forever", "-5", "030"]) {
  test(`refuses HISTORY_DAYS=${bad} and leaves the history setting alone`, () => {
    const s = setup({
      gist: baseConfig(`HISTORY_DAYS=${bad}`),
      settings: JSON.stringify({ cleanupPeriodDays: 730 }),
    });
    const r = s.exec();
    assert.equal(r.code, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /^⚠️ HISTORY_DAYS must be a whole number/m);
    assert.equal(JSON.parse(s.read(s.settingsPath)).cleanupPeriodDays, 730);
  });
}

test("leaves the history setting alone without HISTORY_DAYS", () => {
  const s = setup({ settings: JSON.stringify({ cleanupPeriodDays: 730 }) });
  s.exec();
  assert.equal(JSON.parse(s.read(s.settingsPath)).cleanupPeriodDays, 730);
});

test("allows no file edits without CODE_FOLDER", () => {
  const s = setup();
  s.exec();
  const allow: string[] = JSON.parse(s.read(s.settingsPath)).permissions.allow;
  assert.ok(!allow.some((e) => e.startsWith("Edit") || e.startsWith("Write")), allow.join(" "));
  assert.ok(!allow.includes("Bash(git config:*)"));
});

test("creates settings.json when absent", () => {
  const s = setup();
  s.exec();
  const settings = JSON.parse(s.read(s.settingsPath));
  assert.deepEqual(settings.permissions.allow, kit);
});

test("leaves a settings.json that isn't valid JSON alone", () => {
  const s = setup({ settings: "{ not json" });
  const r = s.exec();
  assert.equal(r.code, 1);
  assert.match(r.stdout + r.stderr, /⚠️.*settings\.json/);
  assert.equal(s.read(s.settingsPath), "{ not json");
});

test("second run changes nothing", () => {
  const s = setup({ gist: baseConfig("EXTRA_PLUGINS=board@ada-tools") });
  s.exec();
  const before = {
    config: s.read(s.configPath),
    settings: s.read(s.settingsPath),
    claude: s.log("claude"),
  };
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(s.read(s.configPath), before.config);
  assert.equal(s.read(s.settingsPath), before.settings);
  assert.equal(s.log("claude"), before.claude);
  assert.match(r.stdout, /already/);
});

test("runs gh auth setup-git", () => {
  const s = setup();
  s.exec();
  assert.match(s.log("gh"), /^auth setup-git$/m);
});

test("reports what it couldn't do", () => {
  const s = setup({ claudeFails: true });
  const r = s.exec();
  assert.equal(r.code, 1);
  assert.match(r.stdout + r.stderr, /⚠️.*marketplace add/);
});

test("a failed write gives a warning and exit 1", () => {
  const s = setup();
  const claudeDir = join(s.home, ".claude");
  mkdirSync(join(claudeDir, "plugins"), { recursive: true });
  chmodSync(claudeDir, 0o555);
  try {
    const r = s.exec();
    assert.equal(r.code, 1);
    assert.match(r.stdout + r.stderr, /⚠️.*writing .*settings\.json failed/);
    assert.doesNotMatch(r.stdout, /already (on|in)/);
    assert.equal(existsSync(s.settingsPath), false);
  } finally {
    chmodSync(claudeDir, 0o755);
  }
});

test("settings that hold everything but are formatted differently stay byte-identical", () => {
  const s = setup();
  s.exec();
  const settings = JSON.parse(s.read(s.settingsPath));
  settings.permissions.allow.reverse();
  settings.permissions.deny.reverse();
  const original = JSON.stringify(settings);
  writeFileSync(s.settingsPath, original);
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(s.read(s.settingsPath), original);
});

test("permissions.allow of the wrong type gets an accurate warning and is left alone", () => {
  const original = JSON.stringify({ permissions: { allow: "oops" } });
  const s = setup({ settings: original });
  const r = s.exec();
  assert.equal(r.code, 1);
  assert.match(r.stdout + r.stderr, /⚠️.*wrong kind of value/);
  assert.equal(JSON.parse(s.read(s.settingsPath)).permissions.allow, "oops");
});

const layout = readFileSync(join(root, "statusline.json"), "utf8");
const statusLine = (s: ReturnType<typeof setup>) => JSON.parse(s.read(s.settingsPath)).statusLine;

test("sets up the status line", () => {
  const s = setup();
  const r = s.exec();
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(s.read(s.layoutPath), layout);
  assert.deepEqual(statusLine(s), { type: "command", command: join(s.dir, "node", "bin", "ccstatusline"), refreshInterval: 10 });
});

test("installs the status line with Homebrew's npm when there is one", () => {
  const s = setup({ brew: true });
  s.exec();
  assert.equal(statusLine(s).command, join(s.dir, "brew", "bin", "ccstatusline"));
  assert.equal(s.log("npm"), "");
});

for (const command of ["~/my-status.sh", "~/bin/ccstatusline-wrapper.sh", "ccstatusline; ~/mine.sh", "npx ccstatusline --config ~/work.json", "~/mine.sh\n/usr/local/bin/ccstatusline", "ccstatusline@latest>log", "$(~/x)/ccstatusline"]) {
  test(`leaves another status line alone: ${JSON.stringify(command)}`, () => {
    const mine = { type: "command", command };
    const s = setup({ settings: JSON.stringify({ statusLine: mine }) });
    const r = s.exec();
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.deepEqual(statusLine(s), mine);
    assert.equal(s.log("npm"), "");
    assert.ok(!existsSync(s.layoutPath));
  });
}

test("the status line's command runs from a folder with a space in its name", () => {
  const s = setup({ npmPrefix: "my node" });
  s.exec();
  assert.equal(run("bash", ["-c", statusLine(s).command]).code, 0);
  assert.match(s.exec().stdout, /Status line already on/);
});

test("keeps the refresh rate of a ccstatusline already in place", () => {
  const s = setup({ settings: JSON.stringify({ statusLine: { type: "command", command: "npx -y ccstatusline@latest", refreshInterval: 30 } }) });
  s.exec();
  assert.deepEqual(statusLine(s), { type: "command", command: join(s.dir, "node", "bin", "ccstatusline"), refreshInterval: 30 });
});

test("a status line layout that differs from the repo's is left alone, with a command each way", () => {
  const s = setup();
  s.exec();
  writeFileSync(s.layoutPath, '{"version":4,"lines":[]}');
  const r = s.exec();
  const ours = join(s.clone, "statusline.json");
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(s.read(s.layoutPath), '{"version":4,"lines":[]}');
  assert.equal(s.read(ours), layout);
  // Each command does what it says.
  const commands = r.stdout.split("\n").filter((line) => line.includes("cp ")).map((line) => line.slice(line.indexOf("cp ")));
  assert.equal(commands.length, 2, r.stdout);
  run("bash", ["-c", commands[0]]);
  assert.equal(s.read(ours), '{"version":4,"lines":[]}');
  writeFileSync(ours, layout);
  run("bash", ["-c", commands[1]]);
  assert.equal(s.read(s.layoutPath), layout);
});

test("the same layout in another format doesn't count as different", () => {
  const s = setup();
  s.exec();
  writeFileSync(s.layoutPath, JSON.stringify(JSON.parse(layout)));
  assert.doesNotMatch(s.exec().stdout, /differs/);
});

test("says when the status line can't be installed, and doesn't turn it on", () => {
  const s = setup({ npmFails: true });
  const r = s.exec();
  assert.equal(r.code, 1);
  assert.match(r.stdout, /⚠️.*ccstatusline.*no network/);
  assert.equal(statusLine(s), undefined);
});

test("a status line layout that isn't valid JSON is never offered to the repo", () => {
  const s = setup();
  s.exec();
  writeFileSync(s.layoutPath, '{"version":4,');
  const r = s.exec();
  assert.equal(r.code, 1);
  assert.match(r.stdout, /⚠️.*as JSON/);
  assert.equal(s.read(s.layoutPath), '{"version":4,');
  assert.doesNotMatch(r.stdout, /To keep this machine's/);
});

test("a link to a status line layout that is missing is left alone", () => {
  const s = setup();
  mkdirSync(dirname(s.layoutPath), { recursive: true });
  symlinkSync(join(s.dir, "missing.json"), s.layoutPath);
  s.exec();
  assert.ok(lstatSync(s.layoutPath).isSymbolicLink());
});

test("says when npm puts the status line somewhere else", () => {
  const s = setup({ npmElsewhere: true });
  const r = s.exec();
  assert.equal(r.code, 1);
  assert.match(r.stdout, /⚠️.*status line was not turned on/);
  assert.equal(statusLine(s), undefined);
});
