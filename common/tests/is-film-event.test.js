const { isFilmEvent } = require("../is-film-event");

describe("isFilmEvent", () => {
  test.each([
    ["Film Club: The Return"],
    ["Sunday Film Screening"],
    ["A screening of Nosferatu with live score"],
    ["An evening of short films from the archive"],
    ["Open air cinema in the park"],
    ["Friday Knights Presents: Movie Club - Horror Marathon"],
    ["Double Bill: Lady Bird (2017) + The Souvenir (2019)"],
    ["Join us for a brilliant double-bill exploring coming of age"],
    ["Silent films with live music for kids and grown-ups"],
    ["A silent film double programme, accompanied live on piano"],
    ["The Black Kitchen Movie Night"],
    ["COMEDY NIGHT AT THE SILENT MOVIES: SAFETY LAST! by Harold Lloyd"],
    ["Intimate movie nights every Thursday with free popcorn!"],
  ])("flags '%s' as a film event", (text) => {
    expect(isFilmEvent(text)).toBe(true);
  });

  test.each([
    ["Monteverdi Choir - Rossini's Petite Messe Solennelle"],
    ["Friday Night is Music Night with Joe Stilgoe"],
    ["Gary Delaney - Gary On Laughing"],
    ["London Squash Classic"],
    ["Crafternoon"],
    ["Petit Pierre From Transylvania (Ages 3 to 103)"],
    ["Karaoke Knights by Friday Knights"],
    ["Mario Kart Night by Friday Knights"],
  ])("does not flag '%s'", (text) => {
    expect(isFilmEvent(text)).toBe(false);
  });

  // A phrase first seen at one venue is shared with all of them, so the
  // venue's own name for its film strand counts everywhere
  it("flags a venue's own name for its film strand", () => {
    expect(isFilmEvent("The Playhouse Buster Keaton Cineclub")).toBe(true);
  });

  it("matches a keyword in the description when the title has none", () => {
    expect(
      isFilmEvent(
        "Wallace & Gromit with live brass band - the score performed live " +
          "alongside the action on screen",
      ),
    ).toBe(true);
  });
});
