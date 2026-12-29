jest.mock("../../../common/cache", () => ({
  dailyCache: async () => ({ tt0137523: { rating: 8.8, reviews: 2500000 } }),
}));

const findImdbMatch = require("../find-imdb-match");

describe("findImdbMatch", () => {
  it("matches a rated film with its score", async () => {
    expect(await findImdbMatch({ imdbId: "tt0137523" })).toEqual({
      id: "tt0137523",
      url: "https://www.imdb.com/title/tt0137523",
      reviews: 2500000,
      rating: 8.8,
    });
  });

  it("matches a film nobody has rated, with no score", async () => {
    expect(await findImdbMatch({ imdbId: "tt9999999" })).toEqual({
      id: "tt9999999",
      url: "https://www.imdb.com/title/tt9999999",
      reviews: 0,
      rating: null,
    });
  });

  it("does not match a film without an IMDb id", async () => {
    expect(await findImdbMatch({})).toBeUndefined();
  });
});
