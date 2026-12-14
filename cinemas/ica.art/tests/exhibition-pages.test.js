const transform = require("../transform");
const { domain } = require("../attributes");

// The shape of an ICA detail page, cut down to what the transform reads
const detailPage = ({ title, performances }) => `
  <a href="#"><span class="title">${title}</span></a>
  <div id="detail-body">
    <div id="colophon" class="caption"><i>${title}</i>, dir. Someone, France 2007, 96 min.<br></div>
    <div class="row-mobile row select" onclick='location.href="/book/1";'>Book tickets</div>
  </div>
  <div class="performance-list">
    ${performances
      .map(
        ([date, venue, time]) => `
      <div class="performance future">
        <div class="date sans">${date}</div>
        <div class="venue">${venue}</div>
        <div class="time">${time}</div>
      </div>`,
      )
      .join("")}
  </div>`;

describe("ICA exhibition pages", () => {
  it("keeps a screening filed under an exhibition, and only its cinema dates", async () => {
    const output = await transform(
      {
        moviePages: {
          [`${domain}/exhibitions/artists-film-picks-persepolis`]: detailPage({
            title: "Artist’s Film Picks: Persepolis",
            performances: [
              ["Wed, 11 Nov 2026", "Cinema 2", "06:30 pm"],
              ["Thu, 12 Nov 2026", "Upper Gallery", "07:00 pm"],
            ],
          }),
        },
      },
      {},
    );

    expect(output).toHaveLength(1);
    expect(output[0].showingId).toBe(
      "ica.art-exhibitions/artists-film-picks-persepolis",
    );
    expect(output[0].performances).toHaveLength(1);
    expect(output[0].performances[0].screen).toBe("Cinema 2");
    expect(new Date(output[0].performances[0].time).toISOString()).toBe(
      "2026-11-11T18:30:00.000Z",
    );
  });

  it("skips an exhibition with no cinema dates", async () => {
    const pages = {
      [`${domain}/exhibitions/autumn-knight-pity-party`]: detailPage({
        title: "pity party: Performance",
        performances: [["Thu, 12 Nov 2026", "Theatre", "07:00 pm"]],
      }),
      [`${domain}/films/who-killed-alex-odeh`]: detailPage({
        title: "Who Killed Alex Odeh?",
        performances: [["Thu, 03 Dec 2026", "Cinema 2", "12:45 pm"]],
      }),
    };

    const output = await transform({ moviePages: pages }, {});

    expect(output.map(({ title }) => title)).toEqual(["Who Killed Alex Odeh?"]);
  });

  it("keeps every date on a film page, whatever the room", async () => {
    const output = await transform(
      {
        moviePages: {
          [`${domain}/films/who-killed-alex-odeh`]: detailPage({
            title: "Who Killed Alex Odeh?",
            performances: [
              ["Thu, 03 Dec 2026", "Cinema 2", "12:45 pm"],
              ["Thu, 10 Dec 2026", "", "12:10 pm"],
            ],
          }),
        },
      },
      {},
    );

    expect(output[0].showingId).toBe("ica.art-who-killed-alex-odeh");
    expect(output[0].performances).toHaveLength(2);
  });
});
