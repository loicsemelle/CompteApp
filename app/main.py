from contextlib import asynccontextmanager
import os

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.db import add_log, init_db
from app.routers import (
    accounts,
    backends,
    budgets,
    loans,
    logs,
    pfm,
    savings,
    settings,
    stats,
    sync,
    transactions,
)
from app.scheduler import start_scheduler, stop_scheduler


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    start_scheduler()
    add_log("INFO", "Le serveur de gestion de comptes a démarré.")
    try:
        yield
    finally:
        stop_scheduler()


app = FastAPI(title="CompteApp - Gestion de Finances Personnelles", lifespan=lifespan)

# Register API routers
app.include_router(sync.router)
app.include_router(backends.router)
app.include_router(settings.router)
app.include_router(accounts.router)
app.include_router(budgets.router)
app.include_router(transactions.router)
app.include_router(savings.router)
app.include_router(loans.router)
app.include_router(stats.router)
app.include_router(pfm.router)
app.include_router(logs.router)

# Serve Frontend static files (prefer built React frontend/dist, fallback to legacy app/static)
project_root = os.path.dirname(os.path.dirname(__file__))
frontend_dist_dir = os.path.join(project_root, "frontend", "dist")
static_dir = os.path.join(os.path.dirname(__file__), "static")

if os.path.exists(os.path.join(frontend_dist_dir, "index.html")):
    assets_dir = os.path.join(frontend_dist_dir, "assets")
    if os.path.exists(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/")
    def read_index():
        return FileResponse(os.path.join(frontend_dist_dir, "index.html"))
elif os.path.exists(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")

    @app.get("/")
    def read_index():
        return FileResponse(os.path.join(static_dir, "index.html"))
else:
    @app.get("/")
    def read_index():
        return {"message": "Server is running, but frontend assets are missing."}


if __name__ == "__main__":
    import uvicorn

    cfg = get_settings()
    uvicorn.run(app, host=cfg.host, port=cfg.port)
