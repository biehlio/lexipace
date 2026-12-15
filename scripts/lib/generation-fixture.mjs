export async function authorizeFixture(url) {
  const seeded = await fetch(`${url}/__fixture/seed-qualification`, {
    method: "POST",
  })
  if (!seeded.ok)
    throw new Error("Synthetic preexisting qualification seed failed")
  const edition = await (await fetch(`${url}/__fixture/edition.json`)).json()
  const command = async (input) => {
    const response = await fetch(`${url}/api/generation/operator`, {
      method: "POST",
      headers: {
        Authorization: "Bearer local-safety-operator-fixture-only",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    })
    if (!response.ok)
      throw new Error(`Fixture authorization HTTP ${response.status}`)
  }
  await command({
    command: "configure",
    period: new Date().toISOString().slice(0, 7),
    price: {
      profiles: edition.voices.map((p) => p.profileId),
      perCallMicrodollars: 10,
      perCharacterMicrodollars: 1,
      verifiedUntil: Date.now() + 3600_000,
    },
    ipJobsPerDay: 32,
    issuesPerHour: 32,
    sessionChangesPerHour: 256,
    sessionJobsPerDay: 32,
    maxCalls: 10000,
    maxCharacters: 1000000,
  })
  await command({ command: "inventory" })
  await command({ command: "pause", paused: false })
}
