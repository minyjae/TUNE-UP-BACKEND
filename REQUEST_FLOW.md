# FastAPI Request Flow

โครงสร้างของโปรเจกต์นี้แบ่งเป็น layer ที่ชัดเจน แต่ละ request ที่เข้ามาจาก frontend จะไหลผ่าน layer เหล่านี้ตามลำดับ

---

## Layer Overview

```
Frontend
   │
   ▼
[main.py]  →  CORS Middleware
   │
   ▼
[app/api/v1/router.py]  →  จับคู่ path กับ endpoint
   │
   ▼
[app/api/v1/endpoints/*.py]  →  business logic
   │
   ├──► [app/api/deps.py]       →  inject db session, auth
   ├──► [app/db/session.py]     →  เปิด connection
   ├──► [app/models/*.py]       →  ORM object
   ├──► [app/core/security.py]  →  JWT / password
   └──► [app/schemas/*.py]      →  validate + serialize
```

---

## 1. `main.py` — Entry Point

ทุก request เข้ามาที่นี่เป็นที่แรก

```python
def create_app() -> FastAPI:
    app = FastAPI(...)
    app.add_middleware(CORSMiddleware, ...)   # ① ตรวจ CORS ก่อนทุก request
    app.include_router(api_router, prefix="/api/v1")  # ② ส่งต่อไป router
    return app
```

**สิ่งที่เกิดขึ้น:**
- FastAPI รับ HTTP request
- `CORSMiddleware` ตรวจ `Origin` header — ถ้าไม่อยู่ใน `cors_origins` จาก `.env` จะ reject ทันที
- request ที่ผ่านส่งต่อไปยัง `api_router`

**Lifespan (ทำครั้งเดียวตอน startup):**
```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()   # ตั้ง log level
    await init_db()       # สร้างตารางใน DB (dev)
    yield
    # cleanup ตรงนี้ถ้าจำเป็น
```

---

## 2. `app/api/v1/router.py` — Route Dispatcher

รับ request ต่อจาก `main.py` แล้วส่งไปยัง endpoint ที่ถูกต้องตาม path

```python
api_router = APIRouter()

api_router.include_router(health.router, prefix="/health", tags=["health"])
api_router.include_router(auth.router,   prefix="/auth",   tags=["auth"])
```

**Path ที่ได้:**
| Method | Full Path | ไปที่ |
|---|---|---|
| GET | `/api/v1/health` | `health.router` |
| POST | `/api/v1/auth/register` | `auth.router` |
| POST | `/api/v1/auth/login` | `auth.router` |
| GET | `/api/v1/auth/me` | `auth.router` |

**การเพิ่ม feature ใหม่:** สร้างไฟล์ใน `endpoints/` แล้ว `include_router` ที่นี่บรรทัดเดียว

---

## 3. `app/api/v1/endpoints/` — Endpoint Logic

ที่นี่คือ "ประตูรับ request" แต่ละไฟล์รับผิดชอบ resource ของตัวเอง

### 3a. `health.py`

```
GET /api/v1/health
```

```python
@router.get("", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    return HealthResponse(status="ok")
```

Flow ที่สั้นที่สุด — ไม่ต้องแตะ DB หรือ auth ใดๆ ใช้สำหรับ load balancer หรือ uptime monitor ตรวจสอบว่า server ยังทำงานอยู่

---

### 3b. `auth.py` — POST /register

```
POST /api/v1/auth/register
Body: { "email": "user@example.com", "password": "secret" }
```

```
Request Body (JSON)
       │
       ▼
UserCreate schema  →  validate email format + ตรวจว่า field ครบ
       │
       ▼
get_db()  →  เปิด AsyncSession
       │
       ▼
SELECT users WHERE email = ?  →  ถ้ามีอยู่แล้ว → 409 Conflict
       │
       ▼
hash_password(body.password)  →  bcrypt hash
       │
       ▼
INSERT INTO users (email, hashed_password)
       │
       ▼
UserRead schema  →  serialize response (ไม่ส่ง hashed_password กลับ)
       │
       ▼
Response 201: { "id": 1, "email": "...", "is_active": true }
```

---

### 3c. `auth.py` — POST /login

```
POST /api/v1/auth/login
Body: form-data { username: "user@example.com", password: "secret" }
```

> ใช้ `OAuth2PasswordRequestForm` ซึ่ง spec กำหนดให้ส่งเป็น `form-data` ไม่ใช่ JSON
> field ชื่อ `username` แต่เราเก็บ email ไว้ใน field นั้น

```
form_data.username + form_data.password
       │
       ▼
SELECT users WHERE email = form_data.username
       │
       ├─ ไม่เจอ user → 401 Unauthorized
       ├─ verify_password() fail → 401 Unauthorized
       │
       ▼
create_access_token({ "sub": user.email })
       │
       ▼
Response 200: { "access_token": "<jwt>", "token_type": "bearer" }
```

---

### 3d. `auth.py` — GET /me

```
GET /api/v1/auth/me
Header: Authorization: Bearer <token>
```

```
Authorization header
       │
       ▼
oauth2_scheme  →  ดึง token string ออกมา
       │
       ▼
decode_access_token(token)  →  ถอด JWT → payload["sub"] = email
       │
       ├─ token หมดอายุ / ลายเซ็นผิด → 401 Unauthorized
       │
       ▼
SELECT users WHERE email = ?
       │
       ├─ ไม่เจอ user → 401 Unauthorized
       │
       ▼
UserRead schema  →  serialize
       │
       ▼
Response 200: { "id": 1, "email": "...", "is_active": true }
```

---

## 4. `app/api/deps.py` — Dependency Injection

ไฟล์นี้ไม่รับ request โดยตรง แต่ถูก inject เข้า endpoint ผ่าน `Depends()`

### `get_db()`

```python
async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session
```

- เปิด session ก่อน endpoint ทำงาน
- `yield` ส่ง session เข้า endpoint
- ปิด session อัตโนมัติหลัง endpoint return (แม้จะ raise exception)
- FastAPI จัดการ lifecycle ให้ ไม่ต้อง try/finally เอง

### `get_current_user()`

```python
async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
```

- `oauth2_scheme` ดึง token จาก `Authorization: Bearer` header
- ถอด JWT และ query user จาก DB
- คืน `User` object ให้ endpoint ใช้งานต่อ

**การใช้งานใน endpoint:**
```python
@router.get("/me")
async def get_me(current_user: User = Depends(get_current_user)) -> User:
    return current_user  # get_current_user ทำงานให้หมดแล้ว
```

---

## 5. `app/db/session.py` — Database Connection

```python
engine = create_async_engine(settings.database_url, echo=settings.debug)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)
```

- `engine` คือ connection pool — สร้างครั้งเดียวตอน startup ใช้ตลอด process
- `AsyncSessionLocal` คือ factory สำหรับสร้าง session ใหม่ต่อ request
- `echo=settings.debug` พิมพ์ SQL query ออก log เมื่อ `DEBUG=true`

**เปลี่ยน database:** แค่เปลี่ยน `DATABASE_URL` ใน `.env`
```bash
# Dev (SQLite ไม่ต้องติดตั้งอะไร)
DATABASE_URL=sqlite+aiosqlite:///./dev.db

# Prod (PostgreSQL)
DATABASE_URL=postgresql+asyncpg://user:password@localhost:5432/tuneup
```

---

## 6. `app/models/user.py` — ORM Model

```python
class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(unique=True, index=True)
    hashed_password: Mapped[str]
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
```

- `Mapped[T]` คือ SQLAlchemy 2.0 syntax — type-safe, IDE autocomplete ได้
- `server_default=func.now()` ให้ DB จัดการ timestamp เอง ไม่ใช้ Python time
- Model นี้คือ "พิมพ์เขียว" ของตาราง — `init_db()` อ่านจากนี้แล้วสร้างตาราง

---

## 7. `app/core/security.py` — JWT & Password

### Password

```python
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

hash_password("secret")          # → "$2b$12$..."  (bcrypt hash)
verify_password("secret", hash)  # → True / False
```

password ไม่เคยถูกเก็บตรงๆ — เก็บแค่ hash ใน DB

### JWT

```python
# สร้าง token
create_access_token({"sub": "user@example.com"})
# → "eyJhbGci..."  (JWT string)

# ถอด token
decode_access_token("eyJhbGci...")
# → {"sub": "user@example.com", "exp": 1234567890}
```

- token มีอายุตาม `ACCESS_TOKEN_EXPIRE_MINUTES` ใน `.env`
- ถ้า `secret_key` ผิดหรือ token ถูกแก้ไข → `jwt.PyJWTError` → 401

---

## 8. `app/schemas/` — Input Validation & Output Serialization

Pydantic schema ทำหน้าที่ **2 อย่าง** ในทิศทางตรงข้ามกัน

| ทิศทาง | Schema | หน้าที่ |
|---|---|---|
| ขาเข้า (request) | `UserCreate` | validate JSON body — ถ้า field ผิดหรือขาด → 422 Unprocessable Entity อัตโนมัติ |
| ขาออก (response) | `UserRead` | กรอง field ที่ไม่ควรส่งออก เช่น `hashed_password` ไม่อยู่ใน `UserRead` จึงไม่ถูกส่งกลับ |

```python
class UserCreate(BaseModel):
    email: EmailStr   # validate format อัตโนมัติ
    password: str

class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)  # รับ ORM object โดยตรง
    id: int
    email: str
    is_active: bool
    # hashed_password ไม่มีในนี้ → ไม่ถูก expose
```

---

## 9. `app/core/config.py` — Configuration

```python
settings = get_settings()  # อ่าน .env ครั้งเดียว (lru_cache)
```

ทุก layer ดึง config ผ่าน `settings` object เดียวกัน:

```python
settings.database_url     # → session.py ใช้ต่อ DB
settings.secret_key       # → security.py ใช้เซ็น JWT
settings.cors_origins     # → main.py ใช้ตั้ง CORS
settings.debug            # → logging + SQL echo
```

---

## Full Flow Diagram

```
Frontend
   │  HTTP Request
   ▼
┌─────────────────────────────────────────────┐
│ main.py                                     │
│  CORSMiddleware → ตรวจ Origin               │
│  FastAPI router → จับคู่ path              │
└───────────────────┬─────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────┐
│ app/api/v1/router.py                        │
│  /health → health.router                   │
│  /auth   → auth.router                     │
└───────────────────┬─────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────┐
│ app/api/v1/endpoints/auth.py                │
│  รับ request, เรียก dependency              │
│                                             │
│  Depends(get_db) ──────────────────────┐   │
│  Depends(get_current_user) ────────┐   │   │
└────────────────────────────────────┼───┼───┘
                                     │   │
              ┌──────────────────────┘   │
              ▼                          ▼
┌─────────────────────┐    ┌─────────────────────────┐
│ app/api/deps.py     │    │ app/db/session.py        │
│ get_current_user()  │    │ AsyncSessionLocal        │
│  decode JWT         │    │ engine (connection pool) │
│  query user         │    └─────────────────────────┘
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐    ┌─────────────────────────┐
│ app/core/security.py│    │ app/models/user.py       │
│ decode_access_token │    │ User ORM object          │
│ verify_password     │    └─────────────────────────┘
│ create_access_token │
└─────────────────────┘
           │
           ▼
┌─────────────────────────────────────────────┐
│ app/schemas/auth.py                         │
│  validate input / serialize output          │
└───────────────────┬─────────────────────────┘
                    │
                    ▼
               Frontend
             HTTP Response
```
