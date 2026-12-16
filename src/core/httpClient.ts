/**
 * HTTP client used by the SOAP and upload clients in this library.
 *
 * Design note: an earlier in-tree version of this code carried `strictSSL`
 * and `proxyUrl` as module-level globals so a single setter at extension
 * activation flipped behaviour for every consumer. That doesn't fit a
 * library: multiple callers in the same process may need different
 * settings, and tests get clearer when nothing is global. Settings now
 * live on `HttpClient` instances; consumers pass the instance to the SOAP
 * and upload clients at construction time.
 */

import * as https from 'https';
import * as http from 'http';
import * as net from 'net';
import * as tls from 'tls';

/**
 * Build the HTTP Basic auth header TFS / Azure DevOps expects for PAT
 * authentication: empty username, PAT as password, base64-encoded.
 */
export function buildBasicAuthHeader(pat: string): string {
    return 'Basic ' + Buffer.from(`:${pat}`).toString('base64');
}

export interface HttpResponse {
    status: number;
    body: string;
}

export interface HttpBufferResponse {
    status: number;
    body: Buffer;
}

export interface HttpRequestOptions {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
    timeout?: number;
}

export interface HttpClientOptions {
    /**
     * Validate the server's TLS certificate. Defaults to `true`. Set to
     * `false` to trust self-signed or internal-CA certs (common on on-prem
     * TFS / ADOS); only flip on networks you trust — disables verification
     * entirely.
     */
    strictSSL?: boolean;
    /**
     * Forward proxy URL (e.g. `http://user:pass@proxy.corp:8080`). Empty /
     * `undefined` means a direct connection (with `HTTPS_PROXY` /
     * `HTTP_PROXY` env-var fallback). Basic auth is read from embedded
     * credentials in the URL.
     */
    proxyUrl?: string;
    /**
     * Trusted CA certificates in PEM format, for every TLS connection this
     * client opens. Same semantics as Node's `ca`: the list replaces the
     * default one, so include `tls.rootCertificates` to keep the public CAs.
     * `undefined` keeps Node's default. Has no effect when `strictSSL` is
     * `false`.
     */
    ca?: string[];
}

type TlsOptions = Pick<tls.ConnectionOptions, 'rejectUnauthorized' | 'ca'>;

const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Resolve a proxy URL: caller-provided value first, then the standard
 * `HTTPS_PROXY` / `HTTP_PROXY` environment variables (in either case).
 * Returns `undefined` when nothing is configured.
 */
export function resolveProxyUrl(fromConfig: string | undefined): string | undefined {
    if (fromConfig && fromConfig.length > 0) { return fromConfig; }
    const env = process.env;
    return env['HTTPS_PROXY'] || env['https_proxy'] || env['HTTP_PROXY'] || env['http_proxy'] || undefined;
}

export class HttpClient {
    private readonly strictSSL: boolean;
    private readonly proxyUrl: string | undefined;
    private readonly ca: string[] | undefined;

    constructor(opts: HttpClientOptions = {}) {
        this.strictSSL = opts.strictSSL ?? true;
        this.proxyUrl = opts.proxyUrl && opts.proxyUrl.length > 0 ? opts.proxyUrl : undefined;
        this.ca = opts.ca;
    }

    /** Issue an HTTP request and collect the response body as a UTF-8 string. */
    async request(url: string, options: HttpRequestOptions = {}): Promise<HttpResponse> {
        const method = options.method || 'GET';
        return new Promise<HttpResponse>((resolve, reject) => {
            // The Promise executor cannot be async, so wrap the request
            // creation in an immediately-invoked async function and route
            // failures through `reject`.
            (async () => {
                try {
                    const req = await this.createRequest(url, options, (res) => {
                        let data = '';
                        res.on('data', (chunk: Buffer) => { data += chunk.toString(); });
                        res.on('end', () => {
                            resolve({ status: res.statusCode || 0, body: data });
                        });
                    });
                    req.on('error', reject);
                    req.on('timeout', () => {
                        req.destroy();
                        reject(new Error(`Request timed out: ${method} ${url}`));
                    });
                    if (options.body) {
                        req.write(options.body);
                    }
                    req.end();
                } catch (err) {
                    reject(err as Error);
                }
            })();
        });
    }

    /** Like `request()` but collects the response body as a raw Buffer (binary downloads). */
    async requestBuffer(url: string, options: HttpRequestOptions = {}): Promise<HttpBufferResponse> {
        const method = options.method || 'GET';
        return new Promise<HttpBufferResponse>((resolve, reject) => {
            (async () => {
                try {
                    const req = await this.createRequest(url, options, (res) => {
                        const chunks: Buffer[] = [];
                        res.on('data', (chunk: Buffer) => { chunks.push(chunk); });
                        res.on('end', () => {
                            resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks) });
                        });
                    });
                    req.on('error', reject);
                    req.on('timeout', () => {
                        req.destroy();
                        reject(new Error(`Request timed out: ${method} ${url}`));
                    });
                    if (options.body) {
                        req.write(options.body);
                    }
                    req.end();
                } catch (err) {
                    reject(err as Error);
                }
            })();
        });
    }

    /**
     * Create the underlying http.ClientRequest for a target URL, honoring
     * the instance's strictSSL and proxy settings. Three paths:
     *   1. No proxy: direct http/https.request.
     *   2. Proxy + http target: forward the absolute URL through the proxy.
     *   3. Proxy + https target: open a CONNECT tunnel, then TLS on top.
     */
    private async createRequest(
        url: string,
        options: HttpRequestOptions,
        onResponse: (res: http.IncomingMessage) => void
    ): Promise<http.ClientRequest> {
        const parsedUrl = new URL(url);
        const timeout = options.timeout || DEFAULT_TIMEOUT_MS;
        const method = options.method || 'GET';
        const headers: Record<string, string> = { ...options.headers };

        if (this.proxyUrl) {
            const proxy = new URL(this.proxyUrl);
            const proxyAuth = buildProxyAuthHeader(proxy);

            if (parsedUrl.protocol === 'http:') {
                const proxyPort = Number(proxy.port) || (proxy.protocol === 'https:' ? 443 : 80);
                if (proxyAuth) { headers['Proxy-Authorization'] = proxyAuth; }
                return http.request(
                    {
                        hostname: proxy.hostname,
                        port: proxyPort,
                        path: url,
                        method,
                        headers,
                        timeout,
                    },
                    onResponse
                );
            }

            const targetPort = Number(parsedUrl.port) || 443;
            const tunnel = await connectThroughProxy(proxy, parsedUrl.hostname, targetPort, timeout, this.tlsOptions());
            const isIp = net.isIP(parsedUrl.hostname) !== 0;
            // Not https.request: hosts such as the VS Code extension host patch
            // it and replace the agent, which silently drops createConnection
            // and sends the request around the tunnel. The ClientRequest
            // constructor is not patched. TLS happens in createConnection, so
            // the plain-http class is the right one.
            return new http.ClientRequest(
                {
                    defaultPort: 443,
                    host: parsedUrl.hostname,
                    port: targetPort,
                    path: parsedUrl.pathname + parsedUrl.search,
                    method,
                    headers,
                    timeout,
                    createConnection: () => tls.connect({
                        socket: tunnel,
                        ...(isIp ? {} : { servername: parsedUrl.hostname }),
                        ...this.tlsOptions(),
                    }),
                },
                onResponse
            );
        }

        const reqOptions: https.RequestOptions = {
            hostname: parsedUrl.hostname,
            port: parsedUrl.port,
            path: parsedUrl.pathname + parsedUrl.search,
            method,
            headers,
            timeout,
        };
        if (parsedUrl.protocol === 'https:' && !this.strictSSL) {
            reqOptions.rejectUnauthorized = false;
        }
        if (this.ca) {
            reqOptions.ca = this.ca;
        }
        const transport = parsedUrl.protocol === 'https:' ? https : http;
        return transport.request(reqOptions, onResponse);
    }

    /** TLS settings for the connections this class opens itself (proxy and tunnel). */
    private tlsOptions(): TlsOptions {
        return { rejectUnauthorized: this.strictSSL, ...(this.ca ? { ca: this.ca } : {}) };
    }
}

function buildProxyAuthHeader(proxy: URL): string | undefined {
    if (!proxy.username) { return undefined; }
    const user = decodeURIComponent(proxy.username);
    const pass = decodeURIComponent(proxy.password);
    return 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
}

/**
 * Open a raw TCP tunnel to `targetHost:targetPort` through the given HTTP
 * proxy via the CONNECT method. Resolves with the established socket once
 * the proxy returns 200; rejects otherwise.
 */
function connectThroughProxy(
    proxy: URL,
    targetHost: string,
    targetPort: number,
    timeoutMs: number,
    tlsOptions: TlsOptions
): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
        const proxyPort = Number(proxy.port) || (proxy.protocol === 'https:' ? 443 : 80);
        const sock: net.Socket = proxy.protocol === 'https:'
            ? tls.connect({ host: proxy.hostname, port: proxyPort, ...tlsOptions })
            : net.connect({ host: proxy.hostname, port: proxyPort });

        let settled = false;
        const fail = (err: Error): void => { if (!settled) { settled = true; sock.destroy(); reject(err); } };
        sock.setTimeout(timeoutMs, () => fail(new Error(`Proxy CONNECT timed out: ${proxy.host}`)));
        sock.once('error', fail);

        sock.once(proxy.protocol === 'https:' ? 'secureConnect' : 'connect', () => {
            const authHeader = buildProxyAuthHeader(proxy);
            const lines = [
                `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
                `Host: ${targetHost}:${targetPort}`,
            ];
            if (authHeader) { lines.push(`Proxy-Authorization: ${authHeader}`); }
            lines.push('', '');
            sock.write(lines.join('\r\n'));

            let received = '';
            const onData = (chunk: Buffer): void => {
                received += chunk.toString('latin1');
                const headerEnd = received.indexOf('\r\n\r\n');
                if (headerEnd === -1) { return; }
                sock.off('data', onData);
                const statusLine = received.slice(0, received.indexOf('\r\n'));
                const match = /^HTTP\/\d(?:\.\d)?\s+(\d+)/.exec(statusLine);
                const status = match ? parseInt(match[1], 10) : 0;
                if (status === 200) {
                    settled = true;
                    sock.setTimeout(0);
                    resolve(sock);
                } else {
                    fail(new Error(`Proxy CONNECT refused: ${statusLine}`));
                }
            };
            sock.on('data', onData);
        });
    });
}
