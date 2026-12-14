const { createOccasions, createPerformance } = require("../utils");

// The descriptions below are the venues' own words, taken from a November 2026
// retrieve, so a change to the rules is tested against what venues actually
// write rather than what we imagine they do.

const at = (iso) => ({ date: new Date(iso) });

describe("createOccasions", () => {
  describe("title-based detection", () => {
    test.each([
      ["Devi + Introduction", { intro: true }],
      ["Never Watching Movies: COOLEY HIGH + Intro", { intro: true }],
      ["1 in 2 + Q&A", { qAndA: true }],
      ["Possible Love + ScreenTalk", { qAndA: true }],
      [
        "Father + Q&A with director Tereza Nvotová",
        { qAndA: { guests: ["Tereza Nvotová"] } },
      ],
      [
        "Music Video Preservation Society with special guest Tim Pope",
        { guestAppearance: { guests: ["Tim Pope"] } },
      ],
      ["The Phantom of the Opera + live score", { liveScore: true }],
      ["UK PREMIERE Passe Montagne", { premiere: { region: "uk" } }],
      ["The Dull Ice Flower [UK Premiere]", { premiere: { region: "uk" } }],
      ["PREVIEW - Dune: Part Three", { preview: true }],
      // David Lean Cinema's event attributes
      ["+Q&A", { qAndA: true }],
      ["+ Q&A", { qAndA: true }],
      ["& Q&A", { qAndA: true }],
      ["UK PREMIERE Mirage + Q&A", { premiere: { region: "uk" }, qAndA: true }],
      // Hart Shoreditch, through Eventbrite
      [
        "Switches Screening + Director Conversation | Lumière Noire",
        { inConversation: true },
      ],
    ])("reads '%s'", (title, expected) => {
      expect(createOccasions(title)).toEqual(expected);
    });

    test.each([
      ["The Wild Robot"],
      ["Interstellar"],
      ["Introducing the Dwights"],
      ["Members' Preview Screening: Wicked"],
      // The Lexi's note for its seniors' group: the audience talking
      ["Talking Pictures: A friendly film discussion group for seniors"],
    ])("finds nothing in '%s'", (title) => {
      expect(createOccasions(title)).toEqual({});
    });

    test("a recorded introduction isn't someone in the room", () => {
      expect(createOccasions("Hamnet + pre-recorded Q&A")).toEqual({});
    });

    test("names who a billed conversation is with (the Cinema Museum)", () => {
      expect(
        createOccasions(
          "The Hotel presents London Orbital (2002) + conversation with Chris Petit",
        ),
      ).toEqual({ inConversation: { guests: ["Chris Petit"] } });
    });

    test("leaves a film called A Conversation with someone alone", () => {
      expect(createOccasions("A Conversation with Gregory Peck")).toEqual({});
    });

    test("a named appearance makes a bare guest appearance redundant", () => {
      expect(createOccasions("In person: Q&A with Mike Leigh")).toEqual({
        qAndA: { guests: ["Mike Leigh"] },
      });
    });
  });

  describe("description-based detection", () => {
    test("reads a sentence about the screening (ICA, The Eel)", () => {
      const description =
        "Crowned with the Palme d’Or at Cannes in 1997, The Eel made Imamura one of only ten filmmakers to have received the award twice.\n" +
        "This screening will be introduced by Benjamin Crais.\n" +
        "Benjamin Crais is a writer, editor, and film programmer based in New York.";
      expect(
        createOccasions("The Eel", {}, description, at("2026-12-08T18:30Z")),
      ).toEqual({ intro: { guests: ["Benjamin Crais"] } });
    });

    test("reads Q+A as a Q&A (Rich Mix, through Humanitix)", () => {
      expect(
        createOccasions(
          "Make it Make Sense",
          {},
          "BSL: This event will have a live introduction lasting 10 minutes and a post-screening Q+A lasting 20 minutes which will be BSL interpreted",
          at("2026-12-10T18:30Z"),
        ),
      ).toEqual({ intro: true, qAndA: true });
    });

    test("names every guest, without the roles between them", () => {
      expect(
        createOccasions(
          "Who is Still Alive + ScreenTalk",
          {},
          "This screening, a UK premiere, will be followed by a ScreenTalk with Nicolas Wadimoff and Jawdat Khoudary.",
          at("2026-11-13T19:00Z"),
        ),
      ).toEqual({
        qAndA: { guests: ["Nicolas Wadimoff", "Jawdat Khoudary"] },
        premiere: { region: "uk" },
      });
    });

    test.each([
      [
        "a role before the name",
        "This screening will be introduced by guest curator Leo Krenzer.",
        { intro: { guests: ["Leo Krenzer"] } },
      ],
      [
        "a capitalised role inside the name",
        "There will be an intro from Writer/Director Robert Eggers on the night.",
        { intro: { guests: ["Robert Eggers"] } },
      ],
      [
        "a name missing the space after its role",
        "+ Q&A with Vanessa Roth and co-producerJustin Cohen MBE",
        { qAndA: { guests: ["Vanessa Roth", "Justin Cohen MBE"] } },
      ],
      [
        "a director of photography",
        "Followed by a Q&A with director Ana-Felicia Scutelnicu and DoP Javier Palicio",
        { qAndA: { guests: ["Ana-Felicia Scutelnicu", "Javier Palicio"] } },
      ],
      [
        "a plus sign inside a name",
        "The screening will be followed by a Q&A with London Trans+ Pride.",
        { qAndA: { guests: ["London Trans+ Pride"] } },
      ],
      [
        "an em dash with no spaces around it",
        "The screening will be introduced by Silvia Demetilla—founder of the collective.",
        { intro: { guests: ["Silvia Demetilla"] } },
      ],
      [
        "a name followed by where they're from",
        "This screening will include an intro by Vivien Halas and Jez Stewart of the BFI National Archive.",
        { intro: { guests: ["Vivien Halas", "Jez Stewart"] } },
      ],
      [
        "an organisation after an article",
        "The screening will be followed by a Q&A with the editor of the Guardian, Katharine Viner.",
        { qAndA: { guests: ["Katharine Viner"] } },
      ],
      [
        "a work named before the guest",
        "This screening will be introduced by the editor of Terminus, Hugh Raggett.",
        { intro: { guests: ["Hugh Raggett"] } },
      ],
      [
        "a job title after the name",
        "This screening will include an intro by Xavier Alexandre Pillai, BFI TV Programmer.",
        { intro: { guests: ["Xavier Alexandre Pillai"] } },
      ],
      [
        "an apposition joined with an ampersand",
        "This screening will include an intro by Caroline Cassin, Women & Cocaine film curator.",
        { intro: { guests: ["Caroline Cassin"] } },
      ],
      [
        "a single word, which is as often a role as a first name",
        "This screening will be introduced by film club organiser Joel.",
        { intro: true },
      ],
      [
        "a name that isn't a person",
        "This screening will be introduced by The Cinema Obsessive.",
        { intro: true },
      ],
      [
        "an apposition after the name",
        "This screening will be introduced by David Jenkins, editor of Little White Lies.",
        { intro: { guests: ["David Jenkins"] } },
      ],
      [
        // Finch Community Cinema, through Humanitix
        "a second clause naming someone else",
        "The screening will feature an introduction by film critic and programmer Roberto Oggiano and a live soundtrack composed and performed by sound artist Lorenzo Prati.",
        {
          intro: { guests: ["Roberto Oggiano"] },
          liveScore: { performers: ["Lorenzo Prati"] },
        },
      ],
      [
        "a capitalised descriptor before the name",
        "With an introduction & post-screening Q&A from local historian & Hitchcock expert Gary Lewis (of Hastings).",
        { intro: true, qAndA: { guests: ["Gary Lewis"] } },
      ],
      [
        "a capitalised role before the name",
        "The screening will be followed by a Q&A with Director Robin Mahoney.",
        { qAndA: { guests: ["Robin Mahoney"] } },
      ],
      [
        "an honorific",
        "The screening will be followed by a Q&A with Dr. Purva Tavri.",
        { qAndA: { guests: ["Dr. Purva Tavri"] } },
      ],
      [
        "a list of names",
        "The screening will be followed by a panel discussion with Claire Nicolas, Abla Kandalaft and Jamal Awar.",
        {
          panel: { guests: ["Claire Nicolas", "Abla Kandalaft", "Jamal Awar"] },
        },
      ],
      [
        // The Lexi, Black History Studies: Barrel Children. The introducer is
        // named before the verb, where no name is read.
        "an introduction of the films, and a discussion with a named guest",
        "Charmaine Simpson, founder and CEO of Black History Studies , will introduce the films and lead a discussion following this screening with director Nadine White.",
        { intro: true, inConversation: { guests: ["Nadine White"] } },
      ],
      [
        // The Rio
        "a Q&A discussion",
        "The screening is followed by a Q&A discussion with Rabbi Herschel Gluck and filmmakers Winstan Whitter & Elin Moe.",
        {
          qAndA: {
            guests: ["Rabbi Herschel Gluck", "Winstan Whitter", "Elin Moe"],
          },
        },
      ],
      [
        // Birkbeck
        "a discussion panel",
        "The programme will feature a post-screening discussion panel with Michal Oleszczyk following the documentary We Film the People (2013) by Ania Szczepanska.",
        { panel: { guests: ["Michal Oleszczyk"] } },
      ],
      [
        // The Phoenix
        "an introduction of the film by someone named before it",
        "Writer and researcher Manishita Dass will introduce the film, its themes and place within Ray’s oeuvre.",
        { intro: true },
      ],
      [
        "a live score",
        "This performance will feature a live score performed by Hugo Max.",
        { liveScore: { performers: ["Hugo Max"] } },
      ],
    ])("reads %s", (_, description, expected) => {
      expect(
        createOccasions("Film", {}, description, at("2026-11-11T19:00Z")),
      ).toEqual(expected);
    });

    test.each([
      [
        "a synopsis",
        "A new English teacher, John Keating (Robin Williams), is introduced to an all-boys preparatory school.",
      ],
      [
        "a synopsis meeting in person",
        "Things manage to become even more complicated when the boy and girl decide to meet in person.",
      ],
      [
        "a booking footer",
        "£1.50 booking fee per online/phone transaction. No fee when tickets are booked in person.",
      ],
      [
        "a negation",
        "PLEASE NOTE: Tommy Wiseau will NOT be in attendance for these screenings!!!",
      ],
      [
        "a past event",
        "Our screening on Thursday 5 September, 2024 was introduced by Tony Rayns.",
      ],
      [
        "a recorded Q&A, misspelt",
        "The film and the recordered Q&A will be captioned.",
      ],
      [
        "a video introduction",
        "This screening will feature a video introduction by Indigenous Caribbean Filmmaker Akley Olten.",
      ],
      [
        "a filmed interview with a special guest",
        "This special Doctor Who Day screening also includes exclusive bonus material, featuring previously unseen content and a brand-new interview with a special guest.",
      ],
      [
        "special guests in a filmed concert",
        "Featuring the extraordinary voice of Emma Kok, renowned tenors and special guests, this production is designed to delight audiences.",
      ],
      [
        // Hart Shoreditch's Lumière Noire, through Eventbrite
        "a discussion among the audience",
        "💬 A post-film discussion where every voice is welcome",
      ],
      [
        // Sands Films
        "a programme that will introduce films",
        "The second selection of films will introduce films about the war made in Spain under Franco.",
      ],
      [
        "programme copy introducing audiences to something",
        "This season introduces audiences to the cinema of Iran.",
      ],
      [
        "a film's history",
        "The film premiered (and won the Special Jury Prize) at the Venice Film Festival.",
      ],
    ])("ignores %s", (_, description) => {
      expect(
        createOccasions("Film", {}, description, at("2026-11-11T19:00Z")),
      ).toEqual({});
    });

    test("names who a conversation after the screening is with (the Cinema Museum)", () => {
      expect(
        createOccasions(
          "London Orbital",
          {},
          "The screening will be followed by a conversation with Chris Petit, conducted by artist-filmmaker Aislinn Evans.",
          at("2026-11-11T19:00Z"),
        ),
      ).toEqual({ inConversation: { guests: ["Chris Petit"] } });
    });

    test("reads someone hosting the screening as an intro (Woolwich Works, Priscilla)", () => {
      const description =
        "Get ready for a night of glitter, camp and unapologetic queer laughs as LGBTQ+ Greenwich presents a special screening of The Adventures of Priscilla, Queen of the Desert — the iconic, glitter drenched classic that defined a generation of drag, friendship and fabulousness.\n" +
        "And we’re turning the volume all the way up, because the evening will be hosted by the amazing drag star, Loren (@lorendellarco). Expect camp commentary, big laughs and the kind of warm, chaotic energy only Loren can deliver.";
      // A single word is never taken as a name, so Loren isn't listed
      expect(
        createOccasions(
          "Priscilla, Queen of the Desert - Community Screening",
          {},
          description,
          at("2026-11-15T19:00Z"),
        ),
      ).toEqual({ intro: true });
    });

    test.each([
      [
        "a Q&A's chair (ArtHouse Crouch End)",
        "We are delighted to be joined by Iranian director, Taghi Amirani for a post screening Q&A hosted by filmmaker Martyn Hone.",
      ],
      [
        'a Q&A\'s chair, as "it" (the Garden, Life Support + Q&A)',
        "The screening on 14 September will be followed by a Q&A with director Daniele Rugo, Dr Victoria Rose, Luca Salice (PSC Westminster). It will be hosted by the UK Director of Human Rights Watch, Yasmine Ahmed.",
      ],
      [
        "event cinema's presenter on screen (Phoenix, the Met Opera)",
        "Hosted by star soprano Renée Fleming, this special presentation will showcase unforgettable moments from some of opera’s greatest stars.",
      ],
    ])("doesn't read hosting by %s as an intro", (_, description) => {
      expect(
        createOccasions("Film", {}, description, at("2026-09-14T19:00Z")),
      ).not.toHaveProperty("intro");
    });

    describe("someone joined by a guest to talk", () => {
      test("names who joins the host, not the host (Everyman, Soundtracking Film Club)", () => {
        const description =
          'Join us at Everyman Broadgate on Monday, 14 December, for the final Soundtracking Film Club in partnership with Range Rover, featuring a screening of Emerald Fennell\'s "Wuthering Heights". This closes our series of 10 specially curated events, in a partnership built on a shared belief in excellence, craftsmanship and the power of extraordinary experiences.\n\n' +
          "Edith Bowman will be joined by Academy Award-winning writer and director Emerald Fennell (Promising Young Woman, Saltburn) to discuss her career across film and television, the stories that shaped her, and what drew her to reimagine Emily Brontë's classic for the big screen.\n\n" +
          "A passionate and tumultuous love story set against the backdrop of the Yorkshire moors, exploring the intense and destructive relationship between Heathcliff (Jacob Elordi) and Catherine Earnshaw (Margot Robbie), whose forbidden passion for one another turns from romantic to intoxicating in an epic tale of lust, love and madness. Inspired by Emily Brontë's 1847 novel Wuthering Heights.";
        expect(
          createOccasions(
            'Soundtracking Film Club: "Wuthering Heights" with Emerald Fennell',
            {},
            description,
            at("2026-12-14T19:00Z"),
          ),
        ).toEqual({ inConversation: { guests: ["Emerald Fennell"] } });
      });

      test.each([
        [
          // Unrestricted View, a work-in-progress screening
          "the cast and crew, unnamed",
          "Buy a ghost ticket to attend our exclusive W.I.P screening on the 13th of September at the Hens and Chickens Theatre, London, where we will be joined by some of the cast and crew to talk about the film and the filmmaking experience to date.",
          at("2026-09-13T18:30Z"),
        ],
        [
          // Through Luma: the guest is described at more length than a name
          // can be read past
          "an evening of conversation",
          "Haseeb Iqbal is joined by one of the most significant photographers in British history, Charlie Phillips OBE, for an evening of conversation and music.",
          at("2026-11-11T19:00Z"),
        ],
      ])("reads %s", (_, description, context) => {
        expect(createOccasions("Film", {}, description, context)).toEqual({
          inConversation: true,
        });
      });

      test.each([
        [
          // Odeon, Godzilla Minus Zero
          "a synopsis's cast",
          "Additionally confirmed out of CinemaCon, Ryunosuke Kamiki, the hero who faced Godzilla’s terror in Godzilla Minus One, returns as Koichi Shikishima, and is joined by Minami Hamabe as Noriko Oishi, who miraculously survived Godzilla’s first attack on Tokyo.",
        ],
        [
          // The Cinema Museum
          "a second film on the bill",
          "Zombies of Mora Tau opens our ‘season within a season’ look at the world of legendary producer Sam Katzman (1901-1973), whose speciality was low-budget genre films, and is joined by The Vampire, a stately Mexican film that predated Hammer’s Dracula by almost eight months.",
        ],
        [
          // Love Camden
          "musicians joining a choir",
          "Voxcetera will be joined by harpist Olivia Jageurs and pianist and organist Martyn Noble, with readings from writer, broadcaster, actor and award-winning podcaster Gyles Brandreth.",
        ],
        [
          // The Royal Albert Hall
          "a singer's band",
          "In this exclusive monumental performance, ‘The British Queen of Blues’ will be joined by her full band, alongside the spectacular London-based Engines Orchestra, magnificently conducted by the acclaimed Phil Meadows.",
        ],
        [
          // The Royal Albert Hall
          "an orchestra and choir",
          "The Dutch symphonic metal group will be joined by an epic orchestra and choir as they bring their sold-out tour to UK fans for one night only.",
        ],
      ])("ignores %s", (_, description) => {
        expect(
          createOccasions("Film", {}, description, at("2026-11-11T19:00Z")),
        ).toEqual({});
      });
    });

    describe("a form of appearance the description says is remote", () => {
      // The Garden
      const title = "Julien Donkey-Boy + Discussion with Harmony Korine";
      const description =
        "The film will be followed by a (video) discussion with Harmony Korine hosted by Leo Krenzer.";

      test("is taken off what the title bills", () => {
        expect(
          createOccasions(title, {}, description, at("2026-11-11T19:00Z")),
        ).toEqual({});
      });

      test("leaves the listing's own tags", () => {
        expect(
          createOccasions(
            title,
            { qAndA: true },
            description,
            at("2026-11-11T19:00Z"),
          ),
        ).toEqual({ qAndA: true });
      });

      test("leaves the other forms the title bills", () => {
        expect(
          createOccasions(
            "Film + Intro + Q&A",
            {},
            "This screening will include a pre-recorded intro from the director.",
            at("2026-11-11T19:00Z"),
          ),
        ).toEqual({ qAndA: true });
      });

      test("not from a sentence about the run's other screenings (the Garden)", () => {
        expect(
          createOccasions(
            "On the Silver Globe + Intro",
            {},
            "Subsequent screenings of On the Silver Globe will feature a video introduction by writer Adam Żuławski.",
            at("2026-11-11T19:00Z"),
          ),
        ).toEqual({ intro: true });
      });

      test("not from a sentence that only says it may be", () => {
        expect(
          createOccasions(
            "Shorts + Intro",
            {},
            "Alongside the screening of these shorts will be an introduction (possible video introduction), writing activation in response to the short films.",
            at("2026-11-11T19:00Z"),
          ),
        ).toEqual({ intro: true });
      });

      test("only on the performance the sentence is about", () => {
        expect(
          createOccasions(
            title,
            {},
            "The screening on 12 November will be followed by a (video) discussion with Harmony Korine.",
            at("2026-11-11T19:00Z"),
          ),
        ).toEqual({ inConversation: { guests: ["Harmony Korine"] } });
      });
    });

    test("a work put in conversation with the film isn't a guest (Ibraaz, Turang)", () => {
      // The second sentence names the performance's own date, so it is read.
      const description =
        "With an introduction from Bunga Siagian, cultural producer, researcher, and daughter of Bachtiar Siagian, the screening presents the restored film as an act of narrative reclamation and an archive of decolonisation, created at a time of radical political upheaval in the country of its creation. This screening of Turang is curated by May Adadol Ingawanij with Ibraaz in conversation with the final chapter of Taring Padi’s Rakyat Pasti Menang at Ibraaz London, which runs until 22 November, 2026.";
      expect(
        createOccasions("Turang", {}, description, at("2026-11-22T15:00Z")),
      ).toEqual({ intro: { guests: ["Bunga Siagian"] } });
    });

    describe("a sentence naming a date", () => {
      const description =
        "Our screening on Saturday 21 November will be followed by a Q&A with director Rafael Manuel.";

      test("applies to the performance on that date", () => {
        expect(
          createOccasions(
            "Filipiñana",
            {},
            description,
            at("2026-11-21T18:00Z"),
          ),
        ).toEqual({ qAndA: { guests: ["Rafael Manuel"] } });
      });

      test("doesn't apply to the run's other performances", () => {
        expect(
          createOccasions(
            "Filipiñana",
            {},
            description,
            at("2026-11-22T18:00Z"),
          ),
        ).toEqual({});
      });

      test("compares the London date, not the UTC one", () => {
        // 00:30 BST on 21 September is still 20 September in UTC
        expect(
          createOccasions(
            "Film",
            {},
            "The screening on 21 September will be introduced by Tom Cunliffe.",
            at("2026-09-20T23:30Z"),
          ),
        ).toEqual({ intro: { guests: ["Tom Cunliffe"] } });
      });

      test.each([
        ["The screening on the 22nd of November will be followed by a Q&A."],
        ["The screening on November 22nd will be followed by a Q&A."],
        [
          "The 8.45pm screening on Sunday 22 November will be followed by a Q&A.",
        ],
      ])("reads '%s'", (sentence) => {
        expect(
          createOccasions("Film", {}, sentence, at("2026-11-22T20:45Z")),
        ).toEqual({ qAndA: true });
      });

      test("reads a date written with 'the' (the Garden)", () => {
        const description =
          "The screenings on September the 11th and 27th will feature a video introduction by Andrzej Jaroszewicz.";
        expect(
          createOccasions(
            "The Devil + Intro",
            {},
            description,
            at("2026-09-11T19:00Z"),
          ),
        ).toEqual({});
        expect(
          createOccasions(
            "The Devil + Intro",
            {},
            description,
            at("2026-09-20T19:00Z"),
          ),
        ).toEqual({ intro: true });
      });

      test("checks the year when one is given", () => {
        expect(
          createOccasions(
            "Film",
            {},
            "The screening on 22 November 2025 will be followed by a Q&A.",
            at("2026-11-22T20:45Z"),
          ),
        ).toEqual({});
      });
    });

    test("an undated sentence applies to every performance", () => {
      const description =
        "This performance will feature a live score performed by Hugo Max.";
      for (const iso of ["2026-11-11T19:00Z", "2026-11-25T19:00Z"]) {
        expect(createOccasions("Film", {}, description, at(iso))).toEqual({
          liveScore: { performers: ["Hugo Max"] },
        });
      }
    });

    test("a description needs the performance's date", () => {
      expect(() =>
        createOccasions("Film", {}, "This screening will feature a Q&A."),
      ).toThrow("needs the performance's { date }");
    });
  });

  describe("structured listing data", () => {
    test("is read like accessibility, dropping false values", () => {
      expect(createOccasions("Film", { intro: true, qAndA: false })).toEqual({
        intro: true,
      });
    });

    test("keeps details found in the text when the listing only flags it", () => {
      expect(
        createOccasions("Film + Q&A with Mike Leigh", { qAndA: true }),
      ).toEqual({ qAndA: { guests: ["Mike Leigh"] } });
    });

    test("puts its own details first, joined with the text's", () => {
      expect(
        createOccasions(
          "Film + Q&A with Mike Leigh",
          { qAndA: { guests: ["Marianne Jean-Baptiste"] } },
          "",
        ),
      ).toEqual({
        qAndA: { guests: ["Marianne Jean-Baptiste", "Mike Leigh"] },
      });
    });

    test("writes an object with no details as true", () => {
      expect(createOccasions("Film", { intro: { guests: [] } })).toEqual({
        intro: true,
      });
    });

    test.each([
      [{ talk: true }, 'unknown occasion "talk"'],
      [{ intro: { performers: ["X"] } }, '"intro" has no detail "performers"'],
      [{ premiere: { region: "paris" } }, "unknown premiere region paris"],
      [{ preview: { guests: ["X"] } }, '"preview" has no detail "guests"'],
      [{ qAndA: "yes" }, '"qAndA" must be true or an object of details'],
    ])("rejects %j", (occasions, message) => {
      expect(() => createOccasions("Film", occasions)).toThrow(message);
    });
  });
});

describe("createPerformance occasions", () => {
  const base = { date: new Date("2026-11-11T19:00Z"), url: "https://a.b/c" };

  test("is required, so no venue skips its title and description", () => {
    expect(() => createPerformance(base)).toThrow("occasions is required");
  });

  test("adds what the notes say", () => {
    const performance = createPerformance({
      ...base,
      notesList: ["This screening features a special in person Q&A appearance"],
      occasions: { intro: true },
    });
    expect(performance.occasions).toEqual({ intro: true, qAndA: true });
  });

  // How a ticketing platform names an event's organiser, as it reaches the
  // notes at QMUL Bloc, Imperial, Artotel Hoxton and the RCA - not someone
  // introducing the film
  test.each([
    "Hosted by Doc Jam",
    "Hosted by 1soul.ai",
    "Hosted by REDEYE",
    "Hosted by John V Willshire",
  ])("doesn't read the organiser line %p as an intro", (note) => {
    const performance = createPerformance({
      ...base,
      notesList: [note],
      occasions: {},
    });
    expect(performance.occasions).toEqual({});
  });

  test("reads each note on its own", () => {
    const performance = createPerformance({
      ...base,
      notesList: ["Q&A with Mike Leigh", "Pre-recorded introduction"],
      occasions: {},
    });
    expect(performance.occasions).toEqual({
      qAndA: { guests: ["Mike Leigh"] },
    });
  });
});

describe("Eventive descriptions", () => {
  const parseDescription = require("../eventive/parse-description");

  test("keep each block on its own line, so a name doesn't run into a heading", () => {
    const description = parseDescription(
      "<h1>CLOSING NIGHT GALA</h1><h3>+ Q&amp;A with director Alexandre Arcady</h3><p><strong>PRICES:</strong></p>",
    );
    expect(description).toBe(
      "CLOSING NIGHT GALA\n+ Q&A with director Alexandre Arcady\nPRICES:",
    );
    expect(
      createOccasions("The Last Concert", {}, description, {
        date: new Date("2026-11-22T19:00Z"),
      }),
    ).toEqual({ qAndA: { guests: ["Alexandre Arcady"] } });
  });
});
