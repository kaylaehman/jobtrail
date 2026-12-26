"""Contract tests for the JobSpy adapter. Run: python -m pytest test_main.py

scrape_jobs is stubbed (no network), but the arguments are checked against
JobSpy's own Site enum so a naming mismatch fails here instead of in production.
"""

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
