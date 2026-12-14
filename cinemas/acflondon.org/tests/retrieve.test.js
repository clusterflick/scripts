const { silenceConsoleLog } = require("../../../common/test-utils");

silenceConsoleLog();

jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  fetchText: jest.fn(),
}));
const { fetchText } = require("../../../common/utils");
const retrieve = require("../retrieve");

// Trimmed from ACF's film tag page (December 2026). With nothing on, the page
// keeps its tag header and drops the "Coming Up" grid, saying nothing instead.
const listingPage = (events) => `<html><body class="event-index">
  <div class="content offset-small"><div class="element-content">
    <div class="row type-tags"><div class="col-xs-12">
      <span class="type-tag film">Film</span>
    </div></div>
    ${
      events === ""
        ? ""
        : `<div class="row story-page-content"><h1>Coming Up</h1></div>
    <div class="row masonry-grid">${events}</div>`
    }
  </div></div>
</body></html>`;

const event = (link) => `<div class="event-wrapper">
  <h2 class="event-title">${link}</h2>
</div>`;

describe("acf london retrieve", () => {
  beforeEach(() => fetchText.mockReset());

  it("reads a film tag with nothing on as an empty listing", async () => {
    fetchText.mockResolvedValue(listingPage(""));
    await expect(retrieve()).resolves.toEqual({
      movieListPage: listingPage(""),
      moviePages: {},
    });
  });

  it("fetches each listed event's page", async () => {
    const page = listingPage(event('<a href="/events/a-film/">A Film</a>'));
    fetchText.mockImplementation(async (url) =>
      url.endsWith("?tag=Film") ? page : "event page",
    );
    const { moviePages } = await retrieve();
    expect(moviePages).toEqual({
      "https://www.acflondon.org/events/a-film/": "event page",
    });
  });

  it("fails when a listed event has no link", async () => {
    fetchText.mockResolvedValue(listingPage(event("A Film")));
    await expect(retrieve()).rejects.toThrow(
      'A listing item has no ".event-title a" link',
    );
  });

  it("fails when the page is not the film tag's listing", async () => {
    fetchText.mockResolvedValue("<html><body>Just a moment...</body></html>");
    await expect(retrieve()).rejects.toThrow(
      'Expected "body.event-index .type-tags .type-tag.film" not found',
    );
  });
});
