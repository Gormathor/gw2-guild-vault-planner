# Maintainer review before publishing

This package is staged for review. Nothing has been pushed to GitHub or
deployed to the existing public website.

## Review checklist

- Read LICENSE and NOTICE.md. Confirm that you are comfortable with MIT for
  original code (including permission to reuse, modify and commercially use
  that code). No third-party game content is licensed by this grant.
- Review ArenaNet's current Content Terms of Use and User Agreement,
  including the provisions on game assets, fan-site attribution and AI use.
  The project includes only API-derived data and icons integrated in the
  application, not a standalone art archive. If unsure whether redistribution
  is permitted, ask ArenaNet before publishing game assets or use a
  separate asset-fetch workflow. No clearance from ArenaNet is implied.
- Review the public file list and run the test suite. Do not copy personal
  account exports, raw API responses, logs, original private spreadsheets,
  network traces, SSH keys, screenshots or host-specific config into this
  repository. The ignore file is a safety net, not proof of no secrets.
- The public URL is intentionally documented because it is the live project
  link. No server IP, SSH details, desktop username, or private host
  configuration belongs in the repository.
- The repository adaptation adds required fan-project notices to the page
  and browser title, and captures the production HTTPS redirect. It is not
  identical to the already-deployed JS path. Deploy the new immutable
  asset directory only after approval; don't overwrite old cached assets.
- Once you approve the proposed license, update the README and NOTICE to
  describe it as the adopted original-code license.
- Enable GitHub private vulnerability reporting and review repository
  security settings. Validate that the CI workflow runs successfully.

## Publish later (after approval)

Create a new repository named `gw2-guild-vault-planner` in your own GitHub
account. Initially set visibility to Private so you can inspect the initial
commit. Do not initialize a separate README, license or .gitignore on GitHub;
those are included here.

If using Git for Windows, run from the extracted repository root:

```powershell
git init -b main
git add .
git status --short
git diff --cached --stat
git commit -m "Initial public-source preparation based on v0.6.0"
```

Set your own Git author identity if prompted (a GitHub noreply address is
recommended if you don't wish to expose your email). Copy the remote URL
from the repository's own GitHub setup page; don't paste a credential in
the URL. For example, replace YOUR-GITHUB-USERNAME:

```powershell
git remote add origin https://github.com/YOUR-GITHUB-USERNAME/gw2-guild-vault-planner.git
git push -u origin main
```

You can also use GitHub Desktop to create a local repository from this
folder and publish it as private. Review the commit on GitHub, then explicitly
change visibility to Public when you are ready. Do not label the candidate
as byte-identical to the live website until the corresponding files are
deployed and verified. Tag a release only after approval and testing.
