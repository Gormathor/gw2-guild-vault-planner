# Security review — v0.6.0

## Key handling and data flow
- No backend, database, cookies, analytics, third-party scripts or service worker.
- The API key is read from a password input, cleared from the field, held in memory during the tab session, and cleared on disconnect and pagehide. It is not written to localStorage, backups or our server. Keys are read-only ArenaNet tokens; use only the required permissions. On non-loopback HTTP the app refuses to connect.
- API requests use direct HTTPS to api.guildwars2.com/v2/ with the GW2 browser-compatible access_token query parameter. No redirects, referrer, credentials or browser HTTP cache. The key is intentionally absent from public catalog/pricing requests.
- Query-string tokens are visible to ArenaNet and local browser developer tools/extensions, and could appear in network export files. Do not share HAR files or key-bearing URLs. CSP cannot protect against malicious browser extensions, compromised devices, malicious changes to the hosted JS, or ArenaNet's own logging. Rotate a key if exposed.
- Sanitized account/guild names, IDs, confirmed upgrades, item locations/quantities and wallet are stored locally for offline/cached display (not encrypted). Anyone using the same browser profile/origin may see this data. Forget API key keeps cached snapshots; Return to manual mode clears cached account/inventory data but preserves manual progress. Reset all local progress deletes manual and account snapshots. Manual backups contain no API key or synced snapshots.

## Defense in depth
- CSP in both meta and Apache headers restricts scripts, styles, images and fonts to same origin; connections only to same origin and ArenaNet. Blocks inline script/style, eval, object/embed, form submission, worker loads and base tag injection. Apache adds frame-ancestors 'none' and X-Frame-Options DENY; no-referrer, nosniff, restrictive Permissions-Policy and single-host 24-hour HSTS only when HTTPS.
- Numeric progress widths are applied with DOM style properties, not inline style attributes. Dynamic strings are HTML-escaped. Wiki links use a restricted HTTPS prefix and noopener/noreferrer.
- API response shapes, saved state, mapping and route data are validated. Cross-account snapshots are never reused for inventory allocation. Partial results are labeled rather than silently treated as full data.
- Bounded character group requests and TP listing batches. 429 triggers shared per-tab cooldown. Failed refreshes back off while retaining cached data; hidden/offline tabs avoid background polling. No cross-tab or cross-user global throttling.

## Deployment boundaries
Upload only public_html contents, including both .htaccess files, to the dedicated virtual host. Do not place backups, credentials, the ZIP, deployment notes or other private files inside the web root. No PHP/CGI/database is needed; disable unused Virtualmin features if offered. Keep Virtualmin/Apache/OS current, use HTTPS and protect your server's SSH credentials. No global Apache settings or other site changes are required.

This is a focused code/config review, not a penetration test or claim of absolute security. Final testing on your browser and actual virtual host is mandatory before public sharing.

## Reporting vulnerabilities

Do not open a public issue containing keys, account information or an
exploitable vulnerability. Use GitHub's private vulnerability reporting if
enabled by the maintainer; otherwise contact the maintainer privately.
Enable private reporting before public launch. No production service or
repository was changed in preparing this source package.
