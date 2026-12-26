"""JobTrail sidecar — thin FastAPI wrapper around python-jobspy.

Responsibilities:
- Expose POST /search that runs jobspy.scrape_jobs(...) and returns JSON.
- Expose POST /linkedin/description to read one job's description on demand.
- Cache identical queries for JOBSPY_CACHE_TTL seconds (default 600) to avoid
  hammering LinkedIn, per python-jobspy's rate-limit notes.
- Forward optional proxies from the JOBSPY_PROXIES env var (comma-separated)
  so heavy users can rotate IPs.

Kept intentionally small. The NestJS backend does all CRUD/business logic.
"""

import logging
import math
import os
import time
from typing import List, Optional
from urllib.parse import urlparse

from bs4 import BeautifulSoup
from cachetools import TTLCache
from fastapi import FastAPI, HTTPException
from jobspy import scrape_jobs
from jobspy.linkedin.constant import headers as linkedin_headers
from jobspy.model import DescriptionFormat
from jobspy.util import RequestsRotating, check_status, description_fields
from pydantic import BaseModel, Field

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("jobtrail-jobspy")

CACHE_TTL = int(os.environ.get("JOBSPY_CACHE_TTL", "600"))
PROXIES_RAW = os.environ.get("JOBSPY_PROXIES", "").strip()
PROXIES: Optional[List[str]] = (
    [p.strip() for p in PROXIES_RAW.split(",") if p.strip()] if PROXIES_RAW else None
)

# JobTrail and JobSpy spell this site differently. JobSpy rejects unknown names, which
# fails the whole search (every site in it), so translate on the way in and back out.
_TO_JOBSPY_SITE = {"ziprecruiter": "zip_recruiter"}
_FROM_JOBSPY_SITE = {v: k for k, v in _TO_JOBSPY_SITE.items()}

# maxsize chosen to comfortably hold a few dozen recent searches in memory.
_cache: TTLCache = TTLCache(maxsize=128, ttl=CACHE_TTL)


class SearchRequest(BaseModel):
    # Bounds are defense-in-depth: the backend already validates, but if this
    # sidecar port were ever reachable, an unbounded results_wanted would let a
    # caller drive endless upstream scraping (resource burn + IP ban).
    site_name: List[str] = Field(default_factory=lambda: ["linkedin", "indeed"])
    search_term: str = Field(..., max_length=1000)
    location: Optional[str] = Field(default=None, max_length=1000)
    results_wanted: int = Field(default=25, ge=1, le=200)
    # Skip the first N results — used by the frontend's "Load more" pagination so a single
    # logical search can pull pages 0, 25, 50, … without rerunning everything from scratch.
    offset: int = Field(default=0, ge=0)
    hours_old: Optional[int] = Field(default=None, ge=1)
    is_remote: Optional[bool] = None
    job_type: Optional[str] = None  # "fulltime" | "parttime" | "contract" | "internship"


class JobResult(BaseModel):
    site: str
    id: str
    title: Optional[str] = None
    company: Optional[str] = None
    location: Optional[str] = None
    job_url: Optional[str] = None
    description: Optional[str] = None
    is_remote: Optional[bool] = None
    min_amount: Optional[float] = None
    max_amount: Optional[float] = None
    currency: Optional[str] = None
    date_posted: Optional[str] = None
    job_type: Optional[str] = None


class SearchResponse(BaseModel):
    cached: bool
    count: int
    results: List[JobResult]


class DescriptionRequest(BaseModel):
    # Digits only: this goes into the URL path of an outbound request.
    job_id: str = Field(..., pattern=r"^[0-9]{1,20}$")


class DescriptionResponse(BaseModel):
    description: Optional[str] = None


# docs_url/redoc_url disabled: this is an internal sidecar, not a public API, so
# don't expose an interactive schema/endpoint explorer.
app = FastAPI(title="JobTrail JobSpy Sidecar", version="0.1.0", docs_url=None, redoc_url=None)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "cache_ttl": CACHE_TTL,
        "proxy_count": len(PROXIES) if PROXIES else 0,
    }


def _cache_key(req: SearchRequest) -> str:
    return "|".join(
        [
            ",".join(sorted(req.site_name)),
            req.search_term.lower().strip(),
            (req.location or "").lower().strip(),
            str(req.results_wanted),
            str(req.offset),
            str(req.hours_old),
            str(req.is_remote),
            str(req.job_type),
        ]
    )


def _clean(value):
    """Drop NaN / NaT / non-JSON-serializable values."""
    if value is None:
        return None
    try:
        if isinstance(value, float) and math.isnan(value):
            return None
    except TypeError:
        pass
    # pandas Timestamps -> ISO string
    iso = getattr(value, "isoformat", None)
    if callable(iso):
        try:
            return iso()
        except Exception:
            return str(value)
    return value


@app.post("/search", response_model=SearchResponse)
def search(req: SearchRequest):
    key = _cache_key(req)
    if key in _cache:
        logger.info("cache hit: %s", key)
        return SearchResponse(cached=True, **_cache[key])

    try:
        df = scrape_jobs(
            site_name=[_TO_JOBSPY_SITE.get(s, s) for s in req.site_name],
            search_term=req.search_term,
            location=req.location,
            results_wanted=req.results_wanted,
            offset=req.offset,
            hours_old=req.hours_old,
            is_remote=bool(req.is_remote),  # JobSpy rejects None
            job_type=req.job_type,
            proxies=PROXIES,
        )
    except Exception as exc:  # noqa: BLE001
        # Log full detail server-side, but don't echo the raw exception to the caller:
        # jobspy/requests errors can embed the configured proxy URL (incl. credentials).
        logger.exception("scrape_jobs failed")
        raise HTTPException(status_code=502, detail="upstream scrape failed") from exc

    results: List[JobResult] = []
    if df is not None and len(df) > 0:
        for _, row in df.iterrows():
            site = _clean(row.get("site")) or "unknown"
            site = _FROM_JOBSPY_SITE.get(site, site)
            external_id = _clean(row.get("id")) or _clean(row.get("job_url")) or ""
            results.append(
                JobResult(
                    site=str(site),
                    id=str(external_id),
                    title=_clean(row.get("title")),
                    company=_clean(row.get("company")),
                    location=_clean(row.get("location")),
                    job_url=_clean(row.get("job_url")),
                    description=_clean(row.get("description")),
                    is_remote=_clean(row.get("is_remote")),
                    min_amount=_clean(row.get("min_amount")),
                    max_amount=_clean(row.get("max_amount")),
                    currency=_clean(row.get("currency")),
                    date_posted=_clean(row.get("date_posted")),
                    job_type=_clean(row.get("job_type")),
                )
            )

    payload = {"count": len(results), "results": [r.model_dump() for r in results]}
    _cache[key] = payload
    return SearchResponse(cached=False, **payload)


def _fetch_linkedin_description(job_id: str) -> Optional[str]:
    session = RequestsRotating(PROXIES, clear_cookies=True)
    session.headers.update(linkedin_headers)
    url = f"https://www.linkedin.com/jobs/view/{job_id}"
    # The two timeouts plus the pause stay under the backend's 15s limit for this call.
    response = session.get(url, timeout=6)
    if response.status_code == 429:  # often a brief block; try once more
        time.sleep(2)
        response = session.get(url, timeout=6)
    check_status(response)
    # Expired jobs and login walls redirect elsewhere; don't scrape those pages.
    path = urlparse(response.url).path
    if not path.startswith("/jobs/view/"):
        raise ValueError(f"redirected to {path}")
    soup = BeautifulSoup(response.text, "html.parser")
    div = soup.find("div", class_="show-more-less-html__markup")
    if div is None:
        return None
    return description_fields(div.decode_contents(), DescriptionFormat.MARKDOWN)["description"]


@app.post("/linkedin/description", response_model=DescriptionResponse)
def linkedin_description(req: DescriptionRequest):
    """LinkedIn search results carry no description. Reading it costs one request per
    job, so the backend asks only for jobs the user saves, not for every result."""
    try:
        return DescriptionResponse(description=_fetch_linkedin_description(req.job_id))
    except Exception as exc:  # noqa: BLE001
        # Same as /search: the raw error can embed proxy credentials.
        logger.exception("linkedin description fetch failed")
        raise HTTPException(status_code=502, detail="upstream fetch failed") from exc
