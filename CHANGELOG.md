# Changelog

All notable changes to `@qodevai/tfs-soap` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-12-16

### Added
- `HttpClient` option `ca`: trusted CA certificates (PEM) for every TLS connection the client opens. Replaces Node's default list, like Node's own `ca`.

### Fixed
- HTTPS requests through `proxyUrl` left the CONNECT tunnel and went to the server directly when the host process patches `https.request` and replaces the agent. The VS Code extension host does this by default, so the proxy setting had no effect there and failed for servers that are reachable only through the proxy.

## [0.1.1] - 2026-05-04

### Changed
- First release published via npm Trusted Publishers (OIDC) from GitHub Actions; the package now carries a provenance attestation tying every release to a specific commit + workflow run. `publishConfig.provenance` is restored to `true` after being temporarily off for the 0.1.0 bootstrap publish (which had to happen from a local terminal before Trusted Publishers could be configured against the now-existing package). No code changes.

## [0.1.0] - 2026-05-04

### Added

- Initial release.
- TFVC SOAP client (`Repository.asmx`): workspace lifecycle (create/query/delete), pending changes (pend/undo), shelvesets (shelve/delete).
- TFVC upload client (`upload.ashx`): multipart file content upload with MD5 verification (5 MB single-chunk cap).
- Discussion SOAP client (`DiscussionWebService.asmx`): inline code-review comment publishing and querying.
- Shared core: `HttpClient` with proxy and strict-SSL options, `SoapClientBase` envelope plumbing, `TfvcError` + `classifyHttpError`, XML utilities.
- ESM-only module format. Subpath imports for `core`, `tfvc`, `discussion`.
