#!/usr/bin/env python3
"""Standalone MovieBox API client; see docs/moviebox-api.md for the source reference.

Requires Python 3.10+ and curl_cffi. The upstream service may change without notice;
use this client only where access is permitted. This module does not claim to bypass
DRM, authentication, paywalls, or other access controls.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import os
import random
import secrets
import sys
import time
import uuid
from typing import Any
from urllib.parse import parse_qsl, quote, urlencode, urlsplit

from curl_cffi import requests

HOSTS = (
    "https://api6.aoneroom.com",
    "https://api5.aoneroom.com",
    "https://api4.aoneroom.com",
    "https://api4sg.aoneroom.com",
    "https://api3.aoneroom.com",
    "https://api6sg.aoneroom.com",
    "https://api.inmoviebox.com",
)
RETRY_STATUS_CODES = {403, 406, 407, 429, 500, 502, 503, 504}
SIGNATURE_BODY_MAX_BYTES = 102_400
STOCK_CERT_SHA256 = "03d4b741632d136bc23e2de4c6adcdb7712f1980b619c183221801730bbd0410"
BUILD_TAG_SALT = "oneroom"
DEFAULT_SECRET = bytes.fromhex(
    "efa891974eecd3148df63aa611602defd101259ba521022c57ae0566bd8e"
)
ANDROID_VERSIONS = (
    ("9", "PQ3A.190605.03081104"),
    ("10", "QP1A.191005.007.A3"),
    ("11", "RP1A.200720.011"),
    ("12", "S1B.220414.015"),
    ("13", "TQ2A.230405.003"),
)
REDMI_DEVICES = (
    ("23078RKD5C", "Redmi"),
    ("2201117TY", "Redmi"),
    ("2201117TG", "Redmi"),
    ("22101316G", "Redmi"),
    ("21121210G", "Redmi"),
    ("M2012K11AG", "Redmi"),
    ("M2007J20CG", "Redmi"),
)
VERSION_CODES = (50020117, 50020118, 50020119, 50020120, 50020121)
NETWORK_TYPES = ("NETWORK_WIFI", "NETWORK_MOBILE")
TIMEZONES = (
    "Asia/Kolkata",
    "Asia/Shanghai",
    "Asia/Tokyo",
    "America/New_York",
    "Europe/London",
)
FORWARDED_IP_PREFIXES = (
    "103.241", "49.36", "117.195", "106.198", "122.162",
    "157.32", "182.70", "103.58", "27.60", "59.90",
)


class MovieBoxError(RuntimeError):
    """Base exception for this standalone client."""


class MovieBoxApiError(MovieBoxError):
    """A non-retryable HTTP response from an API host."""

    def __init__(self, status: int):
        self.status = status
        super().__init__(f"MovieBox API returned HTTP {status}")


class HostsExhausted(MovieBoxError):
    """All configured API hosts failed or returned an unusable response."""


class MovieBoxClient:
    """Small dict-returning client for the endpoints documented in moviebox-api.md."""

    def __init__(self, timeout: float = 12.0, impersonate: str = "chrome") -> None:
        self.timeout = timeout
        self.http = requests.Session(impersonate=impersonate)
        self.active_host_index = 0
        self._visitor_token: str | None = None
        self._visitor_created_at = 0
        self._visitor_expires_at: int | None = None
        self.user_agent, self.client_info = self._new_device_identity()
        prefix = random.choice(FORWARDED_IP_PREFIXES)
        self.forwarded_ip = f"{prefix}.{random.randrange(1, 254)}.{random.randrange(1, 254)}"

    @staticmethod
    def _new_device_identity() -> tuple[str, dict[str, Any]]:
        android, build = random.choice(ANDROID_VERSIONS)
        model, brand = random.choice(REDMI_DEVICES)
        version_code = random.choice(VERSION_CODES)
        network = random.choice(NETWORK_TYPES)
        timezone = random.choice(TIMEZONES)
        user_agent = (
            f"com.community.oneroom/{version_code} (Linux; U; Android {android}; "
            f"en_US; {model}; Build/{build}; Cronet/135.0.7012.3)"
        )
        info: dict[str, Any] = {
            "package_name": "com.community.oneroom",
            "version_name": "4.0.01.0813.03",
            "version_code": version_code,
            "os": "android",
            "os_version": android,
            "install_ch": "ps",
            "device_id": secrets.token_hex(16),
            "install_store": "ps",
            "gaid": str(uuid.uuid4()),
            "brand": brand,
            "model": model,
            "system_language": "en",
            "net": network,
            "region": "US",
            "timezone": timezone,
            "sp_code": "40401",
            "X-Play-Mode": "2",
        }
        return user_agent, info

    @staticmethod
    def _timestamp_ms() -> int:
        return int(time.time() * 1000)

    @staticmethod
    def _signing_secret() -> bytes:
        value = os.environ.get("MOVIEBOX_SIGNING_SECRET_HEX", "")
        if (
            value
            and len(value) % 2 == 0
            and all(char in "0123456789abcdefABCDEF" for char in value)
        ):
            return bytes.fromhex(value)
        return DEFAULT_SECRET

    @staticmethod
    def _certificate_fingerprint() -> str:
        value = os.environ.get("MOVIEBOX_CERT_SHA256", "")
        if len(value) == 64 and all(char in "0123456789abcdefABCDEF" for char in value):
            return value
        return STOCK_CERT_SHA256

    @staticmethod
    def _client_token(timestamp_ms: int) -> str:
        text = str(timestamp_ms)
        digest = hashlib.md5(text[::-1].encode("ascii")).hexdigest()
        return f"{text},{digest}"

    @staticmethod
    def _canonical_url(url: str) -> str:
        try:
            parsed = urlsplit(url)
            if not parsed.scheme or not parsed.netloc:
                return url
            path = parsed.path or "/"
            pairs = parse_qsl(parsed.query, keep_blank_values=True)
            grouped: dict[str, list[str]] = {}
            for key, value in pairs:
                grouped.setdefault(key, []).append(value)
            query = "&".join(
                f"{key}={value}"
                for key in sorted(grouped)
                for value in grouped[key]
            )
            return f"{path}?{query}" if query else path
        except (ValueError, UnicodeError):
            return url

    @classmethod
    def _canonical_string(
        cls,
        method: str,
        accept: str | None,
        content_type: str | None,
        url: str,
        body: str | None,
        timestamp_ms: int,
    ) -> str:
        if body is None:
            body_hash = ""
            body_length = ""
        else:
            body_bytes = body.encode("utf-8")
            body_length = str(len(body_bytes))
            body_hash = hashlib.md5(body_bytes[:SIGNATURE_BODY_MAX_BYTES]).hexdigest()
        return "\n".join(
            (
                method.upper(),
                accept or "",
                content_type or "",
                body_length,
                str(timestamp_ms),
                body_hash,
                cls._canonical_url(url),
            )
        )

    @classmethod
    def _signature(
        cls,
        method: str,
        url: str,
        body: str | None,
        timestamp_ms: int,
    ) -> str:
        canonical = cls._canonical_string(
            method,
            "application/json",
            "application/json",
            url,
            body,
            timestamp_ms,
        )
        mac = hmac.new(cls._signing_secret(), canonical.encode("utf-8"), hashlib.md5)
        encoded = base64.b64encode(mac.digest()).decode("ascii")
        return f"{timestamp_ms}|2|{encoded}"

    @classmethod
    def _build_tag(cls, timestamp_ms: int) -> str:
        random_part = random.randrange(0, 1000)
        stamp = f"{timestamp_ms // 1000}{timestamp_ms % 1000:03d}000{random_part}"
        digest = hashlib.md5(
            f"{cls._certificate_fingerprint()}{BUILD_TAG_SALT}{stamp}".encode("ascii")
        ).hexdigest()
        return f"{stamp}.{digest}"

    def _signed_headers(
        self, method: str, url: str, body: str | None, auth_token: str | None
    ) -> dict[str, str]:
        timestamp_ms = self._timestamp_ms()
        build_tag = self._build_tag(timestamp_ms)
        info = dict(self.client_info)
        info["X-Client-Build"] = build_tag
        headers = {
            "User-Agent": self.user_agent,
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Connection": "keep-alive",
            "x-client-token": self._client_token(timestamp_ms),
            "x-tr-signature": self._signature(method, url, body, timestamp_ms),
            "x-client-build": build_tag,
            "x-client-info": json.dumps(info, separators=(",", ":"), ensure_ascii=False),
            "x-client-status": "0",
            "x-forwarded-for": self.forwarded_ip,
        }
        if auth_token:
            headers["Authorization"] = f"Bearer {auth_token}"
        return headers

    @staticmethod
    def _dict_response(value: Any) -> dict[str, Any]:
        if isinstance(value, dict):
            return value
        if isinstance(value, list):
            return {"items": value}
        return {"value": value}

    @staticmethod
    def _jwt_claims(token: str) -> tuple[str | None, int | None]:
        pieces = token.split(".")
        if len(pieces) < 2:
            return None, None
        try:
            payload = pieces[1]
            payload += "=" * ((4 - len(payload) % 4) % 4)
            decoded = base64.urlsafe_b64decode(payload.encode("ascii"))
            claims = json.loads(decoded.decode("utf-8"))
        except (ValueError, UnicodeError, json.JSONDecodeError):
            return None, None
        if not isinstance(claims, dict):
            return None, None
        user_id = claims.get("userId", claims.get("uid", claims.get("sub")))
        if user_id is not None:
            user_id = str(user_id)
        exp = claims.get("exp")
        try:
            expiry = int(exp) if exp is not None else None
        except (TypeError, ValueError):
            expiry = None
        return user_id, expiry

    def _set_visitor_token(self, token: str, explicit_expiry: int | None = None) -> None:
        _, jwt_expiry = self._jwt_claims(token)
        self._visitor_token = token
        self._visitor_created_at = int(time.time())
        self._visitor_expires_at = explicit_expiry if explicit_expiry is not None else jwt_expiry

    def _visitor_is_valid(self) -> bool:
        if not self._visitor_token or not self._visitor_token.strip():
            return False
        now = int(time.time())
        if self._visitor_expires_at is not None:
            return now + 60 < self._visitor_expires_at
        return now < self._visitor_created_at + 7 * 24 * 3600

    def _absorb_x_user(self, headers: Any) -> None:
        raw = headers.get("x-user") if headers is not None else None
        if not raw:
            return
        try:
            payload = json.loads(raw)
        except (TypeError, json.JSONDecodeError):
            return
        if isinstance(payload, dict):
            token = payload.get("token")
            if isinstance(token, str) and token.strip():
                expiry = payload.get("exp")
                try:
                    parsed_expiry = int(expiry) if expiry is not None else None
                except (TypeError, ValueError):
                    parsed_expiry = None
                self._set_visitor_token(token, parsed_expiry)

    def _request_hosts(
        self,
        method: str,
        path_and_query: str,
        body: str | None,
        auth_token: str | None,
    ) -> dict[str, Any]:
        start_index = self.active_host_index
        backoff_seconds = 0.05
        for attempt in range(len(HOSTS)):
            if attempt:
                time.sleep(backoff_seconds)
                backoff_seconds = 0.05
            index = (start_index + attempt) % len(HOSTS)
            url = f"{HOSTS[index]}{path_and_query}"
            headers = self._signed_headers(method, url, body, auth_token)
            try:
                response = self.http.request(
                    method,
                    url,
                    headers=headers,
                    data=body,
                    timeout=self.timeout,
                )
            except Exception:
                self.active_host_index = (index + 1) % len(HOSTS)
                continue

            self._absorb_x_user(response.headers)
            status = int(response.status_code)
            if status in RETRY_STATUS_CODES:
                self.active_host_index = (index + 1) % len(HOSTS)
                if status == 429:
                    try:
                        retry_after = int(response.headers.get("Retry-After", ""))
                        backoff_seconds = min(retry_after * 1000, 3000) / 1000
                    except (TypeError, ValueError):
                        backoff_seconds = 0.4
                continue

            self.active_host_index = index
            if not 200 <= status < 300:
                raise MovieBoxApiError(status)
            try:
                payload = json.loads(response.text)
            except (TypeError, json.JSONDecodeError):
                continue
            if isinstance(payload, dict) and "data" in payload:
                payload = payload["data"]
            return self._dict_response(payload)

        raise HostsExhausted("All MovieBox API hosts exhausted")

    def visitor_login(self) -> dict[str, Any]:
        """Create a visitor session by POSTing an empty JSON object."""
        payload = self._request_hosts(
            "POST", "/wefeed-mobile-bff/user-api/visitor-login", "{}", None
        )
        token = payload.get("token")
        if not isinstance(token, str) or not token.strip():
            raise MovieBoxError("Visitor login response did not contain a token")
        self._set_visitor_token(token)
        return payload

    def _ensure_visitor(self) -> str:
        if self._visitor_is_valid():
            assert self._visitor_token is not None
            return self._visitor_token
        self._visitor_token = None
        result = self.visitor_login()
        token = result.get("token")
        if not isinstance(token, str):
            raise MovieBoxError("Visitor login did not return a usable token")
        return token

    def _request(self, method: str, path: str, body: str | None = None) -> dict[str, Any]:
        token = self._ensure_visitor()
        for attempt in range(2):
            try:
                return self._request_hosts(method, path, body, token)
            except MovieBoxApiError as error:
                if error.status != 401 or attempt == 1:
                    raise
            except HostsExhausted:
                if attempt == 1:
                    raise
            self._visitor_token = None
            token = self._ensure_visitor()
        raise HostsExhausted("MovieBox request retry exhausted")

    @staticmethod
    def _quote_id(value: str | int) -> str:
        return quote(str(value), safe="")

    def search(self, term: str, page: int = 1) -> dict[str, Any]:
        body = json.dumps(
            {"keyword": term, "page": page, "perPage": 15, "subjectType": 0},
            separators=(",", ":"),
            ensure_ascii=False,
        )
        return self._request("POST", "/wefeed-mobile-bff/subject-api/search/v2", body)

    def season(self, subject_id: str | int) -> dict[str, Any]:
        path = (
            "/wefeed-mobile-bff/subject-api/season-info?subjectId="
            + self._quote_id(subject_id)
        )
        return self._request("GET", path)

    def details(self, subject_id: str | int) -> dict[str, Any]:
        path = "/wefeed-mobile-bff/subject-api/get?subjectId=" + self._quote_id(subject_id)
        result = self._request("GET", path)
        subject = result.get("subject") if isinstance(result.get("subject"), dict) else result
        subject_type = subject.get("subjectType", subject.get("stype"))
        if isinstance(subject_type, int) and not isinstance(subject_type, bool) and subject_type == 2:
            try:
                result["seasons"] = self.season(subject_id)
            except MovieBoxError:
                pass
        return result

    def homepage(self, tab_id: str, page: int = 1) -> dict[str, Any]:
        path = (
            "/wefeed-mobile-bff/tab-operating?page="
            + str(page)
            + "&tabId="
            + quote(tab_id, safe="")
            + "&version="
        )
        return self._request("GET", path)

    def play_info(
        self, subject_id: str | int, season: int = 0, episode: int = 0
    ) -> dict[str, Any]:
        query = "subjectId=" + self._quote_id(subject_id)
        if season != 0 or episode != 0:
            query += f"&se={int(season)}&ep={int(episode)}"
        return self._request(
            "GET", "/wefeed-mobile-bff/subject-api/play-info/v2?" + query
        )

    def resource(
        self,
        subject_id: str | int,
        season: int = 0,
        episode: int = 0,
        page: int = 1,
        resolution: str | int | None = None,
        per_page: int = 20,
        *,
        exact_episode: bool = False,
    ) -> dict[str, Any]:
        subject = self._quote_id(subject_id)
        if exact_episode:
            path = (
                "/wefeed-mobile-bff/subject-api/resource/v2?subjectId="
                + subject
                + f"&page=1&perPage=20&all=0&startPosition=1&endPosition=1"
                + f"&pagerMode=2&resolution=0&se={int(season)}"
                + f"&epFrom={int(episode)}&epTo={int(episode)}&isVip=true"
            )
        else:
            query = f"subjectId={subject}"
            if season != 0 or episode != 0:
                query += f"&se={int(season)}&ep={int(episode)}"
            query += f"&page={int(page)}&perPage={int(per_page)}"
            if resolution is not None and str(resolution) != "":
                query += "&resolution=" + quote(str(resolution), safe="")
            path = "/wefeed-mobile-bff/subject-api/resource?" + query
        return self._request("GET", path)

    def resource_position(
        self, subject_id: str | int, resource_id: str | int, failed_url: str
    ) -> dict[str, Any]:
        query = urlencode(
            (
                ("subjectId", str(subject_id)),
                ("resourceId", str(resource_id)),
                ("failUrl", failed_url),
                ("failCode", "404"),
                ("resourceNum", "0"),
                ("isVip", "true"),
            )
        )
        return self._request(
            "GET", "/wefeed-mobile-bff/subject-api/resource-position/v2?" + query
        )

    def captions(self, subject_id: str | int, resource_id: str | int) -> dict[str, Any]:
        query = (
            "subjectId="
            + self._quote_id(subject_id)
            + "&resourceId="
            + self._quote_id(resource_id)
        )
        return self._request(
            "GET", "/wefeed-mobile-bff/subject-api/get-ext-captions?" + query
        )

    def close(self) -> None:
        self.http.close()

    def __enter__(self) -> "MovieBoxClient":
        return self

    def __exit__(self, exc_type: Any, exc: Any, traceback: Any) -> None:
        self.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Search MovieBox with the standalone client.")
    parser.add_argument("term", help="Title or keyword to search for")
    parser.add_argument("--page", type=int, default=1, help="Search page (default: 1)")
    args = parser.parse_args(argv)
    try:
        with MovieBoxClient() as client:
            result = client.search(args.term, page=args.page)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except Exception as error:
        print(f"MovieBox search failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
