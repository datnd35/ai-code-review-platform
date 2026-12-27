from fastapi import APIRouter

from app.schemas.review_workflow import ReviewWorkflowDefinition
from app.services.review_workflow_definition import get_default_review_workflow

router = APIRouter(prefix="/review-workflows", tags=["review-workflows"])


@router.get("/default", response_model=ReviewWorkflowDefinition)
def read_default_review_workflow() -> ReviewWorkflowDefinition:
    """Return the versioned workflow topology used to describe current PR reviews."""
    return get_default_review_workflow()
