import logging

from fastapi import APIRouter

from app.schemas.common import HealthResponse

logger = logging.getLogger(__name__)

router = APIRouter()


@router.get("", response_model=HealthResponse, summary="Health check")
async def health_check() -> HealthResponse:
    logger.debug("Health check called")
    return HealthResponse(status="ok")
