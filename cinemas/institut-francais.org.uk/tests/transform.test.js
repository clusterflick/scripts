const transform = require("../transform");

const LSFF =
  '<a href="https://www.institut-francais.org.uk/?post_type=festival&p=57813" target="_blank" title="London Short Film Festival 2027"> London Short Film Festival 2027 </a>';

// Trimmed from the venue's page for "Romantic Matinee: Desire" (December
// 2026). Its London Short Film Festival 2027 tag links to the festival's
// unpublished post, which 404s, and the listing has no card for it.
const filmPage = (tags) => `<html><head>
  <link rel='shortlink' href='https://www.institut-francais.org.uk/?p=57809' />
</head><body>
  <section class="film-introduction"><header><div class="page-context">
    <div class="title-dates">
      <h1>Romantic Matinee: Desire</h1>
      <div class="tags">
        ${tags.map((tag) => `<div class="tags__tag tag"> ${tag} </div>`).join("")}
      </div>
    </div>
    <div class="definition"><p>The London Short Film Festival's two-part Romantic Matinee.</p></div>
    <ul class="metadata">
      <li><strong>Director(s): </strong> Various </li>
    </ul>
  </div></header></section>
  <section class="next-showing">
    <div class="timetable">
      <div class="date">
        <time datetime="2027-01-30"> Saturday 30 January </time>
        <span class="location">Ciné Lumière</span>
      </div>
      <time class="time" datetime="13:45"> 13:45 </time>
    </div>
    <div class="actions">
      <a href="https://cinelumiere.savoysystems.co.uk/book" class="button">Book now</a>
    </div>
  </section>
</body></html>`;

const listingPage = '<html><body><div id="tab-festivals"></div></body></html>';

const url =
  "https://www.institut-francais.org.uk/cinema/romantic-matinee-desire/";

const notesFor = async (tags) => {
  const [movie] = await transform(
    { movieListPage: listingPage, moviePages: { [url]: filmPage(tags) } },
    {},
  );
  return movie.performances.map(({ notes }) => notes);
};

describe("institut francais unpublished series", () => {
  it("notes a series whose page was never published when the film is filed under Festivals & Series", async () => {
    await expect(
      notesFor(["Films", "Festivals &amp; Series", LSFF]),
    ).resolves.toEqual(["Part of London Short Film Festival 2027"]);
  });

  // Without a card, the film's own terms are all that says what kind of series
  // it is, so a film not filed under "Festivals & Series" gets no note.
  it("leaves an unpublished series out when the film is not filed under Festivals & Series", async () => {
    await expect(notesFor(["Films", "Classics", LSFF])).resolves.toEqual([""]);
  });

  it("still throws on a published series with no card in the listing", async () => {
    const series =
      '<a href="https://www.institut-francais.org.uk/festivals-and-series/london-short-film-festival-2027/">London Short Film Festival 2027</a>';
    await expect(
      notesFor(["Films", "Festivals &amp; Series", series]),
    ).rejects.toThrow("is tagged with a series the listing has no card for");
  });
});
