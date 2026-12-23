import { fork } from "node:child_process"
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { cleanEnv, installedShell, missingLibraries, shellLayout, shellName } from "./chromium-shell.mjs"

const require = createRequire(import.meta.url)
const script = fileURLToPath(import.meta.url)
const smokeArg = "--internal-smoke"
const smokeTimeout = 25_000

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
