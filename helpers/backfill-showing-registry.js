// Fold older transformed releases into the showing registry.
//
//   PAT=... node helpers/backfill-showing-registry.js [<showing-registry.json>] \
//     [--from=YYYYMMDD] [--to=YYYYMMDD] [--every=N] [--out=<directory>]
//
// The showing registry is what lets the website say when a film club or
// festival last screened (scripts/registry/index.js, buildShowingRegistry).
// It starts from whatever is listed on the day it is first published, so a
// club that went quiet before then has nothing to show. This reads the older
// data-transformed releases with the registry's own `getPresent` and folds each
// into the registry with `buildShowingRegistry`.
//
// Unlike the seen registry (helpers/backfill-seen-registry.js) there is no
// separate merge step: the showing registry's fold only ever keeps the later
// of two values, so an older release can be folded straight into the
// published registry, and the releases can be read in any order.
//
// Get the published registry first, if there is one:
//   curl -sSLO https://github.com/clusterflick/data-diffed/releases/latest/download/showing-registry.json
// Without one, the backfill builds a registry from the older releases alone.
//
// What gets read:
//   --from   first day, inclusive. Defaults to the retention window before the
//            last day: anything older would be pruned on the next fold.
//   --to     last day, exclusive. Defaults to the registry's release day, or
//            today without a registry.
//   --every  one day in N that has a release (default 1). Each day reads only
//            its last release. A showing is in every release from when a venue
//            lists it until its last performance, so a gap of a few days mostly
//            finds the same showings; a one-off club night listed for less
//            than the gap can be missed, and that is the case this registry is
//            for, so prefer the default.
//
// What gets written, to --out (default `backfill-showing-registry/`):
//   showing-registry.json  the registry, rewritten after every release, so an
//                          interrupted run picks up where it stopped. Publish
//                          it in place of the old one when the run finishes
//   folded.json            the releases folded in so far
//   summary.json           what was read and what changed
//   backfill.log           everything the pipeline code logged on the way
//
// Every release is about 500 files and 20MB, so the run size is printed first.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readJSON, writeJSON, withRetry } = require("../common/utils");
const { downloadReleaseAssets } = require("../scripts/transform/get-releases");
const {
  RETENTION_DAYS,
  buildShowingRegistry,
  getPresent,
  parseTagDate,
} = require("../scripts/registry");

const REPO = "clusterflick/data-transformed";
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const RETRY = { retries: 5, delayMs: 30_000, backoffFactor: 2 };

const args = process.argv.slice(2);
const option = (name) =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1];
const REGISTRY_PATH = args.find((arg) => !arg.startsWith("--"));
const OUT = option("out") ?? "backfill-showing-registry";
const EVERY = Number(option("every") ?? 1);

if (!Number.isInteger(EVERY) || EVERY < 1) {
  throw new Error(`--every must be a whole number of days, got "${EVERY}"`);
}
const parseDay = (name) => {
  const value = option(name);
  if (value === undefined) return undefined;
  if (!/^\d{8}$/.test(value)) {
    throw new Error(`--${name} must be YYYYMMDD, got "${value}"`);
  }
  return value;
};

const dayOf = (time) =>
  new Date(time).toISOString().slice(0, 10).replace(/-/g, "");

const formatDuration = (ms) => {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60
    ? `${minutes}m`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

// The pipeline code logs every retry and fold. Kept, but in the log file
// rather than over the progress line.
const logPath = path.join(OUT, "backfill.log");
const quiet = () => {
  const original = console.log;
  console.log = (...parts) =>
    fs.appendFileSync(logPath, `${parts.join(" ")}\n`);
  return () => (console.log = original);
};

async function listTags(octokit) {
  const tags = [];
  for (let page = 1; ; page++) {
    const { data } = await withRetry(
      () => octokit.request(`GET /repos/${REPO}/tags`, { per_page: 100, page }),
      { ...RETRY, label: `List tags (page ${page})` },
    );
    tags.push(...data.map(({ name }) => name));
    if (data.length < 100) return tags;
  }
}

// One release per chosen day: that day's last, the most up to date.
function chooseReleases(tags, from, to) {
  const lastOfDay = new Map();
  for (const tag of tags.filter((tag) => parseTagDate(tag) !== null).sort()) {
    const day = tag.slice(0, 8);
    if (day >= from && day < to) lastOfDay.set(day, tag);
  }
  return [...lastOfDay.values()].filter((_, index) => index % EVERY === 0);
}

async function readShowings(octokit, tag) {
  const { data: release } = await withRetry(
    () => octokit.request(`GET /repos/${REPO}/releases/tags/{tag}`, { tag }),
    {
      ...RETRY,
      label: `Release ${tag}`,
      shouldRetry: (error) => error.status !== 404,
    },
  );
  if (release.assets.length === 0) {
    throw new Error(`Release ${tag} has no assets`);
  }

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "backfill-"));
  try {
    await downloadReleaseAssets(release, directory);
    const { showings } = await getPresent(directory);
    return showings;
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function main() {
  const outRegistryPath = path.join(OUT, "showing-registry.json");
  const foldedPath = path.join(OUT, "folded.json");
  const resuming = fs.existsSync(outRegistryPath) && fs.existsSync(foldedPath);

  const published = REGISTRY_PATH ? await readJSON(REGISTRY_PATH) : undefined;
  if (published && parseTagDate(published.metadata?.release) === null) {
    throw new Error(
      `${REGISTRY_PATH} has no readable metadata.release; is it a showing registry?`,
    );
  }
  const retentionDays = published?.metadata?.retentionDays ?? RETENTION_DAYS;

  const to =
    parseDay("to") ??
    (published ? published.metadata.release.slice(0, 8) : dayOf(Date.now()));
  const from =
    parseDay("from") ??
    dayOf(parseTagDate(`${to}.000000`) - retentionDays * MS_PER_DAY);
  if (from >= to) {
    throw new Error(`Nothing to read: --from ${from} is not before --to ${to}`);
  }

  fs.mkdirSync(OUT, { recursive: true });
  if (!resuming) fs.writeFileSync(logPath, "");

  let registry = resuming ? await readJSON(outRegistryPath) : published;
  const folded = new Set(resuming ? await readJSON(foldedPath) : []);
  const before = Object.keys(registry?.showings ?? {}).length;

  const { Octokit } = await import("@octokit/core");
  const octokit = new Octokit({ auth: process.env.PAT });

  const releases = chooseReleases(await listTags(octokit), from, to);
  if (releases.length === 0) {
    throw new Error(`No ${REPO} releases between ${from} and ${to}`);
  }
  const pending = releases.filter((tag) => !folded.has(tag));

  console.log(
    published
      ? `Registry ${published.metadata.release}: ${Object.keys(published.showings).length} showings`
      : "No registry given: building one from the older releases alone",
  );
  console.log(
    `Reading ${from} to ${to}, one day in ${EVERY}: ${releases.length} releases, ${releases.length - pending.length} already folded, ${pending.length} to download (~${Math.round(pending.length * 20)}MB)`,
  );

  const started = Date.now();
  // Each release takes longer than the last: the registry grows as it folds,
  // and it is rewritten after every release. An average over the whole run
  // would promise too little, so the estimate is taken from recent releases.
  const finishedAt = [started];
  const RECENT = 10;
  const restore = quiet();
  try {
    for (const [index, tag] of pending.entries()) {
      const window = finishedAt.slice(-RECENT - 1);
      const perRelease =
        (window[window.length - 1] - window[0]) / (window.length - 1);
      const eta =
        index > 0
          ? `, ~${formatDuration(perRelease * (pending.length - index))} left`
          : "";
      process.stdout.write(
        `\r  ${index + 1}/${pending.length} ${tag}${eta}`.padEnd(60),
      );

      registry = buildShowingRegistry({
        present: await readShowings(octokit, tag),
        previousRegistry: registry,
        release: tag,
        retentionDays,
      });
      folded.add(tag);
      // Registry first: a release recorded as folded must be in the registry.
      // A crash between the two folds that release again, which is harmless.
      await writeJSON(outRegistryPath, registry);
      await writeJSON(foldedPath, [...folded].sort());
      finishedAt.push(Date.now());
    }
  } finally {
    restore();
  }
  if (pending.length > 0) {
    process.stdout.write(
      `\r  ${pending.length} releases read in ${formatDuration(Date.now() - started)}`.padEnd(
        60,
      ) + "\n",
    );
  }

  const after = Object.keys(registry.showings).length;
  const summary = {
    registryRelease: registry.metadata.release,
    from,
    to,
    every: EVERY,
    releasesRead: releases.length,
    firstRelease: releases[0],
    lastRelease: releases[releases.length - 1],
    showingsBefore: before,
    showingsAfter: after,
    bytes: fs.statSync(outRegistryPath).size,
  };
  await writeJSON(path.join(OUT, "summary.json"), summary);

  console.log(
    `Registry holds ${after} showings (${before} before), ${(summary.bytes / 1e6).toFixed(1)}MB`,
  );
  console.log(`Wrote ${outRegistryPath} and summary.json`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
