from mangum import Mangum

from main import app

# Vercel Python serverless entry point
# lifespan="off" because Vercel doesn't support ASGI lifespan events
handler = Mangum(app, lifespan="off")
