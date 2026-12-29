const findMovieDbMatch = require("../find-moviedb-match");

describe("findMovieDbMatch", () => {
  it("matches a rated film with its score", async () => {
    expect(
      await findMovieDbMatch({ id: 550, vote_count: 31000, vote_average: 8.4 }),
    ).toEqual({
      id: "550",
      url: "https://www.themoviedb.org/movie/550",
      reviews: 31000,
      rating: 8.4,
    });
  });

  it("matches a film nobody has rated, with no score", async () => {
    expect(
      await findMovieDbMatch({ id: 123, vote_count: 0, vote_average: 0 }),
    ).toEqual({
      id: "123",
      url: "https://www.themoviedb.org/movie/123",
      reviews: 0,
      rating: null,
    });
  });

  it("does not match a film without TheMovieDB details", async () => {
    expect(await findMovieDbMatch(undefined)).toBeUndefined();
  });
});
