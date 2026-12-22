"""Optional actual-browser test. Run local server from public_html on port 8080.
Development-only: python -m pip install playwright; python -m playwright install chromium.
No real API key is used and no external network requests are permitted by this test.
"""
import json
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

def mock(route):
    parsed = urlparse(route.request.url)
    ids = [int(x) for x in parse_qs(parsed.query).get("ids", [""])[0].split(",") if x]
    if parsed.path.endswith("/items"):
        data = [{"id": i, "flags": ["AccountBound"] if i == 69434 else []} for i in ids]
    elif parsed.path.endswith("/commerce/listings"):
        data = [{"id": i, "buys": [{"unit_price": 83, "quantity": 100000}],
                 "sells": [{"unit_price": 100, "quantity": 100000}]} for i in ids]
    else:
        raise AssertionError("Unexpected external API request")
    route.fulfill(json=data, headers={"Access-Control-Allow-Origin": "*"})

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("""window.cspViolations=[];
      document.addEventListener('securitypolicyviolation',e=>window.cspViolations.push(e.violatedDirective));
      if(!localStorage.getItem('gw2-vault-planner-v1'))localStorage.setItem('gw2-vault-planner-v1',
        JSON.stringify({version:1,completed:[1,2,3,4,5],owned:{69434:295},favor:320,aetherium:1500,prices:{}}));
    """)
    page.route("https://api.guildwars2.com/**", mock)
    page.goto("http://localhost:8080")
    page.wait_for_selector(".material-row")
    page.get_by_text("Live prices", exact=True).wait_for()
    assert page.locator(".material-row").filter(has_text="Bottle of Airship Oil").get_by_text("✓ Covered").count() == 1
    assert page.locator(".progress-fill").evaluate("(e)=>parseFloat(e.style.width)") > 0
    for width in [390, 768, 1024, 1440, 1920]:
        page.set_viewport_size({"width":width,"height":900})
        for tab in ["Overview","Materials","Upgrade path","GW2 account"]:
            page.get_by_role("navigation").get_by_text(tab, exact=True).click()
            page.wait_for_timeout(100)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), f"{tab}: horizontal overflow at {width}px"
        print(f"{width}px navigation/overflow checked")
    assert not page.evaluate("window.cspViolations"), page.evaluate("window.cspViolations")
    assert not errors, errors
    browser.close()
    print("Browser smoke passed")
