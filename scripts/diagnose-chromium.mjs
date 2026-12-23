import { fork, spawnSync } from "node:child_process"
import { constants } from "node:fs"
import {
  access, lstat, mkdir, mkdtemp, open, readFile, realpath, rm, symlink,
} from "node:fs/promises"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const script = fileURLToPath(import.meta.url)
const shellName = "chromium-headless-shell"
const shellLayout = "chrome-headless-shell-linux64"
const cleanEnv = { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C" }
const smokeArg = "--internal-smoke"
const shellTimeout = 5_000
const smokeTimeout = 25_000

const json = async (path) => JSON.parse(await readFile(path, "utf8"))

// Match the locked Playwright registry's Linux x64 layout and cache precedence.
// Fail closed when updating Playwright until the layout has been verified again.
async function installedShell() {
  const pkg = require.resolve("playwright-core/package.json")
  const packageRoot = dirname(pkg)
  const lock = await json(new URL("../package-lock.json", import.meta.url))
  const { version } = await json(pkg)
  if (version !== "1.65.2" || lock.packages?.["node_modules/playwright-core"]?.version !== version)
    throw new Error()
  const { browsers } = await json(join(packageRoot, "browsers.json"))
  const [entry, ...others] = browsers.filter(({ name }) => name === shellName)
  if (!entry?.installByDefault || !/^\d{1,12}$/.test(entry.revision) || others.length ||
      Object.keys(entry.revisionOverrides ?? {}).length)
    throw new Error()

  const configured = process.env.PLAYWRIGHT_BROWSERS_PATH ??
    process.env.npm_config_playwright_browsers_path ??
    process.env.npm_package_config_playwright_browsers_path
  const cache = configured === "0" ? join(packageRoot, ".local-browsers") :
    configured || join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ms-playwright")
  const base = isAbsolute(cache) ? cache : resolve(process.env.INIT_CWD || process.cwd(), cache)
  const revisionDir = `chromium_headless_shell-${entry.revision}`
  const directory = join(await realpath(base), revisionDir)
  const path = join(directory, shellLayout, "chrome-headless-shell")
  // Only use a completed installation, not a stale revision or a redirected binary.
  if (await realpath(path) !== path || !(await lstat(path)).isFile() ||
      !(await lstat(join(directory, "INSTALLATION_COMPLETE"))).isFile())
    throw new Error()
  await access(path, constants.X_OK)
  const fd = await open(path, "r")
  try {
    const header = Buffer.alloc(64)
    const { bytesRead } = await fd.read(header)
    if (bytesRead !== header.length || header.toString("hex", 0, 7) !== "7f454c46020101" ||
        ![2, 3].includes(header.readUInt16LE(16)) || header.readUInt16LE(18) !== 62 ||
        header.readUInt32LE(20) !== 1)
      throw new Error()
  } finally {
    await fd.close()
  }
  return { path, revision: entry.revision, revisionDir }
}

function missingLibraries(path) {
  // ldd is for the trusted, locally installed Playwright payload only.
  const result = spawnSync("/usr/bin/ldd", [path], {
    env: cleanEnv,
    encoding: "utf8",
    timeout: shellTimeout,
    killSignal: "SIGKILL",
    maxBuffer: 128 * 1024,
  })
  if (result.error || result.signal || result.status !== 0 || result.stderr.trim())
    throw new Error()

  const missing = new Set()
  let mapped = false
  let loader = false
  for (const line of result.stdout.split("\n").map((line) => line.trim()).filter(Boolean)) {
    const absent = /^([A-Za-z0-9][A-Za-z0-9_.+-]*\.so(?:\.[A-Za-z0-9_-]+)*)\s+=> not found$/.exec(line)
    if (absent && absent[1].length <= 120) missing.add(absent[1])
    else if (/^[\w.+-]+\s+=>\s+\/[^\r\n]+ \(0x[0-9a-f]+\)$/.test(line)) mapped = true
    else if (/^\/[^\r\n]+\/ld-linux-x86-64\.so\.2 \(0x[0-9a-f]+\)$/.test(line)) loader = true
    else if (!/^linux-vdso\.so\.1 \(0x[0-9a-f]+\)$/.test(line)) throw new Error()
  }
  if (missing.size > 64 || (!missing.size && !(mapped && loader))) throw new Error()
  return [...missing].sort()
}

async function smokeWorker(path) {
  const timer = setTimeout(() => process.exit(1), smokeTimeout)
  try {
    const { registry } = require("playwright-core/lib/coreBundle")
    // Confirm the default launch registry points at the very same inspected file.
    const candidate = registry.findExecutable(shellName)?.executablePath()
    if (!candidate || await realpath(candidate) !== path) throw new Error()
    const { chromium } = await import("playwright-core")
    const browser = await chromium.launch({
      timeout: 10_000,
      chromiumSandbox: true,
      env: { ...cleanEnv, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR },
    })
    try {
      const page = await browser.newPage({ offline: true, serviceWorkers: "block" })
      page.setDefaultTimeout(2_000)
      await page.setContent(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'">
        <label><input type="checkbox">Chromium smoke check</label>`)
      const checkbox = page.getByRole("checkbox", { name: "Chromium smoke check" })
      await checkbox.click()
      if (!await checkbox.isChecked()) throw new Error()
    } finally {
      await browser.close()
    }
    process.send(true)
  } catch {
    process.exitCode = 1
  } finally {
    clearTimeout(timer)
    process.disconnect()
  }
}

async function smoke({ path, revisionDir }) {
  const scratch = await mkdtemp("/tmp/lexipace-chromium-")
  try {
    const cache = join(scratch, "browsers")
    const directory = join(cache, revisionDir)
    await mkdir(directory, { recursive: true })
    // Playwright may write a dependency-validation marker. Keep it, the
    // profile and artifacts in scratch, but launch the installed binary itself.
    await symlink(dirname(path), join(directory, shellLayout), "dir")
    await new Promise((done, fail) => {
      const child = fork(script, [smokeArg], {
        cwd: scratch,
        env: { ...cleanEnv, HOME: scratch, TMPDIR: scratch, PLAYWRIGHT_BROWSERS_PATH: cache },
        execArgv: [],
        stdio: ["ignore", "ignore", "ignore", "ipc"],
      })
      let verified = false
      child.once("message", (value) => { verified = value === true })
      const timer = setTimeout(() => child.kill("SIGKILL"), smokeTimeout + 5_000)
      child.on("error", fail)
      child.once("close", (code) => {
        clearTimeout(timer)
        if (code === 0 && verified) done()
        else fail(new Error())
      })
      child.send(path, (error) => { if (error) child.kill() })
    })
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

function fail(message) {
  console.error(message)
  process.exitCode = 1
}

async function diagnose() {
  if (process.argv.length !== 2) return fail("This diagnostic takes no arguments.")
  if (process.platform !== "linux" || process.arch !== "x64")
    return fail("Chromium diagnostic requires Linux x64.")

  let shell
  try {
    shell = await installedShell()
  } catch {
    return fail("Locked Playwright Chromium headless shell not resolved.")
  }
  console.log(`Playwright Chromium headless shell revision: ${shell.revision}`)

  let missing
  try {
    missing = missingLibraries(shell.path)
  } catch {
    return fail("Shared library inventory inconclusive.")
  }
  if (missing.length) {
    for (const name of missing) fail(`Missing shared library: ${name}`)
    return
  }
  console.log("Shared library inventory: no missing libraries reported by ldd.")
  try {
    await smoke(shell)
    console.log("Chromium smoke: passed.")
  } catch {
    fail("Chromium smoke: failed or timed out.")
  }
}

if (process.argv.length === 3 && process.argv[2] === smokeArg && process.send) {
  process.once("message", smokeWorker)
} else {
  await diagnose().catch(() => fail("Chromium diagnostic inconclusive."))
}
