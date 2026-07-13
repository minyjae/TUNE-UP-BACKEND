from pydantic import BaseModel, Field


class ResolveUrisRequest(BaseModel):
    song_ids: list[int] = Field(min_length=1, max_length=100)


class ResolveUrisResult(BaseModel):
    uris: list[str]
    not_found: list[str]
