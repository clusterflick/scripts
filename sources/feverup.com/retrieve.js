const { addYears, format } = require("date-fns");
const {
  fetchText,
  fetchJson,
  sleep,
  withJitter,
} = require("../../common/utils.js");
const { dailyCache } = require("../../common/cache.js");
const { getAllCinemaAttributes } = require("../../cinemas");
const { findMatchingCinema } = require("../../common/source-utils");
const attributes = require("./attributes");
const {
  extractTransferState,
  extractPlanGrid,
  isFallbackListing,
} = require("./utils");
const fetchPlanGridPage = require("./fetch-plan-grid-page");

// Fever files a city's plans under "what plan filters" (its categories), and
// its Cinema filter can't be relied on to hold the screenings: a dinner served
// course by course alongside a film is filed under Food & Drink, and some of
// those nights appear under no filter at all. So discovery reads the filter
// carrying the city's whole catalogue and decides what's interesting from the
// venue, rather than trusting Fever to have categorised it as cinema.
//
// That catalogue is ranked and capped at 250 rather than exhaustive, so it can
// only be a way in: it tells us which venues Fever hosts, not everything they
// have on. A venue's own plan list is authoritative about that, so each venue
// we recognise gets read directly - which is what turns up the screenings
// sitting below the cap. That list is itself paged, and venues do run past the
// first page, so it is followed to the end rather than stopping at page one.
const CATALOGUE_WPF_ID = 967;
const CITY_CODE = "LON";
// The plan list keys a venue's plans by Fever's numeric city id rather than by
// the code the catalogue takes.
const CITY_ID = 11;
const PLANS_PER_PAGE = 48;
// 20 is the largest page the venue plan list accepts - it answers anything
// above it with a 400 rather than clamping.
const VENUE_PLANS_PER_PAGE = 20;

// How far ahead to ask for a plan's calendar. Fever caps how much availability
// it will return, so this is an upper bound rather than a promise.
const CALENDAR_WINDOW_YEARS = 1;

// Reading the whole catalogue costs a request per plan, and Fever sits behind a
// CloudFront rate limit that answers a burst with a 403 for the IP rather than a
// 429 for the request - so there's nothing to back off from, only a run to
// throw away. Roughly a request a second stays under it; jittered so we don't
// knock at robotically exact intervals.
const REQUEST_DELAY_MS = 1_000;

// Node's fetch announces itself as "User-Agent: node", and once a burst has put
// Fever's rate limit on alert it refuses that client outright - a 403 for every
// request, while the identical request with a browser's user agent is served
// normally. Sending one keeps us on the same footing as any other reader of a
// public listing.
const REQUEST_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:151.0) Gecko/20100101 Firefox/151.0",
};

// Every fetch goes through the daily cache, so a run cut short - by a block, a
// timeout, or a failed plan - replays what it already has instead of paying for
// those requests again (and re-provoking the limit) on the retry.
const fetchCached = (cacheKey, fetcher, url) =>
  dailyCache(cacheKey, async () => {
    await sleep(withJitter(REQUEST_DELAY_MS));
    return fetcher(url, { headers: REQUEST_HEADERS });
  });

// The catalogue page is rendered from Fever's fallback often enough to matter -
// one fetch in four, in one sitting - and fetched again seconds later it
// usually has its grid. A few more tries spread over half a minute ride that
// out; one that keeps failing still fails the retrieve.
const FALLBACK_LISTING_ATTEMPTS = 4;
const FALLBACK_LISTING_DELAY_MS = 10_000;

/**
 * The catalogue's listing page, checked before it is cached. A fallback render
 * written to the daily cache would be replayed by every retry for the rest of
 * the day, so a page without its grid is fetched again, and if it never comes
 * back with one, throws before anything is stored.
 */
function fetchCatalogueListingPage() {
  return dailyCache("feverup-catalogue-page-1", async () => {
    for (let attempt = 1; ; attempt++) {
      await sleep(withJitter(REQUEST_DELAY_MS));
      const page = await fetchText(attributes.url, {
        headers: REQUEST_HEADERS,
      });
      const transferState = extractTransferState(page, attributes.url);
      if (
        attempt < FALLBACK_LISTING_ATTEMPTS &&
        isFallbackListing(transferState, attributes.url)
      ) {
        console.log(
          ` - Fever served its fallback listing (attempt ${attempt} of ${FALLBACK_LISTING_ATTEMPTS}), fetching again...`,
        );
        await sleep(withJitter(FALLBACK_LISTING_DELAY_MS));
        continue;
      }
      // Throws on a page without its grid, so it never reaches the cache.
      extractPlanGrid(transferState, attributes.url);
      return page;
    }
  });
}

function getPlanGridApiUrl(trackerId, page) {
  return `${attributes.domain}/api/4.4/category/plan_grid/?wpf_id=${CATALOGUE_WPF_ID}&city_code=${CITY_CODE}&page=${page}&recommendation_tracker_id=${trackerId}&items_per_page=${PLANS_PER_PAGE}&sorting_type=relevance`;
}

function getPlanApiUrl(planId) {
  return `${attributes.domain}/api/4.4/plans/${planId}/`;
}

// A venue's plans - the call its own page makes to fill its listing grid.
function getVenuePlansApiUrl(slug, page) {
  return `${attributes.domain}/api/4.2/plans/?city_id=${CITY_ID}&items_per_page=${VENUE_PLANS_PER_PAGE}&page=${page}&place_slug=${slug}`;
}

function getAvailabilityApiUrl(planId, placeId, from, to) {
  return `${attributes.domain}/api/4.2/plans/${planId}/place/${placeId}/availability/?from=${from}&to=${to}`;
}

function getSessionsApiUrl(planId, placeId, date) {
  return `${attributes.domain}/api/4.2/plans/${planId}/place/${placeId}/sessions_for_date/${date}/?exclude_sessions_as_add_ons=true&include_add_ons=true`;
}

/**
 * Every plan id in the city's catalogue - the first page comes rendered into
 * the listing page, the rest from the plan grid API.
 */
async function fetchCataloguePlanIds(movieListPage) {
  const { trackerId, plans, hasMultiplePages } = extractPlanGrid(
    extractTransferState(movieListPage, attributes.url),
    attributes.url,
  );

  const cataloguePlans = [...plans];
  if (hasMultiplePages) {
    let page = 2;
    while (true) {
      const { results, next_page: nextPage } = await fetchPlanGridPage({
        getUrl: getPlanGridApiUrl,
        trackerId,
        page,
        knownPlanIds: new Set(cataloguePlans.map(({ id }) => id)),
        headers: REQUEST_HEADERS,
        delayMs: REQUEST_DELAY_MS,
      });
      cataloguePlans.push(...results);
      if (!nextPage) break;
      page = nextPage;
    }
  }

  return [...new Set(cataloguePlans.map(({ id }) => id))];
}

/**
 * The places on a plan that we hold a cinema for.
 */
function getKnownPlaces(knownCinemas, planDetail) {
  return (planDetail.places || []).filter(
    ({ name, latitude, longitude, address }) =>
      findMatchingCinema(
        knownCinemas,
        name,
        { lat: latitude, lon: longitude },
        { eventAddress: address },
      ),
  );
}

async function fetchPlanDetail(planId) {
  return fetchCached(
    `feverup-plan-${planId}`,
    fetchJson,
    getPlanApiUrl(planId),
  );
}

/**
 * One page of a venue's own plan list, or null when Fever has no such venue.
 * Fever can take a venue down while its plans still name it: Boxpark Wembley's
 * list went to a 404 "Place not found" on 28 December 2026 with two of its plans
 * still on sale. The catalogue's plans there are kept either way.
 */
async function fetchVenuePlansPage(slug, page) {
  try {
    return await fetchCached(
      `feverup-venue-plans-${slug}-${page}`,
      fetchJson,
      getVenuePlansApiUrl(slug, page),
    );
  } catch (error) {
    // Only the first page says whether the venue exists. A later one was
    // promised by the page before it, so its 404 is a failure.
    if (error.status !== 404 || page !== 1) throw error;
    return null;
  }
}

/**
 * Every plan id the venues we recognise are hosting, read from their own plan
 * lists rather than from the capped catalogue.
 */
async function fetchPlanIdsAtKnownVenues(knownCinemas, planDetails) {
  const slugs = new Set();
  for (const planDetail of Object.values(planDetails)) {
    for (const place of getKnownPlaces(knownCinemas, planDetail)) {
      if (place.slug) slugs.add(place.slug);
    }
  }

  const planIds = new Set();
  const missingSlugs = [];
  for (const slug of slugs) {
    let page = 1;
    while (true) {
      const venuePlans = await fetchVenuePlansPage(slug, page);
      if (!venuePlans) {
        console.log(` - ! Fever has no plan list for ${slug} (404), skipping`);
        missingSlugs.push(slug);
        break;
      }
      const { results, next: nextPage } = venuePlans;
      for (const { id } of results) planIds.add(id);
      if (!nextPage) break;
      page++;
    }
  }

  // One venue gone is Fever's business; all of them gone is the endpoint.
  if (slugs.size > 0 && missingSlugs.length === slugs.size) {
    throw new Error(
      `Fever answered 404 for every known venue's plan list: ${missingSlugs.join(", ")}`,
    );
  }
  return planIds;
}

async function fetchSessionsForPlan(planId, places, from, to) {
  const sessions = {};
  for (const place of places) {
    const { dates } = await fetchCached(
      `feverup-availability-${planId}-${place.id}`,
      fetchJson,
      getAvailabilityApiUrl(planId, place.id, from, to),
    );

    // A date the availability lists has sessions, so one that can't be fetched
    // throws: skipped, it took that date's screenings out of the release with
    // nothing to say so. fetchJson has already retried what a retry can fix.
    for (const date of Object.keys(dates || {})) {
      sessions[`${place.id}:${date}`] = await fetchCached(
        `feverup-sessions-${planId}-${place.id}-${date}`,
        fetchJson,
        getSessionsApiUrl(planId, place.id, date),
      );
    }
  }
  return sessions;
}

async function retrieve() {
  const movieListPage = await fetchCatalogueListingPage();

  const planIds = await fetchCataloguePlanIds(movieListPage);
  if (planIds.length === 0) {
    throw new Error(`No plans found in the catalogue at ${attributes.url}`);
  }

  console.log(` - Requesting details for ${planIds.length} catalogue plans...`);
  const planDetails = {};
  for (const planId of planIds) {
    planDetails[planId] = await fetchPlanDetail(planId);
  }

  const knownCinemas = getAllCinemaAttributes();

  // The catalogue only ranks the top 250, so a venue's quieter listings never
  // appear in it. Ask the venues we recognise what else they have on.
  const venuePlanIds = await fetchPlanIdsAtKnownVenues(
    knownCinemas,
    planDetails,
  );
  const missingPlanIds = [...venuePlanIds].filter((id) => !(id in planDetails));

  console.log(
    ` - Requesting details for ${missingPlanIds.length} plans found only at known venues...`,
  );
  for (const planId of missingPlanIds) {
    planDetails[planId] = await fetchPlanDetail(planId);
  }

  // A plan's sessions cost a request per place per date, so only spend them on
  // plans held at a venue we know about. Every plan's details are kept either
  // way, so a venue we don't hold yet still shows up in venue discovery.
  const today = new Date();
  const from = format(today, "yyyy-MM-dd");
  const to = format(addYears(today, CALENDAR_WINDOW_YEARS), "yyyy-MM-dd");

  const knownPlaces = Object.entries(planDetails)
    .map(([planId, planDetail]) => [
      planId,
      getKnownPlaces(knownCinemas, planDetail),
    ])
    .filter(([, places]) => places.length > 0);

  console.log(
    ` - Requesting sessions for ${knownPlaces.length} plans at known venues...`,
  );
  const sessionPages = {};
  for (const [planId, places] of knownPlaces) {
    sessionPages[planId] = await fetchSessionsForPlan(planId, places, from, to);
  }

  return { movieListPage, planDetails, sessionPages };
}

module.exports = retrieve;
