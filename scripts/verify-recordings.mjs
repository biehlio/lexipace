// The private renderer writes RIFF/WAVE, mono 16-bit PCM at 24000 Hz (legacy: 22050 Hz). Walk
// chunks rather than assuming a 44-byte header: say also writes a FLLR chunk.
function isPreparedWave(bytes, hosted) {
  if (
    bytes.length < 12 ||
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.readUInt32LE(4) !== bytes.length - 8 ||
    bytes.toString("ascii", 8, 12) !== "WAVE"
  )
    return false
  let pcm = false
  let audibleSamples = false
  let formatChunks = 0,
    dataChunks = 0,
    offset = 12
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) return false
    const name = bytes.toString("ascii", offset, offset + 4)
    const size = bytes.readUInt32LE(offset + 4)
    const start = offset + 8
    if (start + size > bytes.length) return false
    if (name === "fmt ") {
      if (hosted && ++formatChunks !== 1) return false
      pcm =
        size >= 16 &&
        bytes.readUInt16LE(start) === 1 &&
        bytes.readUInt16LE(start + 2) === 1 &&
        (hosted ? [24000] : [22050, 24000]).includes(
          bytes.readUInt32LE(start + 4)
        ) &&
        bytes.readUInt16LE(start + 14) === 16 &&
        (!hosted ||
          (bytes.readUInt16LE(start + 12) === 2 &&
            bytes.readUInt32LE(start + 8) === 48000))
    }
    if (name === "data") {
      if (hosted && ++dataChunks !== 1) return false
      audibleSamples =
        size % 2 === 0 &&
        bytes.subarray(start, start + size).some((byte) => byte !== 0)
    }
    offset = start + size + (size % 2)
  }
  return pcm && audibleSamples && (!hosted || offset === bytes.length)
}

// Hosted receipts pin 24 kHz PCM16; leave the legacy private-pack policy unchanged.
export function verifyRecordings(clips, { hosted = false } = {}) {
  for (const [key, encoded] of Object.entries(clips)) {
    const bytes = Buffer.from(encoded, "base64")
    if (
      bytes.toString("base64") !== encoded ||
      !isPreparedWave(bytes, hosted)
    ) {
      throw new Error(`Invalid or silent private recording: ${key}`)
    }
  }
}
