import uuid

from pydantic import BaseModel


class CodeReviewFindingItemResponse(BaseModel):
    id: str
    pull_request_id: str
    repository: str
    repository_full_name: str
    pull_request_number: int
    pull_request_title: str
    file_path: str
    line: int | None
    title: str
    description: str
    source: str
    author: str | None = None
    severity: str
    status: str
    updated_at: str


class CodeReviewFindingsResponse(BaseModel):
    items: list[CodeReviewFindingItemResponse]


class CodeReviewCommentItemResponse(BaseModel):
    id: str
    author: str
    body: str
    file_path: str
    line: int | None
    created_at: str
    commit_sha: str | None = None


class CodeReviewInlineFindingResponse(BaseModel):
    id: str
    title: str
    description: str
    severity: str
    line: int
    commit_sha: str | None = None


class PullRequestFileChangeResponse(BaseModel):
    file_path: str
    patch: str
    comments: list[CodeReviewCommentItemResponse]
    ai_findings: list[CodeReviewInlineFindingResponse] = []


class PullRequestChangeDetailResponse(BaseModel):
    pull_request_id: str
    repository: str
    repository_full_name: str
    pull_request_number: int
    pull_request_title: str
    review_commit_sha: str | None = None
    files: list[PullRequestFileChangeResponse]


class CodeReviewCreateRequest(BaseModel):
    repository_id: uuid.UUID
    pull_request_id: uuid.UUID
    pull_request_number: int
    base_sha: str
    head_sha: str


class CodeReviewCreateResponse(BaseModel):
    review_id: str
    repository_id: str
    pull_request_id: str
    pull_request_number: int
    status: str
    base_sha: str
    head_sha: str
