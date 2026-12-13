// Every MCR app on the website: the tiles in "Every app, sorted by job" and
// the details window each tile opens. Edit the words here; the page draws
// itself from this list.
//
// Screenshots: put the pictures in img/screens/<id>/ and list them in that
// app's `shots`, e.g. { src: "img/screens/omni/matrix.png", alt: "Omni's matrix view" }.
// The window shows a Screenshots strip only when an app has some.
//
// Guides: list them in `guides` as { title, href } once Help pages exist
// (MCR-Manager docs/DESIGN.md §13.1 "MCR domain"). Until then the window
// keeps a placeholder, like Manager's own module page.

export const GROUPS = [
  { id: "hub", name: "Hub", line: "Everything connects here." },
  { id: "show", name: "Show", line: "Run the show and keep the room in step." },
  { id: "graphics", name: "Graphics", line: "Design it, then put it on air." },
  { id: "av", name: "Video & audio", line: "Every camera, mic and guest." },
  { id: "crew", name: "Crew", line: "The people behind the show." },
  { id: "surfaces", name: "Control surfaces", line: "Buttons you can press." },
];

const CORE = "MCR | Core, here or at the studio.";
const WIN = "Windows. macOS later.";

export const APPS = [
  {
    id: "core", group: "hub", name: "Core", runs: "Service",
    kind: "Background service",
    tile: "The hub. Checks who can do what, keeps every screen in step and carries out each cue in OBS.",
    line: "The heart of MCR. Runs in the background and connects OBS, the apps and everyone's computers.",
    does: [
      "Checks every request: who someone is, and what their role lets them do.",
      "Carries out cues in OBS and tells every app what is happening.",
      "Keeps running when OBS, Manager or any app closes.",
      "Lets your crew join from other computers on the studio network.",
    ],
    needs: ["Nothing else. Every other app needs Core.", "OBS Studio, to carry out cues in it."],
    works: ["manager", "showcontrol", "omni", "gaslive"],
  },
  {
    id: "manager", group: "hub", name: "Manager", runs: "App",
    kind: "App",
    tile: "Installs and updates every MCR app, and never updates while a show is live.",
    line: "Installs, updates and removes every MCR app, and keeps your team's accounts.",
    does: [
      "Installs, updates and removes every MCR app on this computer.",
      "Four update channels: Dev, Beta, Standard and LTS.",
      "Never updates while Core is active or a show is live.",
      "Sign-in and roles for your team, with automatic backups.",
    ],
    needs: ["Nothing else. It installs everything else."],
    works: ["core", "link", "fonts"],
  },
  {
    id: "link", group: "hub", name: "Link", runs: "App + service",
    kind: "App and background service",
    tile: "Hands out addresses on a small switch so your computers find each other, no router needed.",
    line: "A studio network in a box: plug your computers into a small switch and they find each other.",
    does: [
      "Hands out addresses on a small studio switch, so no router is needed.",
      "Lets Core reach every computer plugged into that switch.",
    ],
    needs: ["A small network switch for your studio computers.", CORE],
    works: ["core", "manager"],
  },
  {
    id: "showcontrol", group: "show", name: "Show Control", runs: "App + service",
    kind: "App and background service",
    tile: "Your rundown: cues, timing and TAKE, from the booth or a phone.",
    line: "Your rundown: the list of what happens next, with TAKE NEXT and show timing.",
    does: [
      "Your rundown with cues, timing and TAKE NEXT.",
      "Plan the show: segments, people and agenda, ready to print.",
      "Run it from the booth, or from a phone on the studio network.",
      "A cue only counts as done when Core confirms it.",
    ],
    needs: [CORE],
    works: ["core", "deckhand", "downstage", "gaslive"],
  },
  {
    id: "deckhand", group: "show", name: "Deckhand", runs: "App",
    kind: "App",
    tile: "Keeps PowerPoint in step on every presentation computer, with a backup ready.",
    line: "Presentation control: drives PowerPoint itself and keeps every presentation computer in step.",
    does: [
      "Drives PowerPoint itself, so there is nothing to import.",
      "Keeps a main and a backup computer on the same slide.",
      "Clicker presses still work if the network drops.",
      "Sends slides into Omni as a video feed.",
    ],
    needs: ["Microsoft PowerPoint on each presentation computer.", CORE],
    works: ["showcontrol", "downstage", "omni"],
  },
  {
    id: "downstage", group: "show", name: "Downstage", runs: "App",
    kind: "App",
    tile: "Stage displays with slides, notes, timers and messages for speakers and stage managers.",
    line: "Stage displays for the speaker and the stage manager.",
    does: [
      "Speaker and stage manager layouts: slide, notes, timers and messages.",
      "Design your own layouts.",
      "Notes never appear on a screen the audience can see.",
      "If it loses Core, it says so instead of showing a stale timer.",
    ],
    needs: ["A screen for each display.", CORE],
    works: ["deckhand", "showcontrol"],
  },
  {
    id: "stats", group: "show", name: "Stats", runs: "App",
    kind: "App",
    tile: "Scorekeeping for basketball, baseball, football, volleyball, hockey and soccer, live into graphics.",
    line: "Scorekeeping: the clock, score, plays and players, in one confirmed record.",
    does: [
      "Basketball, baseball and softball, football, volleyball, hockey and soccer.",
      "Clock, score, plays and players, confirmed by Core.",
      "Corrections are kept as new versions, never erased.",
      "Scoreboard feeds are shown next to your book, never trusted blindly.",
    ],
    needs: [CORE],
    works: ["gaslive", "replay", "showcontrol"],
  },
  {
    id: "gas", group: "graphics", name: "GAS", runs: "App",
    kind: "App",
    tile: "Design broadcast graphics: lower thirds, scorebugs and full screens, animated by time.",
    line: "Graphics Animation Studio: design your lower thirds, scoreboards and titles.",
    does: [
      "Lower thirds, scorebugs, full screens and themes.",
      "Animation is timed in milliseconds, not frames.",
      "Saving a draft never changes what is on air.",
      "Export with transparency, on green, or as fill and key.",
    ],
    needs: ["MCR | Fonts, which Manager installs for you.", CORE],
    works: ["gaslive", "data", "directory"],
  },
  {
    id: "gaslive", group: "graphics", name: "GAS Live", runs: "App + service + OBS",
    kind: "App, background service and OBS source",
    tile: "Prepare, take and clear graphics on air, with live data and stats.",
    line: "Plays the graphics you designed on air.",
    does: [
      "PREPARE, TAKE and CLEAR, each graphic on its own.",
      "Live data and stats, updated when you choose.",
      "Closing the app never takes a graphic off air.",
      "Shows in OBS through its own source.",
    ],
    needs: ["OBS Studio on the show computer.", CORE],
    works: ["gas", "data", "stats", "directory"],
  },
  {
    id: "data", group: "graphics", name: "Data", runs: "App + service",
    kind: "App and background service",
    tile: "Brings spreadsheets and results feeds into graphics, held steady while on air.",
    line: "Live data for graphics: election results, weather, calendars, spreadsheets.",
    does: [
      "Spreadsheets, results feeds, weather and calendars, ready for graphics.",
      "Math on the data: totals, averages, units.",
      "Holds steady on air until you take new results.",
    ],
    needs: [CORE],
    works: ["gaslive", "gas"],
  },
  {
    id: "sourcewidgets", group: "graphics", name: "Source Widgets", runs: "OBS plugin",
    kind: "OBS plugin",
    tile: "Clocks, countdowns and timers that live inside OBS as sources.",
    line: "Extra OBS sources, such as clocks for your multiview.",
    does: [
      "Clocks, countdowns and timers as OBS sources.",
      "A countdown can follow the show's timing from Core.",
      "Text is drawn by OBS itself, so it matches your other text.",
    ],
    needs: ["OBS Studio. Close OBS while it installs or updates."],
    works: ["core", "showcontrol"],
  },
  {
    id: "omni", group: "av", name: "Omni", runs: "App + service + OBS",
    kind: "App, background service and OBS plugin",
    tile: "The patch bay: cameras, mics and outputs, routed and recorded in one place.",
    line: "The patch bay: routes every camera, microphone and output.",
    does: [
      "Every camera, mic and screen comes in once and goes wherever it is needed: Program, recordings, Replay and remote guests.",
      "One routing, three ways to see it: channel strips, a matrix, or a node view.",
      "Records each camera on its own alongside the show.",
      "Sends the show out over SRT or HLS, with no extra encoder.",
      "Remote guests hear the show, minus themselves.",
    ],
    needs: ["OBS Studio on the show computer.", CORE],
    works: ["replay", "guestspot", "gaslive", "deckhand"],
  },
  {
    id: "replay", group: "av", name: "Replay Studio", runs: "App + service",
    kind: "App and background service",
    tile: "Instant replays and slow motion from any feed Omni sends it.",
    line: "Records your cameras so you can play moments back in slow motion.",
    does: [
      "Keeps recording the feeds Omni sends it.",
      "Mark clips and play them back, slowed down.",
      "Plays out as an Omni channel; OBS decides when it is on air.",
      "Clips you keep are never trimmed away.",
    ],
    needs: ["MCR | Omni.", CORE],
    works: ["omni", "stats"],
  },
  {
    id: "guestspot", group: "av", name: "GuestSpot", runs: "Service + web page",
    kind: "Background service and a web page for guests",
    tile: "Invite remote guests with a browser link. They arrive as an Omni input.",
    line: "Remote guests from a browser link, straight into your show.",
    does: [
      "Send a link; guests join from a web browser.",
      "Each guest arrives as an Omni input.",
      "Guests hear the show, minus themselves.",
      "Guests agree before they are recorded, and recordings survive dropouts.",
    ],
    needs: ["MCR | Omni.", CORE, "Guests need only a web browser."],
    works: ["omni", "showcontrol"],
  },
  {
    id: "comms", group: "crew", name: "Comms", runs: "App + service",
    kind: "App and background service",
    tile: "Talkback lines and chat for the crew. Crew voices never reach the air.",
    line: "Talkback for your crew: headsets and chat, kept off air.",
    does: [
      "Talkback lines with hold-to-talk, plus chat.",
      "Owners and Admins choose who can listen and talk on each line.",
      "Crew voices never reach the air.",
      "Everyone can see who can hear a line.",
    ],
    needs: ["A headset for each crew member.", CORE],
    works: ["core", "showcontrol"],
  },
  {
    id: "directory", group: "crew", name: "Directory", runs: "App",
    kind: "App",
    tile: "People and headshots, ready for lower thirds and the rundown.",
    line: "Everyone in your shows, with names, titles and headshots.",
    does: [
      "People with names, titles, organizations and headshots.",
      "Ready for lower thirds in GAS Live and for the rundown.",
    ],
    needs: [CORE],
    works: ["gaslive", "showcontrol"],
  },
  {
    id: "dashboard", group: "crew", name: "Dashboard", runs: "App",
    kind: "App",
    tile: "Build your own control panel from the pieces you use most.",
    line: "Your own control panel, built from the pieces you use most.",
    does: [
      "Arrange the panels you use most on one screen.",
      "Lock the layout for the show, or pop a panel out.",
    ],
    needs: [CORE],
    works: ["core", "showcontrol"],
  },
  {
    id: "streamdeck", group: "surfaces", name: "Stream Deck", runs: "Plugin",
    icon: "surfaces",
    kind: "Plugin for the Elgato Stream Deck app",
    tile: "Cue the show from an Elgato Stream Deck. Big moves need a second press.",
    line: "Run the show from an Elgato Stream Deck.",
    does: [
      "Cue the show from Stream Deck keys.",
      "Keys show what is happening, live from Core.",
      "Starting or stopping the stream or recording needs a second press.",
      "Turning a dial never changes the show.",
    ],
    needs: ["The Elgato Stream Deck app.", CORE],
    works: ["showcontrol", "companion"],
  },
  {
    id: "companion", group: "surfaces", name: "Core for Companion", runs: "Module",
    icon: "surfaces",
    kind: "Module for Bitfocus Companion",
    tile: "Run MCR cues from Bitfocus Companion buttons and surfaces.",
    line: "Run the show from button panels through Bitfocus Companion.",
    does: [
      "MCR actions and live feedback for Companion buttons.",
      "Starting or stopping the stream or recording needs a second press.",
    ],
    needs: ["Bitfocus Companion.", CORE],
    platforms: "Wherever Bitfocus Companion runs.",
    works: ["showcontrol", "streamdeck"],
  },
].map((a) => ({ platforms: WIN, shots: [], guides: [], ...a }));
