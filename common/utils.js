const crypto = require("node:crypto");
const fs = require("node:fs").promises;
const path = require("node:path");
const cheerio = require("cheerio");
const iconv = require("iconv-lite");
const { decode } = require("html-entities");
const { isAfter, startOfDay } = require("date-fns");
const stringify = require("json-stable-stringify");
const diff = require("fast-diff");
const slugify = require("slugify");
const { classifyFetchResponse, logRefusal } = require("./bot-challenge");
const {
  createOccasions,
  getTitleOccasions,
  mergeOccasions,
} = require("./occasions");

// Set only inside withReadCache - see there.
let readCache = null;

const readJSON = async (filePath) => {
  if (readCache) {
    if (!readCache.has(filePath)) {
      readCache.set(
        filePath,
        fs.readFile(filePath, "utf8").then((data) => JSON.parse(data)),
      );
    }
    return readCache.get(filePath);
  }
  const data = await fs.readFile(filePath, "utf8");
  return JSON.parse(data);
};

// Every readJSON inside `fn` parses each file once and hands every caller the
// same object. A source's findEvents reads its whole retrieved file on every
// call, which is nothing for a transform asking about one venue and most of
// the cost of asking about all of them: Eventbrite's is ~58MB, ~0.6s to parse,
// 474 times over. It is opt-in and scoped because the object is shared - a
// caller that mutated what it was given would change it for the next - so it
// belongs only around code shown to leave its data alone.
const withReadCache = async (fn) => {
  if (readCache) throw new Error("withReadCache does not nest");
  readCache = new Map();
  try {
    return await fn();
  } finally {
    readCache = null;
  }
};

// Wraps a function of something readJSON returned so it runs once per object.
// withReadCache spares a findEvents the parse, but most sources keep raw HTML
// and then run Cheerio over every stored page on every call - work that
// doesn't depend on the cinema asked about, and OutSavvy's ~0.8s of it per
// call is what remained of its sweep once the parse was shared. Keyed on the
// object itself: outside withReadCache each read hands back a fresh one, so
// nothing is ever reused and a transform behaves exactly as without this.
// The result is shared as the parsed data is, and the same rule holds - it
// must not be mutated. Only `data` is the key, so anything else passed must be
// fixed for a given `data` (the attributes that chose which file to read).
const memoiseOnData = (fn) => {
  const results = new WeakMap();
  return (data, ...rest) => {
    if (!results.has(data)) results.set(data, fn(data, ...rest));
    return results.get(data);
  };
};

// Write via a temporary file and rename into place. Renaming is atomic, so a
// reader never sees a half-written file - which matters because a timed-out
// pipeline step can leave an orphaned process still writing to the same path
// while the next attempt (or an artifact upload) is reading it.
// The temp name is unique per call so concurrent writers can't corrupt each
// other's temp file, and starts with a dot so artifact uploads configured with
// `include-hidden-files: false` skip any temp left behind by a killed process.
const writeJSON = async (filePath, value) => {
  const data = stringify(value, { space: 2 });
  const directory = path.dirname(filePath);
  const tempPath = path.join(
    directory,
    `.${path.basename(filePath)}.${crypto.randomUUID()}.tmp`,
  );

  try {
    await fs.writeFile(tempPath, data);
    await fs.rename(tempPath, filePath);
  } catch (e) {
    await fs.rm(tempPath, { force: true });
    throw e;
  }
};

const basicNormalize = (value = "") =>
  value.toLowerCase().replaceAll(",", "").replace(/\s+/g, " ").trim();

// Placeholder names that shouldn't be used for matching
const unhelpfulCrewNames = [
  /^various$/i,
  /^various\s+/i, // "Various Directors", "Various Mystery Directors", etc.
  /^tbc$/i,
  /^tba$/i,
  /^unknown$/i,
  /^n\/a$/i,
  /^none$/i,
  /^multiple$/i,
  /^multiple\s+/i, // "Multiple Directors", etc.
  /^mixed$/i,
  /^who knows/i, // "Who Knows?", etc.
  /collective$/i, // "Sake Collective", etc.
  /^the metropolitan opera$/i,
];

const isHelpfulCrewName = (name) =>
  !unhelpfulCrewNames.some((pattern) => pattern.test(name.trim()));

// Venues bill a director rather than just naming them. Two shapes turn up: a
// role, sometimes with an adjective in front ("award-winning director X",
// "renowned filmmaker X"), and an accolade ("BAFTA nominees X and Y", "Oscar
// winner X"). The billing is never part of the name, so a crew name that keeps
// it matches nobody. Each only strips when a name actually follows, leaving
// prose such as "filmmaker behind Bend It Like Beckham" alone rather than
// mangling it into something that looks like a real name.
// Cased by hand rather than with the `i` flag, which would make the uppercase
// lookahead match anything.
const crewNameBilling = [
  /^(?:[Tt]he\s+)?(?:[\w-]+\s+){0,2}(?:[Dd]irector|[Ff]ilm-?maker)s?\s+(?=\p{Lu})/u,
  /^(?:[Tt]he\s+)?[\w-]+\s+(?:[Nn]ominee|[Ww]inner)s?\s+(?=\p{Lu})/u,
];

// Clean up crew names by removing common prefixes/suffixes
const cleanCrewName = (name) =>
  crewNameBilling
    .reduce((cleaned, billing) => cleaned.replace(billing, ""), name.trim())
    .replace(/\s+\.$/g, "") // Remove trailing " ."
    .trim();

const sanitizePathSegment = (value = "") => {
  return value
    .normalize("NFKC")
    .replace(/\0/g, "")
    .replace(/[/\\]+/g, "-") // replace separators
    .replace(/^[.\s]+/, "") // avoid hidden files / traversal
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "") // whitelist chars
    .slice(0, 255);
};

// A search term is a film title, and `slugify` keeps only latin characters - so
// a title written entirely in another script reduces to an empty string. Empty
// is unusable twice over: as a URL path segment it asks a search endpoint for
// nothing (Metacritic answers `search//web` with a 400), and as a cache key
// every such title would share one file and be served back another film's
// results. Fall back to a digest of the term - unreadable, but distinct.
// A request always carries the term itself, percent-encoded, never this slug.
const getSearchSlug = (term = "") => {
  const slug = slugify(term, { strict: true }).toLowerCase();
  if (slug) return slug;
  return crypto.createHash("sha256").update(term).digest("hex").slice(0, 16);
};

const sortAndFilterMovies = (movies) => {
  const startOfToday = startOfDay(new Date());

  const updatesMovies = movies.reduce((populatedMovies, movie) => {
    const performances = movie.performances
      .filter(({ time }) => isAfter(time, startOfToday))
      .sort((a, b) => a.time - b.time);

    // Remove movies which don't have any performances
    if (performances.length === 0) return populatedMovies;
    return populatedMovies.concat({ ...movie, performances });
  }, []);

  return updatesMovies.sort((a, b) => a.title.localeCompare(b.title));
};

const getMovieTitleAndYearFrom = (title) => {
  const hasYear = title.trim().match(/^(.*?)\s*\((\d{4})\)$/);
  if (hasYear)
    return {
      title: hasYear[1].trim(),
      year: hasYear[2],
    };
  return { title };
};

const convertToList = (value) => {
  if (!value) return [];
  const list = value
    .split(/,|\n|\||\/|&|;|•/g)
    .map((value) => value.replace(/\s+/g, " ").trim());
  return list.filter((item) => item !== "");
};

// Lists have already been split on their separators by the time this runs, so
// an Oxford comma leaves the conjunction stranded at the front of the last
// item: "Mo Chara, DJ Próvaí, and Michael Fassbender" splits to
// [..., "and Michael Fassbender"], which the joiner never matches. Strip a
// leading conjunction as well as splitting on the joined form. Matched with a
// trailing space so names that merely start with the word ("Andrea Arnold")
// are left alone.
//
// "+" is the second default alongside "and" because some sources join two
// whole films' worth of names this way rather than sending separate films -
// e.g. Savoy Systems' double-bill listings give Director/Cast as "Robin
// Hardy + Kōji Shiraishi". A single joiner can still be passed to override
// both defaults, as the tests do with " with ".
const splitConjoinedItemsInList = (list, joiners = [" and ", " + "]) => {
  const joinerList = Array.isArray(joiners) ? joiners : [joiners];

  return joinerList.reduce((currentList, joiner) => {
    const conjunction = joiner.trim().toLowerCase();
    const removeLeadingJoiner = (value) => {
      // An item that is nothing but the conjunction is left-over punctuation
      // rather than a value, so drop it.
      if (value.toLowerCase() === conjunction) return "";
      return value.toLowerCase().startsWith(`${conjunction} `)
        ? value.slice(conjunction.length + 1).trim()
        : value;
    };

    return currentList.reduce(
      (updatedList, item) =>
        updatedList.concat(
          item
            .split(joiner)
            .map((value) => removeLeadingJoiner(value.trim()))
            .filter((value) => value !== ""),
        ),
      [],
    );
  }, list);
};

const classifications = ["U", "PG", "12", "12A", "15", "18"];
const getValidClassification = (value = "") => {
  const sanitizedValue = (value ?? "")
    .toLowerCase()
    .replace("+", "")
    .replace("*", "")
    .replace("(", "")
    .replace(")", "")
    .replace(" certificate", "")
    .replace("advised ", "")
    .replace("r18", "18")
    .trim()
    .toUpperCase();
  return classifications.includes(sanitizedValue) ? sanitizedValue : undefined;
};

// Split a trailing classification off a title, e.g. "Harvest (18)" ->
// { title: "Harvest", classification: "18" }. Only strips the parenthetical
// when it's a valid certificate, so titles ending in other parens (years,
// etc.) are left untouched.
const parseTitleAndClassification = (titleText) => {
  const match = titleText.match(/^(.*?)\s*\(([A-Z0-9]+)\)\s*$/);
  const classification = match && getValidClassification(match[2]);
  return classification
    ? { title: match[1], classification }
    : { title: titleText };
};

const parseMinsToMs = (value) => parseInt(value, 10) * 60 * 1000;

const sanitizeRichText = (value = "") =>
  decode(
    value
      .replaceAll("\\n", "\n")
      .replaceAll("\\", "")
      .replaceAll("<br />", "\n")
      .replaceAll("<br>", "\n")
      .replaceAll("<p>", "\n")
      .replaceAll("</p>", "\n")
      .replaceAll("<strong>", "")
      .replaceAll("</strong>", "")
      .replaceAll("<em>", "")
      .replaceAll("</em>", "")
      .replaceAll("<font>", "")
      .replaceAll("</font>", "")
      .replaceAll("<i>", "")
      .replaceAll("</i>", "")
      .replaceAll("<b>", "")
      .replaceAll("</b>", "")
      .replaceAll("<u>", "")
      .replaceAll("</u>", "")
      .replaceAll("<ul>", "")
      .replaceAll("</ul>", "")
      .replaceAll("<li>", "")
      .replaceAll("</li>", "")
      .replaceAll(/<span[^>]*>/gi, "")
      .replaceAll("</span>", "")
      .trim(),
  );

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Apply +/- 20% jitter so the ~10 concurrent venue jobs hitting the same shared
// capacity pool don't retry in lockstep and synchronise their load spikes.
const withJitter = (ms, ratio = 0.2) => {
  const delta = ms * ratio;
  return Math.round(ms - delta + Math.random() * 2 * delta);
};

// Undici rejects every network-level failure as a bare "fetch failed" TypeError
// and hides the actual reason (ECONNRESET, ETIMEDOUT, ENOTFOUND, ...) on
// `cause`. Without this, every connection problem logs as the same
// uninformative string and a host shedding our traffic is indistinguishable
// from a broken runner.
const describeError = (error) => {
  const detail = error.cause?.code ?? error.cause?.message;
  return detail ? `${error.message}: ${detail}` : error.message;
};

const withRetry = async (
  fn,
  {
    retries = 1,
    delayMs = 30_000,
    backoffFactor = 1,
    label = "Operation",
    // Not every failure is worth waiting on. A permanent one - a 404, a
    // rejected key - answers the same way on every attempt, so retrying it
    // only delays the real error by the whole budget. Callers that can tell
    // the two apart say so here; the default retries everything, which is what
    // a caller without that knowledge needs.
    shouldRetry = () => true,
  } = {},
) => {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      // Out of attempts, or an error no amount of waiting will change: stop
      // here rather than running the remaining attempts into the same wall.
      if (attempt >= retries || !shouldRetry(error)) {
        console.log(` ! - ${label} failed (${describeError(error)})`);
        break;
      }

      // Honour a server-provided Retry-After (e.g. on a 429) when present,
      // otherwise back off from the configured delay. `backoffFactor` of 1
      // keeps the historic fixed-delay behaviour; a higher factor widens the
      // gap each attempt so a short retry budget can still span a longer dip.
      // Jittered either way, so a fixed cadence can't keep landing in the
      // same throttle window and concurrent jobs don't retry in lockstep.
      const backoff = delayMs * backoffFactor ** attempt;
      const wait = error.retryAfterMs ?? withJitter(backoff);
      console.log(
        ` ! - ${label} failed (${describeError(error)}), retrying in ${Math.round(wait / 1000)}s...`,
      );
      await sleep(wait);
    }
  }
  throw lastError;
};

// HTTP statuses worth retrying: 429 (rate limited) and transient upstream
// failures. Other non-ok statuses (404, 401, etc.) are not transient and
// should fail immediately rather than burning the retry budget.
//
// 520-524 are Cloudflare's own answers for an origin that misbehaved behind it
// (an empty or unreadable reply, a refused or timed-out connection, a reply
// that took too long) - the same transient upstream failures as 502/504, worn
// under Cloudflare's codes. Wilton's voided a retrieve on a 520 from one of its
// event pages, a different page on each of three attempts: a per-request retry
// would have carried it, while re-running the whole venue just drew another
// page into the same lottery. 525/526 (TLS handshake, invalid certificate) are
// left out, being configuration rather than load.
const RETRYABLE_STATUSES = new Set([
  429, 502, 503, 504, 520, 521, 522, 523, 524,
]);

// Retry-After is either a number of seconds or an HTTP date. Returns ms, or
// undefined when absent/unparseable so the caller falls back to its own delay.
const parseRetryAfter = (value) => {
  if (!value) return undefined;
  const seconds = Number(value);
  if (!Number.isNaN(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return undefined;
};

// Build a fetch error that carries the HTTP status, so callers can tell a
// rate-limit/upstream failure (429/503/...) apart from a not-found (404) and
// react accordingly rather than treating every failure the same.
const fetchError = (url, response) => {
  const error = new Error(
    `Failed to fetch ${url} - ${response.status} ${response.statusText}`,
  );
  error.status = response.status;
  return error;
};

// Log a bot refusal wherever one is met, so a run that fails further on - a
// missing selector, an empty listing - says that it was refused rather than
// leaving that to be worked out from the symptom. Report only: the response is
// handed back exactly as it would have been, and a failure here is swallowed,
// because whether a refusal matters is the caller's call. The body of a refused
// response is read from a clone, leaving the original unread for the caller.
const reportRefusal = async (url, response) => {
  try {
    const body =
      !response.ok && typeof response.clone === "function"
        ? await response.clone().text()
        : undefined;
    const refusal = classifyFetchResponse(response, body);
    if (refusal) logRefusal(refusal, url);
  } catch {
    // Detection is best-effort and must never change what the fetch returns.
  }
};

// Who to contact about the bot, sent as a `From` header (RFC 9110 10.1.2, the
// mailbox of the person responsible for an automated agent) so a site owner
// who finds it in their logs can reach us, and search their way to
// clusterflick.com/bot. Only on our direct requests: those already announce
// themselves as `User-Agent: node`, so naming who sent them costs nothing a
// detector couldn't already see. Browser sessions and the sources that send a
// browser's user agent are left alone, since an extra header on a browser
// fingerprint is itself a sign it isn't one.
//
// Off unless IDENTIFY_BOT is "true", so it can be turned on a workflow at a
// time and turned back off with an env var rather than a revert. A caller's
// own `From` wins, and one setting its own `User-Agent` gets nothing added.
const BOT_CONTACT = "hello@clusterflick.com";

const shouldIdentifyBot = () => {
  const value = basicNormalize(process.env.IDENTIFY_BOT || "false");
  if (!["true", "false"].includes(value)) {
    throw new Error(
      `Unknown IDENTIFY_BOT "${process.env.IDENTIFY_BOT}". Use "true" or "false".`,
    );
  }
  return value === "true";
};

const withBotContact = (options, identify) => {
  if (!identify) return options;
  const headers = new Headers(options.headers);
  // A caller that sets its own user agent is sending a browser's (Fever,
  // Humanitix), and that request has to stay looking like one.
  if (headers.has("user-agent")) return options;
  if (!headers.has("from")) headers.set("From", BOT_CONTACT);
  return { ...options, headers };
};

const fetchWithRetry = async (
  url,
  options = {},
  { retries = 1, delayMs = 30_000, backoffFactor = 1, retryStatuses = [] } = {},
) => {
  // Some hosts express throttling with a status that is normally permanent, so
  // let a caller widen the retryable set for the specific endpoint that does it
  // rather than making it retryable everywhere.
  const retryable = retryStatuses.length
    ? new Set([...RETRYABLE_STATUSES, ...retryStatuses])
    : RETRYABLE_STATUSES;
  // Read before the first attempt, so a misconfigured toggle fails the request
  // outright rather than being retried like a network error.
  const identifyBot = shouldIdentifyBot();
  return withRetry(
    async () => {
      // A function is called afresh for each attempt, for a request that must
      // be rebuilt to be resent - one signed with a timestamp, say, which would
      // otherwise go out again stale.
      const response = await fetch(
        url,
        withBotContact(
          typeof options === "function" ? options() : options,
          identifyBot,
        ),
      );
      await reportRefusal(url, response);
      // A 429/503 is a *successful* fetch with a non-ok response, so it never
      // throws on its own — surface it as an error here so withRetry backs off
      // and retries instead of passing the failure straight through.
      if (retryable.has(response.status)) {
        const error = fetchError(url, response);
        error.retryAfterMs = parseRetryAfter(
          response.headers.get("retry-after"),
        );
        throw error;
      }
      return response;
    },
    // The URL is in the label so a retry line says which request is failing;
    // without it a long crawl logs an untraceable wall of identical warnings.
    { retries, delayMs, backoffFactor, label: `Fetch ${url}` },
  );
};

const fetchText = async (url, options, retryConfig) => {
  const response = await fetchWithRetry(url, options, retryConfig);
  if (!response.ok) throw fetchError(url, response);
  return response.text();
};

const fetchWin1252Text = async (url, options, retryConfig) => {
  const response = await fetchWithRetry(url, options, retryConfig);
  if (!response.ok) throw fetchError(url, response);
  const buffer = Buffer.from(await response.arrayBuffer());
  return iconv.decode(buffer, "win1252");
};

const fetchJson = async (url, options, retryConfig) => {
  const response = await fetchWithRetry(url, options, retryConfig);
  if (!response.ok) throw fetchError(url, response);
  return response.json();
};

const getText = ($el) => $el.text().trim();

// What a page that failed a selector check actually was. The opening bytes of
// the HTML are usually <head> boilerplate, so name the page and quote its text
// instead - enough to tell an error, holding or refusal page from a redesign.
const describePageContent = ($, html) => {
  const limit = 500;
  const truncate = (text) =>
    text.length > limit ? `${text.slice(0, limit)}\n... [truncated]` : text;

  const $body = $("body");
  const $visible = $body.clone();
  $visible.find("script, style, noscript, template, svg").remove();
  const text = $visible.text().replace(/\s+/g, " ").trim();
  if (!text) return truncate(html);

  const bodyTag = `<body${Object.entries($body.attr() || {})
    .map(([name, value]) => ` ${name}="${value.replace(/\s+/g, " ").trim()}"`)
    .join("")}>`;
  return [
    `Title: ${$("title").first().text().trim() || "(none)"}`,
    `Body: ${bodyTag}`,
    `Text: ${truncate(text)}`,
  ].join("\n");
};

const assertSelector = (html, selector, message) => {
  const $ = cheerio.load(html);
  if ($(selector).length === 0) {
    console.log(
      `Page content at failure (${html.length} characters), snippet:\n\n-----\n${describePageContent($, html)}\n-----`,
    );
    throw new Error(
      message ||
        `Expected "${selector}" not found — the page structure may have changed`,
    );
  }
};

// The link from each item of a listing, throwing on an item that has none.
//
// For a listing whose items are where its detail pages come from, and which
// can be empty on purpose - a seasonal or occasional venue with nothing on.
// That rules out throwing when nothing is found, and a retrieve that only
// asserts the listing's container then passes just as quietly when the items'
// links change: the container is still there, every item is still there, and
// none of them matches the link selector any more, so no page is fetched and
// the transform, finding none, sees a venue with nothing on. That is how
// Omniplex's retrieve fetched no film pages in November 2026. An item with no
// link is never nothing on, so it throws, and an empty listing still passes.
//
// `items` is a Cheerio selection, so a retrieve can narrow it first (Hyde
// Park's cinema cards, among its other events).
const getListingLinks = ($, items, linkSelector) =>
  items.toArray().map((item) => {
    const href = $(item).find(linkSelector).first().attr("href");
    if (!href) {
      throw new Error(
        `A listing item has no "${linkSelector}" link — the page structure may have changed`,
      );
    }
    return href;
  });

const screenNumberMapping = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const getScreen = (screen) => {
  if (typeof screen !== "string" || !screen) return undefined;

  const screenNumber = screen
    .toLowerCase()
    .replace("screen", "")
    .replace("nft", "")
    .replace("kia", "")
    .replace("(unreserved)", "")
    .replace(/^s(\d+)$/i, "$1")
    .trim();

  const mappedScreenNumber = screenNumberMapping[screenNumber.toLowerCase()];
  if (mappedScreenNumber) return `${mappedScreenNumber}`;

  // If we couldn't condense the screen down to a number, it's probably got a
  // name like "Cinema 1" (Barbicon) or "Reuben Library" (BFI), so just return
  // the original value
  if (`${parseInt(screenNumber, 10)}` !== screenNumber) return screen;

  return screenNumber;
};

// An unparseable date used to become `time: NaN`, which the past-performance
// filter in `sortAndFilterMovies` then discarded exactly like a screening that
// had genuinely already happened — silently dropping the showing before schema
// validation could reject it. Throw here so a broken date parser fails at the
// venue that produced it.
const createPerformance = ({
  date,
  notesList = [],
  url,
  screen,
  status = {},
  accessibility,
  format,
  occasions,
}) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error(`createPerformance: invalid date (received ${date})`);
  }
  // Checked here rather than left to the schema, because a missing value
  // would otherwise be filled from the notes alone and pass validation -
  // silently skipping the title and description the venue should have read.
  if (!occasions) {
    throw new Error(
      "createPerformance: occasions is required (use createOccasions)",
    );
  }

  const notes = notesList
    .map((value) => value?.trim())
    .filter((value) => !!value)
    .join("\n")
    .trim();

  return {
    time: date.getTime(),
    notes,
    bookingUrl: typeof url === "function" ? url() : encodeURI(url),
    screen: getScreen(screen),
    status,
    // The notes are this performance's own text, like its title, but they
    // only exist once joined here - so they are read here, for every venue,
    // rather than at each call site. They can add a provision the venue's own
    // data and title did not carry, never remove one.
    accessibility: accessibility && {
      ...getNotesAccessibility(notes),
      ...accessibility,
    },
    format,
    // Occasions are read from the notes for the same reason.
    // Each note is read on its own, so one note's "pre-recorded" can't cancel
    // another's Q&A.
    occasions: notes
      .split("\n")
      .map((note) => getTitleOccasions(note))
      .reduceRight(
        (merged, noteOccasions) => mergeOccasions(noteOccasions, merged),
        occasions,
      ),
  };
};

// Eventbrite serves one event from either of its country domains, so the
// Cinema Museum links "eventbrite.co.uk/e/<id>" for a screening the source
// reaches at "eventbrite.com/checkout-external?eid=<id>". Same organiser, same
// event, so fold the pair to one host rather than reading them as two sellers.
const EVENTBRITE_HOST = /^eventbrite\.(?:com|co\.uk)$/;

// Compared with any leading "www." dropped, so a venue linking to
// "www.japanesefilm.club" and a source linking to "japanesefilm.club" are
// recognised as the same organiser. Returns undefined for anything that isn't
// an absolute URL, which callers must treat as "identifies nothing".
const getBookingHost = (bookingUrl = "") => {
  try {
    const host = new URL(bookingUrl).host.replace(/^www\./, "").toLowerCase();
    return EVENTBRITE_HOST.test(host) ? "eventbrite.com" : host;
  } catch {
    return undefined;
  }
};

// Venues hand booking for some screenings over to the organiser running them —
// the Lexi lists "Japanese Film Club: Kamikaze Girls" but sends bookings to
// japanesefilm.club, and Coldharbour Blue sends its film club nights to
// thecliq.app — and the source covering that organiser finds the same screening.
// That gives us the same screening twice, so drop the sourced copy wherever the
// venue already books through the organiser.
//
// The two sides rarely agree on the link. For one screening of Shall We Dance?
// the Phoenix linked japanesefilm.club's film page while japanesefilm.club
// linked its own per-performance page; for Night Is Short, Walk On Girl the Rio
// linked a japanesefilm.club seat-select URL. Only the Lexi happened to publish
// the identical URL, so matching on the URL alone deduplicated one venue in
// three. Time plus booking host identifies the screening however each side
// spells the link.
//
// Bookings on the venue's own domain are excluded from that: they say nothing
// about who is running the night, and a venue can genuinely have two of them at
// the same time across screens (the Phoenix opens Con Air and As Good as It Gets
// together). Those still have to match exactly to be dropped.
//
// An exact match ignores an empty fragment. The Cinema Museum and gel.now both
// link Ticketlab, and one or other adds a bare "#/" ("...-tickets#/"), which
// left both copies of a screening standing. Time plus host can't catch that one:
// gel.now gives doors opening as the start, an hour early on some nights. A
// fragment with a route in it can name the event itself (a booking app's
// "#/event/123"), so only an empty one is dropped.
//
// A leading "www." is ignored too, as getBookingHost ignores it. The Cinema
// Museum links "www.outsavvy.com/event/40777/..." for the Programmers of
// Tomorrow all-dayer, which OutSavvy itself gives without the "www." - and an
// hour early, so again only the link could have matched them.
const getBookingKey = (bookingUrl) =>
  basicNormalize(bookingUrl)
    .replace(/^(https?:\/\/)www\./, "$1")
    .replace(/#\/?$/, "");

const removeAlreadyListedPerformances = (
  movies,
  listOfSourcedEvents,
  { venueDomain } = {},
) => {
  const venueHost = getBookingHost(venueDomain);
  if (!venueHost) {
    throw new Error(
      `removeAlreadyListedPerformances: venueDomain must be an absolute URL (received ${venueDomain})`,
    );
  }

  const venuePerformances = movies.flatMap(({ performances }) => performances);

  const venueBookingUrls = new Set(
    venuePerformances
      .map(({ bookingUrl }) => getBookingKey(bookingUrl))
      // A performance without a booking URL identifies nothing, so it must not
      // become a key that matches other performances lacking one too.
      .filter((bookingUrl) => bookingUrl !== ""),
  );

  const venueHandedOverSlots = new Set(
    venuePerformances
      .map(({ time, bookingUrl }) => ({
        time,
        host: getBookingHost(bookingUrl),
      }))
      .filter(({ host }) => host && host !== venueHost)
      .map(({ time, host }) => `${time}|${host}`),
  );

  return listOfSourcedEvents.map((event) => ({
    ...event,
    performances: event.performances.filter(({ time, bookingUrl }) => {
      if (venueBookingUrls.has(getBookingKey(bookingUrl))) return false;
      const host = getBookingHost(bookingUrl);
      return !(host && venueHandedOverSlots.has(`${time}|${host}`));
    }),
  }));
};

// Refine a list of performance notes against a venue's curated label lists.
// Each note is either a bare label ("Requires 3D glasses") or a
// "Label: description" pair. The label (text before the first ": ") is matched
// against two sets:
//   - strip: the description is redundant gloss, so keep the label alone
//     (e.g. "Dolby Atmos: Screenings that use Dolby Atmos sound" -> "Dolby Atmos")
//   - drop: both label and description are generic, so remove the note entirely
// Anything not listed is passed through untouched, so info-bearing notes
// (prices, ID/age requirements, safety warnings) are preserved.
const stripNoteLabels = (notesList, { strip = [], drop = [] } = {}) => {
  const stripSet = new Set(strip);
  const dropSet = new Set(drop);
  return notesList.reduce((refined, note) => {
    if (typeof note !== "string") return refined;
    const separatorIndex = note.indexOf(": ");
    const label = (
      separatorIndex === -1 ? note : note.slice(0, separatorIndex)
    ).trim();
    if (dropSet.has(label)) return refined;
    if (stripSet.has(label)) return refined.concat(label);
    return refined.concat(note);
  }, []);
};

// Film clubs and collectives that hire a venue for the night credit themselves
// on a line of their own — "Waltham Forest Cinema Project presents ...", or the
// inverted "Presented by Distorted Frame, a film club which ..." — and nowhere
// else on the page, so without this the attribution is lost. Each phrasing
// bounds the name differently: "presents" closes it, while the inverted form
// runs to the first comma or sentence break, before any gloss on who they are.
// Try the inverted form first, as the more specific of the two.
//
// Both anchor to the start of the text they're given, and callers choose what
// to offer: a credit buried mid-sentence is far likelier to be prose ("The film
// presents a bleak vision ...") than an attribution.
// The lead-in and the "to you" are optional because a credit is as often
// written out as a sentence ("This event is presented to you by The Witch Of
// Popcorn") as it is stated flat.
//
// A joint credit ("Waltham Forest Cinema Project in collaboration with Queer
// East showcase ...") names both and is followed by any verb, so the second
// name is bounded by its own capitalised words instead. It comes before
// "presents" so a joint credit isn't read as one long name.
const ORGANISATION_NAME =
  "[A-Z0-9][^\\s.,;:!?]*(?:\\s+(?:(?:of|the|and|for|&)\\s+)*[A-Z0-9][^\\s.,;:!?]*)*";
const PRESENTER_PATTERNS = [
  /^(?:this (?:event|screening|film) is )?presented (?:to you )?by\s+([^.,;:!?\n]{3,80})/i,
  new RegExp(
    `^([^.!?\\n]{3,80}?)\\s+in collaboration with\\s+(${ORGANISATION_NAME})`,
  ),
  /^([^.!?\n]{3,80}?)\s+presents?\s/i,
];

// Only accept a name that reads like an organisation — opening and closing on a
// capitalised word ("Distorted Frame") — so ordinary prose isn't mistaken for a
// credit. Biased towards missing a credit over inventing one.
const looksLikeOrganisation = (name) => {
  const words = name.split(/\s+/);
  return /^[A-Z0-9]/.test(words[0]) && /^[A-Z0-9]/.test(words.at(-1));
};

// A venue presenting with someone else names only its partner - "Presented in
// collaboration with Cine Brazil" (the Lexi). Read as the joint credit below,
// "Presented" would be taken for the first presenter. The partner didn't
// present it alone, so the note keeps the venue's own words.
const PRESENTED_WITH_PATTERN = new RegExp(
  `^(?:(?:this (?:event|screening|film) is|these screenings are) )?presented (in (?:collaboration|partnership|association)) with\\s+(${ORGANISATION_NAME})`,
  "i",
);

const getPresenterNote = (text) => {
  const presentedWith = text.match(PRESENTED_WITH_PATTERN);
  if (presentedWith) {
    const [, connection, partner] = presentedWith;
    return looksLikeOrganisation(partner)
      ? `Presented ${connection.toLowerCase()} with ${partner.trim()}`
      : null;
  }

  for (const pattern of PRESENTER_PATTERNS) {
    const match = text.match(pattern);
    if (!match) continue;

    const presenters = match.slice(1).map((name) => name.trim());
    if (!presenters.every(looksLikeOrganisation)) continue;

    return `Presented by ${presenters.join(" and ")}`;
  }
  return null;
};

const attemptEncodingFix = (value) => {
  try {
    return decodeURIComponent(escape(value));
  } catch {
    return value;
  }
};

const removeNotes = (value) => {
  // Remove role notes, e.g. "Meryl Streep (Narration)" -> "Meryl Streep"
  return value.replace(/\([^)]+\)$/i, "").trim();
};

const convertNamesTextToList = (names) =>
  splitConjoinedItemsInList(convertToList(names))
    .map(attemptEncodingFix)
    .map(removeNotes);

const createOverview = ({
  duration,
  year,
  categories = "",
  directors = "",
  actors = "",
  classification,
  trailer,
}) => {
  const processedDirectors = Array.isArray(directors)
    ? directors
    : convertNamesTextToList(directors);

  const processedActors = Array.isArray(actors)
    ? actors
    : convertNamesTextToList(actors);

  return {
    duration: parseMinsToMs(duration) || undefined,
    year: year ? `${year}` : undefined,
    categories: Array.isArray(categories)
      ? categories
      : splitConjoinedItemsInList(convertToList(categories)),
    directors: processedDirectors.map(cleanCrewName).filter(isHelpfulCrewName),
    actors: processedActors.map(cleanCrewName).filter(isHelpfulCrewName),
    classification: getValidClassification(classification),
    trailer: trailer || undefined,
  };
};

const audioDescriptionMatchers = [
  /\bAD\b/, // "AD: Film Name" or "Film (AD)" — uppercase only to avoid false positives
  /Audio Descri/i, // "Audio Described", "Audio Description"
];

const relaxedMatchers = [
  /Relaxed Screen/i,
  /Relaxed Preview/i,
  /^Relaxed /i,
  /\(Relaxed\)/i,
  /Dementia[-\s]Friendly/i,
  /Dementia Film Club/i,
  /Neurodiver(?:gent|se)[-\s]Friendly/i,
  /SEND[-\s]Friendly/i,
  /Autism[-\s]Friendly/i,
  /Sensory[-\s]Friendly/i,
];

const babyFriendlyMatchers = [
  /Parents? ([&+]|and) Baby/i,
  /Baby\s*([&+]|and)\s*1/i,
  /Carers? ([&+]|and) Bab(?:y|ies)/i,
  /\bC&B:/i,
  /Kids['’]? ((Movie|Film) )?Club/i,
  /Babykino:/i,
  /Family Film Club/i,
];

// "Dog Friendly Screening:", "Dog-Friendly - ...", "(dog-friendly movie night)"
const dogFriendlyMatchers = [/\bDog[-\s]?Friendly\b/i];

const subtitledMatchers = [
  /Subtitl?e[ds]/i,
  /Subbed/i,
  /\(Sub\)/i,
  /Subs\)/i,
  /with Subtitles/i,
  /\(SS\)/i,
];

const hardOfHearingMatchers = [
  /Caption(?:ed)?/i,
  /\bHOH\b/i,
  /Hard of Hearing/i,
  /\bSDH\b/i,
  /\bBSL\b/i,
  /Descriptive Subtitles/i,
  /\bCC\b/,
  /\bOC\b/,
];

const getTitleAccessibility = (title) => {
  const titleAccessibility = {};
  if (audioDescriptionMatchers.some((matcher) => !!title.match(matcher))) {
    titleAccessibility.audioDescription = true;
  }
  if (relaxedMatchers.some((matcher) => !!title.match(matcher))) {
    titleAccessibility.relaxed = true;
  }
  if (babyFriendlyMatchers.some((matcher) => !!title.match(matcher))) {
    titleAccessibility.babyFriendly = true;
  }
  if (dogFriendlyMatchers.some((matcher) => !!title.match(matcher))) {
    titleAccessibility.dogFriendly = true;
  }
  if (subtitledMatchers.some((matcher) => !!title.match(matcher))) {
    titleAccessibility.subtitled = true;
  }
  if (hardOfHearingMatchers.some((matcher) => !!title.match(matcher))) {
    titleAccessibility.hardOfHearing = true;
  }
  return titleAccessibility;
};

const descriptionAccessibilityMatchers = {
  audioDescription: [
    /(?:is |this |includes? )audio descri/i,
    /audio description (?:is )?available/i,
    // Rich Mix, through Humanitix: "a relaxed screening with open audio
    // description"
    /\bwith\s+(?:open\s+)?audio\s+description/i,
  ],
  relaxed: [
    /relaxed screening/i,
    /neurodiversity-friendly (?:film )?screening/i,
  ],
  babyFriendly: [/parent and baby/i, /parent & baby/i, /baby friendly/i],
  // A synopsis can be about a dog, so only phrases describing the screening
  dogFriendly: [
    /\bdog[-\s]friendly (?:screening|cinema|film)/i,
    /\b(?:this|the) screening is dog[-\s]friendly/i,
    /\bwelcome to bring (?:their|your) (?:[\w-]+ )*dogs?\b/i,
    // "Dogs welcome", but not the guide and assistance dogs that venues'
    // access information welcomes to every screening
    /(?<!\b(?:guide|assistance|service|support|hearing|working)\s)\bdogs (?:are )?(?:also |very |always )?welcome\b/i,
  ],
  subtitled: [
    /with (?:english )?(?:and \w+ )?subtitles/i,
    /english subtitles/i,
    /subtitles will be displayed/i,
    /with subtitles from/i,
    /this film is subtitled/i,
  ],
  hardOfHearing: [
    /\bwith captions\b/i,
    /\bcaptioned screening/i,
    /\bsubtitles"? for the he?ard of hearing/i,
    /\bsubtitles"? for those with hearing loss/i,
    /\bdescriptive subtitles/i,
    /BSL interpretation/i,
  ],
};

const descriptionNegationPattern =
  /\b(?:not|no|without|doesn't|does not|don't|do not|isn't|is not|won't|will not|cannot|can't|lack)\b/i;

// Blurbs sometimes signpost OTHER accessible screenings with a cross-link,
// e.g. "Find screenings of The Odyssey with subtitles for the D/deaf and those
// experiencing hearing loss". That describes a different listing, not these
// performances, so strip the whole clause before scanning for features.
const descriptionSignpostPattern = /\bfind (?:more )?screenings? of\b[^.\n]*/gi;

const getDescriptionAccessibility = (description) => {
  if (!description) return {};

  const scannable = description.replace(descriptionSignpostPattern, " ");

  const matchersList = Object.entries(descriptionAccessibilityMatchers);

  const accessibility = {};
  for (const [key, matchers] of matchersList) {
    for (const matcher of matchers) {
      const match = scannable.match(matcher);
      if (!match) continue;
      // Check the 60 characters before the match for negation words
      const matchIndex = match.index;
      const preceding = scannable.slice(
        Math.max(0, matchIndex - 60),
        matchIndex,
      );
      if (descriptionNegationPattern.test(preceding)) continue;
      accessibility[key] = true;
      break;
    }
  }
  return accessibility;
};

// Notes are the venue's own labels for a performance - "Kids Club", "dementia
// friendly", "DESCRIPTIVE SUBTITLES" - and say as much about it as its title
// does. A short note is a label and is read like a title. A long one is prose
// (an attribute's description), so it gets the description rules, which only
// trust phrases about the screening itself and respect a negation.
const NOTE_LABEL_MAX_LENGTH = 60;

const getNotesAccessibility = (notes = "") =>
  notes
    .split("\n")
    .map((note) => note.trim())
    .filter(Boolean)
    .reduce(
      (accessibility, note) => ({
        ...accessibility,
        ...(note.length <= NOTE_LABEL_MAX_LENGTH
          ? getTitleAccessibility(note)
          : getDescriptionAccessibility(note)),
      }),
      {},
    );

const createAccessibility = (title, accessibility, description = "") => {
  const titleAccessibility = getTitleAccessibility(title.trim());
  const descriptionAccessibility = getDescriptionAccessibility(description);

  const listingAccessibility = Object.keys(accessibility).reduce(
    (mapping, key) => {
      if (!accessibility[key]) return mapping;
      return { ...mapping, [key]: true };
    },
    {},
  );

  return {
    ...descriptionAccessibility,
    ...titleAccessibility,
    ...listingAccessibility,
  };
};

// ---------------------------------------------------------------------------
// Format - how a performance is being shown. Two orthogonal axes:
//   source       - the print / picture source (70mm, 35mm, 16mm, vhs, nitrate)
//   presentation - a premium screen system (imax, 4dx, screenx, dolby-cinema)
//
// A standard digital screening has no notable format and resolves to {} - like
// createAccessibility, only notable values are emitted. "Production" formats
// (how a film was *shot*, e.g. "shot on 35mm", "VistaVision cinematography")
// are deliberately NOT treated as a screening format.
//
// "imax-70mm" is a distinct source, not a 70mm + imax combination: it's a 15/70
// (horizontal) IMAX print, a different film geometry from a standard 5/70 70mm
// print - the "imax" names the print format, not the venue, and it is orthogonal
// to the presentation axis (which still records the screen system).
// ---------------------------------------------------------------------------
// Maps a normalised single token (spacing/punctuation stripped) to axis+value.
// This is the source of truth for supported formats; the schema enums for
// performances[].format.{source,presentation,dimension} mirror the values below.
//   source       - the print / picture source (a screening has at most one)
//   presentation - a premium screen system (at most one)
//   dimension    - 2D vs 3D (orthogonal to the above; combines with them)
const formatTokens = {
  "70mm": { source: "70mm" },
  imax70mm: { source: "imax-70mm" },
  "35mm": { source: "35mm" },
  "16mm": { source: "16mm" },
  vhs: { source: "vhs" },
  laserdisc: { source: "laserdisc" },
  nitrate: { source: "nitrate" },
  imax: { presentation: "imax" },
  "4dx": { presentation: "4dx" },
  screenx: { presentation: "screenx" },
  dolbycinema: { presentation: "dolby-cinema" },
  "2d": { dimension: "2d" },
  "3d": { dimension: "3d" },
};

const normalizeFormatToken = (value = "") =>
  basicNormalize(value.replace(/[\s._-]+/g, ""));

// Validate a single raw token (e.g. a listing attribute id like "IMAX", "70mm"
// or "3D") into { source } | { presentation } | { dimension } | {}. Unknown
// tokens (4k, dolby-atmos, ...) are intentionally dropped.
const getValidFormat = (value = "") =>
  formatTokens[normalizeFormatToken(value)] || {};

// Validate an already-split { source, presentation, dimension } object, dropping
// any value that isn't a recognised member of its axis.
const getValidFormatObject = ({ source, presentation, dimension } = {}) => {
  const result = {};
  const validSource = source && getValidFormat(source).source;
  const validPresentation =
    presentation && getValidFormat(presentation).presentation;
  const validDimension = dimension && getValidFormat(dimension).dimension;
  if (validSource) result.source = validSource;
  if (validPresentation) result.presentation = validPresentation;
  if (validDimension) result.dimension = validDimension;
  return result;
};

const titleFormatMatchers = [
  { regex: /\b70\s?mm\b/i, format: { source: "70mm" } },
  // IMAX 70mm (15/70) is a distinct source - listed after bare 70mm so that on
  // an "IMAX 70mm" title this later rule wins the source (matchers spread in
  // order). The imax matcher below still adds presentation:imax for the screen.
  { regex: /\bimax\s*70\s?mm\b/i, format: { source: "imax-70mm" } },
  { regex: /\b35\s?mm\b/i, format: { source: "35mm" } },
  { regex: /\b16\s?mm\b/i, format: { source: "16mm" } },
  { regex: /\bvhs\b/i, format: { source: "vhs" } },
  { regex: /\blaser\s?disc\b/i, format: { source: "laserdisc" } },
  // Negative lookbehind avoids the venue name "BFI IMAX" reading as a format.
  { regex: /(?<!bfi\s)\bimax\b/i, format: { presentation: "imax" } },
  { regex: /\b4dx\b/i, format: { presentation: "4dx" } },
  { regex: /\bscreenx\b/i, format: { presentation: "screenx" } },
  { regex: /\bdolby\s+cinema\b/i, format: { presentation: "dolby-cinema" } },
  // Dimension from a title is only read from a parenthetical "(3D)"/"(2D)"
  // qualifier - a venue-added marker (e.g. BFI IMAX, Omniplex). A *bare* "3D" is
  // deliberately NOT matched: it's usually part of a film's name ("Piranha 3D")
  // or a pun ("Mark Kermode Live in 3D"), and structured listing data covers the
  // multiplexes anyway.
  { regex: /\(\s*3d\s*\)/i, format: { dimension: "3d" } },
  { regex: /\(\s*2d\s*\)/i, format: { dimension: "2d" } },
];

const getTitleFormat = (title) =>
  titleFormatMatchers.reduce(
    (acc, { regex, format }) =>
      regex.test(title) ? { ...acc, ...format } : acc,
    {},
  );

// Description matching is source-only (presentation systems are effectively
// never described in prose).
const descriptionFormatMatchers = [
  { regex: /\b70\s?mm\b/gi, format: { source: "70mm" } },
  // IMAX 70mm (15/70) is a distinct source - listed after bare 70mm so it wins
  // the source when prose says "IMAX 70mm" (e.g. the Science Museum's "IMAX 70mm
  // screenings of ..."). Still gated by the exhibition-cue check below, which
  // keeps the venue-boast "70mm IMAX cinema" (no cue) from matching.
  { regex: /\bimax\s*70\s?mm\b/gi, format: { source: "imax-70mm" } },
  { regex: /\b35\s?mm\b/gi, format: { source: "35mm" } },
  { regex: /\b16\s?mm\b/gi, format: { source: "16mm" } },
  { regex: /\bnitrate\b/gi, format: { source: "nitrate" } },
];

// A description only contributes a source when there's an explicit *exhibition*
// cue right by the gauge ("projected on 16mm", "a new 35mm print", "presented
// on nitrate"). This deliberately ignores the far more common prose about how a
// film was made or its medium - "shot on 16mm", "16mm cinematography", "16mm
// Bolex camera", "immortalized on 8mm and 16mm" - which are not screening
// formats. Preferring these false negatives keeps arty/repertory venues honest.
const exhibitionAfterPattern =
  /^\s*(?:prints?|presentations?|screenings?|projections?)\b/i;
const exhibitionBeforePattern =
  /\b(?:presented|projected|screened|screening|shown|showing|projection)\b[^.]{0,30}$/i;

const getDescriptionFormat = (description) => {
  if (!description) return {};
  const result = {};
  for (const { regex, format } of descriptionFormatMatchers) {
    for (const match of description.matchAll(regex)) {
      const start = match.index;
      const end = start + match[0].length;
      const before = description.slice(Math.max(0, start - 35), start);
      const after = description.slice(end, end + 20);
      const hasExhibitionCue =
        exhibitionAfterPattern.test(after) ||
        exhibitionBeforePattern.test(before);
      if (!hasExhibitionCue) continue;
      Object.assign(result, format);
      break;
    }
  }
  return result;
};

// Structured listing data is most reliable, then the title, then description.
const createFormat = (title = "", format = {}, description = "") => ({
  ...getDescriptionFormat(description),
  ...getTitleFormat(title.trim()),
  ...getValidFormatObject(format),
});

// eslint-disable-next-line no-unused-vars
const removeMatchingHints = ({ matchingHints, ...movie }) => movie;

const addTestCategory = (movie) => ({ ...movie, category: "event" });

// Every caller compares normalized person names, where the tolerance below is
// there to absorb a spelling variant - "Shoenbrun" for "Schoenbrun", "Antony"
// for "Anthony", "Dan Kwan" for "Daniel Kwan". Measured over a release's worth
// of venue-supplied directors, 924 of 933 matched their film's credits exactly:
// the tolerance decides about one percent of matches, so it is worth keeping
// tight.
//
// A budget of 3 allows one character to be substituted, or a difference of 3 in
// length. The 4 it replaced was where wrong people met - "Michael Mann" against
// "Michael Waxman", "Jacques Tati" against "Jacques Cottin", "Kenji Fukasaku"
// against Kinji's son "Kenta" - while every genuine variant found sat at 3 or
// fewer.
const maximumLetterChanges = 3;

// Below this length the budget is most of the string, so a fragment matches
// anyone: "jane", left behind when the NLP split "Jane Austen's", came within 3
// changes of "anglee" and matched every Forest Cinema screening of the 2026
// Sense and Sensibility to Ang Lee's 1995 one. Nothing shorter than this
// matched legitimately anywhere in that release, so short names must be exact.
const minimumComparableLength = 7;

const compareAsSimilar = (firstString, secondString) => {
  if (firstString === secondString) return true;

  if (
    Math.min(firstString.length, secondString.length) < minimumComparableLength
  ) {
    return false;
  }

  // Compare strings, calculating a score based on the number of characters that
  // have changed. The following counts the number of characters changed
  // (additions and deletions).
  const lettersChanges = diff(firstString, secondString).reduce(
    (count, [score, letters]) => (score === 0 ? count : count + letters.length),
    0,
  );
  return lettersChanges <= maximumLetterChanges;
};

const getId = (value) =>
  crypto.createHash("sha256").update(value).digest("hex").slice(0, 8);

/**
 * Normalize an API-sourced id to a string for generateShowingId.
 * Expects only string or number; will convert number to string or return the
 * input otherwise for generateShowingId to deal with.
 * Use when the id comes from an external API that might return either type.
 */
function normalizeIdComponent(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return value;
}

function generateShowingId(attributes, rawEventId) {
  const attributesId = normalizeIdComponent(attributes?.id);
  const eventId = normalizeIdComponent(rawEventId);
  if (typeof attributesId !== "string" || attributesId === "") {
    throw new Error(
      "generateShowingId: attributes.id must be a non-empty string",
    );
  }
  if (typeof eventId !== "string" || eventId === "") {
    throw new Error("generateShowingId: eventId must be a non-empty string");
  }
  return `${attributesId.replace(/-$/, "")}-${eventId}`;
}

const isPrivateHire = (title = "") =>
  basicNormalize(title).includes("private hire") ||
  basicNormalize(title).includes("screen hire") ||
  basicNormalize(title).includes("private event") ||
  // A venue shut for a booking - Café OTO lists "CLOSED FOR PRIVATE FUNCTION".
  // Not "private function" alone: "A Private Function" is a 1984 film, and
  // this runs over every venue's titles in transform.
  basicNormalize(title).includes("closed for private") ||
  // Sometimes private screenings are advertised on an event site, but in which
  // case they'll contain more information (like the movie title)
  basicNormalize(title) === "private screening" ||
  basicNormalize(title) === "cleaning screen placeholder" ||
  // A screen held for the projection booth rather than an audience. Exact, as
  // the cleaning placeholder is, so a film with "projection" in its title is
  // left alone.
  basicNormalize(title) === "projection hold" ||
  basicNormalize(title).includes("events placeholder") ||
  // Venue hire is listed as one bookable slot per duration - "Conferencing 2
  // Hour", "Conferencing 4 Hour", "Conferencing 6 Hour" - so match the family
  // rather than a single length
  /conferencing \d+ hour/.test(basicNormalize(title)) ||
  basicNormalize(title).includes("do not book") ||
  // The same marker in the other wording venues use for a listing they have
  // killed but not taken down ("David Byrne's American Utopia - do not use").
  // Cancellation is otherwise only seen where the source states it - Spektrix
  // flags the instance, and the transform reads "cancelled event" off the
  // fetched page - and neither of those sees a title carrying the note.
  basicNormalize(title).includes("do not use");

const isOnline = (title = "") =>
  basicNormalize(title).includes("online workshop");

// Backoff schedule (ms) for an overloaded model (502/503). Observed 503 "high
// demand" failures cluster into bad windows of up to ~12 min rather than being
// independent, so a higher attempt count alone doesn't help — total elapsed
// budget vs window length is what determines survival. We probe often early
// (to clear short dips fast, and to land *between* two nearby dips rather than
// sleep through both) then widen, capped at 2 min, for ~18 min of total budget
// to outlast the long windows with margin. One pause per entry, so the schedule
// length + 1 is the max number of attempts.
const MODEL_OVERLOAD_BACKOFF_MS = [
  20_000, 30_000, 30_000, 45_000, 45_000, 60_000, 75_000, 90_000, 105_000,
  120_000, 120_000, 120_000, 120_000, 120_000,
];

async function runLlmFunction(llmFunction, options = { run: 0 }) {
  try {
    return await llmFunction();
  } catch (e) {
    const { run } = options;
    const retry = () =>
      runLlmFunction(llmFunction, { ...options, run: run + 1 });

    // Fetch failed for an unknown reason; wait 30 seconds and try again.
    if (basicNormalize(e?.message).includes("fetch failed")) {
      if (run >= 4) {
        console.log(` ! - Error asking LLM; failed after ${run + 1} attempts`);
        throw e;
      }
      console.log(" ! - Error asking LLM; pausing before trying again...");
      await sleep(30_000);
      return await retry();
    }

    // A 429 with an insufficient_quota code is a billing condition, not a
    // transient rate limit — the account has no usable credit, so no amount of
    // waiting fixes it (OpenAI wears the same 429 status for both). Fail loudly
    // and immediately instead of grinding through the retry budget.
    if (
      e.status === 429 &&
      (e.code === "insufficient_quota" || e.type === "insufficient_quota")
    ) {
      console.log(
        " ! - Error asking LLM; provider quota exhausted (no usable credit) — add billing credit and retry",
      );
      throw e;
    }

    // Rate limit was met; it should reset after 1 minute but it's had issues
    // before of not resetting correctly. Wait 90 seconds and try again.
    if (e.status === 429) {
      if (run >= 4) {
        console.log(` ! - Error asking LLM; failed after ${run + 1} attempts`);
        throw e;
      }
      console.log(" ! - Error asking LLM; pausing for quota reset...");
      await sleep(90_000);
      return await retry();
    }

    // Model is overloaded or bad gateway; back off on the schedule above and
    // try again.
    if (e.status === 502 || e.status === 503) {
      if (run >= MODEL_OVERLOAD_BACKOFF_MS.length) {
        console.log(` ! - Error asking LLM; failed after ${run + 1} attempts`);
        throw e;
      }
      const pause = withJitter(MODEL_OVERLOAD_BACKOFF_MS[run]);
      console.log(
        ` ! - Error asking LLM; pausing ${Math.round(pause / 1000)}s for model availability (attempt ${run + 1}/${MODEL_OVERLOAD_BACKOFF_MS.length + 1})...`,
      );
      await sleep(pause);
      return await retry();
    }

    // If we error on recitation, there's not much we can do. We don't want the
    // LLM making up information, and Google is blocking it reciting back some
    // of the training information. As such, just return empty.
    if (e?.response?.candidates?.[0]?.finishReason === "RECITATION") {
      return null;
    }

    // If we error on prohibited content, there's not much we can do. This may
    // be as a result of passing in results from the Movie DB with adult results
    // allowed. As such, just return empty.
    if (e?.response?.promptFeedback?.blockReason === "PROHIBITED_CONTENT") {
      return null;
    }

    // The model degenerated and produced unparseable/truncated JSON (e.g. a
    // field looping a repeated character until it hit the output token limit).
    // Retrying is pointless at temperature 0, and the raw response has already
    // been logged in full by callLlm. Give up on this one entry rather than
    // killing the whole run; callers fall back to a safe default.
    if (e instanceof SyntaxError) {
      return null;
    }

    // If it fails for an unknown reason, we need to throw and stop the script
    console.log("Error asking LLM", e);
    throw new Error("Error asking LLM");
  }
}

module.exports = {
  readJSON,
  withReadCache,
  memoiseOnData,
  writeJSON,
  basicNormalize,
  sanitizePathSegment,
  getSearchSlug,
  sortAndFilterMovies,
  getMovieTitleAndYearFrom,
  convertToList,
  splitConjoinedItemsInList,
  parseMinsToMs,
  sanitizeRichText,
  sleep,
  withJitter,
  withRetry,
  parseRetryAfter,
  fetchWithRetry,
  fetchError,
  fetchText,
  fetchWin1252Text,
  fetchJson,
  getText,
  describePageContent,
  assertSelector,
  getListingLinks,
  createPerformance,
  getBookingHost,
  removeAlreadyListedPerformances,
  stripNoteLabels,
  getPresenterNote,
  createOverview,
  createAccessibility,
  createFormat,
  createOccasions,
  getTitleOccasions,
  mergeOccasions,
  getValidFormat,
  getTitleFormat,
  removeMatchingHints,
  addTestCategory,
  compareAsSimilar,
  getId,
  generateShowingId,
  isPrivateHire,
  isOnline,
  runLlmFunction,
  getValidClassification,
  parseTitleAndClassification,
  convertNamesTextToList,
  cleanCrewName,
  isHelpfulCrewName,
  getDescriptionAccessibility,
  getNotesAccessibility,
  getTitleAccessibility,
};
