jest.mock("../../../common/utils", () => ({
  ...jest.requireActual("../../../common/utils"),
  fetchText: jest.fn(),
}));

const { fetchText } = require("../../../common/utils");
const retrieve = require("../retrieve");

const allFilms = (classes) => `
  <div class="container recent_feed all_films ${classes}">
    <h2 class="home_sect_title all">All Films</h2>
    <div class="col card_col">
      <h6><a href="https://japanesefilm.club/kamikaze-girls/">Kamikaze Girls</a></h6>
    </div>
  </div>`;

describe("japanesefilm.club retrieve with nothing showing", () => {
  beforeEach(() => fetchText.mockReset());

  it("returns no films when the site marks that nothing is showing", async () => {
    fetchText.mockResolvedValueOnce(
      `<html><body>${allFilms("nothing_showing")}</body></html>`,
    );

    const data = await retrieve();

    expect(data.moviePages).toEqual({});
    expect(data.venuePages).toEqual({});
    // The back catalogue's film pages are not fetched.
    expect(fetchText).toHaveBeenCalledTimes(1);
  });

  it("throws when the Now Showing section is missing without the marker", async () => {
    fetchText.mockResolvedValueOnce(
      `<html><body>${allFilms("")}</body></html>`,
    );

    await expect(retrieve()).rejects.toThrow(/Now Showing/);
  });
});
