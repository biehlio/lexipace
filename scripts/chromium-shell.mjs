import { spawnSync } from "node:child_process"
import { constants } from "node:fs"
import { access, lstat, open, readFile, realpath } from "node:fs/promises"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"

const require = createRequire(import.meta.url)
export const shellName = "chromium-headless-shell"
export const shellLayout = "chrome-headless-shell-linux64"
export const cleanEnv = { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C" }
const json = async (path) => JSON.parse(await readFile(path, "utf8"))

// Match the locked Playwright registry's Linux x64 layout and cache precedence.
// Fail closed when updating Playwright until the layout has been verified again.
export async function installedShell(env = process.env) {
  const pkg = require.resolve("playwright-core/package.json")
  const packageRoot = dirname(pkg)
  const lock = await json(new URL("../package-lock.json", import.meta.url))
  const { version } = await json(pkg)
  if (
    version !== "1.65.2" ||
    lock.packages?.["node_modules/playwright-core"]?.version !== version
  )
    throw new Error()
  const { browsers } = await json(join(packageRoot, "browsers.json"))
  const [entry, ...others] = browsers.filter(({ name }) => name === shellName)
  if (
    !entry?.installByDefault ||
    !/^\d{1,12}$/.test(entry.revision) ||
    others.length ||
    Object.keys(entry.revisionOverrides ?? {}).length
  )
    throw new Error()

  const configured =
    env.PLAYWRIGHT_BROWSERS_PATH ??
    env.npm_config_playwright_browsers_path ??
    env.npm_package_config_playwright_browsers_path
  const cache =
    configured === "0"
      ? join(packageRoot, ".local-browsers")
      : configured ||
        join(
          env.XDG_CACHE_HOME || join(env.HOME || homedir(), ".cache"),
          "ms-playwright"
        )
  const base = isAbsolute(cache)
    ? cache
    : resolve(env.INIT_CWD || process.cwd(), cache)
  const revisionDir = `chromium_headless_shell-${entry.revision}`
  const cachePath = await realpath(base)
  const directory = join(cachePath, revisionDir)
  const path = join(directory, shellLayout, "chrome-headless-shell")
  // Only use a completed installation, not a stale revision or a redirected binary.
  if (
    (await realpath(path)) !== path ||
    !(await lstat(path)).isFile() ||
    !(await lstat(join(directory, "INSTALLATION_COMPLETE"))).isFile()
  )
    throw new Error()
  await access(path, constants.X_OK)
  const fd = await open(path, "r")
  try {
    const header = Buffer.alloc(64)
    const { bytesRead } = await fd.read(header)
    if (
      bytesRead !== header.length ||
      header.toString("hex", 0, 7) !== "7f454c46020101" ||
      ![2, 3].includes(header.readUInt16LE(16)) ||
      header.readUInt16LE(18) !== 62 ||
      header.readUInt32LE(20) !== 1
    )
      throw new Error()
  } finally {
    await fd.close()
  }
  return { path, cachePath, revision: entry.revision, revisionDir }
}

export function missingLibraries(path, env = cleanEnv) {
  // ldd is for the trusted, locally installed Playwright payload only.
  const result = spawnSync("/usr/bin/ldd", [path], {
    env,
    encoding: "utf8",
    timeout: 5_000,
    killSignal: "SIGKILL",
    maxBuffer: 128 * 1024,
  })
  if (
    result.error ||
    result.signal ||
    result.status !== 0 ||
    result.stderr.trim()
  )
    throw new Error("Chromium shared library inventory inconclusive")

  const missing = new Set()
  let mapped = false
  let loader = false
  for (const line of result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)) {
    const absent =
      /^([A-Za-z0-9][A-Za-z0-9_.+-]*\.so(?:\.[A-Za-z0-9_-]+)*)\s+=> not found$/.exec(
        line
      )
    if (absent && absent[1].length <= 120) missing.add(absent[1])
    else if (/^[\w.+-]+\s+=>\s+\/[^\r\n]+ \(0x[0-9a-f]+\)$/.test(line))
      mapped = true
    else if (/^\/[^\r\n]+\/ld-linux-x86-64\.so\.2 \(0x[0-9a-f]+\)$/.test(line))
      loader = true
    else if (!/^linux-vdso\.so\.1 \(0x[0-9a-f]+\)$/.test(line))
      throw new Error("Chromium shared library inventory inconclusive")
  }
  if (missing.size > 64 || (!missing.size && !(mapped && loader)))
    throw new Error("Chromium shared library inventory inconclusive")
  return [...missing].sort()
}
