# Third-party embeds and external requests

Audit date: 2027-01-01 (issue #349 follow-up to #262). This inventory covers
runtime third-party requests made by the browser client. Third-party services
are governed by their own terms and privacy policies; no new third-party
service should be added without owner approval.

| Service / embed | Where it loads | Data received / purpose | Decision |
| --- | --- | --- | --- |
| jQuery 3.7.1 | `src/client/vendor/jquery-3.7.1.min.js` copied to `dist/jquery-3.7.1.min.js` | No external request; self-hosted MIT asset used by legacy DOM/color-picker code | **Replace completed:** removed Google CDN request and kept the supported 3.7.1 release; obsolete jQuery 1.8.3 fallback was already gone. |
| Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) | `index.html` stylesheet/preconnect | IP address, user agent, referrer and font request; renders Noto Sans | **Keep for now:** small visual dependency; evaluate self-hosting fonts in a later performance/privacy pass. |
| Idea Informer / Reformal feedback widget (`idea.informer.com/tab6.js`) | `index.html` deferred script and `MyOtziv.mo_show_box()` feedback link | IP address, user agent, referrer, widget configuration and user-submitted feedback | **Owner decision needed:** still functional for the feedback menu item. Recommend replacing with a native feedback page/GitHub link before removing the script; keep it disclosed in the privacy policy until then. |
| Google Ads conversion tracking (`googleadservices.com/pagead/conversion_async.js`, `goog_report_register/join/buy`) | `index.html` async script and conversion calls on register/join/premium buy | IP address, user agent, referrer, conversion event identifiers and Google advertising cookies/identifiers if present | **Owner decision needed:** conversion labels are legacy; recommend removing if no active Google Ads campaigns, or replacing with first-party `conversion:*` analytics events. Keep disclosed in the privacy policy until approved. |
| Discord widget iframe (`discordapp.com/widget`) | Collab Discord window when opened | IP address, user agent, referrer and Discord widget cookies/storage | **Keep:** only loads on explicit user action; useful community link. Consider replacing with a static invite link if privacy/CWV priority changes. |
| Discord OAuth account linking | Account linking flow when configured and clicked | Discord user id, username, avatar hash; OAuth access tokens are not persisted | **Keep:** user-initiated; documented in `docs/protocols.md`. |
| PayPal checkout (`paypal.com`, `paypalobjects.com` button/pixel) | Premium purchase form when opened | IP address, user agent, payment/account details handled by PayPal; button image and conversion pixel request | **Keep:** required for Premium payments; payment details are handled by PayPal rather than stored by AnonDraw. |
| First-party analytics (`/analytics/events`) | Client `Analytics.js` batches via `sendBeacon`/fetch | Daily aggregate page/event/source counts only; no cookies, user ids, IP addresses or raw referrer URLs stored | **Keep:** first-party privacy-friendly replacement for retired Universal Analytics (#347); respects Do Not Track / Global Privacy Control. |

## Privacy and consent notes

- AnonDraw does not load retired Universal Analytics (`UA-30802449-5`) or the
  AddThis widget.
- External services above receive standard request metadata (IP address, user
  agent, referrer) when loaded. The privacy policy lists them and the data
  retained by AnonDraw.
- Removing or replacing an external service must update
  [ACKNOWLEDGEMENTS.md](../ACKNOWLEDGEMENTS.md), the privacy policy copy in
  `src/client/src/scripts/SeoContent.js`, and this inventory.
- No new third-party service should be introduced without owner approval.
