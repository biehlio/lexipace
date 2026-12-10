// The private renderer writes RIFF/WAVE, mono 16-bit PCM at 24000 Hz (legacy: 22050 Hz). Walk
// chunks rather than assuming a 44-byte header: say also writes a FLLR chunk.
function isPreparedWave(bytes) {
  if (
    bytes.length < 12 ||
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.readUInt32LE(4) !== bytes.length - 8 ||
    bytes.toString("ascii", 8, 12) !== "WAVE"
  )
    return false
  let pcm = false
  let audibleSamples = false
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) return false
    const name = bytes.toString("ascii", offset, offset + 4)
    const size = bytes.readUInt32LE(offset + 4)
    const start = offset + 8
    if (start + size > bytes.length) return false
    if (name === "fmt ") {
      pcm =
        size >= 16 &&
        bytes.readUInt16LE(start) === 1 &&
        bytes.readUInt16LE(start + 2) === 1 &&
        [22050, 24000].includes(bytes.readUInt32LE(start + 4)) &&
        bytes.readUInt16LE(start + 14) === 16
    }
    if (name === "data") {
      audibleSamples =
        size % 2 === 0 &&
        bytes.subarray(start, start + size).some((byte) => byte !== 0)
    }
    offset = start + size + (size % 2)
  }
  return pcm && audibleSamples
}

export function verifyRecordings(clips) {
  for (const [key, encoded] of Object.entries(clips)) {
    const bytes = Buffer.from(encoded, "base64")
    if (bytes.toString("base64") !== encoded || !isPreparedWave(bytes)) {
      throw new Error(`Invalid or silent private recording: ${key}`)
    }
  }
}
