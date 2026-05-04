# CLAUDE.md — @qodevai/tfs-soap

Per-repo conventions for this library. Global guidance lives at `~/.claude/CLAUDE.md`.

## Module format

ESM-only. `package.json` has `"type": "module"`. Source imports must include explicit `.js` extensions (a `module: "nodenext"` requirement):

```ts
import { foo } from './bar.js';   // correct
import { foo } from './bar';      // wrong — won't resolve at runtime
```

## Architecture

- `src/core/` — shared plumbing (`HttpClient`, `SoapClientBase`, `xmlUtils`, `errors`). No knowledge of any specific SOAP service.
- `src/tfvc/` — TFVC `Repository.asmx` + `upload.ashx`. Subclasses `SoapClientBase`.
- `src/discussion/` — `DiscussionWebService.asmx`. Subclasses `SoapClientBase`.
- Each service folder has its own `index.ts` exposing the public surface. Top-level `src/index.ts` re-exports everything.

Adding a new SOAP service: create `src/<service>/`, mirror the `tfvc/` layout, add a subpath export to `package.json`'s `exports` field.

## Tests

Native `node:test`, no test framework. Tests compile via `tsconfig.test.json` to `dist-test/`. Run with `npm test`.

Tests intercept HTTP at the Node `http` server level — they spin up a real server, capture requests, and replay scripted SOAP responses. No mocks of `httpRequest`/`httpClient` directly.

## Quality gates

- `eslint` — style.
- `tsc --noEmit` — types.
- `publint --strict` — `package.json` correctness.
- `@arethetypeswrong/cli` (`attw --pack`) — TS types resolve correctly across consumer scenarios.
- `npm test` — unit tests.

`npm run check` runs them all. CI requires all green on every PR.

## Releases

1. Bump `package.json` `version`.
2. Move `CHANGELOG.md` `Unreleased` entries → new version section.
3. Commit with conventional-commit style: `chore: release v<version>`.
4. Tag: `git tag v<version>`.
5. Push tag: `git push origin v<version>` — GitHub Actions publishes via npm Trusted Publishers (OIDC, automatic provenance).

No manual `npm publish`. No `NPM_TOKEN`.

## Commit messages

Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`, `perf:`, `ci:`).

## Versioning

Semver. `0.x.y` while the API isn't yet frozen — minor bumps may break.
