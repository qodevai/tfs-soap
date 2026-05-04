/** Public types for the TFVC SOAP and upload clients. */

/** Matches the `_ChangeRequest` enum in TFS's TFVC SOAP service. */
export type PendChangeType = 'Add' | 'Edit' | 'Delete' | 'Rename';

/** Matches the `_ItemType` enum. Only `File` and `Folder` are surfaced. */
export type PendItemType = 'File' | 'Folder';

export interface PendChangeRequest {
    /** Server path (e.g. `$/Project/src/foo.ts`). */
    serverPath: string;
    changeType: PendChangeType;
    itemType: PendItemType;
    /**
     * The download id returned by `upload.ashx`. Use 0 for `Delete`; for
     * `Add`/`Edit`/`Rename` pass the upload's `did`.
     */
    downloadId: number;
    /**
     * Encoding flag — `-1` for binary, a Windows code page (e.g. `65001` for
     * UTF-8) for text. Defaults to UTF-8 when omitted.
     */
    encoding?: number;
    /** Rename target server path. Only meaningful for `Rename`. */
    target?: string;
}

export interface WorkspaceInfo {
    name: string;
    /**
     * Primary owner identifier. On cloud Azure DevOps this is the user's
     * unique name (e.g. `user@tenant.com`); the server validates it against
     * the PAT's identity and rejects the workspace with `OwnerName null` if
     * it can't resolve. Use the authenticated user's `uniqueName` when
     * constructing.
     */
    owner: string;
    /** Display name shown in the TFS UI. */
    ownerDisplayName: string;
    /**
     * Explicit unique-name hint (`owneruniq` attribute). Optional on on-prem
     * servers that derive it from `owner`.
     */
    ownerUniqueName?: string;
    computer: string;
    comment?: string;
}

/**
 * A `_Failure` element from the server's response. Returned by `Shelve`
 * (non-fatal: some items couldn't shelve but others did), among others.
 */
export interface ShelveFailure {
    code: string;
    severity: string;
    item?: string;
    message?: string;
}

/** Shelveset metadata passed to `shelve()`. */
export interface ShelvesetSpec {
    name: string;
    owner: string;
    ownerDisplayName: string;
    comment?: string;
}

/** Input for a single `upload.ashx` call. */
export interface UploadRequest {
    /** Server path, e.g. `$/Project/src/foo.ts`. */
    serverPath: string;
    workspaceName: string;
    workspaceOwner: string;
    /** Raw uncompressed file bytes. */
    content: Buffer;
}

export interface UploadResult {
    /**
     * The download id server-assigned to this upload. Pass to
     * `pendChanges` as `did`.
     */
    downloadId: number;
    /** Base64 MD5 hash the server confirmed. */
    hash: string;
}
