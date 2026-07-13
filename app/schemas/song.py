from pydantic import BaseModel, ConfigDict, Field, model_validator
from typing import Annotated


class SongRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    deezer_id: int
    title: str
    artist: str
    bpm: int | None
    genre: str
    duration_seconds: int
    preview_url: str | None
    cover_url: str | None


class RecommendQuery(BaseModel):
    bpm_min: Annotated[int | None, Field(default=None, ge=40, le=250, description="BPM ต่ำสุด")]
    bpm_max: Annotated[int | None, Field(default=None, ge=40, le=250, description="BPM สูงสุด")]
    genre: str | None = Field(default=None, description="genre เช่น hip-hop, rock, electronic, pop, edm, kpop")
    artists: str | None = Field(default=None, description="ชื่อศิลปินคั่นด้วย comma เช่น 'BTS,BLACKPINK'")
    limit: Annotated[int, Field(default=20, ge=1, le=100, description="จำนวนเพลงสูงสุด")]

    @model_validator(mode="after")
    def check_bpm_range(self) -> "RecommendQuery":
        if self.bpm_min is not None and self.bpm_max is not None:
            if self.bpm_min > self.bpm_max:
                raise ValueError("bpm_min ต้องน้อยกว่าหรือเท่ากับ bpm_max")
        return self


class RecommendResponse(BaseModel):
    total: int
    songs: list[SongRead]
