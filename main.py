"""
TUNE-UP — FastAPI entry point
=============================
Startup flow:
  1. lifespan() runs before the first request
  2. Tables are created (CREATE TABLE IF NOT EXISTS)
  3. seed_songs() runs in background — API is ready immediately,
     songs populate while the server is already accepting requests
  4. yield — server handles requests
  5. (shutdown) nothing to clean up
"""

import asyncio
import logging
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.logging import configure_logging
from app.db.session import engine, AsyncSessionLocal
from app.db.base import Base

logger = logging.getLogger(__name__)


async def _create_tables() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def _seed_in_background() -> None:
    """Run song seeding without blocking API startup."""
    from app.db.seed import seed_songs
    try:
        async with AsyncSessionLocal() as session:
            await seed_songs(session)
    except Exception:
        logger.exception("Background seed failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    await _create_tables()
    asyncio.create_task(_seed_in_background())
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        openapi_url=f"{settings.api_prefix}/openapi.json",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,   # must be False when allow_origins=["*"]
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(api_router, prefix=settings.api_prefix)
    return app


app = create_app()


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host=settings.host,
        port=settings.port,
        reload=settings.debug,
    )
