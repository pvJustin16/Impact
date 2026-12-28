"""Real journeys through the demo in a browser, on a phone and a computer, with an accessibility check on every screen."""
from pathlib import Path

import pytest

api = pytest.importorskip("playwright.sync_api")
axe = pytest.importorskip("axe_playwright_python.sync_playwright")
PAGE = (Path(__file__).parents[1] / "docs/index.html").as_uri()


@pytest.fixture(scope="module")
def browser():
    with api.sync_playwright() as p:
        try:
            running = p.chromium.launch()
        except api.Error:
            pytest.skip("Run: playwright install chromium")
        yield running
        running.close()


@pytest.fixture(params=[(390, 844, "en-GB", "light"), (1440, 900, "it-IT", "dark"), (390, 844, "it-IT", "dark"), (1440, 900, "en-GB", "light")], ids=lambda p: f"{p[0]}-{p[2]}-{p[3]}")
def page(browser, request):
    width, height, language, scheme = request.param
    context = browser.new_context(viewport={"width": width, "height": height}, locale=language, color_scheme=scheme, reduced_motion="reduce")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(PAGE)
    page.wait_for_selector(".site")
    yield page
    assert not errors
    context.close()


def check(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "The page scrolls sideways"
    found = axe.Axe().run(page).response["violations"]
    assert not found, "\n".join(f"{v['id']}: {n['target']} {n['failureSummary']}" for v in found for n in v["nodes"][:4])


def go(page, view):
    page.evaluate(f"location.hash = '{view}'")
    page.wait_for_function(f"document.body.dataset.view === '{view}'")


def test_front_page_and_notices(page):
    check(page)
    for name in ("privacy", "terms"):
        page.click(f"[data-do=legal][data-value={name}]")
        check(page)
        page.click("#sheet .close")
    page.click(".top [data-do=account]")
    check(page)


def test_every_screen(page):
    page.click(".pitch [data-do=demo]")
    page.wait_for_selector(".home")
    for view in ("home", "explore", "insights", "organisation", "profile"):
        go(page, view)
        check(page)


def test_a_shift_from_booking_to_calendar(page):
    page.click(".pitch [data-do=demo]")
    page.wait_for_selector(".home")
    go(page, "explore")
    shift = page.locator(".shift:has(.end button[data-do=book]:not(.done))").first
    shift.locator(".open").click()
    page.click("#sheet [data-do=book]")
    assert "calendar.google.com" in page.locator("#sheet a.btn").first.get_attribute("href")
    check(page)


def test_menu_depends_on_the_person(page):
    page.click(".pitch [data-do=demo]")
    page.wait_for_selector(".home")
    assert page.locator("#nav a[href='#organisation']").count() == 1
    page.evaluate("actions.logout()")
    page.click(".top [data-do=account]")
    page.fill("#in-email", "marco@example.org")
    page.fill("#in-password", "anything")
    page.click("#sheet .form .btn")
    page.wait_for_selector(".home")
    assert page.locator("#nav a[href='#organisation']").count() == 0
    assert page.locator("#nav a[href='#profile']").count() == 1
