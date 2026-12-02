"""A malformed monitor URL must not stop the check round for every other monitor."""
import asyncio
from types import SimpleNamespace

from app.monitor import check_websites
from app.routes.websites import is_valid_monitor_url


def test_check_marks_malformed_url_down_instead_of_raising():
    website = SimpleNamespace(id=1, url="https://exa\tmple.com")

    result = asyncio.run(check_websites(website))

    assert result["uptime"] == 0


def test_url_with_pasted_tab_is_rejected():
    assert is_valid_monitor_url("https://httpbin.org/status/200\t") is False


def test_url_without_http_scheme_is_rejected():
    assert is_valid_monitor_url("ftp://example.com") is False


def test_url_without_host_is_rejected():
    assert is_valid_monitor_url("https://") is False


def test_plain_https_url_is_accepted():
    assert is_valid_monitor_url("https://httpbin.org/status/200") is True
