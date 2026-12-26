const transform = require("../transform");

const moviePageUrl = "https://www.sciencemuseum.org.uk/see-and-do/film";

const getFormat = async (productionTitle, heading) => {
  const [movie] = await transform(
    {
      movieListPage: [
        {
          moviePageUrl,
          productionSeasonId: "472743",
          productionTitle,
          performances: [
            {
              iso8601DateString: "2026-12-19T10:30:00.0000000+00:00",
              actionUrl: "https://my.sciencemuseum.org.uk/472743/473541",
              performanceStatusMessage: "",
              hasLimitedSeatingAvailable: false,
            },
          ],
        },
      ],
      // The venue's own boast, which says nothing about the film
      moviePages: {
        [moviePageUrl]: `<h1>${heading}</h1><div class="c-wysiwyg"><p>See it in our 70mm IMAX cinema.</p></div>`,
      },
    },
    {},
  );
  return movie.performances[0].format;
};

describe("Science Museum transform format", () => {
  it.each([
    "Dune: Part Three (cert 12A) 70mm IMAX®",
    "Dune: Part Three (cert 12A) IMAX® 70mm",
  ])("reads an IMAX 70mm print from the heading %s", async (heading) => {
    await expect(getFormat("Dune: Part Three (12A)", heading)).resolves.toEqual(
      { presentation: "imax", source: "imax-70mm" },
    );
  });

  it("reads 3D from the heading when the title leaves it out", async () => {
    await expect(
      getFormat("A Beautiful Planet (U)", "A Beautiful Planet 3D (U)"),
    ).resolves.toEqual({ presentation: "imax", dimension: "3d" });
  });

  it("adds nothing for a heading that names no format", async () => {
    await expect(getFormat("Apollo 11 (U)", "Apollo 11 (U)")).resolves.toEqual({
      presentation: "imax",
    });
  });
});
