# Dev Herald GitHub Action

Automated PR comments via [Dev Herald](https://dev-herald.com) - let workflows communicate with reviewers and teammates using simple markdown or rich templates. Templates built for CI/CD clarity: deploys, tests, table summaries, initiative counts, and more.

[Docs](https://dev-herald.com/docs)

[Quick Start](https://dev-herald.com/docs/pr-comments/quick-start)

---

## Why You'll ❤️ This

- [Sticky comments](https://dev-herald.com/docs/pr-comments/sticky-comments) - update instead of cluttering threads. A `DEPLOYMENT` sticky id keeps one comment and upserts by `projectName`: the same name replaces that row, and a different name adds a row. Other projects stay. `INITIATIVE` and `CUSTOM_TABLE` still replace the whole comment.
- [Pre-built templates](https://dev-herald.com/docs/pr-comments/templates) - include deployment status, test results, table summaries, initiative counts (and more!)
- [Signals](https://dev-herald.com/docs/pr-comments/use-cases/test-results) - Plug and play signals for DEPENDENCY_DIFF, TEST_RESULTS, NEW_DEPENDENCY, BUNDLE_ANALYSIS (diff PR bundle vs baseline)
- Full GitHub Markdown support - plain comments when you want them  
- Faster feedback loops - CI/CD results automatically surface in PRs

## Simple Example

```yaml
- name: Post a comment
  uses: dev-herald/comment@v1 
  with:
    api-key: ${{ secrets.DEV_HERALD_API_KEY }}
    pr-number: ${{ github.event.pull_request.number }}
    comment: 'Hello World!'
```

## Deployment comments

One `DEPLOYMENT` call is still one project. Give every app the same `sticky-id` and a stable `projectName`. The server upserts that row when the app moves from `building` to `success` or `failed`, and leaves the other apps on the comment. A copy-paste matrix is in [COOKBOOK.md](COOKBOOK.md).

## Points of Reference

- 🏠 [Home](https://dev-herald.com)
- 📚 [Full docs](https://dev-herald.com/docs)
- 📄 [Template reference](https://dev-herald.com/docs/pr-comments/templates)

---

## License

MIT
