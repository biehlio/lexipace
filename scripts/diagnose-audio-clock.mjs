import assert from "node:assert/strict"
import { test } from "node:test"
import { chromium } from "playwright-core"

// Isolates the real output clock from the app, its scheduler and its test hooks.
// No network, custom browser flags, fake output or synthetic onended callbacks.
test("real WebAudio clock advances and a short buffer naturally ends", async () => {
  const channel = process.env.PRACTICE_BROWSER_CHANNEL || undefined
  const browser = await chromium.launch({ channel })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(3000)
    await page.setContent('<button type="button">Play synthetic tone</button>')
    await page.evaluate(() => {
      document.querySelector("button").onclick = () => {
        const context = new AudioContext()
        const buffer = context.createBuffer(
          1,
          context.sampleRate / 10,
          context.sampleRate
        )
        const samples = buffer.getChannelData(0)
        for (let i = 0; i < samples.length; i++)
          samples[i] =
            0.01 * Math.sin((2 * Math.PI * 440 * i) / context.sampleRate)
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(context.destination)
        window.audioProbe = {
          context,
          source,
          initialTime: context.currentTime,
          startedAt: performance.now(),
          ended: false,
        }
        source.onended = () => {
          window.audioProbe.ended = true
        }
        window.audioProbe.resumed = context.resume().then(() => source.start())
      }
    })
    await page.getByRole("button", { name: "Play synthetic tone" }).click()
    await page.evaluate(() => window.audioProbe.resumed)
    // A fixed observation window, not an increased application playback timeout.
    await page.waitForTimeout(1000)
    const result = await page.evaluate(() => {
      const { context, initialTime, startedAt, ended } = window.audioProbe
      return {
        state: context.state,
        initialTime,
        currentTime: context.currentTime,
        elapsedMs: performance.now() - startedAt,
        ended,
      }
    })
    console.log(
      JSON.stringify({
        browser: browser.version(),
        channel: channel ?? "bundled",
        ...result,
      })
    )
    assert.equal(result.state, "running")
    assert.ok(
      result.currentTime - result.initialTime >= 0.1,
      "real audio clock must advance at least the buffer duration"
    )
    assert.equal(
      result.ended,
      true,
      "real buffer onended must fire without scheduler or test hooks"
    )
  } finally {
    await browser.close()
  }
})
