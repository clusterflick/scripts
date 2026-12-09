const { fetchJson } = require("../utils");

// The events page is an Elfsight calendar, id in the page's own markup. Its feed
// answers directly, which spares the Shopify storefront that rate limits
// anything but a browser.
const WIDGET_ID = "37cb6d7b-26a7-4023-a783-eea200990058";

// Since December 2026 (widget v2.56) the boot response no longer carries the
// events. It names the source they're kept in and a short-lived public token,
// and the widget asks the source for its occurrences - dates only - then for the
// events they belong to by id. These are the widget's own calls and limits.
const API = "https://widget-data.service.elfsight.com/api/event-calendar/v1";
const PAGE_SIZE = 100;
const ITEMS_PER_REQUEST = 100;

async function getOccurrences(sourceUrl, headers, repeatsAfterNow) {
  const occurrences = [];
  let cursor;
  do {
    const queryUrl = new URL(`${sourceUrl}/query`);
    const params = queryUrl.searchParams;
    params.append("timeZone", "Europe/London");
    params.append("selection[mode]", "count");
    params.append("selection[limit]", String(PAGE_SIZE));
    params.append("selection[pastLimit]", "0");
    params.append("selection[groupBy]", "none");
    // How far ahead a repeating event is expanded. The run clubs repeat monthly
    // forever, and left unset they come back ten years of dates.
    params.append("selection[repeatsAfterNow]", String(repeatsAfterNow));
    if (cursor) params.append("cursor", cursor);

    const { payload } = await fetchJson(queryUrl.toString(), { headers });
    const page = payload?.upcoming?.none;
    if (!Array.isArray(page)) {
      throw new Error("Elfsight query returned no occurrences list");
    }
    occurrences.push(...page);
    cursor = payload.pageInfo?.hasNextPage ? payload.pageInfo.nextCursor : null;
  } while (cursor);
  return occurrences;
}

async function getEvents(sourceUrl, headers, ids) {
  const events = new Map();
  for (let i = 0; i < ids.length; i += ITEMS_PER_REQUEST) {
    const itemsUrl = new URL(`${sourceUrl}/items`);
    itemsUrl.searchParams.set(
      "ids",
      ids.slice(i, i + ITEMS_PER_REQUEST).join(","),
    );
    const { payload } = await fetchJson(itemsUrl.toString(), { headers });
    if (!Array.isArray(payload)) {
      throw new Error("Elfsight items returned no events list");
    }
    for (const event of payload) events.set(event.id, event);
  }
  return events;
}

async function retrieve({ url }) {
  const response = await fetchJson(
    `https://core.service.elfsight.com/p/boot/?page=${encodeURIComponent(url)}&w=${WIDGET_ID}`,
  );
  const widget = response?.data?.widgets?.[WIDGET_ID]?.data;
  const source = widget?.settings?.source;
  const token = widget?.public_widget_token;
  const repeatsAfterNow = widget?.settings?._repeatsAfterNow;
  if (!source || !token || repeatsAfterNow == null) {
    throw new Error(
      "No events source in the Elfsight feed - has the widget changed?",
    );
  }

  const sourceUrl = `${API}/sources/${source}`;
  const headers = { "x-widget-token": token };
  const occurrences = await getOccurrences(sourceUrl, headers, repeatsAfterNow);
  if (occurrences.length === 0) {
    throw new Error("No events in the Elfsight feed - has the widget changed?");
  }

  const ids = [...new Set(occurrences.map(({ eventId }) => eventId))];
  const eventsById = await getEvents(sourceUrl, headers, ids);

  // One entry per date, as the feed used to list them: the event's details
  // with the occurrence's own start and end, so a repeating event appears on
  // each of its dates.
  const events = occurrences.map(({ eventId, occurrenceId, start, end }) => {
    const event = eventsById.get(eventId);
    if (!event) {
      throw new Error(`Elfsight returned no details for event ${eventId}`);
    }
    return { ...event, occurrenceId, start, end };
  });
  return { events };
}

module.exports = retrieve;
