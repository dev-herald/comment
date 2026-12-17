# Cookbook

Copy-paste examples for the [Dev Herald](https://dev-herald.com) `comment` action. Template details: [main docs](https://dev-herald.com/docs/pr-comments/templates).

## Deployment Template

One call posts one project: `template: DEPLOYMENT`, `pr-number`, optional `sticky-id`, and `template-data` for a single project (`projectName`, `deploymentStatus`, and the optional links).

With `sticky-id`, the server keeps one comment and upserts by `projectName`:

- The key is the trimmed `projectName`. The match is case-sensitive. `Web` and `web` are different rows.
- A `projectName` already on that comment replaces that row in place. This replaces the whole row. An optional URL omitted on the new post is cleared for that project. Other projects stay.
- A `projectName` that is not on the comment yet is appended. Row order is first-seen.
- A normal post never removes a project. A project stays for later runs of that pull request. The table starts over only if that sticky comment was deleted or cancelled, or if the sticky id was last used by a template other than `DEPLOYMENT`.

Without `sticky-id`, each call creates a new one-row comment. There is no merge.

`INITIATIVE` and `CUSTOM_TABLE` still replace the whole sticky comment. `signals` cannot include a deployment. Each matrix job sends its own app with the same `sticky-id` and a stable `projectName`. Use that same `projectName` when the app moves from `building` to `success` or `failed`.

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        app: [Web, Docs]
    steps:
      - name: Post building status
        uses: dev-herald/comment@v1
        with:
          api-key: ${{ secrets.DEV_HERALD_API_KEY }}
          pr-number: ${{ github.event.pull_request.number }}
          template: 'DEPLOYMENT'
          sticky-id: 'deployment-status'
          template-data: |
            {
              "projectName": "${{ matrix.app }}",
              "deploymentStatus": "building"
            }

      - name: Post finished status
        if: always()
        uses: dev-herald/comment@v1
        with:
          api-key: ${{ secrets.DEV_HERALD_API_KEY }}
          pr-number: ${{ github.event.pull_request.number }}
          template: 'DEPLOYMENT'
          sticky-id: 'deployment-status'
          template-data: |
            {
              "projectName": "${{ matrix.app }}",
              "deploymentStatus": "${{ job.status == 'success' && 'success' || 'failed' }}",
              "deploymentLink": "https://vercel.com/deployments/abc123",
              "previewLink": "https://my-app.vercel.app"
            }
```

`Web` and `Docs` share `deployment-status`. Each job posts `building`, then posts again with the same `projectName` once that app finishes. That replaces the one row. The other app stays.

## Initiative Template

`INITIATIVE` is its own step (`template: INITIATIVE`). It is not a signal and cannot go in `signals`. Run it by itself, and only on PRs that target the branch you measure against.

GitHub Actions already does that filter. Use `on.pull_request.branches` so the job never starts, or a step `if:` if this lives next to other PR comments. Put the branch you snapshot with `dev-herald/health` — `main`, `dev`, or whatever that team uses.

```yaml
on:
  pull_request:
    branches: [main]

jobs:
  initiatives:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Post initiative counts
        uses: dev-herald/comment@v1
        with:
          api-key: ${{ secrets.DEV_HERALD_API_KEY }}
          pr-number: ${{ github.event.pull_request.number }}
          template: 'INITIATIVE'
          template-data: |
            {
              "initiatives": {
                "emotion-to-panda": { "files": 10, "usages": 80 }
              }
            }
          sticky-id: 'initiatives'
```

Same step in a workflow that also runs on other target branches:

```yaml
- name: Post initiative counts
  if: github.base_ref == github.event.repository.default_branch
  uses: dev-herald/comment@v1
  with:
    api-key: ${{ secrets.DEV_HERALD_API_KEY }}
    pr-number: ${{ github.event.pull_request.number }}
    template: 'INITIATIVE'
    template-data: |
      {
        "initiatives": {
          "emotion-to-panda": { "files": 10, "usages": 80 }
        }
      }
    sticky-id: 'initiatives'
```

Swap `main` or `github.event.repository.default_branch` for `dev` if that is the branch you track.

## Dependency Diff Signal

Compares every tracked `package.json` (the repo root and nested manifests, excluding `node_modules`) with the same file on the base branch.

```yaml
- name: Post dependency diff
  uses: dev-herald/comment@v1
  with:
    api-key: ${{ secrets.DEV_HERALD_API_KEY }}
    pr-number: ${{ github.event.pull_request.number }}
    signal: 'DEPENDENCY_DIFF'
    enable-cve: 'true'
    max-deps: '50'
```

## New Dependency Signal

Reports packages added in any tracked `package.json` (the repo root and nested manifests, excluding `node_modules`).

```yaml
- name: Post new dependency report
  uses: dev-herald/comment@v1
  with:
    api-key: ${{ secrets.DEV_HERALD_API_KEY }}
    pr-number: ${{ github.event.pull_request.number }}
    signal: 'NEW_DEPENDENCY'
    enable-cve: 'true'
    max-deps: '25'
    sticky-id: 'new-deps'
```

## Test Results Signal

Each item needs **`name`** and **`path`** to the JSON reporter file. Counts come from that file. Add optional **`link`** (or **`url`**) to make the suite name clickable; **default to the current workflow run** (same URL for every suite is fine). If you prefer, set `link` to any other HTTPS URL—e.g. a **hosted report**, **artifact** download, or a step output.

```yaml
- name: Post test results
  uses: dev-herald/comment@v1
  with:
    api-key: ${{ secrets.DEV_HERALD_API_KEY }}
    pr-number: ${{ github.event.pull_request.number }}
    signal: 'TEST_RESULTS'
    test-results: |
      - name: Unit Tests
        path: vitest-results/results.json
        link: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}
      - name: E2E Tests
        path: playwright-report/results.json
        link: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}
```

## Bundle Analysis Signal

Requires two workflows: one to store the baseline on your target branch, and one in your PR workflow to diff and post.

**1. bundle-baseline.yml** — runs on push to target branch (main, dev, stg — your choice):

```yaml
on:
  push:
    branches: [main]

jobs:
  baseline:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v2
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'pnpm'
      - run: pnpm install
      - run: ANALYZE=true pnpm build
      - uses: actions/upload-artifact@v4
        with:
          name: bundle-baseline
          path: .next/analyze/
```

**2. pr-checks.yml** — bundle diff step alongside lint, test, etc.:

```yaml
on:
  pull_request:
    branches: [main]

jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: pnpm/action-setup@v2
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'pnpm'

      - run: pnpm install
      - run: pnpm lint
      - run: pnpm test
      - run: ANALYZE=true pnpm build

      - name: Download baseline
        uses: dawidd6/action-download-artifact@v3
        with:
          branch: main
          workflow: bundle-baseline.yml
          path: baseline/

      - name: Post bundle diff
        uses: dev-herald/comment@v1
        with:
          api-key: ${{ secrets.DEV_HERALD_API_KEY }}
          pr-number: ${{ github.event.pull_request.number }}
          signal: BUNDLE_ANALYSIS
          bundle-report-path: .next/analyze/
          bundle-baseline-path: baseline/
          sticky-id: bundle-analysis
```

**Next.js setup**: Add `@next/bundle-analyzer` and configure `next.config.js` with `analyzerMode: 'json'`. If no baseline exists yet, the action logs a message and skips posting.

## Combined PR summary

`signals` runs several signals in one step and posts one sticky comment. Section order follows the list. A dependency section with no changes is left out. If nothing reportable remains and every empty section was a successful check, the sticky comment is deleted (`sticky-id` is required for that). A missing bundle baseline is not deleted, and that section is left out of a comment that still has other content.

`DEPENDENCY_DIFF` and `NEW_DEPENDENCY` can share this comment, or stay as separate steps with their own sticky ids.

```yaml
- name: Post PR summary
  uses: dev-herald/comment@v1
  with:
    api-key: ${{ secrets.DEV_HERALD_API_KEY }}
    pr-number: ${{ github.event.pull_request.number }}
    sticky-id: pr-summary
    signals: |
      - DEPENDENCY_DIFF
      - BUNDLE_ANALYSIS
      - TEST_RESULTS
    include: dependencies,devDependencies
    enable-cve: 'true'
    bundle-report-path: .next/analyze/
    bundle-baseline-path: baseline/
    test-results: |
      - name: Unit Tests
        path: vitest-results/results.json
        link: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}
```
