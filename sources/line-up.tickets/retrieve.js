const {
  addMonths,
  endOfMonth,
  format,
  parseISO,
  startOfMonth,
} = require("date-fns");
const { fetchText, sleep, withJitter } = require("../../common/utils");
const {
  withPlaywrightSession,
} = require("../../common/get-page-with-playwright");
const SITES = require("./sites");

const API_BASE = "https://api.line-up.tickets/api";

// The box office is an app that reads everything from Line-Up's API, and the
// API answers nothing without the session the app opens for each visitor
// (`401 Could not validate credentials`). So the event pages are loaded in a
// browser and the API's answers are read off the responses the page itself
// receives, as a visitor's browser receives them - no token is handled here.
//
// A page asks for one calendar month of performances at a time (the grid's
// weeks, so a few days either side), and a `?date=YYYY-MM` shows that month.
// Its first load asks for the current month and then jumps to the first month
// with something on; every answer carries the event's whole span
// (`firstPerformance`, `lastPerformance`) and its count of upcoming
// performances (`numberOfResults`), so each month in the span is shown and the
// performances gathered are checked against that count.
//
// Each event page is loaded once, and its other months are shown by moving the
// app to them in place (see `showMonth`), never by loading the page again:
// every load opens a Line-Up session, and Line-Up refuses them once too many
// have been opened. On 1 December 2026, loading the page again for each month,
// the retrieve lost its session on its 24th event, and every load for the next
// seven minutes - across all three attempts, each in a fresh browser - was
// refused too.

function getEventIds(html, { boxOffice, listingPage }) {
  // Wix escapes the slashes in the links it writes into its page state.
  const unescaped = html.replaceAll("\\/", "/");
  const host = boxOffice.replace(/^https?:\/\//, "").replaceAll(".", "\\.");
  const ids = [
    ...unescaped.matchAll(new RegExp(`${host}/event/(\\d+)`, "g")),
  ].map(([, id]) => id);
  if (ids.length === 0) {
    throw new Error(`No ${boxOffice} event links found on ${listingPage}`);
  }
  return [...new Set(ids)].sort();
}

const isEventResponse = (url, id) => url === `${API_BASE}/event/${id}/`;

const isPerformancesResponse = (url, id) => {
  if (!url.startsWith(`${API_BASE}/performance/?`)) return false;
  return new URL(url).searchParams.get("event_id") === id;
};

// Every month from the first performance's to the last's.
function getMonths({ firstPerformance, lastPerformance }) {
  const months = [];
  const last = startOfMonth(parseISO(lastPerformance));
  for (
    let month = startOfMonth(parseISO(firstPerformance));
    month <= last;
    month = addMonths(month, 1)
  ) {
    months.push(format(month, "yyyy-MM"));
  }
  return months;
}

// The performances answer whose window holds the whole month. The page asks
// for the weeks its calendar grid shows, so a month's own answer starts on or
// before the 1st and ends on or after its last day. The month before's grid
// can run into this one's first days (December's ends on 3 January 2027), so
// holding the 1st alone isn't enough once earlier answers are reused.
const coversMonth = (url, month) => {
  const params = new URL(url).searchParams;
  const first = parseISO(`${month}-01`);
  return (
    params.get("start_date.gte") <= format(first, "yyyy-MM-dd") &&
    params.get("end_date.lte") >= format(endOfMonth(first), "yyyy-MM-dd")
  );
};

// Each API answer is waited for by name rather than by the page going quiet:
// the box office loads analytics alongside it, and a load that had settled by
// `networkidle` once still came back without the event's answer.
//
// The body is read as soon as the answer arrives: the first load's answer for
// the current month is followed at once by the app moving to the first month
// with something on, after which the browser no longer holds it.
async function readAnswer(page, url, matches) {
  let body;
  const response = await page.waitForResponse((r) => {
    if (!matches(r.url())) return false;
    body = r.ok() ? r.json() : undefined;
    return true;
  });
  if (!response.ok()) {
    throw new Error(
      `Line-Up answered ${response.url()} with ${response.status()}, loading ${url}`,
    );
  }
  return body;
}

// Every load of the page opens a new session with Line-Up before it asks for
// anything, and loads made back to back soon start failing to: the API answers
// without CORS headers, so the browser refuses the response, and the app shows
// "we can't find that page" without asking for the event at all. Loads a second
// or two apart, as a visitor clicks through, went 64 in a row without one; a
// retrieve loading as fast as it could lost a session on its thirteenth event
// and every reload after it. So loads are spaced out, and a failed session is
// waited out before the page is loaded again.
const SESSION_URL = "https://api.line-up.tickets/oauth/session/";
const LOAD_ATTEMPTS = 3;
const LOAD_DELAY_MS = 2_000;
const SESSION_RETRY_DELAY_MS = 30_000;

const sessionFailed = (page) =>
  page
    .waitForEvent("requestfailed", {
      predicate: (request) => request.url() === SESSION_URL,
    })
    .then((request) => {
      throw new SessionFailedError(request.failure()?.errorText);
    });

class SessionFailedError extends Error {
  constructor(reason) {
    super(`The box office could not open a Line-Up session (${reason})`);
  }
}

async function load(page, url, ...answers) {
  for (let attempt = 1; ; attempt += 1) {
    await sleep(withJitter(LOAD_DELAY_MS));
    const failed = sessionFailed(page);
    try {
      const [response, ...bodies] = await Promise.race([
        Promise.all([
          page.goto(url),
          ...answers.map((matches) => readAnswer(page, url, matches)),
        ]),
        failed,
      ]);
      if (!response?.ok()) {
        throw new Error(
          `The box office answered ${url} with ${response?.status()}`,
        );
      }
      return bodies;
    } catch (error) {
      if (!(error instanceof SessionFailedError) || attempt >= LOAD_ATTEMPTS) {
        throw error;
      }
      const wait = withJitter(SESSION_RETRY_DELAY_MS);
      console.log(
        ` ! - ${error.message} loading ${url}, reloading in ${Math.round(wait / 1000)}s ...`,
      );
      await sleep(wait);
    } finally {
      // The race is over either way; a session failing later belongs to the
      // next load, which listens for its own.
      failed.catch(() => {});
    }
  }
}

// Every performances answer the page receives, read as it arrives. The app
// keeps the months it has fetched and doesn't ask for them again when moved
// back to one - including the month its first load jumped to - so a month it
// has already been answered for is taken from here.
function collectPerformanceAnswers(page, id) {
  const answers = [];
  page.on("response", (response) => {
    if (!response.ok() || !isPerformancesResponse(response.url(), id)) return;
    const body = response.json();
    // Awaited when the month is needed, which may be never.
    body.catch(() => {});
    answers.push({ url: response.url(), body });
  });
  return answers;
}

// Moves the app to another month as its own calendar does - the router follows
// the address - so the month is fetched with the session the page already has.
async function showMonth(page, url, matches) {
  const [answer] = await Promise.all([
    readAnswer(page, url, matches),
    page.evaluate((target) => {
      /* global window, PopStateEvent */
      window.history.pushState(null, "", target);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, url),
  ]);
  return answer;
}

async function readEventPage(page, eventUrl, id) {
  const received = collectPerformanceAnswers(page, id);
  const [{ data: event }, firstAnswer] = await load(
    page,
    eventUrl,
    (url) => isEventResponse(url, id),
    (url) => isPerformancesResponse(url, id),
  );
  if (!event) throw new Error(`No event data was fetched by ${eventUrl}`);

  const performanceAnswers = [firstAnswer];
  const { metadata } = firstAnswer;
  if (metadata.numberOfResults > 0) {
    for (const month of getMonths(metadata)) {
      const covering = received.find(({ url }) => coversMonth(url, month));
      const answer = covering
        ? await covering.body
        : await showMonth(
            page,
            `${eventUrl}?date=${month}`,
            (url) => isPerformancesResponse(url, id) && coversMonth(url, month),
          );
      performanceAnswers.push(answer);
    }
  }

  const performances = new Map();
  for (const { data } of performanceAnswers) {
    for (const performance of data)
      performances.set(performance.id, performance);
  }
  if (performances.size !== metadata.numberOfResults) {
    throw new Error(
      `${eventUrl} has ${metadata.numberOfResults} performances, but its months ` +
        `held ${performances.size}`,
    );
  }

  return {
    event,
    performances: [...performances.values()].sort((a, b) => a.id - b.id),
  };
}

async function retrieve() {
  const events = {};

  await withPlaywrightSession(async (getPage) => {
    for (const site of SITES) {
      const ids = getEventIds(await fetchText(site.listingPage), site);
      const host = new URL(site.boxOffice).host;

      for (const id of ids) {
        const url = `${site.boxOffice}/event/${id}/`;
        // The page is opened blank so the listener is in place before the
        // event page makes its first calls.
        const { event, performances } = await getPage(
          "about:blank",
          `line-up-${host}-event-${id}`,
          (page) => readEventPage(page, url, id),
        );
        events[`${host}:${id}`] = {
          boxOffice: site.boxOffice,
          url,
          event,
          performances,
        };
      }
    }
  });

  return { events };
}

module.exports = retrieve;
