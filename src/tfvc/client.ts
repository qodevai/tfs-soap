/**
 * SOAP client for the TFVC repository service — workspace lifecycle,
 * pending-change registration, shelvesets, and shelveset deletion.
 *
 * Endpoint path: `{base}/VersionControl/v1.0/Repository.asmx`. The `base`
 * carries the on-prem `/tfs/<Collection>` suffix; on cloud Azure DevOps it
 * resolves to `https://dev.azure.com/<org>` (no collection path).
 *
 * Envelope shapes ported from the TEE-generated `_RepositorySoap12Service`
 * in microsoft/team-explorer-everywhere (MIT-licensed). TEE uses SOAP 1.2;
 * the service accepts SOAP 1.1, which this library uses uniformly.
 */

import { SoapClientBase } from '../core/soapClientBase.js';
import { HttpClient } from '../core/httpClient.js';
import { extractAttr, escapeXmlAttr, decodeXmlEntities } from '../core/xmlUtils.js';
import { TfvcError } from '../core/errors.js';
import type {
    PendChangeRequest,
    ShelveFailure,
    ShelvesetSpec,
    WorkspaceInfo,
} from './types.js';

const NS_TFVC = 'http://schemas.microsoft.com/TeamFoundation/2005/06/VersionControl/ClientServices/03';
const ENDPOINT = '/VersionControl/v1.0/Repository.asmx';

export class TfvcSoapClient extends SoapClientBase {
    constructor(http: HttpClient, base: string, pat: string) {
        super(http, base, pat, ENDPOINT, NS_TFVC);
    }

    // ── Workspace lifecycle ────────────────────────────────────────────

    /**
     * Create a server-registered TFVC workspace. The server echoes back the
     * created workspace; callers should rely on the server-reported
     * name/owner (it may normalize them) for subsequent calls.
     */
    async createWorkspace(ws: WorkspaceInfo): Promise<WorkspaceInfo> {
        // TEE serialises CreateWorkspace as a single `<workspace>` element
        // (lowercase) carrying the name/owner attributes directly.
        // Do NOT nest a `<Workspace>` element inside — the server reads the
        // outer element only and rejects empty `OwnerName` otherwise.
        const xml = this.envelope('CreateWorkspace', this.workspaceElement(ws, 'workspace'));
        const response = await this.post(xml, 'CreateWorkspace');
        const parsed = parseResultWorkspace(response, 'CreateWorkspaceResult');
        if (!parsed) {
            throw new TfvcError(`CreateWorkspace: could not parse response: ${response.slice(0, 500)}`);
        }
        return parsed;
    }

    /**
     * Query a workspace by name+owner. Returns `undefined` if it doesn't
     * exist (server returns a SOAP fault that translates to `undefined` so
     * callers can recreate transparently).
     */
    async queryWorkspace(name: string, owner: string): Promise<WorkspaceInfo | undefined> {
        const xml = this.envelope('QueryWorkspace', [
            `<t:workspaceName>${escapeXmlAttr(name)}</t:workspaceName>`,
            `<t:ownerName>${escapeXmlAttr(owner)}</t:ownerName>`,
        ].join(''));
        try {
            const response = await this.post(xml, 'QueryWorkspace');
            return parseResultWorkspace(response, 'QueryWorkspaceResult');
        } catch (err) {
            // "workspace does not exist" comes back as an HTTP 500 with a
            // SOAP fault; classifyHttpError stores the parsed fault text on
            // `detail`, not `message`. Only a genuine not-found swallows
            // here; other server errors propagate untouched.
            if (err instanceof TfvcError) {
                const haystack = `${err.message} ${err.detail ?? ''}`;
                if (/WorkspaceNotFound|does not exist/i.test(haystack)) {
                    return undefined;
                }
            }
            throw err;
        }
    }

    async deleteWorkspace(name: string, owner: string): Promise<void> {
        const xml = this.envelope('DeleteWorkspace', [
            `<t:workspaceName>${escapeXmlAttr(name)}</t:workspaceName>`,
            `<t:ownerName>${escapeXmlAttr(owner)}</t:ownerName>`,
        ].join(''));
        await this.post(xml, 'DeleteWorkspace');
    }

    // ── Pending changes ────────────────────────────────────────────────

    /**
     * Register pending changes against the given workspace. Each change
     * must already have its content uploaded via `TfvcUploadClient`, with
     * the returned download id passed here as `downloadId`. Deletes pass 0.
     */
    async pendChanges(
        workspaceName: string,
        workspaceOwner: string,
        changes: PendChangeRequest[],
    ): Promise<void> {
        const body = [
            `<t:workspaceName>${escapeXmlAttr(workspaceName)}</t:workspaceName>`,
            `<t:ownerName>${escapeXmlAttr(workspaceOwner)}</t:ownerName>`,
            '<t:changes>',
            ...changes.map(c => this.changeRequestElement(c)),
            '</t:changes>',
            // Flags: 0 = none. Dev10+ recognises this field but tolerates 0.
            '<t:pendChangesOptions>0</t:pendChangesOptions>',
            '<t:supportedFeatures>0</t:supportedFeatures>',
        ].join('');
        await this.post(this.envelope('PendChanges', body), 'PendChanges');
    }

    async undoPendingChanges(
        workspaceName: string,
        workspaceOwner: string,
        serverItems: string[],
    ): Promise<void> {
        const body = [
            `<t:workspaceName>${escapeXmlAttr(workspaceName)}</t:workspaceName>`,
            `<t:ownerName>${escapeXmlAttr(workspaceOwner)}</t:ownerName>`,
            '<t:items>',
            ...serverItems.map(p =>
                `<t:ItemSpec item="${escapeXmlAttr(p)}" recurse="None" did="0"/>`
            ),
            '</t:items>',
        ].join('');
        await this.post(this.envelope('UndoPendingChanges', body), 'UndoPendingChanges');
    }

    // ── Shelveset ops ──────────────────────────────────────────────────

    /**
     * Shelve the named subset of the workspace's pending changes. Returns
     * any non-fatal failures reported per-item (server sometimes partially
     * shelves and surfaces the rest this way).
     */
    async shelve(
        workspaceName: string,
        workspaceOwner: string,
        serverItems: string[],
        shelveset: ShelvesetSpec,
        replace: boolean,
    ): Promise<ShelveFailure[]> {
        const now = new Date().toISOString();
        const body = [
            `<t:workspaceName>${escapeXmlAttr(workspaceName)}</t:workspaceName>`,
            `<t:workspaceOwner>${escapeXmlAttr(workspaceOwner)}</t:workspaceOwner>`,
            '<t:serverItems>',
            ...serverItems.map(p => `<t:string>${escapeXmlAttr(p)}</t:string>`),
            '</t:serverItems>',
            '<t:shelveset',
            ` name="${escapeXmlAttr(shelveset.name)}"`,
            ` owner="${escapeXmlAttr(shelveset.owner)}"`,
            ` ownerdisp="${escapeXmlAttr(shelveset.ownerDisplayName)}"`,
            ` date="${now}"`,
            ' ce="false">',
            `<t:Comment>${escapeXmlAttr(shelveset.comment || '')}</t:Comment>`,
            '</t:shelveset>',
            `<t:replace>${replace ? 'true' : 'false'}</t:replace>`,
        ].join('');
        const response = await this.post(this.envelope('Shelve', body), 'Shelve');
        return parseFailures(response);
    }

    async deleteShelveset(shelvesetName: string, ownerName: string): Promise<void> {
        const body = [
            `<t:shelvesetName>${escapeXmlAttr(shelvesetName)}</t:shelvesetName>`,
            `<t:ownerName>${escapeXmlAttr(ownerName)}</t:ownerName>`,
        ].join('');
        await this.post(this.envelope('DeleteShelveset', body), 'DeleteShelveset');
    }

    // ── Internals ──────────────────────────────────────────────────────

    private workspaceElement(ws: WorkspaceInfo, elementName = 'Workspace'): string {
        return [
            `<t:${elementName}`,
            ` name="${escapeXmlAttr(ws.name)}"`,
            ` owner="${escapeXmlAttr(ws.owner)}"`,
            ` ownerdisp="${escapeXmlAttr(ws.ownerDisplayName)}"`,
            ws.ownerUniqueName ? ` owneruniq="${escapeXmlAttr(ws.ownerUniqueName)}"` : '',
            ` computer="${escapeXmlAttr(ws.computer)}"`,
            ws.comment ? ` comment="${escapeXmlAttr(ws.comment)}"` : '',
            ' islocal="false"/>',
        ].join('');
    }

    private changeRequestElement(c: PendChangeRequest): string {
        const parts = [
            '<t:ChangeRequest',
            ` req="${c.changeType}"`,
            ` did="${c.downloadId}"`,
            ` enc="${c.encoding ?? 65001}"`,
            ` type="${c.itemType}"`,
            ' lock="Unchanged"',
            c.target ? ` target="${escapeXmlAttr(c.target)}"` : '',
            '>',
            `<t:item item="${escapeXmlAttr(c.serverPath)}" recurse="None" did="0"/>`,
            '</t:ChangeRequest>',
        ];
        return parts.join('');
    }
}

/**
 * Pull workspace-shaped attributes out of the server's response. TFS
 * returns both `<{Operation}Result name="..." owner="..." …>` on modern
 * endpoints and `<Workspace name="..." ...>` nested inside on older ones;
 * accept whichever shows up.
 */
function parseResultWorkspace(xml: string, resultElement: string): WorkspaceInfo | undefined {
    const resultRegex = new RegExp(`<${resultElement}\\s+([^>]*?)(?:\\/>|>)`, 'i');
    const hit = resultRegex.exec(xml) ?? /<Workspace\s+([^>]*?)(?:\/>|>)/i.exec(xml);
    if (!hit) { return undefined; }
    const attrs = hit[1];
    // If the result element is empty (no attributes), the server tucked the
    // workspace inside a child element — dig one more level.
    if (!/name=/i.test(attrs)) {
        const nested = /<Workspace\s+([^>]*?)(?:\/>|>)/i.exec(xml);
        if (!nested) { return undefined; }
        return attrsToWorkspace(nested[1]);
    }
    return attrsToWorkspace(attrs);
}

function attrsToWorkspace(attrs: string): WorkspaceInfo {
    return {
        name: extractAttr(attrs, 'name') || '',
        owner: extractAttr(attrs, 'owner') || '',
        ownerDisplayName: extractAttr(attrs, 'ownerdisp') || '',
        ownerUniqueName: extractAttr(attrs, 'owneruniq'),
        computer: extractAttr(attrs, 'computer') || '',
        comment: extractAttr(attrs, 'comment'),
    };
}

/**
 * Parse `<Failure ...>` elements from a SOAP response. `Shelve` reports
 * per-item failures this way even on HTTP 200.
 */
function parseFailures(xml: string): ShelveFailure[] {
    const failures: ShelveFailure[] = [];
    const regex = /<Failure\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/Failure>)/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(xml)) !== null) {
        const attrs = match[1];
        const body = match[2] || '';
        const messageMatch = /<message[^>]*>([\s\S]*?)<\/message>/i.exec(body);
        failures.push({
            code: extractAttr(attrs, 'code') || '',
            severity: extractAttr(attrs, 'sev') || '',
            item: extractAttr(attrs, 'item'),
            message: messageMatch ? decodeXmlEntities(messageMatch[1]) : undefined,
        });
    }
    return failures;
}
