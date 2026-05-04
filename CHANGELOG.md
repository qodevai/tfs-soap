# Changelog

All notable changes to `@qodevai/tfs-soap` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - TBD

### Added

- Initial release.
- TFVC SOAP client (`Repository.asmx`): workspace lifecycle (create/query/delete), pending changes (pend/undo), shelvesets (shelve/delete).
- TFVC upload client (`upload.ashx`): multipart file content upload with MD5 verification (5 MB single-chunk cap).
- Discussion SOAP client (`DiscussionWebService.asmx`): inline code-review comment publishing and querying.
- Shared core: `HttpClient` with proxy and strict-SSL options, `SoapClientBase` envelope plumbing, `TfvcError` + `classifyHttpError`, XML utilities.
- ESM-only module format. Subpath imports for `core`, `tfvc`, `discussion`.
