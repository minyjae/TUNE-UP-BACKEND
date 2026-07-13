from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

# Single engine shared across the whole process.
# echo=True prints all SQL to stdout when DEBUG=true (useful for development).
engine = create_async_engine(settings.database_url, echo=settings.debug)

# Session factory — expire_on_commit=False keeps ORM objects usable after commit.
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)
