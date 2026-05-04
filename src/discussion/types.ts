/** Public types for the Discussion (code review) SOAP client. */

export interface InlineCommentParams {
    /** Code-review-request work item id the comment is attached to. */
    witId: number;
    /** TFS version URI (e.g. `vstfs:///VersionControl/Shelveset/...`). */
    versionUri: string;
    /** Server path of the file being commented on. */
    itemPath: string;
    startLine: number;
    endLine: number;
    /** Comment text. */
    content: string;
    /** GUID of the comment author (the authenticated user's TFS identity). */
    authorGuid: string;
    /** Defaults to 1 when omitted. */
    startColumn?: number;
    /** Defaults to 120 when omitted. */
    endColumn?: number;
}

export interface DiscussionThread {
    discussionId: number;
    workItemId: number;
    itemPath: string;
    startLine: number;
    endLine: number;
    startColumn: number;
    endColumn: number;
    publishedDate: string;
    comments: DiscussionComment[];
}

export interface DiscussionComment {
    commentId: number;
    parentCommentId: number;
    discussionId: number;
    authorGuid: string;
    authorName: string;
    content: string;
    publishedDate: string;
    isDeleted: boolean;
}
