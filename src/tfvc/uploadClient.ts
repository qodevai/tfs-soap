/**
 * Multipart file-content uploader for the TFVC upload service. TFS uploads
 * file bytes to `{base}/VersionControl/v1.0/upload.ashx` before calling
 * `PendChanges`, which references the uploaded content by download id.
 *
 * Field layout ported from TEE's `CheckinWorker.java` and the constant
 * names in `VersionControlConstants.java`. Limitations vs TEE:
 *   - Single-chunk upload only. TEE supports chunked upload with retry;
 *     this client fails loud on files >5 MB.
 *   - No gzip compression. Always sends raw bytes.
 */

import { HttpClient, buildBasicAuthHeader } from '../core/httpClient.js';
import { md5Base64 } from '../core/hashing.js';
import { classifyHttpError, TfvcError } from '../core/errors.js';
import type { UploadRequest, UploadResult } from './types.js';

const MAX_SINGLE_CHUNK_BYTES = 5 * 1024 * 1024;

// TEE uses the literal string "application/octet-stream" for uncompressed
// content; ref CheckinWorker.java UNCOMPRESSED constant.
const UNCOMPRESSED_CONTENT_TYPE = 'application/octet-stream';

export class TfvcUploadClient {
    private readonly http: HttpClient;
    private readonly endpoint: string;
    private readonly authHeader: string;

    /**
     * @param http  shared HTTP client (carries strictSSL + proxy settings).
     * @param base  same base URL the SOAP client uses
     *              (`.../<collection>` or `https://dev.azure.com/<org>`).
     * @param pat   personal access token; used for HTTP Basic auth.
     */
    constructor(http: HttpClient, base: string, pat: string) {
        this.http = http;
        this.endpoint = `${base}/VersionControl/v1.0/upload.ashx`;
        this.authHeader = buildBasicAuthHeader(pat);
    }

    async uploadFile(req: UploadRequest): Promise<UploadResult> {
        if (req.content.length > MAX_SINGLE_CHUNK_BYTES) {
            throw new TfvcError(
                `TfvcUploadClient: file ${req.serverPath} is ${req.content.length} bytes, ` +
                `exceeds the ${MAX_SINGLE_CHUNK_BYTES}-byte single-chunk cap. ` +
                `Chunked upload is not implemented yet.`
            );
        }

        const hash = md5Base64(req.content);
        const { buffer, boundary } = buildMultipart(req, hash);

        const res = await this.http.request(this.endpoint, {
            method: 'POST',
            headers: {
                'Authorization': this.authHeader,
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Content-Length': String(buffer.length),
            },
            body: buffer,
        });

        if (res.status >= 400) {
            const detail = res.body.slice(0, 800);
            const err = classifyHttpError(res.status, detail, `TFVC upload failed for ${req.serverPath}`);
            if (detail && !err.message.includes(detail)) {
                throw new TfvcError(
                    `${err.message} (upload ${req.serverPath}: ${detail})`,
                    err.statusCode,
                    detail,
                );
            }
            throw err;
        }

        // The server replies with a small XML fragment carrying the
        // download id: `<ArrayOfInt><int>DID</int></ArrayOfInt>` or
        // equivalent. Accept any numeric result; tolerate an empty body as
        // "no id, content queued by hash" (legacy behaviour) and synthesize
        // 0 — caller passes that through to pendChanges unchanged.
        const idMatch = /<int[^>]*>(\d+)<\/int>/i.exec(res.body);
        const downloadId = idMatch ? parseInt(idMatch[1], 10) : 0;
        return { downloadId, hash };
    }
}

/**
 * Build the multipart body TFVC expects. Field order matches TEE's
 * `CheckinWorker` so diffs are easy to audit when debugging failures.
 */
function buildMultipart(req: UploadRequest, hash: string): { buffer: Buffer; boundary: string } {
    const boundary = `----tfvc-upload-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const dash = '--';
    const crlf = '\r\n';

    const stringParts: Array<[string, string]> = [
        ['item', req.serverPath],
        ['wsname', req.workspaceName],
        ['wsowner', req.workspaceOwner],
        ['filelength', String(req.content.length)],
        ['hash', hash],
        // Single-chunk upload: full range in one go.
        ['range', `bytes=0-${req.content.length - 1}/${req.content.length}`],
    ];

    const chunks: Buffer[] = [];
    for (const [name, value] of stringParts) {
        chunks.push(Buffer.from(
            dash + boundary + crlf +
            `Content-Disposition: form-data; name="${name}"` + crlf +
            'Content-Type: text/plain; charset=utf-8' + crlf + crlf +
            value + crlf,
            'utf8',
        ));
    }

    // The content part — file bytes, not text-escaped. TEE uses filename="item".
    chunks.push(Buffer.from(
        dash + boundary + crlf +
        'Content-Disposition: form-data; name="content"; filename="item"' + crlf +
        `Content-Type: ${UNCOMPRESSED_CONTENT_TYPE}` + crlf + crlf,
        'utf8',
    ));
    chunks.push(req.content);
    chunks.push(Buffer.from(crlf, 'utf8'));

    // Closing boundary.
    chunks.push(Buffer.from(dash + boundary + dash + crlf, 'utf8'));

    return { buffer: Buffer.concat(chunks), boundary };
}
