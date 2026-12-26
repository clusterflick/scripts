const transform = require("../transform");

const attributes = {
  id: "picturehouses.com-central",
  name: "Picturehouse Central",
  domain: "https://www.picturehouses.com",
  cinemaId: "022",
};

const FILM_ID = "HO00018757";

// A trimmed listing with the fields transform reads.
const showing = (SessionId, SoldoutStatus) => ({
  CinemaId: attributes.cinemaId,
  ScheduledFilmId: FILM_ID,
  Showtime: "2026-10-15T18:30:00",
  SessionId,
  SessionAttributesNames: ["2D"],
  ScreenName: "KIA Screen 2",
  SoldoutStatus,
  attributes: [],
});

const getSoldOut = async (...showings) => {
  const movies = await transform(
    attributes,
    {
      movieListPage: {
        movies: [
          {
            Title: "Naza Q+A: Live Broadcast",
            ScheduledFilmId: FILM_ID,
            RunTime: "120",
            Rating: "15",
            TrailerUrl: "",
            show_times: showings,
          },
        ],
      },
      moviePages: { [FILM_ID]: "<div class='synopsisDiv'></div>" },
    },
    {},
  );

  expect(movies).toHaveLength(1);
  return movies[0].performances.map(({ status }) => status.soldOut);
};

describe("Picturehouse transform sold out status", () => {
  it("reads the string statuses given to the requested cinema", async () => {
    await expect(
      getSoldOut(
        showing("122686", "0"),
        showing("122687", "1"),
        showing("122688", "2"),
        showing("122689", "3"),
      ),
    ).resolves.toEqual([false, false, true, false]);
  });

  it("reads the numeric statuses given to other cinemas", async () => {
    await expect(
      getSoldOut(
        showing("122686", 0),
        showing("122687", 1),
        showing("122688", 2),
        showing("122689", 3),
      ),
    ).resolves.toEqual([false, false, true, false]);
  });

  it("fails on a status it does not recognise", async () => {
    await expect(getSoldOut(showing("122686", "4"))).rejects.toThrow(
      'Unexpected SoldoutStatus "4" for session 122686',
    );
  });
});

describe("Picturehouse transform festival credit", () => {
  const getNotes = async (synopsis) => {
    const [movie] = await transform(
      attributes,
      {
        movieListPage: {
          movies: [
            {
              Title: "I Even Met Happy Gypsies at 60 + Introduction",
              ScheduledFilmId: FILM_ID,
              RunTime: "94",
              Rating: "15",
              TrailerUrl: "",
              show_times: [
                {
                  ...showing("122686", "0"),
                  attributes: [
                    {
                      attribute: "Ad Free",
                      attribute_full: "Ad and Trailer Free",
                      description: "No advertisements will play.",
                    },
                  ],
                },
              ],
            },
          ],
        },
        moviePages: {
          [FILM_ID]: `<div class='synopsisDiv'>${synopsis}</div>`,
        },
      },
      {},
    );
    return movie.performances[0].notes;
  };

  it("notes the festival the blurb credits the screening to", async () => {
    await expect(
      getNotes(
        "The programme is curated and introduced by Dr Mina Radovic, Liberating Cinema UK, a presentation of Serbian Film Festival UK: III. Edition in partnership with Serbian Council of Great Britain.",
      ),
    ).resolves.toBe(
      "Presented by Serbian Film Festival UK\nAd and Trailer Free",
    );
  });

  it.each([
    "A presentation of Mozart's Don Giovanni, a presentation of Mozart's Don Giovanni.",
    "The film lands fresh off numerous awards on the film festival circuit.",
    "Shown as a presentation of new work from the festival.",
  ])("adds no note for %s", async (synopsis) => {
    await expect(getNotes(synopsis)).resolves.toBe("Ad and Trailer Free");
  });
});

describe("Picturehouse transform format", () => {
  it("reads the format from each showing, not from the film's blurb", async () => {
    const [movie] = await transform(
      attributes,
      {
        movieListPage: {
          movies: [
            {
              Title: "Dune: Part Three",
              ScheduledFilmId: FILM_ID,
              RunTime: "150",
              Rating: "12A",
              TrailerUrl: "",
              show_times: [
                {
                  ...showing("122686", "0"),
                  SessionAttributesNames: ["70mm", "2D"],
                },
                {
                  ...showing("122687", "0"),
                  SessionAttributesNames: ["2D", "Laser"],
                },
              ],
            },
          ],
        },
        moviePages: {
          [FILM_ID]:
            "<div class='synopsisDiv'>Screenings of Dune: Part Three at Picturehouse Central include select, exclusive 70mm presentations from the only 70mm print in the country.</div>",
        },
      },
      {},
    );

    expect(movie.performances.map(({ format }) => format)).toEqual([
      { source: "70mm", dimension: "2d" },
      { dimension: "2d" },
    ]);
  });
});
