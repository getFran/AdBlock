# Changelog

What changed in each release of getFran AdBlock, newest first. The popup shows the same list under
**What's new**, and the Monday release of fresh filter lists adds its own line here.

## 1.0.19 — 2026-12-28

- Filter lists of 2026-12-28 (AdGuard DNR rulesets 7.0.20261228003845, AdGuard Scriptlets 3.0.1, and the YouTube rules of AdGuard Base and uBlock Origin as of that day).

## 1.0.18 — 2026-12-21

- Filter lists of 2026-12-21 (AdGuard DNR rulesets 7.0.20261221004221, AdGuard Scriptlets 3.0.1, and the YouTube rules of AdGuard Base and uBlock Origin as of that day).

## 1.0.17 — 2026-12-15

- Filter lists of 2026-12-15 (AdGuard DNR rulesets 5.0.20261214004940, AdGuard Scriptlets 3.0.1, and the YouTube rules of AdGuard Base and uBlock Origin as of that day).

## 1.0.16 — 2026-12-13

- Twitch: on a stream above 1080p, an ad break that came right as the stream opened could show the whole ad.
  It now plays in 1080p60 for the break, like any other break above 1080p, and goes back up after it.
- Twitch: above 1080p, pausing and resuming during a break, or the player recovering from a stall in one,
  could bring the ad back for the rest of the break. The break now stays clean.

## 1.0.15 — 2026-12-12

- Twitch: on a stream above 1080p, a break could now and then leave the picture frozen for good, with no error
  on screen, until the page was reloaded. The break now plays and the stream goes on after it; a player that
  does stall in a break is started again within seconds.
- Twitch: above 1080p the player goes to 1080p60 for the break a couple of seconds sooner than before.

## 1.0.14 — 2026-12-10

- Twitch: on a stream above 1080p, a break could freeze the picture and then stop the player with
  "Error #3000", most often after going from one channel to another without reloading the page. The break
  now plays, as on any other stream.

## 1.0.13 — 2026-12-08

- Twitch: breaks are covered again. Since early December the picture froze until the ads ended; signed in to
  Twitch, a break now plays the live stream itself, in real time.
- Twitch: at 1440p the player plays the break at 1080p60 and goes back to 1440p when it ends.
- Twitch: not signed in, the ad is not shown but the picture stands still during the break. The stream no
  longer stalls or restarts when the break ends.

## 1.0.12 — 2026-11-30

- Filter lists of 2026-11-30 (AdGuard DNR rulesets 5.0.20261130004406, AdGuard Scriptlets 2.6.0, and the YouTube rules of AdGuard Base and uBlock Origin as of that day).

## 1.0.11 — 2026-11-23

- The popup has a **What's new** tab with this changelog. A dot on the tab marks the first time you open the
  popup after an update.
- The note under the list of switched-off sites is gone; what the switch does is in the README.

## 1.0.10 — 2026-11-23

- Pages with a big DOM, Amazon search results for one, no longer crawl. The cosmetic stylesheet is now one rule
  per selector instead of `:is()` chunks that Chrome cannot index: 9 s of style work per Amazon results page
  became 0.6 s.

## 1.0.9 — 2026-11-23

- Filter lists of 2026-11-23.

## 1.0.8 — 2026-11-21

- Twitch: after an ad break the stream picks up exactly where the ad-free backup left it, and the player no
  longer restarts when a break begins. Twitch changed its ad playlists on 2026-11-19 and the previous alignment
  left the stream 26 to 52 seconds behind after every break.

## 1.0.7 — 2026-11-16

- Filter lists of 2026-11-16.

## 1.0.6 — 2026-11-09

- Filter lists of 2026-11-09.

## 1.0.5 — 2026-11-02

- Filter lists of 2026-11-02.

## 1.0.4 — 2026-10-31

- Twitch: an ad break right as a channel loads no longer leaves the player black for minutes. The extension
  waits for every backup token instead of the first, lets a brand-new player start on the ad rather than on
  blank segments, and restarts a player that never received data.

## 1.0.3 — 2026-10-26

- Filter lists of 2026-10-26.
- Twitch: a break right after loading waits up to 2.5 s for the backup tokens before deciding what to serve.

## 1.0.2 — 2026-10-22

- Twitch: the player no longer restarts at the end of every ad break on channels with 1-second segments.

## 1.0.1 — 2026-10-21

- Open YouTube and Twitch tabs reload when the extension is installed, so it works without a manual refresh.
- Twitch: reading the player's worker script is retried when the first attempt fails.

## 1.0.0 — 2026-10-19

- First release: AdGuard filter lists through declarativeNetRequest, cosmetic hiding, YouTube ad removal with
  the AdGuard and uBlock Origin rules, ad-free stream swap on Twitch, a per-site switch and a daily check for
  new releases.
