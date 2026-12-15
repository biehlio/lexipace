# Local Workers foundation — issue #18

## Boundary

Lexipace's existing practice UI now builds with OpenNext and runs on **local workerd**, via Wrangler. No Cloudflare account connection, migration command, remote build/upload/deploy, R2 bucket, billing activation, DNS change, or paid inference was used. No generation, voice settings, or UI redesign was added. Private recordings were not published or used as acceptance fixtures.

## Compatibility evidence

Installed version-specific guidance was read before implementation:

- `node_modules/next/dist/docs/01-app/01-getting-started/17-deploying.md`
- `node_modules/next/dist/docs/01-app/02-guides/deploying-to-platforms.md`
- `node_modules/next/dist/docs/01-app/02-guides/environment-variables.md`

The installed guidance distinguishes provider integrations from Next-verified adapters. It explicitly says Cloudflare's current integration is not a Next-verified adapter. This record claims application-specific local runtime evidence, not full Next compatibility certification.

Exact locked versions, verified with `npm ls next react react-dom @opennextjs/cloudflare wrangler --depth=0`:

| Package                | Version                     |
| ---------------------- | --------------------------- |
| Next                   | 16.4.6 (unchanged)          |
| React / React DOM      | 19.3.1 (unchanged)          |
| @opennextjs/cloudflare | 1.21.0                      |
| Wrangler               | 4.173.1                     |
| Miniflare / workerd    | 5.20261208.1 / 1.20261208.1 |

`npm view @opennextjs/cloudflare@1.21.0 peerDependencies --json` declares Next `>=15.5.29 <16 || >=16.4.5` and Wrangler `^4.160.1`. Next 16.4.6's React peer range includes `^19.0.0`. The locked versions satisfy these ranges. No framework downgrade or bypass of adapter version checks was needed. Adapter build and the local runtime checks below passed.

Configuration follows the [OpenNext manual setup](https://opennext.js.org/cloudflare/get-started) and [runtime variable guidance](https://opennext.js.org/cloudflare/howtos/env-vars), without running `migrate` or enabling caching infrastructure. `nodejs_compat` is enabled; no Edge runtime is used. There are no R2, KV, D1, inference, image-service, or remote bindings. The self-service reference points only to this local Worker.

## Reproduce

Use Node 24 (validation used Node 24.10.0, macOS, installed desktop Chrome):

```sh
npm ci
# If using Playwright's bundled Chromium instead of desktop Chrome:
npx --no-install playwright-core install chromium
npm run build:worker
npm run preview:worker
```

The preview prints its actual `http://127.0.0.1:<port>` endpoint. Both HTTP and inspector ports are OS-assigned, avoiding other worktrees and local services. The command explicitly uses `wrangler dev --local`, disables Wrangler telemetry, and has no upload/deploy action. Ctrl+C stops it. `workers_dev` and preview URLs are disabled in configuration; this is not a deployment authorization or a general CLI security sandbox.

Run automated acceptance after the adapter build:

```sh
npm run test:worker
# On the target Mac, use installed Chrome:
PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker
```

The runner starts three successive local Workers against **one unchanged adapter build**, supplies runtime bindings with `--var`, runs existing browser suites directly against each Worker's HTTP URL, and stops its own processes/fixture server. It does not use `next start` as Worker evidence. The fixture server is loopback-only and generates non-speech PCM in memory. These checks require neither private packs nor a model runtime.

## Request-time configuration

`app/page.tsx` remains unchanged: `await connection()` opts into dynamic rendering before reading server-only `process.env.ALICE_PASSAGE_AUDIO_URL` and `process.env.ALICE_EDITION_URL`. No `NEXT_PUBLIC_` or Next config `env` inlining was introduced. OpenNext makes runtime bindings available to this existing code.

For an independently prepared, locally served edition, pass URLs at preview time (after building):

```sh
npm run preview:worker -- \
  --var ALICE_EDITION_URL:http://127.0.0.1:9000/edition.json \
  --var ALICE_PASSAGE_AUDIO_URL:http://127.0.0.1:9000/passage.json
```

Use your actual local fixture server port and CORS-enabled URLs. Alternatively, use an ignored `.dev.vars` file for local runtime bindings. Do not put these values in build scripts or committed config. Both URL props are intentionally delivered to the browser for direct asset loading: **they must not contain credentials or private access tokens**. No provider credential is needed in this slice; do not add one. Generic runtime secrets must never be passed as client props.

Tests start with both URLs empty, then passage-only, then both URLs set. The edition still wins over the single-passage source. Browser-local reading place, including reloads, edition revisions, and unavailable/malformed/quota-limited storage, is exercised unchanged. Manual previews use a free port, so each new port is a different browser storage origin; reuse a fixed port with `--port <free-port>` when manually checking cross-restart reading place.

## Validation results

| Command                                                | Result                                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `npm ci` (final locked dependencies)                   | Passed; existing ESLint-plugin peer warnings; four moderate audit advisories                                                   |
| `npm run lint`                                         | Exit 0; one warning in an existing ignored private experiment (`.private-audio/openrouter-experiment/worker-probe/worker.mjs`) |
| `npm run typecheck`                                    | Passed                                                                                                                         |
| `npm test`                                             | 146/146 passed, including privacy leak/clean-fixture cases                                                                     |
| `npm run build:worker`                                 | Next build, intermediate privacy audit, adapter bundle build, and final adapter privacy audit passed                           |
| `npm run preview:worker`                               | Actual loopback Worker returned HTTP 200 and the practice-page marker (observed port 58715)                                    |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker`  | 37/37 passed: practice 7, hosted passage 8, hosted edition 22                                                                  |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:browser` | 7/7 passed against Node production server                                                                                      |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:hosted`  | 8/8 passed against Node production server                                                                                      |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:edition` | 22/22 passed against Node production server                                                                                    |
| `git diff --check`                                     | Passed                                                                                                                         |

Active LSP checks on changed source/config files reported no new source diagnostics, but two files had inconclusive push-only coverage; successful lint/typecheck/build are the additional evidence. Workflow analyzers flagged existing mutable `actions/checkout@v4` and `actions/setup-node@v4` references and checkout credential persistence; those pre-existing workflow policies were not changed here. CI retains Node browser checks and now also builds/audits the adapter and runs local Worker acceptance without credentials.

### Runtime regression found and fixed

Initial Worker acceptance passed practice and hosted-passage tests but failed three edition storage-error tests with browser `__name is not defined`. Wrangler defaults to preserving function names with esbuild helpers; functions serialized into inline browser scripts can reference helpers outside their scope. Setting `keep_names: false` in `wrangler.jsonc`, with no application change or adapter rebuild, made the same tests pass. Keep this setting: existing browser-error assertions are the regression check.

### Private-audio audit

`check:private-audio` still checks ignore rules, indexed blobs, working copies, and public/Next output. It now recursively checks the entire `.open-next` tree, including Worker/server bundles, source maps, and copied static assets, **after** adapter generation. Negative cases cover renamed raw WAVs, embedded base64 recordings, private-pack filenames/directories, server code, and source maps. Positive cases permit clean adapter assets and tracked synthetic generator source. Generated WAVs remain disallowed in published output even when synthetic; browser tests generate them in memory instead. No private recording is whitelisted.

## Residual limits

- This is local runtime evidence, not a remote deployment, public release, speech-quality sign-off, rights clearance, or service activation. No regional latency, paid-plan quotas, remote cache persistence, real R2, public CORS/CDN behavior, or production limits were tested.
- No incremental/shared cache backend is configured. Existing dynamic practice and static assets pass locally; ISR, image optimization, cache components, and other unused platform features are not certified by these checks.
- Browser checks use synthetic tones, not intelligible narration. Real audio preparation/listening acceptance remains separate. Private file selection and readback explicitly assert no HTTP pack transfer (ordinary favicon requests are excluded).
- `npm audit` after selecting Wrangler 4.173.1 reports four moderate build-tool advisories through OpenNext/AWS and Terser. No high advisories remain. npm's suggested automatic fix downgrades OpenNext to 0.2.1, so it was not applied. Reassess upstream fixes before a public deployment; do not silently downgrade the framework or adapter.
- Adapter bundling emits an esbuild suspicious-nullish-coalescing warning in generated Base UI server code. It does not fail builds or the exercised browser paths.
- Existing private audio/provider experiment results are not deployment evidence and are not counted as completed app deployment work.
