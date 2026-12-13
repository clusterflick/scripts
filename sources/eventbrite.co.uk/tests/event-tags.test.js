const { readJSON } = require("../../../common/utils");
const findEvents = require("../find-events");
const griffinAttributes = require("../../../cinemas/griffinwhetstone.pub/attributes");
const griffin = require("./fixtures/griffin-halloween.json");

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  readJSON: jest.fn(),
}));

const clone = (value) => JSON.parse(JSON.stringify(value));

// The Griffin's event, read as a single event rather than a series
const singleEventDetails = () => {
  const details = clone(griffin.details);
  details.props.pageProps.context.basicInfo.isSeries = false;
  return details;
};

const tag = (prefix, display_name) => ({ prefix, display_name });

const withTags = (tags) =>
  readJSON.mockImplementation(async () => ({
    movieListPages: [
      { search_data: { events: { results: [{ ...griffin.event, tags }] } } },
    ],
    moviePages: { [griffin.event.url]: singleEventDetails() },
    organizerEvents: [],
    seriesEvents: {},
    removedEvents: [],
  }));

describe("eventbrite event tags", () => {
  // A church's New Year's Eve celebration in a hired screen at Greenwich
  // Picturehouse, tagged as it was on Eventbrite
  it("drops an event in the Religion & Spirituality category", async () => {
    withTags([
      tag("EventbriteCategory", "Religion & Spirituality"),
      tag("EventbriteFormat", "Other"),
      tag("OrganizerTag", "Newyearseve"),
    ]);

    expect(await findEvents(griffinAttributes)).toEqual([]);
  });

  // Carol services are filed under Music, with a religious subcategory
  it("drops an event in the Religious/Spiritual subcategory", async () => {
    withTags([
      tag("EventbriteSubCategory", "Religious/Spiritual"),
      tag("EventbriteCategory", "Music"),
      tag("EventbriteFormat", "Concert or Performance"),
    ]);

    expect(await findEvents(griffinAttributes)).toEqual([]);
  });

  it("keeps a religious event Eventbrite files as a screening", async () => {
    withTags([
      tag("EventbriteCategory", "Religion & Spirituality"),
      tag("EventbriteFormat", "Screening"),
    ]);

    expect(await findEvents(griffinAttributes)).toHaveLength(1);
  });

  it("keeps a religious event Eventbrite files under film", async () => {
    withTags([
      tag("EventbriteSubCategory", "Religious/Spiritual"),
      tag("EventbriteSubCategory", "Film"),
    ]);

    expect(await findEvents(griffinAttributes)).toHaveLength(1);
  });

  // An organiser's own tags are free text, not Eventbrite's classification
  it("keeps an event only its organiser tagged as religious", async () => {
    withTags([
      tag("EventbriteCategory", "Film, Media & Entertainment"),
      tag("EventbriteFormat", "Other"),
      tag("OrganizerTag", "Religion & Spirituality"),
    ]);

    expect(await findEvents(griffinAttributes)).toHaveLength(1);
  });
});
