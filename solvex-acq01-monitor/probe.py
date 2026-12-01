#!/usr/bin/env python3
"""One-shot public SolveX production check. Requires Python 3 and curl."""

import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin


ORIGIN = "https://solvex-ai3d.com"
THANK_YOU = "/richiesta-ricevuta"
RETRY_DELAY_SECONDS = 60
COMMON_ASSETS = (
    "/js/netlify-lead-form.js",
    "/js/consent-basic50.js",
    "/js/cookie-banner.js",
    "/css/cookie-banner.css",
)
SERVICE_ASSETS = ("/js/service-demo-form.js", "/css/service-demo-form.css")
JAVASCRIPT = {"application/javascript", "text/javascript", "application/x-javascript"}


@dataclass(frozen=True)
class Form:
    name: str
    lead_source: str
    assets: tuple[str, ...]


FORMS = {
    "/contattaci": Form(
        "contact-main", "contattaci_page", ("/js/contattaci.js", "/css/contattaci.css")
    ),
    "/configuratori-3d-2d": Form(
        "mini-demo-configuratori", "configuratori_3d",
        ("/js/configuratori-3d-2d.js", "/css/configuratori-3d-2d.css"),
    ),
    "/configuratori-ecommerce": Form(
        "demo-configuratori-ecommerce", "ecommerce_page", SERVICE_ASSETS
    ),
    "/software-cpq-portali-commerciali": Form(
        "demo-cpq-portali", "cpq_portali_page", SERVICE_ASSETS
    ),
    "/planner-configuratori-arredamento": Form(
        "demo-planner-arredamento", "planner_arredamento_page", SERVICE_ASSETS
    ),
    "/automazioni-ai-business": Form(
        "demo-automazioni-ai", "automazioni_ai_page", SERVICE_ASSETS
    ),
}
ASSETS = frozenset(COMMON_ASSETS).union(*(form.assets for form in FORMS.values()))
PAGES = ("/", *FORMS, THANK_YOU)


@dataclass(frozen=True)
class Response:
    status: int
    media_type: str
    body: bytes


class CheckFailed(Exception):
    """Contains only predefined diagnostic codes, safe for the run log."""


def get(path, *, asset):
    # Disable ~/.curlrc and leave redirects off. No cookies, query parameters,
    # or externally discovered URLs are used. Curl limits the whole transfer.
    transfer = ["--range", "0-1023"] if asset else ["--compressed"]
    try:
        result = subprocess.run(
            ["curl", "--disable", "--silent", "--proto", "=https", "--request", "GET",
             "--connect-timeout", "4", "--max-time", "8", "--max-filesize", "2097152",
             "--user-agent", "SolveX-Public-Health/1.0",
             "--write-out", "\n%{http_code}\t%{content_type}", *transfer, ORIGIN + path],
            capture_output=True, check=False, timeout=9,
        )
    except subprocess.TimeoutExpired as exc:
        raise CheckFailed("TIMEOUT") from exc
    except OSError as exc:
        raise CheckFailed("CURL_UNAVAILABLE") from exc

    if result.returncode:
        if result.returncode == 28:
            raise CheckFailed("TIMEOUT")
        raise CheckFailed(f"TRANSPORT_{result.returncode}")
    body, _, metadata = result.stdout.rpartition(b"\n")
    status, _, media_type = metadata.partition(b"\t")
    if not status.isdigit():
        raise CheckFailed("HTTP_METADATA")
    return Response(int(status), media_type.split(b";", 1)[0].decode("ascii", "replace").lower().strip(), body)


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.canonicals = []
        self.assets = set()
        self.forms = []
        self.fields = None
        self.robots = set()
        self.heading = []
        self.in_heading = False

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == "link":
            rel = (attrs.get("rel") or "").lower().split()
            href = attrs.get("href") or ""
            if "canonical" in rel:
                self.canonicals.append(href)
            if "stylesheet" in rel:
                self.assets.add(href)
        if tag == "meta" and (attrs.get("name") or "").lower() == "robots":
            directives = (attrs.get("content") or "").lower().replace(",", " ")
            self.robots.update(directives.split())
        if tag == "h1":
            self.in_heading = True
        if tag == "script" and attrs.get("src"):
            self.assets.add(attrs["src"])
        if tag == "form":
            self.fields = {}
            self.forms.append((attrs, self.fields))
        if self.fields is not None and tag in {"input", "textarea", "select"} and attrs.get("name"):
            self.fields.setdefault(attrs["name"], []).append(attrs)

    def handle_endtag(self, tag):
        if tag == "form":
            self.fields = None
        if tag == "h1":
            self.in_heading = False

    def handle_data(self, data):
        if self.in_heading:
            self.heading.append(data)


def hidden_field_matches(fields, name, value):
    entries = fields.get(name, [])
    return len(entries) == 1 and entries[0].get("type") == "hidden" and entries[0].get("value", "") == value


def resolve_reference(path, reference):
    try:
        return urljoin(ORIGIN + path, reference or "")
    except ValueError:
        return None


def check_page(path, body):
    page = Page()
    page.feed(body.decode("utf-8", "replace"))
    page.close()
    if path == THANK_YOU:
        # This endpoint is deliberately noindex and does not declare a canonical.
        heading = " ".join("".join(page.heading).split())
        return [] if heading == "Richiesta ricevuta" and "noindex" in page.robots else ["THANK_YOU_MARKERS_MISSING"]
    expected = {ORIGIN + path} if path != "/" else {ORIGIN, ORIGIN + "/"}
    failures = []
    if len(page.canonicals) != 1 or page.canonicals[0] not in expected:
        failures.append("CANONICAL_MISMATCH")

    if path in FORMS:
        form = FORMS[path]
        forms = [(attrs, fields) for attrs, fields in page.forms if attrs.get("name") == form.name]
        if len(forms) != 1:
            failures.append("FORM_MISSING_OR_DUPLICATED")
        else:
            attrs, fields = forms[0]
            method = (attrs.get("method") or "").lower()
            action = resolve_reference(path, attrs.get("action"))
            if method != "post" or action != ORIGIN + THANK_YOU:
                failures.append("FORM_FALLBACK_MISMATCH")
            if not all(hidden_field_matches(fields, name, value) for name, value in (
                ("form-name", form.name), ("lead_source", form.lead_source), ("lead_id", ""),
            )):
                failures.append("FORM_METADATA_MISMATCH")
            if not {"name", "email", "message", "privacy"}.issubset(fields):
                failures.append("FORM_REQUIRED_FIELDS_MISSING")

        declared_assets = {resolve_reference(path, source) for source in page.assets}
        for asset_path in (*COMMON_ASSETS, *form.assets):
            if ORIGIN + asset_path not in declared_assets:
                failures.append(f"ASSET_REFERENCE_MISSING:{asset_path}")
    return failures


def check(path, fetch):
    is_asset = path in ASSETS
    try:
        response = fetch(path, asset=is_asset)
    except CheckFailed as exc:
        return [str(exc)]

    if response.status != 200 and not (is_asset and response.status == 206):
        return [f"HTTP_{response.status}"]
    types = {"text/html"}
    if is_asset:
        types = {"text/css"} if path.endswith(".css") else JAVASCRIPT
    if response.media_type not in types:
        return ["UNEXPECTED_CONTENT_TYPE"]
    if not response.body.strip():
        return ["EMPTY_BODY"]
    return [] if is_asset else check_page(path, response.body)


def check_batch(paths, fetch):
    with ThreadPoolExecutor(max_workers=6) as pool:
        results = pool.map(lambda path: check(path, fetch), paths)
        return {path: issues for path, issues in zip(paths, results) if issues}


def run(fetch=get, sleep=time.sleep):
    targets = (*PAGES, *sorted(ASSETS))
    first_failures = check_batch(targets, fetch)
    unresolved = first_failures
    status = "OK"
    if first_failures:
        sleep(RETRY_DELAY_SECONDS)
        unresolved = check_batch(tuple(first_failures), fetch)
        status = "FAIL" if unresolved else "RECOVERED_ON_RETRY"
    return {
        "status": status,
        "checked_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "targets": len(targets),
        "first_failures": first_failures,
        "unresolved": unresolved,
    }


if __name__ == "__main__":
    result = run()
    print(json.dumps(result, ensure_ascii=False))
    raise SystemExit(1 if result["unresolved"] else 0)
