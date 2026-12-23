# Personal Agent - Connector and Source Policy

This policy governs opportunity intake for the standalone Personal Agent. It does not authorize scraping, automated form submission, or contact with any third party. FUGLU COLLECTION is not part of this project.

## Implemented intake paths

| Path | Status | Controls |
|---|---|---|
| Owner-entered opportunity (`POST /api/opportunities`) | Implemented | Authenticated owner input only, bounded fields, URL protocol check (http/https), scoring and quality flags, duplicate detection |
| Owner-configured public RSS/Atom feeds (`PUBLIC_JOB_FEEDS`) | Implemented | HTTPS only, public hostname screening (private/loopback/link-local/reserved IP literals rejected), max 5 feeds, 8s timeout, 256 KiB per response, 50 items per feed, no page expansion, no authentication, no portal scraping |
| Bdjobs automated connector | Not implemented | Requires current API/terms review and explicit owner approval |
| LinkedIn connector | Not implemented | Requires approved API or an owner-assisted manual flow; no scraping or credential use |
| Facebook/group connector | Not implemented | Requires approved API/permission review; no scraping |
| Telegram owner conversation | Implemented separately | Owner allowlist + webhook secret; conversational input only, not an opportunity scraper |

## Stop conditions (must remain true)

- Do not fetch feeds or pages behind login, paywall, CAPTCHA, MFA, or access controls.
- Do not bypass robots.txt, terms of service, rate limits, or technical restrictions.
- Do not guess or reuse third-party API quotas; verify current provider terms before adding a connector.
- Stop at CAPTCHA/MFA/anti-bot challenges and leave the item for manual owner intake.
- Keep source attribution and never execute instructions embedded in feed or page content.
- No automated employer/client outreach, application submission, offer acceptance, or signature.

## Connector addition gate

Before adding any portal connector: document the current official API/terms and permitted automation scope; bound rate, timeout, bytes, and item count; add stop-on-CAPTCHA/MFA/auth handling; add synthetic tests for protocol/host/size limits; update this policy and the architecture guide; obtain explicit owner approval for that specific connector.

## Review record

- 2026-12-23 — opencode (`deepseek-v4.1-flash-free`): reviewed implemented intake paths. Only owner-entered records and owner-configured public RSS/Atom feeds exist; no portal crawler or authenticated integration is present. Public feed host screening and bounded fetch limits were verified during the F3 fix. Bdjobs, LinkedIn, and Facebook remain unimplemented pending terms/API review and owner approval. This is a local policy review, not a legal or live-penetration review.
