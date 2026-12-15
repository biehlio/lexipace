// The ledger selects and journals ownership before calling this primitive.
// An ambiguous creation is never retried or treated as an unsent job.
export async function launchGeneration(env, job, shared) {
  try {
    await env.PASSAGE_GENERATION.create({
      id: job.workflowId ?? job.id,
      params: { id: job.id, epoch: job.epoch ?? 1 },
    })
  } catch {
    await shared.fail(
      job.id,
      "Workflow launch outcome requires reconciliation",
      "reconciliation",
      job.epoch ?? 1
    )
  }
}
