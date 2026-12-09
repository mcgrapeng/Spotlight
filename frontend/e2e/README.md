/**
 * E2E specs.
 *
 * Two kinds live here, and the difference matters:
 *
 * 1. **UI specs** (`smoke`, `a11y`, `full-flow`, `happy-path`, `auth`) mock
 *    every `/api/v1/*` call with `page.route()`. They isolate the UI and are
 *    fast, but they cannot answer one question: *does the cluster you pick
 *    actually change what the backend reads?* A mock answers whatever it is
 *    asked for, so asking for the wrong cluster still returns plausible pods.
 *
 * 2. **`cluster-switch.spec.ts`** runs against the real backend and two real
 *    fake apiservers (`fake-apiserver.js`, one per kubeconfig context, each
 *    stamping its own name into every object it returns). Ports and the
 *    generated kubeconfig live in `_cluster-env.ts`; `playwright.config.ts`
 *    starts all four servers. Reverting the backend routes to the old
 *    `?cluster=` query parameter makes this spec fail with
 *    "staging-pod-a never rendered" — which is the bug it exists to catch, and
 *    which every mocked spec happily sailed past.
 *
 * 3. **`functional-live.spec.ts`** walks every feature point of the client —
 *    navigation, filters, sorting, the log panel's key suite, permissions,
 *    the 404 path — and asserts each one against the **API's own truth**
 *    (the verdict buckets must select exactly what the API says is broken,
 *    needs-a-look or healthy). It runs on both stacks: the dev config
 *    (real cluster, `playwright.dev.config.ts`) and the mocked config in CI
 *    (real backend + fake apiservers, `playwright.config.ts`). The fake
 *    cluster carries one sample of every verdict, a noisy pod, events with
 *    a probe-failure message and a long message, so the assertions have
 *    something real to bite on.
 *
 * Local scratch inspectors (`zz-*`) and the live-dev-stack log spec are not
 * tracked; see `playwright.dev.config.ts` for those.
 *
 * **`readme-screenshots.spec.ts`** is not a test — it renders the README's
 * images from the same fixtures, and has its own config
 * (`playwright.shot.config.ts`) because it needs a dev server on :7003 and
 * writes files. The main config ignores it for that reason. Run it by hand
 * after a UI change that the README shows:
 *
 *     node_modules/.bin/playwright test --config=playwright.shot.config.ts
 *
 * It deliberately does NOT screenshot a real cluster: the images are committed
 * to a public repo, and a live capture publishes namespace names, node
 * hostnames and pod IPs that cannot be recalled once pushed.
 */
