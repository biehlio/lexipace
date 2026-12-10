import { validateAudioPack } from "./prepared-audio-pack"
import type { PracticeAudio } from "./practice-session"

export class PreparedAudioPlayer implements PracticeAudio {
  private context?: AudioContext
  private buffers = new Map<string, AudioBuffer>()
  private source?: AudioBufferSourceNode

  constructor(
    private file: File,
    private target: string
  ) {}

  async activate() {
    // Resume in the Start gesture, before awaiting file I/O or decoding.
    const context = new AudioContext()
    this.context = context
    await context.resume()
    if (context.state !== "running") throw new Error("Audio could not start.")
    const clips = validateAudioPack(
      JSON.parse(await this.file.text()),
      this.target
    )
    for (const [key, encoded] of Object.entries(clips)) {
      const bytes = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0))
      const buffer = await context.decodeAudioData(bytes.buffer)
      if (!buffer.getChannelData(0).some((sample) => sample !== 0)) {
        throw new Error(`Empty recording: ${key}`)
      }
      this.buffers.set(key, buffer)
    }
  }

  play(clip: string, ended: () => void) {
    const context = this.context
    const buffer = this.buffers.get(clip)
    if (!context || !buffer) throw new Error(`Audio not prepared: ${clip}`)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    source.onended = () => {
      source.disconnect()
      if (this.source !== source) return
      this.source = undefined
      ended()
    }
    this.source = source
    source.start()
  }

  stop() {
    const source = this.source
    this.source = undefined
    source?.stop()
    source?.disconnect()
  }

  dispose() {
    this.stop()
    void this.context?.close()
    this.context = undefined
    this.buffers.clear()
  }
}
