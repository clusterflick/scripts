const { basicNormalize } = require("./utils");

const nonFilmEvents = [
  /Community Pilates/i,
  /Bearpit Karaoke/i,
  /Paint your own/i,
  // Anchored: a venue billing a painting session after a film or director
  // ("David Lynch Sip and Paint") is still listing that film, so only the
  // listing that is nothing but the painting event is a non-film event. Venues
  // spell the "and" out, shorten it to "n" or use "&".
  /^Sip (?:and|n|&) Paint/i,
  /WEEKND FANPARK/i,
  /Bioimage Analysis/i,
  /Business Networking/i,
  /Leaders Networking/i,
  /Healthcare & Wellness/i,
  /Performance Networking/i,
  /Networking Night/i,
  /Networking Reception/i,
  /Networking Event:/i,
  /Interior Design Networking/i,
  /Digital Creatives Networking/i,
  /Medtech Innovation/i,
  /Medical Connections/i,
  /Fashion Business/i,
  /Thursday Third Space/i,
  /Free Salsa/i,
  /Cabin Air Conference/i,
  /Connected Intelligence/i,
  /Annual Meeting/i,
  /cancer research symposium/i,
  /Thrift Event/i,
  /Smithsonian Starstruck/i,
  /Neon Naked Life Drawing/i,
  // A guided tour of the gallery sold alongside its listings, never a
  // screening.
  /Discovery Tour/i,
  /Homelessness Research/i,
  /Office Management Show/i,
  /Raver Tots Wembley/i,
  /Photography Workshop/i,
  /Adtech Networking/i,
  /Arts and Culture Networking/i,
  /Entrepreneurs Meetup/i,
  // The matrimonial series runs under a different community each time
  // ("BENGALI MUSLIM MARRIAGE EVENT", "BLACK & AFRICAN MUSLIM MARRIAGE"),
  // so match the singles-meetup billing they all share rather than
  // carrying a pattern per community.
  /1-to-1 Single .+ Meetup/i,
  /Dinner Reservation/i,
  /Conferencing \d+ Hour/i,
  // The end-of-term recital a singing course puts on, billed by the course
  // rather than by the venue. "singing" is kept in the pattern because a
  // filmmaking course's showcase is a screening of the films it made.
  /singing course showcase/i,
  /R&B THURSDAYS/i,
  // Only the billed-as-a-gig phrasing - a film screened "with live orchestra"
  // or with a live score is still a film.
  /Live Concert/i,
  // An awards ceremony the venue hosts, not a screening.
  /Social Media Awards/i,
  /National Drainage Awards/i,
  // The museum's own guided tour, sold under a series name and numbered by
  // edition, listed alongside the screenings in its cinemas.
  /alternative tour of the Science Museum/i,
  // The venue's own carol concert, sung by the audience in the auditorium
  // rather than projected onto it.
  /Carols by Candlelight/i,
  // A support group's craft social, billed by whichever activity it runs that
  // session ("Autumnal Leaf Collages"), so match the social's own billing
  // rather than carrying a pattern per activity.
  /COVID-Safe Social/i,
  // A gardening talk the venue hosts, not a screening. Matched on the talk
  // rather than on the series presenting it ("Ground Level Presents"), because
  // a presenter bills films just as readily as talks.
  /Gardening for Climate/i,
  // The orchestra's New Year's Eve concert, billed as the concert itself
  // rather than as a film it scored. Both spellings of the billing are
  // matched, because the correction that folds "NYE Concert" into the long
  // form runs in normalisation, which this check never reaches.
  /New Year.?s Eve Concert/i,
  /NYE Concert/i,
  // The chain's own equipment check, sold through the public listings with a
  // 15-minute runtime and no film attached to it.
  /^Tech Run \/ Test/i,
  // A talk billed as nothing but its panel. Anchored: "<film> screening with
  // panel discussion" is still a screening of the film named before it, and
  // only a listing that opens on the panel has no film in it at all.
  /^Panel discussion:/i,
  // A conference day the venue hosts, billed by the association running it,
  // with no film attached to it.
  /PLASTA Research & Innovation Day/i,
  // An audio horror podcast the venue hosts, billed by the episode it is
  // recording ("Canned Laughter"), so match the series rather than carrying a
  // pattern per episode. The possessive is matched loosely because the venue
  // publishes the curly apostrophe and this check never reaches the
  // normalisation that straightens it.
  /Gavin.?s Graveyard Gold/i,
  // A poetry pamphlet's launch night, billed by the pamphlet being launched
  // ("A Temporary Temple - '&' Poetry Pamphlet Launch"), so match the launch
  // rather than carrying a pattern per pamphlet. Unanchored for the same
  // reason: the pamphlet's own name is what the listing opens on.
  /Poetry Pamphlet Launch/i,
  // A sketch comedy scratch night, numbered by edition ("Sketchburn 7: a
  // scratch night for sketch comedy films"), so match the numbered series
  // rather than carrying a pattern per edition. The night is what is being
  // sold - there is no film behind the billing to fall back to.
  /Sketchburn \d+:/i,
  // A chess social the venue runs over brunch, with no film attached to it.
  /Chess Brunch/i,
  // The lino version of the printing class the venue already runs, sitting
  // beside the photography workshop above.
  /Lino Printing Workshop/i,
  // A singles-events promoter's night, billed by whichever activity it runs
  // that session ("SINGLES SALSA"), so match the promoter rather than
  // carrying a pattern per activity. The salsa pattern above only catches the
  // free ones.
  /Datenites Presents/i,
  // A club-night promoter, billed by the night it is putting on ("BOXING DAY",
  // "RAMPAGE SOUNDS ALL NIGHT"), so match the promoter rather than carrying a
  // pattern per night - and because the nights are named after films often
  // enough that the billing alone would read as one. "PRESENTS" is kept in the
  // pattern so the venue's own mixtape strand ("Balik Bayan: MIXTAPE: Filipino
  // Edition") still reaches the listings.
  /Mixtape Presents/i,
  // A pub's own events listing, billed by the event it is running that night
  // ("SIERRA LEONE PUB QUIZ EVENT.. PART2"), so match the promoter rather than
  // carrying a pattern per event. Matched there rather than on the quiz,
  // because a quiz a cinema runs is a listing the pipeline publishes.
  /Prince of Peckham Presents/i,
  // A charity's fundraiser, billed by the show put on for it that year ("THE
  // GIFT OF LAUGHTER"), so match the fundraiser rather than carrying a pattern
  // per show.
  /ACLT Fundraiser/i,
  /Matchstick LDN/i,
  // A gallery and archive series of previews, billed by the exhibition or
  // curator talk it is previewing ("KQ Private View | Londoners on Trial at
  // The London Archives"), so match the series rather than carrying a pattern
  // per show. Never a screening: the listings are exhibitions and talks.
  /KQ Private View/i,
  // The gallery's late opening, billed by the strand running that night. Music,
  // workshops and talks across the building, never a film.
  /Tate Modern Lates/i,
  // A talks series: five speakers, fifteen minutes each, never a screening.
  /^5x15:/i,
  /Evening Of Clairvoyance/i,
  /ADHD & Women Summit/i,
  /Deaf Improv Comedy/i,
  // A gig billed by the act and the venue it is playing ("Lily Juniper -
  // 'Bloom Gloom' Live at The Blue"), never a screening.
  /Live at The Blue/i,
  // A guided tour of the gallery, beside the discovery tour above.
  /Semi-Private Tour/i,
  // A wine tasting billed on its own ("CHATTY PATTY X JUDICIOUS POURS: WINE
  // TASTING", "Wine Tasting Night", "Wine Tasting Night (Tuesday 9th
  // February)"). Anchored to the end, bar a bracketed date, and not after
  // "with", so a screening sold with a tasting ("Downton Abbey: Grand Finale
  // with Wine Tasting") still reaches the listings.
  /(?<!with )Wine Tasting(?: Night)?(?: \([^)]*\))?$/i,
  // A wellbeing evening of yoga and a photography talk ("An Evening of Slowing
  // Down | Yoga, Travel Photography & Connection"), never a screening.
  /An Evening of Slowing Down/i,
  // A community workshop series, billed by the session it runs ("WAYS OF
  // BEING: IDENTITY"), so match the series in either number rather than
  // carrying a pattern per session.
  /CVC Community Workshops?/i,
  // A DJ night, billed by the act playing it ("WITH AKWAFLOW"), so match the
  // night rather than carrying a pattern per act.
  /Mixtape: More Black Excellence/i,
  // An R&B day party, billed with its theme and head count ("RNB LAND -
  // Summer Closing RnB & Slow Jams Day Party"), never a screening. Billed
  // with and without the space.
  /RNB ?LAND/i,
  // A college's social for its new graduates ("Grads: Graduate Mixer"), held
  // in the theatre it screens films in.
  /Graduate Mixer/i,
  // A writing workshop or writing group held at the venue ("Between the
  // bells: A Creative Writing Workshop", "Creative Writing Group"), never a
  // screening.
  /Creative Writing (?:Workshop|Group)/i,
  // A studio's audience research session, run at the evening and weekend
  // alike ("Evening Focus Group: Share Your Thoughts on Good Shepherd Studios
  // & Beyond"), so match the session rather than carrying a pattern per slot.
  /Focus Group: Share Your Thoughts/i,
  // A race's after party held at the venue, never a screening.
  /ASICS LDNX 10K OFFICIAL AFTER PARTY/i,
  // A guided walk of the Barbican's highwalks, billed in Chinese ("London's
  // city in the air: a walk through the Barbican highwalk network").
  /空中樓閣的倫敦城/,
  /^Mt Skies$/i,
  // An art series billed by the artist and gallery it covers ("Sage Art: Ana
  // Mendieta at Tate Modern"), so match the series rather than carrying a
  // pattern per artist. Anchored on the series' own prefix and colon.
  /^Sage Art:/i,
  // A small press's book launch, billed by the season or title it is
  // launching ("Autumn Book Launch"), so match the press rather than carrying
  // a pattern per launch - and rather than the launch itself, because a book
  // launch elsewhere is often sold with a screening.
  /Femmesocial Press/i,
  // Listed with no film attached to it. Anchored, because the phrase could as
  // easily be a film's own title.
  /^A Just Transition$/i,
  // A festschrift, an event in a person's honour, with no film attached to it.
  /Brett Kahr: A Festschrift/i,
  // A series numbered by season ("Lens to the runway - Season 3"), so match
  // the series rather than carrying a pattern per season.
  /Lens to the runway/i,
  // A comedy night, billed with whatever the night is celebrating, so match
  // the series rather than the whole billing.
  /B2B Unplugged: Comedy night/i,
  // Talks the art school bills alongside its screenings, with no film attached.
  // Anchored, because the phrases could as easily be a film's own title.
  /^Creativity Craft and AI in Luxury$/i,
  /^Innovation and the Future of Fashion Design$/i,
  /^Innovation at CSM:/i,
  /^Regenerative Futures$/i,
  /^Creativity AI and Digital Craftsmanship$/i,
  // A poetry collection's book launch, with no film attached to it.
  /^Yvonne Green Collected Poems: Book Launch$/i,
  // A zine-making workshop, with no film attached to it. Anchored, because
  // the phrase could as easily be a film's own title.
  /^Let's Make Zines$/i,
  // Social nights with no film attached to them. Anchored, because the
  // phrases could as easily be a film's own title.
  /^LGBTQ\+ Meetup$/i,
  /^LGBTQ\+ Speed Dating$/i,
  /^Mature Speed Dating\b/i,
  /^Sapphic Speed Mixer$/i,
  /^The Ideas Open Mic$/i,
  // A talk with no film attached to it.
  /^Restricted View: Notes on the Human Experience$/i,
  // A DJ night promoter, billed by the act playing it ("CULTURE PRESENTS:
  // JACINTA"), so match the promoter rather than carrying a pattern per act.
  /^CULTURE PRESENTS:/i,
  // Listed with no film attached to it. Anchored, because the phrase could as
  // easily be a film's own title.
  /^Shared Horizons: Cuba in Suspension$/i,
  // A wellness day the venue hosts, with no film attached to it.
  /Embody Wellness/i,
  // A scientific society's meeting the venue hosts, with no film attached to
  // it.
  /Society of Electron Microscope Technology/i,
  // A live jazz set the venue hosts, with no film attached to it.
  /Actone Jazz Quartet/i,
  // A gallery event billed under the venue's own label ("ME | ..."), with no
  // film attached to it.
  /The 90s at Tate Britain/i,
  // A pub quiz and a talks night, with no film attached to them.
  /Brockwell United x Baytree Centre Pub Quiz/i,
  /^Pints Of Knowledge/i,
  // A bake-and-drinks night and a wine night, with no film attached to them.
  /Gingerbread House Making/i,
  /^Pizza & Plonk$/i,
  // A talk on the health service and a guided birdwatching walk, with no film
  // attached to them.
  /^NHS at a Crossroads$/i,
  /^Bird Spotting Strolls/i,
  // A dance workshop and a beauty evening, with no film attached to them.
  /^SinoUK - Dance & Light:/i,
  /^Deep Beauty: An Evening to Reclaim Beauty/i,
  // A design conference the venue hosts, numbered by year ("DDX'26"), with no
  // film attached to it.
  /^DDX.?\d+ London/i,
  // An event the venue lists with no film attached to it.
  /^Flock: In Formation$/i,
  // A symposium the venue hosts, numbered by edition, with no film attached
  // to it.
  /^Manifold \d+(?:\.\d+)? Symposium$/i,
  // A stand-up comedy showcase, with no film attached to it.
  /^Stand Up Comedy \| New Talent Showcase$/i,
  // An electronics workshop, with no film attached to it.
  /^Lamp Making! KCL Electronics x IC Robotics$/i,
  // A Formula 1 race broadcast live, with no film attached to it.
  /F1 Live Screening/i,
  // A lunchtime talk and a live music performance, with no film attached to
  // them.
  /^Lunchtime Talk:/i,
  /^The Pioneers live in London$/i,
  // A charity fundraiser's quiz and music night, with no film attached to it.
  /^Fundraiser for National AIDS Trust/i,
  // The meetup above, billed with the party it runs that night. Anchored for
  // the same reason.
  /^LGBTQ\+ Meetup and Halloween Party$/i,
  // A slideshow night, billed by its theme ("2026 in Review"), so match the
  // series rather than carrying a pattern per theme.
  /^PowerPoint Night:/i,
  // An art-and-drinks social, billed by the season and the session's theme
  // ("Festive Art + Drinks wIth Well Social - Being Creative with Other
  // People"), so match the host rather than carrying a pattern per session.
  /Drinks with Well Social/i,
  // A spoken word and music night, with no film attached to it. Anchored,
  // because the phrase could as easily be a film's own title.
  /^Mastering the Mic \+ Sounds of SE15$/i,
  // A DJ night, billed by the acts playing alongside its resident ("MIXTAPE:
  // MISTER S, SHAANI & LEVELS"), so match the night and resident rather than
  // carrying a pattern per line-up.
  /^Mixtape: Mister S\b/i,
  // A casting call and party, billed with its host and collaborator, with no
  // film attached to it.
  /^Casting Call & After Dark - Sevente/i,
  // A wellbeing workshop, with no film attached to it.
  /^Lighter Within : Winter Wellbeing Workshop$/i,
  // A weekly video game night, with no film attached to it. The venue has also
  // billed it misspelt ("Mario Kart Tueasdays").
  /^Mario Kart Tuea?sdays$/i,
  // A panel with production designers, with no film attached to it.
  /^Meet the Women Behind The Blueprint:/i,
  // A talk on a philosopher's arguments, with no film attached to it. The
  // venue mixes straight and curly apostrophes.
  /^Al-Razi['’]s Proofs for God['’]s Existence$/i,
  // A dance class and a theatre company's sessions, with no film attached to
  // either, billed bare or with the session's day and time ("Community Groove
  // Dance Class - Weds, 10.30-11.30"). Anchored at the start, because
  // "Community" alone could open a film's title.
  /^Community Groove Dance Class\b/i,
  /^Community Theatre Company\b/i,
  // A session of the INTERSECTION 2026 programme, with no film attached to it.
  /^INTERSECTION 2026 - THE EXCHANGE$/i,
  // A lecture, with no film attached to it.
  /^Lord Blunkett Lecture$/i,
  // A wellbeing session, with no film attached to it.
  /^Lighter Within: Winter Wellbeing$/i,
  // A short-form video editing workshop, with no film attached to it.
  /^Film Editing 101 powered by CapCut$/i,
  // A Christmas dinner, with no film attached to it.
  /^Pizza & Plonk: A Rustic Christmas Feast$/i,
  // A charity auction, with no film attached to it.
  /^Charity Auction$/i,
  // A printmaking course, with no film attached to it.
  /^Introduction to Screen Printing Course$/i,
  // The O2's roof climb, billed by the view from the top ("Up at The O2:
  // stunning views of London's skyline"), so match the attraction rather than
  // the strapline.
  /^Up at The O2\b/i,
  // A craft workshop, with no film attached to it.
  /^Silk Bonnet Making Workshop$/i,
  // A symposium and book launch, with no film attached to it.
  /^IN PERSON – Symposium & Book Launch of ‘Psychoanalysis Otherwise’$/i,
  // A youth climate summit, with no film attached to it.
  /^International Climate & Sustainability Youth Summit 2026 - COP31$/i,
  // A music session, with no film attached to it.
  /^FREE EVENT: London Scandi Session led by Chris Dyer$/i,
  // A live music session by the collective RITO at Mosaic Rooms, which Luma
  // lists under Arts & Culture.
  /^RITO\b.*Islands Above.*Roots Below/i,
  // A fan convention for the Arknights games, with no film attached to it.
  /^2026 Arknights and Endfield Only UK$/i,
  // A youth club session at the Museum of Youth Culture, with no film
  // attached to it.
  /^Relaxed Youth Club at The Museum of Youth Culture\b/i,
  // A jazz concert of film and Christmas songs, with no film attached to it.
  /^Jazz at the Movies: A Swingin['’] Christmas$/i,
  // Events with no film attached to them, listed alongside screenings.
  /^You been writing\?$/i,
  /^Art as a Living Entity$/i,
  /^Beyond the Canvas$/i,
  /^Fictional Self: How Best I Could Be$/i,
  /^Pulling at Threads$/i,
  // Billed bare and with the venue's "[performance]" tag.
  /^UnWorlding: Grand designs for a breaking point(?: \[performance\])?$/i,
  /^v=d\/t \(me\/here\)$/i,
  /^Breaking the silence: From the Streets to the Screen$/i,
  /^Book your ticket to the Media Mind 2026 Final!$/i,
  /^Wreath making with Bloomsbury Flowers$/i,
  /^Bloody Bones$/i,
  /^A Taste of Memory$/i,
  /^Seeing in your own lense and expanding the story$/i,
  // A two-day ritual and sound workshop at Mosaic Rooms, listed on Tzkrti.
  // Matches both days ("... Liberation" and "... Liberation Day 2").
  /^Rhythm Race Revolution \| Sounding Towards: Trumpets of Collective Liberation\b/i,
  // A voice performance at Mosaic Rooms, listed on Tzkrti.
  /^Performance \| Hoda Siahtiri$/i,
  // A performance at Mosaic Rooms, listed on Tzkrti.
  /^Performance \| In the Presence of the Absent Bird$/i,
  // A collage-making workshop, with no film attached to it.
  /^Autumn Magic: Collaging Workshop$/i,
  // The White Hart's comedy nights, billed by whichever night is on
  // ("LOLipops Comedy at the White Hart Southwark - Early Show"), so match how
  // they name the venue rather than carrying a pattern per night.
  /Comedy (Live )?at The White Hart Southwark/i,
  /^Publications Tour$/i,
  /^Community Linkup: Light and Magic$/i,
  // Listed with no film attached to it. Anchored, because the phrase could as
  // easily be a film's own title.
  /^Do We Have Your Attention\?$/i,
  /^Scenes of Home under Gender Apartheid$/i,
  // A talks night billed with the edition it is running in brackets ("(The
  // Year End Christmas Special)"), so match the series rather than carrying a
  // pattern per edition.
  /^Uppity: The Intellectual Playground\b/i,
  /^NEW CURRENCY ISSUE 04 LAUNCH\.?$/i,
  /^Experiments with\.\.\. Chalks & Charcoal$/i,
  /^Making the Clinic: Spatial and Material Investigations$/i,
  /^AI Hackathon powered by CapCut$/i,
  /^Secrets of the Brain$/i,
  /^A Taste of Memory \[workshop\]$/i,
  /^Art as a Living Entity \[talk\]$/i,
  /^Beyond the Canvas \[talk\]$/i,
  /^Fictional Self: How Best I Could Be \[workshop\]$/i,
  /^Photographing the Invisible \[workshop\]$/i,
  /^Reflections Issue 5 Launch \[panel\]$/i,
  /^Seeing in your own lense and expanding the story \[workshop\]$/i,
  /^v=d\/t \(me\/here\) \[performance\]$/i,
  /^EMPORIUM PRO WRESTLING PRESENTS\b/i,
  /^Jbloc Chanukah Party$/i,
  /^Fundraiser: Evening of Live Jazz with the Jon Howells Jazz Band$/i,
  /^Musical Bodies \[workshop\]$/i,
  /^A House is not a Home \[workshop\]$/i,
  /^Digital Eden \[workshop\]$/i,
  // The venue mixes straight and curly apostrophes.
  /^Women['’]s Toilets and Working-Class Girlhood \[talk\]$/i,
  /^RSA House Christmas Market$/i,
  /^Board Games \+ Strangers$/i,
  /^KCLCreaTech Live Coding Amapiano Workshop$/i,
  /^Clay Totems Workshop$/i,
  /^J'ai laissé mes seins à Paris$/i,
  /^Amnesty Feminists Campaign Launch: In Partnership with Cheer Up Luv$/i,
  // A workshop series billed with the year and attendance mode on the end
  // ("- 2026 (In-person)"), so match the name rather than one edition of it.
  /^Masculinity in the Workplace\b/i,
  // A wine tasting, with no film attached to it. The venue mixes straight and
  // curly apostrophes.
  /^An Idiot['’]s Guide to Wine$/i,
  // A singalong, billed with the boxing it screens afterwards ("(+ AJ v Fury
  // Screening)"), so match the night rather than one billing of it.
  /^Anthems R Us: Singalong\b/i,
  // A quiz night, billed with the venue it is on at ("- Brixton Jamm").
  /^Big Mad Andy['’]s Peep Show Quiz\b/i,
  /^Ways of Wellbeing: Art & Creative Health$/i,
  /^Studio808 Showcase$/i,
  // A food festival, billed with the date it is on ("- 29 November 2026").
  /^Crepe City London\b/i,
  /^An African History of Africa with Zeinab Badawi$/i,
  /^\(Free\) Bachata Class$/i,
  /^Døcumatism: a public workshop$/i,
  /^Secrets of the Brain: PMDD and neuroscience$/i,
  /^Life Drawing at The Bedford Balham$/i,
  /^Elif Shafak on the Power of Storytelling$/i,
  /^Book talk: From Sovereigns to Servants$/i,
  /^ddddrronnnnne$/i,
  /^Playing Outside Christmas Market$/i,
  /^Patterns of Residential London: Research & Practice$/i,
  /^Why Future Talent Matters Panel Discussion$/i,
  /^Ballet Nights New Year's Day Concert\b/i,
  /^Are We Making a Difference\?$/i,
  /^Talent acquisition \d{4}: Prepare for what's next$/i,
  /^IN-HOUSE – Case by Case: Psychoanalysis and the Political Discourse$/i,
  /^Women's Resilience Summit\b/i,
  /^Members['’] Film Quiz\b/i,
  /^One More Dance: BORDERLESS EVENTS\b/i,
  /^Outvertising Live\b/i,
  /^Choir Party by Candlelight\b/i,
  /^Natty Bo and The Top Cats\b/i,
  /^Grads: Festive Graduate Social\b/i,
  /^CUZ WE OUTSIDE\b/i,
  /^Poetry Slam Final$/i,
  // An anniversary event, billed with the date it is on ("- 3rd December").
  /^Statewatch['’]s 35th anniversary\b/i,
  // A numbered dance show series, billed with each edition's theme ("27: KPOP
  // Dance Showcase"), so match the series rather than one edition of it.
  /^DGC Dance Show \d+\b/i,
  /^"88" - Canty,? Daisy Lafarge,? Noum & Vaiapraia$/i,
  /^Community Crafts: Xmas Card Making Workshop$/i,
  /^SAD Returns$/i,
  /^SSVII: UNNATURAL CHANNEL\b/i,
  /^In-House Showcase$/i,
  /^Kernel Mag Launch Party$/i,
  /^sounding towards - - Closing Party$/i,
  /^Free Event: Songs on the Water$/i,
  /^Fundraiser: Gift Wrapping Service\b/i,
  /^Johnny Marr: In Conversation$/i,
  /^Candlelight Carols$/i,
  /^Change Act presents: A UK Disability History Month Cabaret$/i,
  /^Winter Solstice Singing Party$/i,
  /^CLINT BOON - The Manchester Chronicles$/i,
  /^Stow-Ho House Presents A 4th Birthday Celebration$/i,
  /^Mistletoe & Vinyl - The Story of the Christmas No\. 1 with Marc Burrows$/i,
  /^Pavel Doronin presents Genius Loci w\/ Oskar Jones \+ Liqvitsky$/i,
  /^Fundraiser: Blair Jollands - Band Of Ghosts$/i,
  /^Kris Kringle Members['’] Mingle$/i,
  /^The Xmass Market by Mumble Forum$/i,
  /^PAUL SMITH PRE-DRINKS$/i,
  // Billed with the date it falls on ("[14th March]", "(October)").
  /^Cheese & Port Afternoon\b/i,
  /^Kids Christmas Party With Crazy Legs$/i,
  /^UNHCR x FIF: Advancing Financial Inclusion for Forcibly Displaced People$/i,
  /^BIG FAT QUIZBOX$/i,
  // Also billed with the guest it is in conversation with ("– In Conversation
  // with Matt Berry")
  /^Jean-Michel Jarre: Machines\b/i,
  // Matched after basicNormalize, which takes the comma out.
  /^Fried Chicken,? Fizz & Film$/i,
  /^Merse: Chapter & Verse$/i,
  /^✨?\s*2027 NEW YEAR DEBUT CONCERT by Cadenza LDN Music$/i,
  /^LUNGSchoir presents 'A Starry Night'/i,
  /^Teddington Choral Society Christmas Concert$/i,
  /^End of Term Showcase & Year Celebration$/i,
  /^Clapham and Croydon Choir['’]s Grand Christmas$/i,
  // Billed with where it is held ("@ The Feminist Library, London and Online")
  /^Mutual Aid PIP Advocacy Training\b/i,
  // Only this session: the series also screens films ("Leonora Carrington: The
  // Lost Surrealist")
  /^Freud['’]s Afternoon Session\s*-\s*Origins of the Couch$/i,
  // A dance night, billed with the day it is on ("- SUN•DAY")
  /^Ecstatic Dance UK\b/i,
  // A vintage market, billed with the event it is part of ("Festive
  // Weekender at Wapping Power Station")
  /^Go East Vintage\b/i,
  /^Sleigh & Whine\b/i,
  /^irl\. BeyHive Night$/i,
  // A book club, billed with the book it is reading ("Gwen & Art are not in
  // love by Lex Croucher")
  /^QFBC:/i,
  /^Your VIP 2027 Vision Board Experience\b/i,
  // Only this one: other book launches are billed with the film they screen
  /^Book Launch: ['‘]Talking about non-recent child sexual abuse['’]$/i,
  /^Frontline Club Next: December Social$/i,
  /^Feels Like Home presents: The Winter Gala$/i,
  /^It Was A Very Good Year\.\.\.1973$/i,
  // Billed with the year it is in ("2026!")
  /^Tooting Run Club: Xmas Party\b/i,
  // Billed with when it is held ("- 2nd Thursday of the month !"). Matched
  // after basicNormalize, which takes the comma out.
  /^Fun,? Free Friendship Gathering\b/i,
  // An improv and drama class, billed with who it is for ("(No experience
  // required, 18+)")
  /^Act UP - Fun Improv & Drama Workshops\b/i,
  // A theatre trip the club organises, billed with the play it goes to
  // ("HAMLET HAIL TO THE THIEF")
  /^ABRC THEATRE TRIP:/i,
  /^Fundraiser: Christmas Craft Workshop$/i,
  // Billed with the theme of the night ("2Pac & Biggie Xmas Edition")
  /^DWTN paint (?:and|&) Sip:/i,
  // Only this one: other "An Evening with" listings screen the guest's films
  /^An Evening with Rachel Cusk: Life of M$/i,
  // A social for the party's members, billed after the film they meet at
  // ("Dune 1:")
  /Cinema social Conservative in London$/i,
  /^MEMBERS ONLY: Festive Beer Tasting with Five Points Brewery$/i,
  // A guided tour of the exhibition, billed with its name ("Londoners on
  // Trial"), never a screening
  /^Curator-led Exhibition Tour\b/i,
  // A choir's concert, a gallery's free recital series, an exhibition and a
  // careers fair, none of them screenings
  /^London Gay Men['’]s Chorus$/i,
  /^Concert & Cake: Free 30-minute Piano Concert Series$/i,
  /^Londoners on Trial: .+ - Exhibition$/i,
  /^Grads: Career Crossroads\b/i,
  // Socials, classes and workshops with no film attached to them, billed by
  // the night or by who they are for ("| Ages 40–65 | DateinaDash")
  /^(?:Friday Night|DateinaDash) Speed Dating in the City\b/i,
  /^Merengue Class$/i,
  /^Sheed Sessions Xmas Shindig$/i,
  /^ROOM TO PLAY: .+ Workshop$/i,
  /^Free Yoga and Meditation at Riverside Studios\b/i,
  // A civic day of talks, not a screening. Anchored, because the phrase could
  // as easily be a film's own title.
  /^WHAT WE DID ON CITIZEN FRIDAY$/i,
  // A dance festival, a stand-up set, a book launch and a concert, none of
  // them screenings
  /^AMAPIANOLAND - DETTY DECEMBER FESTIVAL\b/i,
  /^Ewa Błachnio Stand-Up$/i,
  /^DOPPELGANGER book launch$/i,
  /^The Big British Vtuber Concert\b/i,
  // Anchored, because the phrase could as easily be a film's own title
  /^A Season of Imagination$/i,
  // Socials, parties, classes, a quiz, a tour, awards, talks and a concert,
  // none of them screenings
  /^Got Soul - End Of Year BH Special\b/i,
  /^PASCOL — A WINTER GATHERING$/i,
  /^#IamRemarkable & #ShowMeYouCare Awards$/i,
  /^Word Space Poetry Workshop$/i,
  /^Holocaust Memorial Day Event – Staging Holocaust-Era Stories$/i,
  /^Tuesday eve - Traditional Sanskrit Mantra\b/i,
  /^P Club x Rackets & Rhythms: End of Year Social$/i,
  /^Free Tour - Wiener Holocaust Library\b/i,
  /^BRING YOUR BABY PUB QUIZ\b/i,
  /^RUMBA LATINA UK - CUBAN SALSA CLASS & PARTY$/i,
  /^Ragheb Alama London$/i,
  // basicNormalize drops the comma before this is matched
  /^United in Love,? United In History: Black Couples Who Made World History$/i,
  // Anchored, because each could as easily be a film's own title
  /^Little Flamingos$/i,
  /^The Scam Before Christmas$/i,
  // A club night, a concert, a quiz, a gallery night and a folk Christmas
  // party, none of them screenings. The club night is billed with the year it
  // is in ("- London New Year's Eve 2026").
  /^Hip Hop vs R&B @ Plaza Camden\b/i,
  /^Anna Lapwood: Voyagers$/i,
  /^SEX \| A Year in Review: Christmas Quiz$/i,
  /^Set Stage Gallery Presents: TECHNOfRUITION$/i,
  /^The Christmas Party - Folk of the Round Table$/i,
  // A members' craft workshop, not a screening
  /^Members only: Christmas Origami workshop$/i,
  // A careers networking event and a book presentation, not screenings
  /^Grads: Industry Networking Event\b/i,
  /^Book Presentation – “Trauma Bonds”/i,
  // A speed dating night, billed by who it is for ("| Ages 23-45 yrs |
  // DateinaDash")
  /^Speed Dating Balham @ The Exhibit\b/i,
  // A club night and a gig the venues host, billed by their line-ups rather
  // than by any film
  /^Alternatíva presents: SLOW BURN\b/i,
  /^GUEST EVENT: LIVE MUSIC\b/i,
  // A New Year's Eve club night, a garden event and a book club's Christmas
  // party, none of them screenings
  /\bNYE NAACH\b/i,
  /^Our Mothers' Secret Garden$/i,
  /^Rock 'n' Roll Book Club Christmas Party\b/i,
  // A wreath-making workshop and a dental industry event, none of them
  // screenings
  /^Luxury Fresh Christmas Wreath Making Workshop\b/i,
  /^Element X Bego X Ivoclar UK Event$/i,
  // A gig's pre-party, a club night's Christmas special, a singles night, a
  // workshop and a sound bath, none of them screenings
  /^JAMIE T PRE PARTY$/i,
  /^Slow Jamm: Friendsmas Special$/i,
  /^RED LIPS Singles Night\b/i,
  /^LEARN FROM US & DEEP DIVE$/i,
  /^The Oracle Chamber: Hypnosound Bath$/i,
  // A day party, a disco, a couple of masterclasses, a life drawing class, a
  // dance class, a gallery tour, a quiz and karaoke night and a science
  // lecture, none of them screenings
  /^AMAPIANO LAND\b/i,
  /^Shadobeni$/i,
  /^Social Disco for Adults with Learning Disabilities\b/i,
  /^Agave Masterclass at The Perception$/i,
  /^The Perception Cocktail Masterclass$/i,
  /^Life painting at Newington Green Meeting House\b/i,
  /^Freedom Jazz Dance$/i,
  /^Introduction to Africanistic Movement$/i,
  /^BSL Tour: Kang Seung Lee$/i,
  /^ULTIMATE Christmas Quiz and Karaoke FUNdraiser\b/i,
  /^Stemness Regeneration and Immunity: from development to therapy$/i,
  // A book talk and an evening with an author, neither of them screenings
  /^Book talk: The Vanishing Girl of Kabul$/i,
  /^Cash Out: An Evening with Nick Hornby$/i,
  // A yoga and sound class, not a screening
  /^Slow Flow Yoga and Sound with\b/i,
  // A Christmas party and a New Year's Day club night, neither of them
  // screenings
  /^THE KIDS' TABLE - CHRISTMAS EDITION$/i,
  /^Living It Up - New Year's Day\b/i,
  // A Christmas Pride gathering, a backgammon night and a library's English
  // conversation group (sometimes billed as free), none of them screenings
  /^Christmas Pride$/i,
  /^The Hackney Tawlah \(backgammon\) Night\b/i,
  /^(?:Free )?English Conversation Group\b/i,
  // A Christmas party band, a construction industry event, an ecstatic dance
  // night, a children's Christmas concert and an evening of songs, none of
  // them screenings
  /^THE FUNCTION BAND PRESENTS: BIG XMAS PARTY$/i,
  /^Constructech Presents: Automating Construction$/i,
  /Tribalheart .*Ecstatic dance/i,
  /^SoundSkool Christmas Live\b/i,
  /^The Songs That Bring Us Home ~Christmas\b/i,
  // A games summit, a bingo night, a family rave, a pub choir and a New
  // Year's Eve party, none of them screenings
  /^Beyond Games: Transmedia Summit\b/i,
  /^Reggae Bingo\b/i,
  /Big Fish Little Fish .*Family Rave/i,
  /^Christmas Pub Choir\b/i,
  /^New Years Eve: Icons Party$/i,
  // A book talk, a reading-group event and a New Year's Eve party, none of
  // them screenings
  /^Herlands: Megha Mohan in conversation with Lyse Doucet$/i,
  /^'Listening Glossary' with Hannah Kemp-Welch\b/i,
  /^Bojangles New Years Eve Party$/i,
  // A New Year's Eve party and a New Year's Day concert, neither a screening
  /^NYE: Final Fete London$/i,
  /^New Year.?s Day Concert$/i,
  // A knitting social and a pantomime, neither a screening
  /^Knit \+ Cha$/i,
  /^The College Players Present: Sleeping Beauty Live Pantomime\b/i,
  // A Bowie tribute, a Christmas show and a supper club, none of them
  // screenings
  /^Bowie: Celebrating Brixton.?s iconic Starman$/i,
  /^canty.?s christmas$/i,
  /^El Naadi x Edami Supper Club$/i,
  // Not a screening
  /^.?free palestine said the birds.?$/i,
  // A show, an embroidery talk, a book launch, a news briefing and a New
  // Year's Eve party, none of them screenings
  /^Grace Under Fire$/i,
  /^Yemeni Embroidery: Preserving Heritage\b/i,
  /^Book Launch: Max Long\b/i,
  /^World Briefing \d{4} hosted by\b/i,
  /^Toybox Takeover: New Years Eve\b/i,
  // A training session held at the venue, not a screening
  /^Visual Impairment Awareness Training$/i,
  // A medical training course, a photography class, a gallery tour (in
  // Russian: "the very last tour of the exhibition 'Frida: The Making of an
  // Icon' at Tate Modern") and a Santa meet and greet, none of them screenings
  /^Haematological Malignancy Diagnostic Service\b/i,
  /^Aperture & Depth of Field\b/i,
  /^Самая последняя экскурсия на выставку /i,
  /^FREE Santa Meet and Greet\b/i,
  // A writing course and a drop-in studio session, billed with the days they
  // run on, neither of them screenings
  /^Longform Script Intensive\b/i,
  /^One-off Collaborative Sessions\b/i,
  // A talk, a cup final fan park, a comedy night, a photography workshop, a
  // drinks tasting and a billing with no film named, none of them screenings
  /^HARRY ROBINSON$/i,
  /^CARABAO CUP FINAL FANPARK$/i,
  /^From Screen to Scroll: What Happens to the Craft\b/i,
  /^Hopscotch Comedy\b/i,
  /^Iso Illuminated - Get to know your camera\b/i,
  /^Non-alcoholic aperitif tasting\b/i,
  // A workshop and an exhibition, neither of them screenings. Matched after
  // basicNormalize, which takes the comma out.
  /^Vision Board Workshop London$/i,
  /^Solo exhibition WOMEN BEHIND THE MOVING PICTURE$/i,
  // Music nights, a New Year's Day party, a life drawing session and a billing
  // with no film named, none of them screenings
  /^EVERYONE LOVES SOUL\b/i,
  /^JammRock$/i,
  /^NYD - OLD SKOOL VS NEW SCHOOL PARTY\b/i,
  /^Bledi 3ayn$/i,
  /^MarkMakerz IRL: Alternative Life Drawing\b/i,
  // A weekly Sunday night at Bojangles, not a screening
  /^Secret Sundaze\b/i,
  // A music night, a life drawing class and a tour of an archive, none of them
  // screenings
  /^Down to Funk presents:/i,
  /^Life Drawing Classes at the Meeting House\b/i,
  /^Tour: Behind the Scenes at The London Archives\b/i,
  // An in-conversation event at Conway Hall, not a screening
  /^Hannah Bonam-Young in conversation\b/i,
  // A book talk, not a screening
  /^Book Talk – Homophobia in Nazi Concentration Camps\b/i,
  // A Haitian Independence Day celebration of food and dance, not a screening
  /^SOUP & SWAY - HAITIAN INDEPENDENCE CELEBRATION\b/i,
  // A numbered series, billed with whoever each night is with ("Off Record
  // 001: Marco Vianello"), none of them screenings
  /^Off Record \d{3}:/i,
  // A life drawing session and a fundraising ceilidh, neither of them screenings
  /^Bodies by Atelier - Life drawing\b/i,
  /^Ceilidh for Hackney Night Shelter\b/i,
  // A music night, not a screening
  /^AFROHEAT LONDON\b/i,
  // A New Year's Eve club night and a sound healing session, neither of them
  // screenings
  /^Chuckie Online Familee\b/i,
  /^Deep Listening Sound Journey\b/i,
  // A numbered fitness challenge and a pub quiz, neither of them screenings
  /^Fight Path \d{2}:/i,
  /^MEGA MONDAY NIGHT QUIZ\b/i,
  // An anniversary celebration and a Silent Series night, neither of them
  // screenings
  /^Chain Reaction 40th Anniversary Celebration\b/i,
  /^The Silent Series: The Debut\b/i,
  // A painting session, a games night, a music night, a makers' market and an
  // open mic at Barking Riverside's visitor centre, none of them screenings
  /^Art Jam\b/i,
  /^Everything Analogue:/i,
  /^Live from 144:/i,
  /^One Room Live: The Creative Farmers Market\b/i,
  /^Open Mic With One Room$/i,
  // A silent reading session and a talk, neither of them screenings
  /^The Silent Series: Silent reading\b/i,
  /Saints,? Generals & Rockets\b/i,
  // A guided walk and a collage workshop, neither of them screenings
  /^Parliament Hill Ley Line Walk\b/i,
  /Reset Collage workshop\b/i,
  // A salsa night and a panel discussion, neither of them screenings
  /^Caliente Fridays\b/i,
  /^When will the UK finally legalise cannabis\b/i,
  // A tribute band night and a soul night, neither of them screenings
  /^The Classic Album Band:/i,
  /^Rare Groove Friday'?s\b/i,
  // A club night, a house music night, a ballet concert and a talk, none of
  // them screenings
  /^MOTIONS: LOVERS & FRIENDS\b/i,
  /^SUPA D PRESENTS: HOUSUPA\b/i,
  /Ballet Nights New Year's Day Concert\b/i,
  /^Saturday Talk: The Lexicon of London\b/i,
  // A talk in the Freud's Afternoon Session series (which also screens films,
  // see above) and a jazz birthday concert, neither of them screenings
  /^Freud['’]s Afternoon Session\s*[-–]\s*Neither Here Nor There\b/i,
  /^CLARK TRACEY SEXTET:/i,
  // A concert, a photography class, a talk, a science talk, a fragrance
  // workshop, a music night yet to be announced and a book launch, none of
  // them screenings
  /^Skolim w Londynie\b/i,
  /^Beginner['’]s Film Photography Class\b/i,
  /^5x15 Special: Rutger Bregman\b/i,
  /^Dopamine,? Distraction & The Brain\b/i,
  /^Perfume,? Bath & Body Fragrance Experience\b/i,
  /^MIXTAPE: TBA$/i,
  /^Book Launch\s*[-–]\s*Children as victims of sexual\b/i,
  // A networking event, a music night and a classical concert, none of them
  // screenings
  /^Grads: Creative Industry Networking\b/i,
  /^OUTER CIRCLE$/i,
  /^The Chopin Festival\s*[-–]\s*Gala Concert\b/i,
  // A walking tour, a yoga class and an academic association's anniversary,
  // none of them screenings
  /^Walking Tour\s*[-–]\s*Radical Finsbury\b/i,
  /^Yoga at the Lido\b/i,
  /^Celebrating 20 Years of the Association for Psychosocial Studies\b/i,
];

const isNonFilmEvent = ({ title }) =>
  nonFilmEvents.some((pattern) => basicNormalize(title).match(pattern));

const isNotNonFilmEvent = (event) => !isNonFilmEvent(event);

module.exports = {
  isNonFilmEvent,
  isNotNonFilmEvent,
};
