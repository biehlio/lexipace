import { connection } from "next/server"
import { NarratedPractice } from "@/components/narrated-practice"

export default async function PracticePage() {
  await connection()
  return (
    <NarratedPractice
      aliceAudioUrl={process.env.ALICE_PASSAGE_AUDIO_URL}
      aliceEditionUrl={process.env.ALICE_EDITION_URL}
    />
  )
}
