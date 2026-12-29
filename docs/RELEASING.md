# Releasing BubbleFacts

For the maintainer. Contributors don't need any of this; see
[CONTRIBUTING.md](../.github/CONTRIBUTING.md).

**Releases** are made by the maintainer pushing a version tag, such as
`v2.0.0`. Version tags are protected, so a published release's tag can't be
moved or deleted. The Release workflow builds every installer on its own
system, and puts them in a
*draft* release with a `SHA256SUMS.txt` file, a
software bill of materials (`bubblefacts-sbom.spdx.json`) and a
build-provenance attestation for each file, for a person to read over and
publish. A tag with a hyphen (`v2.0.0-beta.3`) becomes a pre-release.

**BubbleFacts Lite** (issue #34) was retired after 2.2.0: the 2.2.0 releases
were its last, and their Lite builds ask Lite users to install the full app,
which keeps their settings and facts. Releases from 2.3.0 build the full app
only.

**Update channels.** Every beta and release candidate is published as a GitHub
pre-release; full releases (`v2.0.0`, `v2.0.1`) are not. That's what the app's
**Updates** setting reads: **Stable** offers only full releases, **Beta**
offers the newest of everything. The app also treats any version with a
hyphen as a prerelease, so a beta published without the box checked still
doesn't reach Stable. The download page offers the newest full release with
installers, with a "Testing betas?" link when a
newer beta is out.

Tag a commit that's already on `main` (or, for a maintenance release, on its
`release/X.Y` branch): the workflow refuses any other, so a release is always
built from code that went through a pull request. The
workflow's actions are pinned to exact commits; Dependabot proposes updates.

## Code signing

Builds are signed only when the repository has the secrets below; without
them (and in forks) they come out unsigned, as now. The release log's
**Report signing** step says which.

Signing secrets go in the `release` environment (Settings, Environments),
not in repository secrets. Only `v*` tags can use it, and the workflow gives
it only to tag builds, so a test build from another branch never sees them.

**Mac (Apple Developer Program):**

1. Enroll at [developer.apple.com/programs](https://developer.apple.com/programs/) as an individual.
2. In Xcode or the developer site, create a **Developer ID Application** certificate and export it with its key as a `.p12` file with a password.
3. In App Store Connect, under Users and Access, Integrations, create an **App Store Connect API key** for notarization and download the `.p8` file.
4. Add secrets to the `release` environment: `MAC_CERT_P12_BASE64` (`base64 -i cert.p12`), `MAC_CERT_PASSWORD`, `APPLE_API_KEY_P8` (the `.p8` file's text), `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`.

Signed and notarized, the Mac app opens without the "unidentified developer"
steps, and macOS stops asking for the keychain again after each update.

**Windows (Azure Artifact Signing, formerly Trusted Signing):**

1. In Azure, create an Artifact Signing account, complete identity validation, and create a public-trust certificate profile.
2. Create an app registration with the certificate profile signer role on the account.
3. Add secrets to the `release` environment: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET`, and repository variables `AZURE_SIGNING_ENDPOINT`, `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE` and `AZURE_SIGNING_PUBLISHER` (the certificate's subject name).

Once both are signed, remove the first-launch steps from `site/guide.html`
and `site/download.html` (see `site/README.md`).

## Microsoft Store package

Besides the installers, the Windows build can make an `.msix` package for the
Microsoft Store (`BubbleFacts-X.Y.Z-windows-x64.msix`, built by
`npm run dist:store`). It is **not signed by us**: the Store signs it when
you submit it, so it costs nothing and Windows shows no warning for it. Don't
hand it to streamers as a download; it only installs from the Store.

The release builds it only when these three repository variables are set
(Settings, Secrets and variables, Actions, Variables). All three come from
Partner Center, under the app's **Product identity**:

- `STORE_IDENTITY_NAME`: Package/Identity/Name.
- `STORE_PUBLISHER`: Package/Identity/Publisher (starts with `CN=`).
- `STORE_PUBLISHER_DISPLAY_NAME`: Package/Properties/PublisherDisplayName.

Without them the log says "Microsoft Store package: skipped" and the release
has no `.msix`. The package's version is the app's version with `.0` added
(2.2.1 becomes 2.2.1.0), the form the Store needs; a beta's version doesn't
fit, so the Store only gets stable releases.

The Store does not pick up new releases by itself. Every full release (no
hyphen in the tag) goes to the Store as part of the release, step 11 of the
checklist below: download the `.msix` from the published release and upload it
in Partner Center as a new submission. Betas and release candidates don't go
to the Store. The app inside never checks for updates, and keeps its data in
the BubbleFacts folder in Documents.

The Store listing links to the website's `support.html` (as the app's
website) and `privacy.html`, so keep both pages at those addresses.

## winget

BubbleFacts is also in winget, Microsoft's command-line package manager
(`winget install frolicchris.BubbleFacts`). winget installs the regular
Windows installer straight from the GitHub release. Like the Store, it does
not pick up new releases by itself: every full release needs a pull request to
[microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs), step 12 of
the checklist below. [Komac](https://github.com/russellbanks/Komac) makes it
from a Mac (`brew install komac`); it copies the description and tags from the
version already in winget and only changes the version, installer and hash:

```bash
GITHUB_TOKEN=$(gh auth token) komac update frolicchris.BubbleFacts \
  --version X.Y.Z \
  --urls https://github.com/frolicchris/bubblefacts/releases/download/vX.Y.Z/BubbleFacts-X.Y.Z-windows-x64.exe \
  --submit
```

The token needs the `repo` or `public_repo` scope. Microsoft's checks run on the
pull request and a moderator merges it, usually within a few days; if a check
fails, the bot comments with the reason. Betas and release candidates don't go
to winget.

## Update signing key

The in-app update installs only a release whose `SHA256SUMS.txt` has a valid
`SHA256SUMS.txt.sig`. The release workflow signs it (Ed25519) with the
`UPDATE_SIGNING_KEY` repository secret and fails the release if the secret is
missing or doesn't match the public key in `desktop/src/updater.ts`
(`UPDATE_PUBLIC_KEY`). This is free and separate from the Apple and Windows
signing above.

- The private key (PEM) is also kept at `~/.bubblefacts-signing/updater-ed25519.pem` on
  the maintainer's Mac. Back it up somewhere private; without it, the next
  release can't be signed and a new key means shipping an app that trusts it.
- Rotating: make a new key (`openssl genpkey -algorithm ED25519`), set the
  secret (`gh secret set UPDATE_SIGNING_KEY < key.pem`), put the new public key
  (`openssl pkey -in key.pem -pubout -outform DER | base64`) in `UPDATE_PUBLIC_KEY`,
  and release. People on older versions can't update in-app to a release signed
  with the new key until they install one that trusts it from the download page,
  so keep the old key in place unless it leaked.
- Test builds (Run workflow) aren't signed and aren't offered by the updater.

## Setting the version

One command sets a new version everywhere it's written, through a pull
request to `main` before tagging:

```bash
npm run bump -- 2.0.0-beta.12
```

It sets `package.json` and `package-lock.json`, the `obs-overlay.js` header,
the top of the version list in `.github/ISSUE_TEMPLATE/beta_test.yml`, the
example in `bug_report.yml` and the version on the website's stylesheet and
script links, and adds a dated entry at the top of
`site/changelog.html`. Fill in its `FILL IN` lines (the same lines as the
release notes' New, Improved and Fixed; delete the ones you don't need):
`npm run check` fails until you do. Running it again changes nothing.

## Telling builds apart

Every build from the Release workflow carries the commit it was built from,
written in at build time like the YouTube key. The app shows it at the bottom
of the window and on its About page, writes it at the top of each day's log,
and puts it in problem, beta test and Wrong reports:

- A release (a `v*` tag): `2.0.0-beta.12 (c4ee826)`.
- A test build (**Run workflow**): `2.0.0-beta.12 test build (c4ee826)`.
  It keeps the version in `package.json`, so a test build of `main` between
  releases says the last version set there. The in-app update treats it like
  that version: it offers only a newer release.
- Built on your own computer (`npm run app`, `npm run dist`): `2.0.0-beta.12 (dev)`.

## Release checklist

Before publishing a draft release, check the packaged app, not only the source.
The tests can't see what OBS or an installer does.

**Before tagging, skim the song sources' changelogs:** StreamerSongList's
public changelog, and StreamElements' release notes if they publish any,
since the last release. Look for changes to the queue, the song that's
playing, sign-in or rate limits. Note what you checked in the release
pull request, and file an issue for anything that touches what the app
reads.

**Before tagging, check the prepared-facts rules version.** If anything
that decides which facts get written changed since the last release (the
prompt, screening, ranking, the content standard, which sources are
read), `PREPARED_RULES_VERSION` in `backend/src/prepared-facts.ts` must be
higher than in the last release. Otherwise songs prepared ahead keep facts
screened under the old rules for up to 30 days. Raise it once per release,
not once per pull request: each raise prepares every saved song again.

1. The version was set with `npm run bump` (above) and matches the tag, and
   `desktop/renderer/whats-new.json` has that version's two to four
   highlights (plain words, like the changelog's top lines), added before
   tagging. The app shows them once on the dashboard after the update; a
   version without an entry shows nothing. `npm run check` fails on the
   version's pull request if any file still has the old version or the
   highlights are missing.
2. The Release workflow passed for every system, and the draft has every
   installer, `SHA256SUMS.txt`,
   `bubblefacts.zip` and `bubblefacts-sbom.spdx.json`.
3. The **Smoke test** workflow starts by itself when the Release run finishes
   successfully, and tests that run's artifacts. (A draft release can't be
   downloaded by the workflow's read-only token, so it tests the run that built
   it.) To test again, use `gh workflow run smoke.yml -f run=RUN_ID`. It runs
   from the default branch's copy of `smoke.yml`, so a change to that file
   counts only after it is merged. Every smoke system passes (Windows, Linux
   `.deb` and AppImage, Apple-silicon and Intel Mac), including writing and
   keeping captions. Each starts the app as shipped first, past setup, and requires its
   fact server to be listening: the check that would have caught the Linux
   server not starting from 2.0.0 to 2.1.0 (fixed in 2.1.1).
4. Download one installer from the draft. Its checksum matches the draft's
   `SHA256SUMS.txt`, and `gh attestation verify FILE --repo
   frolicchris/bubblefacts --source-ref refs/tags/vX.Y.Z` passes.
5. Install it and open it. The setup screen appears and shows the new version
   at the bottom, with the tagged commit and no "test build". Settings,
   General, Advanced, doesn't show **Who writes the facts** for a new install.
6. Sign in, then drag the tile into a test scene in a real OBS. The test bubble
   appears in OBS and the app says **It's on your stream!**
7. Play one song from the queue. The Now Playing bubble and facts appear.
8. Quit from the menu bar or tray. Nothing is left running.
9. Betas and release candidates (tags with a hyphen) are drafted as
   pre-releases; publish them that way. The draft's notes start from
   `.github/release-template.md`: fill in New, Improved, Fixed and Thanks
   (the same lines as the website's changelog), delete empty sections and
   the comments, and keep the checksums. Releases are immutable once published:
   a mistake in a file is fixed with a new version, never by replacing it.
10. Upload the changed `site/` files to the website and check each one against
    `main`.
11. Full releases only (no hyphen in the tag): download the `.msix` from the
    published release and submit it in Partner Center, as in "Microsoft Store
    package" above. Once certification passes, the listing shows the new
    version.
12. Full releases only: submit the new version to winget with `komac update`,
    as in "winget" above, and check that the pull request's validation passes.

## Release candidates and the final release

A release candidate (`2.0.0-rc.1`) means "this is 2.0.0 unless testing finds
a blocker." These rules follow the practice of projects such as Python,
GNOME, Mozilla and VS Code, sized for one maintainer.

**How many releases.** A beta goes out when there is something new for
testers to try, about one a week at most; a beta that broke something is
fixed with the next one at once. Anything else that needs trying is a test
build (Actions → Release → Run workflow), which costs no version, notes or
announcement. Keep a feature release small enough that its freeze, from the
first release candidate to the final release, lasts about a week.

**Freezes, from the first release candidate (rc.1):** (planned from beta.12; testers' requests added a beta.13 and a few features after it, so the freeze took effect with rc.1)

- **Features:** nothing new. Only fixes, docs and tests.
- **Screens and wording:** no changes to the app's labels or layout, so the
  setup guide, screenshots and tester steps stay right.
- **Dependencies:** no new packages and no major upgrades. A security fix to
  a dependency is allowed. Dependabot skips Electron major versions
  (`.github/dependabot.yml`).

**What may change during the release candidates:** only a low-risk fix for a
release blocker. Anything else waits for the next maintenance release. To make an exception, write
the reason in the pull request.

**Release blockers** carry the `release blocker` label and the milestone
of the release being prepared. A blocker is anything that puts wrong or unsafe words on stream,
stops bubbles mid-stream, loses a streamer's settings or facts, breaks
setup, sign-in or the in-app update, or a security problem. There must be
none open to make a release candidate, and none to make the final release.

**Every change during the release candidates** gets a second review (an
independent code review, plus the maintainer reading the diff) before it
merges.

**Testing each release candidate:**

1. The release checklist above, on every system.
1. The fact check. **The goal: under 5% of the facts that come from a
   source are wrong or misleading, with no new kind of mistake.** (A small
   AI never reaches zero; Wrong and Hands-free Wrong catch the rest.) Three
   checks, each for its own question:
   - **Cases, on every pull request.** The labeled examples in
     `backend/src/fixtures/` that the tests read: exact, free, no AI. They
     show whether a change broke something that was right.
   - **Before and after, for each fact-quality change.** The old code and
     the new on songs already measured, counting the facts that changed.
     This decides whether a change merges
     ([CONTRIBUTING.md](../.github/CONTRIBUTING.md), "How a change moves").
     A song list that has guided a change is only good for this.
   - **The stated rate, once per release, on the release candidate's
     code.** A fresh set of 80 songs that has guided no change: `npm run
     build`, then `node scripts/check-song-list.mjs LIST.json OUT_DIR`
     writes the facts, and each is judged right, wrong or misleading
     against its own source. One set is about 310 facts, which can't show a
     rate under 5% by itself (its range is about 3 points either way), so
     sets on the same code are pooled until the rule in #199 decides.

   The release notes and the known issues (#36) state the measured rate and
   its range. A single set moving up or down is not a trend. Keep the lists
   and results out of the repository.
2. A hands-on pass on real computers: Mac and Windows by a tester each. Linux
   relies on the smoke test unless a tester has it; say so in the notes.
3. Every bug fixed since the last beta, checked again.
4. The in-app update from the previous version, on Mac and Windows, with
   settings and facts kept.
5. At least one tester streams with it, twice, with no new blocker.

**Making the final release:** the final version (2.3.0, say) is the last
release candidate's code with only the version number changed.

**Plan on one release candidate.** So everything it needs is proven before
it's tagged, on a test build of the exact commit: the fact check, every fix
since the last beta checked again, the in-app update from the last beta, and a
tester streaming the test build. No release blocker may be open when it's cut.
A second release candidate is only for a release blocker. After the last one,
nothing merges to `main` but the version change; anything else found goes to
the next milestone. (2.0.0 did this with rc.2.) Before tagging the final
release, go or no-go:

- [ ] No open release blockers.
- [ ] The fact check of the last release candidate found no new kind of
      mistake, and its rate and range are in the release notes and the known
      issues (#36).
- [ ] The last release candidate was out at least three days, and testers
      streamed with it.
- [ ] The update from it to the final version works (the app treats it as
      newer than any `rc` or `beta`).
- [ ] Release notes, changelog, guide and known issues are current.
- [ ] Signing is decided: signed, or the first-launch steps are on the
      download page.
- [ ] `desktop/renderer/whats-new.json` has the release's highlights.

**The website on release day:** it already shows stable wording (the site
default since 2.0.0; see `site/README.md`, "Since version 2.0.0"), and the
download page reads GitHub for the newest version. Add the changelog entry
and upload the changed `site/` files.

**If a stable release has a serious problem:** releases are immutable and version tags
are locked, so the way back is forward: fix it on `main` and release the next
patch version the same way, as soon as possible. Serious means a release blocker as
defined above. Publish the post in Discussions (Announcements) and Discord
(`announce.yml` does both: write the title and body, then run it from
Actions > Announce) with what happened and what to do meanwhile; if the in-app update itself is broken, the post links the
download page. People who want the earlier version can install it over the
new one (see Troubleshooting).

**Declaring a stable release (2.0.0, and each 2.x after it):** besides the
go/no-go list above,

- [ ] Every item in "What every 2.x release keeps working"
      (docs/ARCHITECTURE.md) still holds, checked with a settings file and a
      backup from the oldest 2.0 beta.
- [ ] The Electron version is one of the three Electron still supports
      (https://www.electronjs.org/docs/latest/tutorial/electron-timelines).
- [ ] Known issues (#36) are current and linked from the release notes.
- [ ] The release has its software bill of materials.

A new feature release (x.y.0) reaches Beta-channel users at once and
Stable-channel users three days later, so problems show up with testers
first. Maintenance releases (below) reach both at once. Plan a maintenance release
about a week after each feature release for what testers find.

## Maintenance releases

A maintenance release (2.0.1, 2.0.2) has only backward-compatible fixes.
Everything else waits for the next feature release (2.1.0), through betas.
This follows SemVer and the practice of Firefox, Chromium, Node, Electron and
Kubernetes, sized for one maintainer.

**Goes in a maintenance release:** security fixes; anything that would be a
release blocker (see above), including a wrong or unsafe fact the screening
should have caught; crashes; regressions; a fix when a song service, Twitch
or an AI provider changes under us, keeping today's behavior; Electron patch
versions within the same major; a dependency's fix at the smallest fixed
version; docs and tests.

**Goes through betas:** new features or settings; wording or layout changes;
behavior changes; AI model or prompt changes (except a screening fix); new
dependencies; minor or major upgrades; Electron majors; refactors; anything a
streamer would have to relearn. If unsure, it goes through betas. The pull
request for a maintenance fix says what it fixes, who is affected and how it
was checked.

**When:** a serious security problem within 3 days; other security fixes
within a week; release blockers and regressions as soon as they're fixed;
anything else together, about monthly, only when something changed. A
maintenance release reaches Stable at once; only a new feature release (x.y.0)
waits three days for Beta to have it first.

**Announcing one:** publishing a release runs the Announce workflow as it is
at the tagged commit, so a release branch cut before that workflow existed
(`release/2.1`, for 2.1.1) announces nothing by itself. Run Actions > Announce
> Run workflow with the release's title and notes (dry run first).
A beta or release candidate is posted in the Discord's #beta-testing channel
as well as #announcements; a regular release goes to #announcements only.
Each channel has its own webhook secret (`announce.yml` names them).

**Support:** only the newest release gets fixes. When 2.1.0 ships, 2.0.x
stops. After 3.0.0, the last 2.x gets security fixes for three months.

**Automated:** Dependabot opens security fixes as one grouped pull request
against `main`, and version updates weekly (workflow actions monthly). Patch updates to development
tools and workflow actions merge on their own once CI passes
(`dependabot-automerge.yml`): they don't change what streamers install.
Everything that ships in the app (runtime packages, Electron) and every minor
or major update waits for a person.

**Keeping stable and beta in step:** every fix lands on `main` first, so the
next beta has it; a fix that only reached the stable line would be lost to
Beta-channel users, whose newer beta outranks it. While `main` has nothing
newer than the stable line, maintenance releases are tagged from `main`.
Once the next minor version's work merges (as with `release/2.1` and
`release/2.2`):

1. Create `release/X.Y` from the newest X.Y.z tag, with the same protection
   as `main` (pull requests and `ci-ok`, no force pushes or deletion).
2. Fix on `main` first, through a pull request, and label it `backport X.Y`.
3. Cherry-pick it to a branch from `release/X.Y` (`git cherry-pick -x`) and
   open a pull request into `release/X.Y`. Merge when `ci-ok` passes, and
   remove the label.
4. The release workflow accepts a tag like `v2.2.2` from `release/2.2`, and
   only that kind of tag.

**Making a maintenance release:**

1. Set the version with `npm run bump -- X.Y.Z`, through a pull request to
   the branch it comes from.
2. Tag `vX.Y.Z` on that commit and push the tag.
3. Run the release checklist; its hands-on steps on one Mac and one Windows
   computer are enough.
4. Check the in-app update from the previous release on one system, with
   settings and facts kept.
5. Fill in Fixed (and Security) in the release notes and publish it as a
   full release.
6. Upload changed `site/` files. A release from a `release/X.Y` branch also needs
   its changelog entry copied to `main`.
