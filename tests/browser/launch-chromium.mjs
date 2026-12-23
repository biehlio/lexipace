// Consumed only by the release browser checks, never by their fixture servers.
const libraryPath = process.env.LEXIPACE_CHROMIUM_LIBRARY_PATH
delete process.env.LEXIPACE_CHROMIUM_LIBRARY_PATH

export async function launchChromium() {
  const { chromium } = await import("playwright-core")
  const options = { channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined }
  if (!libraryPath) return chromium.launch(options)

  // Playwright's own ldd validation reads the parent environment before it
  // spawns Chromium. Restore it before the test starts any other services.
  const previous = process.env.LD_LIBRARY_PATH
  process.env.LD_LIBRARY_PATH = libraryPath
  try {
    return await chromium.launch(options)
  } finally {
    if (previous === undefined) delete process.env.LD_LIBRARY_PATH
    else process.env.LD_LIBRARY_PATH = previous
  }
}
