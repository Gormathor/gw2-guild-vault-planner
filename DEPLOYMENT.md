# Deploying Guild Vault Planner

The application consists entirely of static files. Any compatible static web
host can serve it; the included Apache configuration is intended for a
dedicated Apache 2.4 virtual host. No PHP, database or API proxy is required.

## Local development

From the repository root, `cd public_html` and run
`python -m http.server 8080 --bind 127.0.0.1`. Python does not apply .htaccess
rules. The browser CSP meta tag still applies.

## Apache / Virtualmin production

1. Create a dedicated website/virtual server with its own document root.
   Configure its DNS and a trusted HTTPS certificate (for example Let's
   Encrypt); use the hosting panel to enable automatic renewal. Do not change
   unrelated websites or DNS records.
2. Upload only the contents of `public_html/`: index.html, .htaccess and
   the complete assets/ folder, including its version-specific .htaccess.
   Keep the release ZIP, repository, tests and docs outside the document root.
3. Ensure Apache 2.4 has headers, mime, rewrite and ssl enabled. The supplied
   .htaccess requires appropriate per-directory overrides (e.g. AllowOverride
   All in this dedicated document root), not a global override change.
   Expires is optional; the cache policy uses mod_headers.
4. **Before deploying a fork:** set the fixed canonical hostname in the
   root .htaccess redirect to your domain. The packaged redirect targets
   gw2.japanesewares.com, the original public project hostname. It redirects
   HTTP to HTTPS while exempting /.well-known/acme-challenge/ for renewal.
   A fixed hostname avoids trusting arbitrary Host header values. Do not
   append a second redirect if you already have this rule.
5. Give files to the dedicated website account with normal read permissions
   (e.g. 0644 files and 0755 directories where appropriate). Do not use
   globally writable permissions. Disable unneeded scripting and CGI features
   for this virtual host if supported by your panel.
6. If changing Apache virtual-host configuration, run
   `apache2ctl configtest` then gracefully reload only if validation passes.
   .htaccess changes normally take effect per request; configtest does not
   validate them until a real request. If HTTP 500 occurs, check the dedicated
   site's error log and override permissions. Do not disable security headers
   just to make errors disappear.

## Verification

Replace the hostname below with the hostname of the deployment:

```bash
DOMAIN=gw2.japanesewares.com
curl -I "http://$DOMAIN/"
curl -I "https://$DOMAIN/"
curl -I "https://$DOMAIN/assets/v0.6.0-public.1/app.js"
curl -I "https://$DOMAIN/assets/v0.6.0-public.1/gw2-roadmap.json"
curl -I "https://$DOMAIN/.htaccess"
```

Expected results:

- HTTP redirects to the HTTPS canonical hostname; HTTPS returns 200 with a
  valid certificate.
- The HTML has Cache-Control: no-cache. Versioned assets have
  Cache-Control: public, max-age=31536000, immutable.
- CSP matches the application meta policy, with frame-ancestors none; nosniff,
  no-referrer, frame deny, permissions policy and HSTS on HTTPS are present.
- JavaScript, JSON and PNG resources have correct MIME types.
- The .htaccess is not publicly readable (403 or 404).
- Browser console has no application CSP violations or JS exceptions.
- Manual progress, export/import, API sync, inventory, treasury, prices and
  responsive layout work. Test with your own key privately.
- Certificate renewal remains configured. Do not deliberately use live API
  traffic to trigger rate limits.

The HSTS value is 86400 seconds, a conservative host-only 24-hour policy.
Do not enable includeSubDomains or preload without considering affected hosts.

## Upgrading and rollback

Never overwrite bytes in a published immutable asset directory. Upload the
complete new version directory first, then replace index.html last. Retain
previous versions for existing tabs. The public-repository preparation uses
assets/v0.6.0-public.1 instead of the original assets/v0.6.0, because it
adds the fan-site title designation. Deploy it only after review. Keep
the previous HTML and .htaccess in a private backup outside the document
root. Roll back by restoring them while the old assets are still available.
Existing local progress remains browser-origin-specific.

## References

- https://httpd.apache.org/docs/2.4/mod/mod_headers.html
- https://www.virtualmin.com/docs/getting-started/how-to-create-virtual-servers/
- https://wiki.guildwars2.com/wiki/API:Main
