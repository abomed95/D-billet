"""
D-Billet API - Billetterie Djibouti
Main application entry point with full OpenAPI documentation
"""
import asyncio
import logging
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from starlette.middleware.cors import CORSMiddleware
import time

from routes import (
    auth_router,
    events_router,
    cart_router,
    tickets_router,
    transport_router,
    staff_router,
    organizer_router,
    admin_router,
    content_router,
    seo_router,
    setup_router,
    payments_router,
    partners_router,
)
from routes.transport_organizer import router as transport_organizer_router
from config import (
    AUTO_SEED_DEMO_DATA,
    BACKEND_CORS_ORIGINS,
    CANONICAL_HOST,
    CONTENT_SECURITY_POLICY,
    ENABLE_GZIP,
    FRONTEND_BUILD_DIR,
    GZIP_COMPRESS_LEVEL,
    GZIP_MINIMUM_SIZE,
    SERVE_FRONTEND,
    UPLOAD_DIR,
    IS_PRODUCTION,
)
from services import seed_demo_data, ensure_indexes_in_background
from canonical import CanonicalHostMiddleware
from compression import SelectiveGZipMiddleware
from spa import CachedStaticFiles, mount_spa

# Configure root logger (production-safe defaults)
logging.basicConfig(
    level=logging.INFO if IS_PRODUCTION else logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s - %(message)s",
)
logger = logging.getLogger(__name__)

# API Description for Swagger
API_DESCRIPTION = """
## D-Billet API - Plateforme de Billetterie Djibouti

### 🎫 Fonctionnalités principales:
- **Événements**: Création, gestion et vente de billets
- **Train**: Nagad, Holl-Holl, Ali Sabieh, et aller vers Dire Dawa
- **Ferry**: Réservation Djibouti ↔ Tadjoura/Obock avec véhicules

### 🔐 Authentification:
- Login par email/mot de passe
- Login par téléphone (sans OTP)
- Google OAuth 2.0 standard
- Session invitée pour achat rapide

### 👥 Rôles:
- **user**: Client standard
- **organizer**: Organisateur d'événements
- **ferry_organizer**: Organisateur transport ferry
- **train_organizer**: Organisateur transport train
- **admin**: Administrateur plateforme

### 📞 Contact:
- **Téléphone**: +253 77 69 48 12
- **Email**: contact@d-billet.com
"""

API_TAGS = [
    {"name": "Authentication", "description": "Connexion, inscription, sessions"},
    {"name": "Events", "description": "Gestion des événements"},
    {"name": "Cart", "description": "Panier et checkout"},
    {"name": "Payments", "description": "Paiement WaafiPay (Hosted Payment Page)"},
    {"name": "Tickets", "description": "Billets et scanner QR"},
    {"name": "Transport", "description": "Train et Ferry - Routes publiques"},
    {"name": "Transport Organizer", "description": "Dashboard organisateur transport"},
    {"name": "Staff", "description": "Gestion du personnel sécurité"},
    {"name": "Organizer", "description": "Dashboard organisateur événements"},
    {"name": "Admin", "description": "Administration plateforme"},
]

app = FastAPI(
    title="D-Billet API",
    description=API_DESCRIPTION,
    version="2.1.0",
    openapi_tags=API_TAGS,
    docs_url=None if IS_PRODUCTION else "/api/docs",
    redoc_url=None if IS_PRODUCTION else "/api/redoc",
    openapi_url=None if IS_PRODUCTION else "/api/openapi.json",
    contact={
        "name": "D-Billet Support",
        "email": "contact@d-billet.com",
    },
    license_info={
        "name": "Proprietary",
    }
)


# ============== MIDDLEWARE ==============

# Compression. Registered first, which makes it the INNERMOST middleware, and
# that placement matters: the two BaseHTTPMiddleware handlers below re-emit
# every response as a stream, and Starlette's gzip responder skips its
# minimum_size check on streamed bodies. Sitting closest to the router, this
# sees the original responses, so small payloads are left alone instead of
# being compressed into something slightly larger.
# Nginx does this on the Droplet, hence ENABLE_GZIP=false there.
if ENABLE_GZIP:
    app.add_middleware(
        SelectiveGZipMiddleware,
        minimum_size=GZIP_MINIMUM_SIZE,
        compresslevel=GZIP_COMPRESS_LEVEL,
    )


# CORS Middleware - restricted methods/headers in production
_ALLOWED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
_ALLOWED_HEADERS = [
    "Accept",
    "Accept-Language",
    "Content-Language",
    "Content-Type",
    "Authorization",
    "X-Requested-With",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=BACKEND_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=_ALLOWED_METHODS if IS_PRODUCTION else ["*"],
    allow_headers=_ALLOWED_HEADERS if IS_PRODUCTION else ["*"],
    expose_headers=["X-Process-Time"],
    max_age=86400,
)


# Security headers middleware (defense in depth on top of Nginx)
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "geolocation=(), microphone=(), camera=(self)")
    # Nginx sets the CSP on the Droplet; when this container also serves the
    # frontend (Cloud Run) there is no Nginx, so the app sets it itself.
    if SERVE_FRONTEND and CONTENT_SECURITY_POLICY:
        response.headers.setdefault("Content-Security-Policy", CONTENT_SECURITY_POLICY)
    if IS_PRODUCTION:
        response.headers.setdefault(
            "Strict-Transport-Security",
            "max-age=31536000; includeSubDomains",
        )
    return response


# Request timing middleware
@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    start_time = time.time()
    response = await call_next(request)
    process_time = time.time() - start_time
    response.headers["X-Process-Time"] = str(round(process_time * 1000, 2)) + "ms"
    return response


# Canonical host redirect (`www.` -> bare domain). Added last, which makes it
# the OUTERMOST middleware: a `www.` request is answered before anything else
# runs. Off when CANONICAL_HOST is empty.
if CANONICAL_HOST:
    app.add_middleware(CanonicalHostMiddleware, canonical_host=CANONICAL_HOST)


# Global error handler - never leak internals in production
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception(
        "Unhandled exception on %s %s",
        request.method,
        request.url.path,
    )
    payload = {"detail": "Une erreur interne s'est produite"}
    if not IS_PRODUCTION:
        payload["error"] = str(exc)
        payload["type"] = exc.__class__.__name__
    return JSONResponse(status_code=500, content=payload)


# ============== STATIC FILES ==============

# Upload filenames are UUIDs, so their content never changes: cache them
# like Nginx did on the Droplet (30 days, immutable).
app.mount(
    "/uploads",
    CachedStaticFiles(
        directory=str(UPLOAD_DIR),
        cache_control="public, max-age=2592000, immutable",
    ),
    name="uploads",
)


# ============== ROUTERS ==============

app.include_router(auth_router, prefix="/api")
app.include_router(events_router, prefix="/api")
app.include_router(cart_router, prefix="/api")
app.include_router(tickets_router, prefix="/api")
app.include_router(transport_router, prefix="/api")
app.include_router(staff_router, prefix="/api")
app.include_router(organizer_router, prefix="/api")
app.include_router(admin_router, prefix="/api")
app.include_router(content_router, prefix="/api")
app.include_router(transport_organizer_router, prefix="/api")
app.include_router(seo_router, prefix="/api")
app.include_router(setup_router, prefix="/api")
app.include_router(payments_router, prefix="/api")
app.include_router(partners_router, prefix="/api")


# Background bootstrap task, kept referenced so it is not garbage-collected
# mid-run and can be cancelled on shutdown.
_bootstrap_task: asyncio.Task | None = None


async def _bootstrap() -> None:
    """Create indexes, then seed demo data (development only)."""
    await ensure_indexes_in_background()

    if AUTO_SEED_DEMO_DATA:
        try:
            await seed_demo_data()
            logger.info("Demo accounts ensured successfully")
        except Exception as exc:
            logger.warning(
                "Demo seed skipped because MongoDB is unreachable or not ready: %s",
                exc,
            )


@app.on_event("startup")
async def on_startup():
    """
    Start the bootstrap routine without waiting for it.

    Awaiting it here held the server closed until MongoDB answered: with the
    database unreachable that took minutes, long enough for Cloud Run to
    answer 5xx while the instance was still starting.
    """
    global _bootstrap_task
    _bootstrap_task = asyncio.create_task(_bootstrap())


@app.on_event("shutdown")
async def on_shutdown():
    if _bootstrap_task and not _bootstrap_task.done():
        _bootstrap_task.cancel()


# ============== ROOT ENDPOINTS ==============

@app.api_route(
    "/",
    methods=["GET", "HEAD"],
    tags=["Health"],
    include_in_schema=not SERVE_FRONTEND,
)
async def root():
    """API root. Serves the React shell when this container hosts the frontend."""
    if SERVE_FRONTEND:
        return FileResponse(
            FRONTEND_BUILD_DIR / "index.html",
            headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
        )
    return {
        "name": "D-Billet API",
        "version": "2.1.0",
        "description": "Plateforme de billetterie Djibouti",
        "docs": "/api/docs",
        "contact": {
            "phone": "+253 77 69 48 12",
            "email": "contact@d-billet.com"
        }
    }


@app.api_route("/health", methods=["GET", "HEAD"], tags=["Health"])
async def health_check():
    """Health check endpoint. Kept out of search results via X-Robots-Tag."""
    return JSONResponse(
        {"status": "healthy", "service": "D-Billet API", "version": "2.1.0"},
        headers={"X-Robots-Tag": "noindex"},
    )


@app.get("/api", tags=["Health"])
async def api_info():
    """API information"""
    return {
        "name": "D-Billet API",
        "version": "2.1.0",
        "endpoints": {
            "docs": "/api/docs",
            "redoc": "/api/redoc",
            "openapi": "/api/openapi.json"
        }
    }


# ============== FRONTEND (single-container deployments only) ==============
# Registered last: the catch-all matches every path and must stay behind the
# API routers, /health and the /uploads mount.
if SERVE_FRONTEND:
    logger.info("Serving frontend build from %s", FRONTEND_BUILD_DIR)
    mount_spa(app, FRONTEND_BUILD_DIR)
