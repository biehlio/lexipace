import { spawnSync } from "node:child_process"
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import {
  cleanEnv,
  installedShell,
  missingLibraries,
} from "./chromium-shell.mjs"

const packages = [
  "libxcomposite1",
  "libxdamage1",
  "libxfixes3",
  "libxrandr2",
  "libasound2t64",
  "libatk1.0-0t64",
  "libatk-bridge2.0-0t64",
  "libatspi2.0-0t64",
  "libxkbcommon0",
  // X11 dependencies of the accessibility libraries and libXrandr.
  "libxi6",
  "libxtst6",
  "libxrender1",
]

function run(command, args, cwd, env) {
  const result = spawnSync(`/usr/bin/${command}`, args, {
    cwd,
    env,
    stdio: "inherit",
    timeout: 180_000,
    killSignal: "SIGKILL",
  })
  if (result.error || result.status !== 0)
    throw new Error(
      `Chromium library preparation failed: ${command} ${args[0]}`
    )
}

function downloadLibraries(scratch) {
  for (const dir of [
    "etc/apt.conf.d",
    "etc/sources.list.d",
    "lists",
    "cache",
    "log",
    "debs",
    "root",
  ])
    mkdirSync(join(scratch, dir), { recursive: true })
  writeFileSync(join(scratch, "status"), "")
  const key =
    "arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg"
  writeFileSync(
    join(scratch, "etc/sources.list"),
    `deb [${key}] https://archive.ubuntu.com/ubuntu noble main\n` +
      `deb [${key}] https://archive.ubuntu.com/ubuntu noble-updates main\n` +
      `deb [${key}] https://security.ubuntu.com/ubuntu noble-security main\n`
  )
  // APT_CONFIG is read before apt.conf.d and apt.conf. Redirect both so no
  // host lists, proxies, preferences, hooks, dpkg status or caches are used.
  const config = join(scratch, "apt.conf")
  writeFileSync(
    config,
    `
Dir::Etc "${scratch}/etc";
Dir::State "${scratch}";
Dir::State::status "${scratch}/status";
Dir::Cache "${scratch}/cache";
Dir::Log "${scratch}/log";
APT::Architecture "amd64";
APT::Architectures { "amd64"; };
APT::Update::Error-Mode "any";
APT::Get::AllowUnauthenticated "false";
Acquire::AllowInsecureRepositories "false";
Acquire::Languages "none";
`
  )
  const debs = join(scratch, "debs")
  const apt = {
    ...cleanEnv,
    HOME: scratch,
    TMPDIR: scratch,
    APT_CONFIG: config,
  }
  run("apt-get", ["update"], debs, apt)
  run(
    "apt-get",
    ["download", ...packages.map((name) => `${name}:amd64`)],
    debs,
    apt
  )
  const files = readdirSync(debs)
  const root = join(scratch, "root")
  for (const name of packages) {
    const matches = files.filter(
      (file) => file.startsWith(`${name}_`) && file.endsWith("_amd64.deb")
    )
    if (matches.length !== 1)
      throw new Error(`Expected one downloaded amd64 package for ${name}`)
    run("dpkg-deb", ["-x", matches[0], root], debs, cleanEnv)
  }
  const lib = join(root, "usr/lib/x86_64-linux-gnu")
  if (realpathSync(lib) !== lib)
    throw new Error("Unexpected Chromium library path")
  return lib
}

export async function withWorkersChromium(env, checks) {
  if (process.platform !== "linux" || process.arch !== "x64") return checks()
  const os = readFileSync("/etc/os-release", "utf8")
  if (
    !/^ID=(?:ubuntu|"ubuntu")$/m.test(os) ||
    !/^VERSION_ID=(?:24\.04|"24\.04")$/m.test(os) ||
    !/^VERSION_CODENAME=(?:noble|"noble")$/m.test(os)
  )
    return checks()

  const shell = await installedShell(env).catch(() => {
    throw new Error("Locked Playwright Chromium headless shell not resolved")
  })
  const missing = missingLibraries(shell.path)
  const browserEnv = { PLAYWRIGHT_BROWSERS_PATH: shell.cachePath }
  if (!missing.length) return checks(browserEnv)
  console.log(`Preparing Chromium libraries for: ${missing.join(", ")}`)

  // Ignore ambient TMPDIR (which may point into the checkout).
  const scratch = mkdtempSync(
    join(realpathSync("/tmp"), "lexipace-chromium-libs-")
  )
  try {
    const lib = downloadLibraries(scratch)
    const unresolved = missingLibraries(shell.path, {
      ...cleanEnv,
      LD_LIBRARY_PATH: lib,
    })
    if (unresolved.length)
      throw new Error(
        `Chromium libraries still missing: ${unresolved.join(", ")}`
      )
    return checks({ ...browserEnv, LEXIPACE_CHROMIUM_LIBRARY_PATH: lib })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
