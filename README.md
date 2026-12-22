# GW2 Guild Vault Planner

An unofficial, free community tool that helps a guild work towards 250 guild
bank slots. Follow a recommended 71-step route starting with the 50-slot
Stash, track upgrades, and see what materials and resources are still needed.

**Live site:** https://gw2.japanesewares.com

This is a personal hobby project, originally based on an Excel roadmap. It is
currently looking for community feedback and additional guilds to test it.

## Features

- Recommended guild upgrade path from 50 to 250 slots
- Manual progression tracking without an API key
- Optional read-only ArenaNet API integration for guild progression, bank,
  material storage, shared inventory, character bags, wallet and treasury
- Route-order allocation of owned and donated materials; remaining shortages
- Live Trading Post instant-buy and buy-order estimates, vendor estimates,
  native coin denominations and 250-item stack breakdowns
- Local progress, backup/import and CSV shopping lists
- Cached data with partial-source warnings, request cooldowns and failure
  recovery
- Responsive static website with no accounts, ads or backend database

Actual in-game requirements, availability and prices may differ. The route
is a recommendation, not a proof of globally minimal cost. API leader access
may be required for some guild endpoints.

## Run locally

Download the source ZIP or clone the repository. Open a terminal in the
extracted repository folder (the folder containing `public_html`).

With Python 3 installed:

```powershell
cd public_html
python -m http.server 8080 --bind 127.0.0.1
```

Open http://localhost:8080. On systems where Python is invoked as `python3`,
use that command instead. Stop with Ctrl+C. Do not open index.html directly
using file://. Python is only a local development server; no Node, PHP or
database is required to run the application.

## Optional account connection

Create a key at https://account.arena.net/applications with these permissions:
account, guilds, inventories, characters and wallet. Choose GW2 account in the
planner, connect and synchronize the selected guild. The key stays in the
tab's memory and is cleared by reload or disconnect.

Requests go directly from the browser to the ArenaNet API over HTTPS, using
its documented query-token mechanism. Account snapshots are cached in local
browser storage, not sent to the website host. The server still receives
normal website access requests and may log them. Never share a key, a
key-bearing URL or a HAR capture. See [SECURITY.md](SECURITY.md) for details.

## Development and testing

The app uses vanilla HTML, CSS and JavaScript with native ES modules. No
dependency installation or build is needed for normal use.

```sh
npm test
```

Node.js 20+ is required only for the automated tests. The optional
`tests/browser-smoke.py` requires Playwright and a local development
server; its docstring provides installation instructions. Tests use synthetic
API responses; no real API key is needed.

## Repository layout

```text
public_html/
  index.html
  .htaccess
  assets/v0.6.0-public.1/
    app.js, model.js, api.js, inventory.js, market.js
    format.js, upgrade-map.js, style.css
    gw2-roadmap.json, icons/
tests/
.github/
DEPLOYMENT.md
SECURITY.md
CHANGELOG.md
NOTICE.md
LICENSE
```

The repository preparation is based on the deployed v0.6.0 release. It adds
a production HTTPS redirect, public documentation and unofficial fan-site
attribution. A new immutable asset directory prevents mixing changed
JavaScript with cached v0.6.0 assets. It is not byte-identical to the live
deployment until the maintainer approves and deploys this package. The
roadmap, item icons and calculation logic are unchanged.

## Deployment

Upload only the contents of `public_html/` to a dedicated website document
root. See [DEPLOYMENT.md](DEPLOYMENT.md) for Apache, HTTPS, caching and rollback.
Do not place development files, backups or credentials in the public root.

## Feedback and contributions

Use repository issues once the repository is public. Describe browser, version,
manual/API mode, steps to reproduce, expected and actual behavior. Redact
account data and API keys. For security issues, follow [SECURITY.md](SECURITY.md).
See [CONTRIBUTING.md](CONTRIBUTING.md).

## License and attribution

Original project code only: proposed [MIT License](LICENSE), subject to
maintainer approval. Game assets and game-derived protected content are
excluded from that license and remain subject to their own terms.
See [NOTICE.md](NOTICE.md). Unofficial and not endorsed by ArenaNet or NCSOFT.
