const { format } = require("date-fns");

// Venues we know cannot list anything, and the window in which they can't.
// Usually that is a venue that is dark; it can also be one whose doors are open
// but whose listings have gone out of reach, as a box office mid-upgrade is.
// A venue listed here transforms to nothing when its listings come back empty,
// instead of failing the run: an empty response from a venue we already know
// cannot answer is the truth about it, not evidence the scrape has broken. The
// `reason` says which kind of entry it is.
//
// The health probe reads the same list, and needs it for more than empty
// listings: a chain drops a shut venue from its own site list as readily as it
// empties its listings, and a tracked id missing from that list is otherwise
// the probe's hardest failure. See scripts/health/stand-down-for-closure.js.
//
// Everything here is temporary. An entry only applies inside its own window, so
// the venue goes back to failing loudly the moment the closure is meant to be
// over - a carve-out left behind by accident cannot quietly swallow a real
// breakage. Delete lapsed entries.
//
// The window is the announced closure and nothing more. A chain sells tickets
// ahead of the date, so listings come back before the doors do: the venue
// usually stops being empty part-way through its own window, and the entry
// simply stops mattering. Padding the end is therefore the wrong way round -
// all it buys is days in which a real breakage looks like the closure. Still
// empty once the venue is meant to be open is worth a red job either way,
// whether the works overran or the scrape broke.
//
// Every entry cites where the closure was announced. Listings simply being
// empty is never the evidence - that is the failure this carves an exception
// out of, not a reason to add one.
//
// Dates are inclusive `yyyy-MM-dd`, read in the pipeline's timezone
// (Europe/London).
const expectedClosures = [
  {
    venue: "canarywharf.com-summer-screens",
    from: "2026-09-01",
    until: "2027-04-30",
    // "Canary Wharf's Summer Screens returns [...] from Thursday 4 June until
    // Tuesday 1 September 2026." The estate deletes the season's event page
    // once the run is over rather than emptying it, so out of season the
    // venue's URL 404s.
    // https://cwg.com/press-release/canary-wharfs-summer-screens-return-with-3-month-programme-of-free-films-sports-and-games-29426/
    //
    // The window ends in April, not at the next season's opening night: the
    // page is season-specific (`/whats-on/film-club-2/` was 2026's), so next
    // year's listings arrive under a slug this venue does not yet point at.
    // Ending the window around when the 2026 season was announced (29 April)
    // turns that stale URL red while there is still time to re-point it,
    // instead of swallowing it until June.
    reason: "out of season, next Summer Screens season expected June 2027",
  },
  {
    venue: "myvue.com-finchley-road",
    from: "2026-08-28",
    until: "2026-09-04",
    // "Vue will be temporarily closed from Friday 28th August - Friday 4th
    // September for refurbishment works."
    // https://www.o2centre.co.uk/en/play-listing/vue
    reason: "refurbishment works, reopening Saturday 5th September 2026",
  },
  {
    venue: "royalalberthall.com",
    from: "2026-09-13",
    until: "2026-09-14",
    // "In order to keep our box office running smoothly we will be undertaking
    // a major upgrade to our booking system. Due to this, we will be unable to
    // process bookings for tickets, tours and restaurants online, over the
    // phone or in person from Sunday 13 - Monday 14 September. [...] We will be
    // able to take bookings online and over the phone again from Tuesday 15
    // September."
    // https://www.royalalberthall.com/about-the-hall/news/box-office-update
    //
    // Not a closure: the Hall is open and every film stays listed as On Sale.
    // The upgrade takes the dates with it - each event in the feed, in every
    // category and not just Film, comes back with an empty `Performances` - so
    // the transform holds 20 films and not one bookable showing. Recovery
    // carries the previous release's listings through the window, and can only
    // do so because this entry stops the transform throwing first.
    reason: "box office upgrade, bookings reopening Tuesday 15 September 2026",
  },
  {
    venue: "fulhampier.com",
    from: "2026-09-17",
    until: "2026-09-17",
    // Not a closure, and not an announcement either - the only entry here whose
    // evidence is our own observation, which is worth saying plainly. The venue
    // is open; its domain is what has gone. fulhampier.com delegates to Azure
    // DNS, and since roughly 01:00 today all four of NS1-05.AZURE-DNS.COM and
    // its siblings answer REFUSED for every name in the zone, so the site
    // resolves for nobody and the retrieve's navigation fails with
    // ERR_NAME_NOT_RESOLVED. Confirmed against both 1.1.1.1 and 8.8.8.8 ("Name
    // servers refused query (lame delegation?)"), and the registration is paid
    // to 2028-01-31, so this is a zone deleted or lapsed on their side rather
    // than a domain that has gone.
    //
    // One day, not a week. Nothing observed says when the zone comes back, so
    // any longer window would be invented; this one buys the run that is
    // blocked right now - a release for the other 434 venues, with transform's
    // recovery carrying Fulham Pier's own listings forward from the previous
    // release - and makes tomorrow a fresh decision rather than a window
    // quietly running on. While the domain is dark recovery's URL check cannot
    // reach the listings either, so what it carries is unverifiable and a
    // screening cancelled today would stay up: a second day of that is a choice
    // someone should make deliberately.
    reason: "DNS delegation failed, listings unreachable",
  },
  {
    venue: "stanleyarts.org",
    from: "2026-09-26",
    until: "2026-09-26",
    // Not a closure, and like Fulham Pier's entry the evidence is observation
    // rather than an announcement. The venue is open; its site answers nobody.
    // stanleyarts.org is hosted on SiteGround, whose bot protection has been
    // refusing every request since at least 03:14 today: our runner gets a 429
    // on the first page of the retrieve, on every attempt and every re-run;
    // elsewhere every URL on the domain - the home page included, with or
    // without www, over http or https - is a 202 "Robot Challenge Screen"
    // (`sg-captcha: challenge`) that a headless browser does not clear; and
    // the site would not load in an ordinary browser on either a home or a
    // mobile network.
    //
    // One day, for the same reason as Fulham Pier's: nothing observed says
    // when it lifts, and this buys the run that is blocked now - a release for
    // every other venue, with transform's recovery carrying Stanley Arts' two
    // listings forward from the previous release - and makes tomorrow a fresh
    // decision. Recovery cannot verify them past the same wall, so a screening
    // cancelled today would stay up.
    reason: "SiteGround refusing all requests, listings unreachable",
  },
  {
    venue: "museumofyouthculture.com",
    from: "2026-11-22",
    until: "2026-11-22",
    // Not a closure, and like the two entries above the evidence is our own
    // observation. Since this morning every page of museumofyouthculture.com -
    // the home page included, with or without www - answers a 302 to
    // `/cgi-sys/suspendedpage.cgi`, cPanel's "Account Suspended. This Account
    // has been suspended. Contact your hosting provider for more information."
    // The museum may well be open; its website is what the host has taken down.
    //
    // One day, for the same reason as Fulham Pier's: nothing observed says when
    // the account is reinstated, and this buys the run that is blocked now. The
    // venue's last release listed no films of its own, and events it books
    // through Luma still arrive from that source.
    reason: "website suspended by its host, listings unreachable",
  },
  {
    venue: "backyardcinema.co.uk",
    from: "2026-12-11",
    until: "2026-12-12",
    // Out of season, by the venue's own word: "Christmas at Backyard Cinema
    // 2025 has now come to an end", with no 2026 season announced and no
    // booking links anywhere on the site.
    // https://www.backyardcinema.co.uk/christmas-at-backyard-cinema-2025-london/
    //
    // The retrieve still points at last season's show, BYCXMAS25. Until
    // yesterday Ticketek answered that with its "doesn't exist" page, which the
    // retrieve saved as no events. Since this morning it answers with Akamai's
    // "Access Denied" instead, on every attempt, from every self-hosted runner,
    // and again after the router was restarted for a new IP - so it is the
    // dead show being refused, not us. The venue has nothing to list either way.
    //
    // One day, for the same reason as Fulham Pier's: it buys the run blocked
    // now and makes tomorrow a fresh decision. The lasting fix is a new
    // `siteId` once Backyard announces a season, or taking the venue out of the
    // retrieve until then.
    //
    // Extended to 5 December: the site is unchanged - Christmas 2025 still the
    // only Christmas page, Romeo + Juliet's tour also "has now come to an end",
    // and no booking links anywhere - and Ticketek still refuses BYCXMAS25.
    //
    // Lapsed on 5 December, and from the 6th Ticketek went back to its
    // "doesn't exist" page, which the retrieve saved as no events. On the
    // afternoon of 11 December it refused BYCXMAS25 again, on every attempt and
    // after the router was restarted for a new IP. Reopened for 11 and 12
    // December: the site still announces no 2026 season.
    reason: "out of season, last season's Ticketek show refused",
  },
  {
    venue: "feministfightback.org.uk",
    from: "2026-12-14",
    until: "2026-12-14",
    // Not a closure, and like Fulham Pier's entry the evidence is our own
    // observation. This is a source, not a venue: its retrieve has no venue of
    // its own to carry forward, so standing down saves no events. Since the
    // afternoon of 14 December every request to www.feministfightback.org.uk
    // hangs for about a minute and the connection is then closed with no
    // response (UND_ERR_SOCKET) - on two GitHub-hosted runners, on a
    // self-hosted runner, and in an ordinary browser on a home connection. It
    // retrieved at 05:00 the same day.
    //
    // Nothing is lost by standing down: the film club had no upcoming
    // screenings in any release since 12 December, the morning's included.
    //
    // One day, for the same reason as Fulham Pier's: nothing observed says when
    // the site comes back, and this buys the run that is blocked now.
    reason: "website not responding, listings unreachable",
  },
  {
    venue: "enchantedchristmascinema.co.uk",
    from: "2026-12-25",
    until: "2027-09-30",
    // "Enchanted Christmas Cinema is now closed for Christmas. [...] We'll be on
    // the hunt for new magical venues to turn into forest cinemas next year."
    // https://www.enchantedchristmascinema.co.uk
    //
    // This is a source, not a venue. Its last screenings were on 24 December,
    // and its venue pages are now sign-up forms with no schedule in them.
    //
    // No date has been announced for the next season, so the end of the window
    // is our estimate: 2026's schedule was up by mid-October, and ending before
    // that turns a page we can't read red in time for the next one. A season
    // that goes on sale sooner is still retrieved, as the source only stands
    // down when it can't read the schedule.
    reason: "out of season, next season expected December 2027",
  },
];

// The closure covering this venue today, or undefined if it has none - so a
// caller can say in the log which closure it is standing down for.
function getExpectedClosure(venueId, now = new Date()) {
  const today = format(now, "yyyy-MM-dd");
  return expectedClosures.find(
    ({ venue, from, until }) =>
      venue === venueId && from <= today && today <= until,
  );
}

module.exports = { expectedClosures, getExpectedClosure };
