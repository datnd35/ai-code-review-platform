from datetime import UTC, datetime
import base64
import binascii
import os
import uuid
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.database.session import get_db
from app.models.code_review import CodeReview, ReviewStatus
from app.models.github_account import GitHubAccount
from app.models.github_import_option import GitHubImportOption
from app.models.pull_request import PullRequest, PullRequestState
from app.models.repository import Repository
from app.models.review_finding import ReviewFinding
from app.models.review_execution import ReviewExecution, ReviewExecutionEventRecord, ReviewExecutionStep
from app.schemas.code_review_workspace import (
    CodeReviewCommentItemResponse,
    CodeReviewCreateRequest,
    CodeReviewCreateResponse,
    CodeReviewFindingItemResponse,
    CodeReviewFindingsResponse,
    PullRequestChangeDetailResponse,
    CodeReviewInlineFindingResponse,
    PullRequestFileChangeResponse,
)
from app.schemas.review_workflow import (
    ReviewExecutionDetail,
    ReviewExecutionEvent,
    ReviewExecutionStatus,
    ReviewExecutionSummary,
    ReviewNodeResult,
    ReviewNodeStatus,
)
from app.services.github_integration import GitHubClient, GitHubIntegrationError
from app.services.review_execution_service import create_initial_execution
from app.services.review_workflow_definition import get_default_review_workflow

router = APIRouter(prefix="/code-reviews", tags=["code-reviews"])


@router.post("", response_model=CodeReviewCreateResponse, status_code=status.HTTP_201_CREATED)
async def create_code_review(
    payload: CodeReviewCreateRequest,
    db: Session = Depends(get_db),
) -> CodeReviewCreateResponse:
    row = db.execute(
        select(PullRequest, Repository)
        .join(Repository, Repository.id == PullRequest.repository_id)
        .where(PullRequest.id == payload.pull_request_id)
    ).first()

    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pull request not found")

    pull_request, repository = row

    if repository.id != payload.repository_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Repository does not match pull request")

    if pull_request.number != payload.pull_request_number:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pull request number does not match")

    if pull_request.base_sha != payload.base_sha or pull_request.head_sha != payload.head_sha:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Pull request SHA is outdated. Please sync and retry")

    review = CodeReview(
        pull_request_id=pull_request.id,
        requested_by_user_id=repository.owner_id,
        status=ReviewStatus.PENDING,
        summary=f"AI review requested for PR #{pull_request.number}",
        total_findings=0,
    )
    db.add(review)
    db.flush()
    create_initial_execution(db, review)
    db.commit()
    db.refresh(review)

    return CodeReviewCreateResponse(
        review_id=str(review.id),
        repository_id=str(repository.id),
        pull_request_id=str(pull_request.id),
        pull_request_number=pull_request.number,
        status=review.status.value.upper(),
        base_sha=pull_request.base_sha,
        head_sha=pull_request.head_sha,
    )


@router.get("/findings", response_model=CodeReviewFindingsResponse)
async def list_code_review_findings(db: Session = Depends(get_db)) -> CodeReviewFindingsResponse:
    rows = db.execute(
        select(PullRequest, Repository)
        .join(Repository, Repository.id == PullRequest.repository_id)
        .order_by(PullRequest.updated_at.desc())
        .limit(40)
    ).all()

    if not rows:
        return CodeReviewFindingsResponse(items=[])

    accounts_by_user_id = {
        account.user_id: account
        for account in db.scalars(select(GitHubAccount).where(GitHubAccount.provider == "github")).all()
    }

    items: list[CodeReviewFindingItemResponse] = []

    for pull_request, repository in rows:
        account = accounts_by_user_id.get(repository.owner_id)
        comments: list[dict] = []
        if account is not None and account.access_token_encrypted:
            api_url = _resolve_account_api_url(db=db, account=account)
            try:
                client = GitHubClient(base_url=api_url, personal_access_token=account.access_token_encrypted)
                comments = await client.list_pull_request_review_comments(repository.full_name, pull_request.number)
            except (GitHubIntegrationError, httpx.HTTPError):
                comments = []

        pr_status = "RESOLVED" if pull_request.state == PullRequestState.MERGED else "OPEN"
        latest_review = db.scalar(
            select(CodeReview)
            .where(CodeReview.pull_request_id == pull_request.id, CodeReview.status.in_([ReviewStatus.COMPLETED, ReviewStatus.PARTIAL]))
            .order_by(CodeReview.created_at.desc())
            .limit(1)
        )
        ai_findings = (
            db.scalars(
                select(ReviewFinding)
                .where(ReviewFinding.code_review_id == latest_review.id)
                .order_by(ReviewFinding.created_at.desc())
            ).all()
            if latest_review is not None
            else []
        )
        for finding in ai_findings:
            items.append(
                CodeReviewFindingItemResponse(
                    id=f"ai:{finding.id}",
                    pull_request_id=str(pull_request.id),
                    repository=repository.full_name.split("/")[-1],
                    repository_full_name=repository.full_name,
                    pull_request_number=pull_request.number,
                    pull_request_title=pull_request.title,
                    file_path=finding.file_path,
                    line=finding.line_number,
                    title=finding.title,
                    description=finding.description,
                    source="AI",
                    author=None,
                    severity=finding.severity.value.upper(),
                    status=pr_status,
                    updated_at=_to_utc_iso(finding.updated_at),
                )
            )

        for comment in comments:
            file_path = str(comment.get("path") or "")
            body = str(comment.get("body") or "").strip()
            if not file_path or not body:
                continue
            line_value = comment.get("line") or comment.get("original_line")
            author = str(comment.get("user", {}).get("login") or "unknown")
            items.append(
                CodeReviewFindingItemResponse(
                    id=f"pr-comment:{comment.get('id', '')}",
                    pull_request_id=str(pull_request.id),
                    repository=repository.full_name.split("/")[-1],
                    repository_full_name=repository.full_name,
                    pull_request_number=pull_request.number,
                    pull_request_title=pull_request.title,
                    file_path=file_path,
                    line=int(line_value) if line_value is not None else None,
                    title=body.splitlines()[0][:180],
                    description=body,
                    source="PR_COMMENT",
                    author=author,
                    severity="SUGGESTION",
                    status=pr_status,
                    updated_at=str(comment.get("created_at") or _to_utc_iso(pull_request.updated_at)),
                )
            )

    items.sort(key=lambda finding: finding.updated_at, reverse=True)
    return CodeReviewFindingsResponse(items=items)


@router.get(
    "/{review_id}/execution",
    response_model=ReviewExecutionDetail,
    description=(
        "Return the pinned workflow, current node results, and one chronological event page. "
        "Use events_next_cursor to load older events; events_limit is between 1 and 500."
    ),
)
def get_code_review_execution(
    review_id: uuid.UUID,
    attempt: int | None = Query(default=None, ge=1),
    events_limit: int = Query(default=100, ge=1, le=500),
    events_cursor: str | None = Query(default=None, max_length=200),
    db: Session = Depends(get_db),
) -> ReviewExecutionDetail:
    row = db.execute(
        select(CodeReview, PullRequest)
        .join(PullRequest, PullRequest.id == CodeReview.pull_request_id)
        .where(CodeReview.id == review_id)
    ).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Code review not found")
    review, pull_request = row
    execution_query = select(ReviewExecution).where(ReviewExecution.code_review_id == review.id)
    if attempt is not None:
        execution_query = execution_query.where(ReviewExecution.attempt == attempt)
    execution = db.scalar(execution_query.order_by(ReviewExecution.attempt.desc()).limit(1))
    if execution is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review execution not found")

    workflow = get_default_review_workflow()
    if execution.workflow_id != workflow.workflow_id or execution.workflow_version != workflow.version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Workflow definition {execution.workflow_id}@{execution.workflow_version} is unavailable",
        )

    summary = ReviewExecutionSummary(
        execution_id=str(execution.id),
        workflow_id=execution.workflow_id,
        workflow_version=execution.workflow_version,
        pull_request_id=str(review.pull_request_id),
        pull_request_number=pull_request.number,
        pull_request_title=pull_request.title,
        head_sha=pull_request.head_sha,
        model=review.llm_model,
        trace_id=execution.trace_id,
        trace_url=_langfuse_trace_url(execution.trace_id),
        status=ReviewExecutionStatus(execution.status),
        started_at=execution.started_at,
        completed_at=execution.completed_at,
        duration_ms=execution.duration_ms,
        token_usage=execution.token_usage,
        finding_count=execution.finding_count,
        error_message=execution.error_message,
        updated_at=execution.updated_at,
    )
    steps = db.scalars(
        select(ReviewExecutionStep)
        .where(ReviewExecutionStep.execution_id == execution.id)
    ).all()
    node_order = {node.id: index for index, node in enumerate(workflow.nodes)}
    steps.sort(key=lambda step: node_order.get(step.node_id, len(node_order)))
    events_query = select(ReviewExecutionEventRecord).where(
        ReviewExecutionEventRecord.execution_id == execution.id
    )
    if events_cursor:
        cursor_time, cursor_id = _decode_execution_event_cursor(events_cursor)
        events_query = events_query.where(or_(
            ReviewExecutionEventRecord.occurred_at < cursor_time,
            and_(
                ReviewExecutionEventRecord.occurred_at == cursor_time,
                ReviewExecutionEventRecord.id < cursor_id,
            ),
        ))
    fetched_events = db.scalars(
        events_query
        .order_by(ReviewExecutionEventRecord.occurred_at.desc(), ReviewExecutionEventRecord.id.desc())
        .limit(events_limit + 1)
    ).all()
    has_more_events = len(fetched_events) > events_limit
    page_events = fetched_events[:events_limit]
    next_events_cursor = _encode_execution_event_cursor(page_events[-1]) if has_more_events and page_events else None
    page_events.reverse()
    return ReviewExecutionDetail(
        execution=summary,
        workflow=workflow,
        node_results=[ReviewNodeResult(
            execution_id=str(execution.id),
            node_id=step.node_id,
            status=ReviewNodeStatus(step.status),
            attempt=execution.attempt,
            started_at=step.started_at,
            completed_at=step.completed_at,
            duration_ms=step.duration_ms,
            token_usage=step.token_usage,
            summary=step.summary,
            error_message=step.error_message,
            not_applicable_reason=step.not_applicable_reason,
        ) for step in steps],
        events=[ReviewExecutionEvent(
            event_id=str(event.id),
            execution_id=str(execution.id),
            node_id=event.node_id,
            event_type=event.event_type,
            occurred_at=event.occurred_at,
            level=event.level,
            message=event.message[:1200],
            message_truncated=len(event.message) > 1200,
            attempt=event.attempt,
            metadata=event.event_metadata,
        ) for event in page_events],
        events_next_cursor=next_events_cursor,
    )


def _encode_execution_event_cursor(event: ReviewExecutionEventRecord) -> str:
    value = f"{event.occurred_at.isoformat()}|{event.id}"
    return base64.urlsafe_b64encode(value.encode("utf-8")).decode("ascii").rstrip("=")


def _decode_execution_event_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        occurred_at, event_id = base64.urlsafe_b64decode(padded).decode("utf-8").split("|", 1)
        timestamp = datetime.fromisoformat(occurred_at.replace("Z", "+00:00"))
        if timestamp.tzinfo is None:
            timestamp = timestamp.replace(tzinfo=UTC)
        return timestamp, uuid.UUID(event_id)
    except (ValueError, UnicodeDecodeError, binascii.Error) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid execution event cursor") from exc


def _langfuse_trace_url(trace_id: str | None) -> str | None:
    if not trace_id:
        return None
    host = (os.getenv("LANGFUSE_HOST") or os.getenv("LANGFUSE_BASE_URL") or "").strip().rstrip("/")
    project_id = os.getenv("LANGFUSE_PUBLIC_KEY", "").strip()
    if not host or not project_id:
        return None
    return f"{host}/project/{quote(project_id, safe='')}/traces?peek={quote(trace_id, safe='')}"


@router.get("/pull-requests/{pull_request_id}/changes", response_model=PullRequestChangeDetailResponse)
async def get_pull_request_changes(
    pull_request_id: str,
    file_path: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> PullRequestChangeDetailResponse:
    row = db.execute(
        select(PullRequest, Repository)
        .join(Repository, Repository.id == PullRequest.repository_id)
        .where(PullRequest.id == pull_request_id)
    ).first()

    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pull request not found")

    pull_request, repository = row
    account = db.scalar(
        select(GitHubAccount).where(
            GitHubAccount.user_id == repository.owner_id,
            GitHubAccount.provider == "github",
        )
    )

    if account is None or not account.access_token_encrypted:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing GitHub account token")

    api_url = _resolve_account_api_url(db=db, account=account)

    try:
        client = GitHubClient(base_url=api_url, personal_access_token=account.access_token_encrypted)
        files = await client.list_pull_request_files(repository.full_name, pull_request.number)
        comments = await client.list_pull_request_review_comments(repository.full_name, pull_request.number)
    except GitHubIntegrationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    comments_by_path: dict[str, list[dict]] = {}
    for comment in comments:
        path = str(comment.get("path") or "")
        if not path:
            continue
        comments_by_path.setdefault(path, []).append(comment)

    normalized_filter = file_path.strip() if file_path else None
    file_items: list[PullRequestFileChangeResponse] = []

    latest_review = db.scalar(
        select(CodeReview)
        .where(CodeReview.pull_request_id == pull_request.id, CodeReview.status.in_([ReviewStatus.COMPLETED, ReviewStatus.PARTIAL]))
        .order_by(CodeReview.created_at.desc())
        .limit(1)
    )
    ai_findings_by_path: dict[str, list[ReviewFinding]] = {}
    if latest_review is not None:
        for finding in db.scalars(
            select(ReviewFinding).where(ReviewFinding.code_review_id == latest_review.id)
        ).all():
            ai_findings_by_path.setdefault(finding.file_path, []).append(finding)

    for file_item in files:
        current_path = str(file_item.get("filename") or "")
        if not current_path:
            continue
        if normalized_filter and current_path != normalized_filter:
            continue

        raw_comments = comments_by_path.get(current_path, [])
        mapped_comments = [
            CodeReviewCommentItemResponse(
                id=str(comment.get("id") or ""),
                author=str(comment.get("user", {}).get("login") or "unknown"),
                body=str(comment.get("body") or ""),
                file_path=current_path,
                line=(
                    int(comment.get("line"))
                    if comment.get("line") is not None
                    else (
                        int(comment.get("original_line"))
                        if comment.get("original_line") is not None
                        else None
                    )
                ),
                created_at=str(comment.get("created_at") or ""),
                commit_sha=str(comment.get("commit_id") or comment.get("original_commit_id") or "") or None,
            )
            for comment in raw_comments
        ]

        file_items.append(
            PullRequestFileChangeResponse(
                file_path=current_path,
                patch=str(file_item.get("patch") or ""),
                comments=mapped_comments,
                ai_findings=[
                    CodeReviewInlineFindingResponse(
                        id=str(finding.id),
                        title=finding.title,
                        description=finding.description,
                        severity=finding.severity.value.upper(),
                        line=finding.line_number,
                        commit_sha=pull_request.head_sha,
                    )
                    for finding in ai_findings_by_path.get(current_path, [])
                ],
            )
        )

    return PullRequestChangeDetailResponse(
        pull_request_id=str(pull_request.id),
        repository=repository.full_name.split("/")[-1],
        repository_full_name=repository.full_name,
        pull_request_number=pull_request.number,
        pull_request_title=pull_request.title,
        review_commit_sha=pull_request.head_sha,
        files=file_items,
    )


def _resolve_account_api_url(db: Session, account: GitHubAccount) -> str:
    option = db.scalar(
        select(GitHubImportOption)
        .where(GitHubImportOption.github_account_id == account.id)
        .order_by(GitHubImportOption.updated_at.desc())
    )
    if option and option.github_api_url:
        return option.github_api_url

    return settings.github_api_url


def _to_utc_iso(value: datetime) -> str:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC).isoformat()
    return value.astimezone(UTC).isoformat()
