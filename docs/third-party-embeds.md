# Third-party embeds and external requests

Audit date: 2027-01-01 (completed 2027-01-01; issue #349 follow-up to #262).
This inventory covers runtime third-party requests made by the browser client
and optional outbound integrations. Third-party services are governed by their
own terms and privacy policies; no new third-party service should be added
without owner approval.

| Service / embed | Where it loads | Data received / purpose | Decision |
| --- | --- | --- | --- |
| jQuery 3.7.1 | `src/client/vendor/jquery-3.7.1.min.js` copied to `dist/jquery-3.7.1.min.js` | No external request; self-hosted MIT asset used by legacy DOM/color-picker code | **Replaced:** removed Google CDN request and kept the supported 3.7.1 release; obsolete jQuery 1.8.3 fallback was already gone. |
| Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) | Previously `index.html` stylesheet/preconnect; now removed | No external request; Noto Sans WOFF2 is self-hosted from `src/client/dist/fonts` | **Replaced:** self-hosted Noto Sans with `font-display: swap` and local preload removes the render-blocking third-party request. |
| Native public feedback (`/feedback`) | Client page, `POST /createfeedback`, `GET /getfeedback` and `GET /deletefeedback` with `uKey` | Title, details, category, author and timestamps stored in `feedback_posts`; public reads exclude deleted rows | **Replaced:** native feedback board replaced the Idea Informer / Reformal widget. No third-party feedback script is loaded. |
| GitHub Issues API (`api.github.com`) | Optional server-side request when `feedback.github.token` (or `ANONDRAW_FEEDBACK_GITHUB_TOKEN`) is configured and a logged-in user posts feedback | Feedback title/body, AnonDraw username/profile link, public feedback URL and category; sent from the player server, not the user's browser | **Keep optional:** creates and links a public issue automatically when configured. When no token is configured (default), the browser only offers a prefilled GitHub issue link on user click. Never commit or log the token. |
| Google Ads conversion tracking (`googleadservices.com/pagead/conversion_async.js`, `goog_report_register/join/buy`) | Previously `index.html` async script and conversion calls on register/join/premium buy | Removed. No active Google Ads campaigns. | **Removed:** browser no longer loads Google Ads; first-party analytics records `conversion:*` events instead. |
| Discord widget iframe (`discordapp.com/widget`) | Collab Discord window when opened | IP address, user agent, referrer and Discord widget cookies/storage | **Keep:** only loads on explicit user action; useful community link. Consider replacing with a static invite link if privacy/CWV priority changes. |
| Discord OAuth account linking | Account linking flow when configured and clicked | Discord user id, username, avatar hash; OAuth access tokens are not persisted | **Keep:** user-initiated; documented in `docs/protocols.md`. |
| PayPal checkout (`paypal.com`, `paypalobjects.com` button/pixel) | Premium purchase form when opened | IP address, user agent, payment/account details handled by PayPal; button image and conversion pixel request | **Keep:** required for Premium payments; payment details are handled by PayPal rather than stored by AnonDraw. |
| First-party analytics (`/analytics/events`) | Client `Analytics.js` batches via `sendBeacon`/fetch | Daily aggregate page/event/source counts only; no cookies, user ids, IP addresses or raw referrer URLs stored | **Keep:** first-party privacy-friendly replacement for retired Universal Analytics (#347); respects Do Not Track / Global Privacy Control. |

## Privacy and consent notes

- AnonDraw does not load retired Universal Analytics (`UA-30802449-5`), Google
  Ads conversion tracking, the AddThis widget or the Idea Informer / Reformal
  feedback widget.
- External services above receive standard request metadata (IP address, user
  agent, referrer) when loaded. The privacy policy lists them and the data
  retained by AnonDraw.
- Public feedback posts are stored natively. When GitHub issue creation is
  enabled, the server sends the public feedback text, author username/profile
  link and public feedback URL to GitHub's API. A linked GitHub issue may
  remain on GitHub after the AnonDraw post is deleted.
- Removing or replacing an external service must update
  [ACKNOWLEDGEMENTS.md](../ACKNOWLEDGEMENTS.md), the privacy policy copy in
  `src/client/src/scripts/SeoContent.js`, and this inventory.
- No new third-party service should be introduced without owner approval.
