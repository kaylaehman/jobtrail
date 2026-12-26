"""Contract tests for the JobSpy adapter. Run: python -m pytest test_main.py

scrape_jobs is stubbed (no network), but the arguments are checked against
JobSpy's own Site enum so a naming mismatch fails here instead of in production.
"""

from types import SimpleNamespace

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from jobspy.model import Site

import main


@pytest.fixture
def calls(monkeypatch):
    captured = []

    def fake_scrape_jobs(**kwargs):
        captured.append(kwargs)
        return pd.DataFrame(
            [{"site": s, "id": f"{s}-1", "title": "Analyst"} for s in kwargs["site_name"]]
        )

    monkeypatch.setattr(main, "scrape_jobs", fake_scrape_jobs)
    main._cache.clear()
    return captured


def search(**body):
    return TestClient(main.app).post("/search", json={"search_term": "analyst", **body})


def test_every_jobtrail_site_is_known_to_jobspy_and_round_trips(calls):
    # Mirrors DISCOVER_SITES in backend/src/discover/dto/discover.dto.ts.
    sites = ["linkedin", "indeed", "glassdoor", "google", "ziprecruiter"]
    res = search(site_name=sites)
    assert res.status_code == 200
    assert set(calls[0]["site_name"]) <= {s.value for s in Site}
    assert [r["site"] for r in res.json()["results"]] == sites


def test_omitted_is_remote_is_sent_as_false(calls):
    assert search(site_name=["indeed"]).status_code == 200
    assert calls[0]["is_remote"] is False


def linkedin_page(monkeypatch, html="", url="https://www.linkedin.com/jobs/view/123", status=200):
    requested = []

    def fake_get(self, target, **kwargs):
        requested.append((target, kwargs))
        return SimpleNamespace(status_code=status, url=url, text=html)

    monkeypatch.setattr(main.RequestsRotating, "get", fake_get)
    monkeypatch.setattr(main.time, "sleep", lambda _seconds: None)
    return requested


def describe(job_id="123"):
    return TestClient(main.app).post("/linkedin/description", json={"job_id": job_id})


def test_linkedin_description_is_returned_as_markdown(monkeypatch):
    html = '<div class="show-more-less-html__markup"><p>Use <strong>SQL</strong></p></div>'
    requested = linkedin_page(monkeypatch, html)
    res = describe()
    assert res.status_code == 200
    assert res.json() == {"description": "Use **SQL**"}
    assert requested == [("https://www.linkedin.com/jobs/view/123", {"timeout": 6})]


def test_linkedin_page_without_a_description_returns_null(monkeypatch):
    linkedin_page(monkeypatch, "<p>nothing here</p>")
    assert describe().json() == {"description": None}


@pytest.mark.parametrize(
    "page", [{"status": 429}, {"url": "https://www.linkedin.com/authwall"}]
)
def test_blocked_linkedin_page_is_a_generic_502(monkeypatch, page):
    requested = linkedin_page(monkeypatch, **page)
    res = describe()
    assert len(requested) == (2 if page.get("status") == 429 else 1)
    assert res.status_code == 502
    assert res.json() == {"detail": "upstream fetch failed"}


def test_linkedin_job_id_must_be_numeric(monkeypatch):
    requested = linkedin_page(monkeypatch)
    assert describe("../../feed").status_code == 422
    assert requested == []
