// MCR Help: every guide, in the order the Help page lists them. Edit the
// words here; help.js draws the page from this list.
//
// Screenshot spots: each step can have `shot`, a short note of what the
// picture should show. Until a picture exists the page shows a marked
// "Screenshot to come" box with the file name to save it as:
//   img/help/<guide id>/<step number>.png   (e.g. img/help/show-test/2.png)
// Once the picture is in that folder, add `img: true` to the step and the
// page shows it instead of the box.
//
// Words follow the apps exactly (button names in **bold**). Say only what's
// true in the apps today (MCR-Website CLAUDE.md).

export const GROUPS = [
  { id: "start", name: "Getting started", line: "Set up the studio computer, add your crew and their computers." },
  { id: "before", name: "Before the show", line: "Check your computers and practice with the crew." },
  { id: "rooms", name: "Rooms and calls", line: "Send the show to other rooms and to video calls." },
  { id: "fix", name: "When something goes wrong", line: "Find out what happened and put it right." },
];

export const GUIDES = [
  {
    id: "studio-setup",
    group: "start",
    apps: ["manager", "core"],
    title: "Set up the studio computer",
    time: "About 20 minutes",
    summary: "Install MCR | Manager on the computer that runs OBS, and let Micky's setup guide install your modules, start MCR | Core and connect OBS.",
    needs: [
      "The computer that runs OBS Studio for your shows (Windows 10 or 11).",
      "OBS Studio installed and opened at least once.",
      "An internet connection for the downloads.",
    ],
    steps: [
      { text: "Download the MCR | Manager installer and run it. Manager opens by itself when it's done.", shot: "The installer's last screen, or Manager's first window" },
      { text: "Micky, Manager's guide, says hello. Click through the welcome, then choose **Studio computer** when asked what this computer is for.", shot: "\"What is this computer for?\" with Studio computer and Workstation" },
      { text: "Pick how many people run your shows. Micky ticks the modules that fit; untick anything you don't want. You can add or remove modules later from **Modules**.", shot: "The crew-size step with the suggested modules ticked" },
      { text: "Let the modules install. OBS plugins need OBS closed while they install, so close OBS if Manager asks.", note: "Everything comes from MCR's own update server and is checked against MCR's signature before it's installed." },
      { text: "Start MCR | Core when Micky asks. Core is the heart of MCR: every app talks to it, and it keeps running in the background even when Manager is closed.", shot: "The \"Now let's start MCR | Core\" step with Core running" },
      { text: "Connect OBS. Micky reads OBS's WebSocket settings from this computer. If the WebSocket server is off, open OBS, choose **Tools → WebSocket Server Settings**, tick **Enable WebSocket server**, then try again.", shot: "The \"Let's connect OBS\" step with the OBS light green" },
      { text: "Keep automatic backups on. Manager saves your whole show once a day and before every update." },
      { text: "Let Micky run the short test show: two minutes of switching between two OBS scenes, checking every TAKE. It never touches the stream, recording, sound or graphics." },
      { text: "When Micky says **You're set up**, you're done. The Overview page shows Core, OBS and your modules.", shot: "Manager's Overview after setup" },
    ],
    after: [
      "Make accounts for your crew next: see **Add people and choose their roles**.",
      "Changed your mind about a module? Open **Modules** to add or remove it.",
    ],
  },
  {
    id: "people",
    group: "start",
    apps: ["manager"],
    title: "Add people and choose their roles",
    time: "A few minutes per person",
    summary: "Give each crew member their own sign-in, with roles that decide what they can do.",
    needs: ["You're signed in to Manager on the studio computer as an Owner or Administrator."],
    steps: [
      { text: "In Manager, open **Users & roles**.", shot: "The Users & roles page with the list of people" },
      { text: "Click **Add person**. Type their name and a username." },
      { text: "Set a temporary password (at least 8 characters). Give it to them in person; they choose their own the first time they sign in.", shot: "The Add person form with a temporary password" },
      { text: "Tick their roles. Roles add up: a person gets everything each of their roles allows. **What each role can do in Manager** lists them all.", shot: "The roles list on a person" },
      { text: "Save. They can now sign in to Manager here or on any workstation joined to this studio." },
    ],
    tips: [
      "For a visiting crew or a class, use **Add guest**: guest accounts end by themselves after the time you choose (up to 30 days). **Load guests from a file** adds a whole list at once.",
      "Someone forgot their password? Open their account and choose **Reset password**.",
    ],
  },
  {
    id: "workstation",
    group: "start",
    apps: ["manager"],
    title: "Add a workstation",
    time: "About 10 minutes",
    summary: "Connect another computer to the studio, so someone can run graphics, replays or the rundown from it.",
    needs: [
      "The studio computer set up, with MCR | Core running.",
      "The new computer on the same network as the studio computer.",
    ],
    steps: [
      { text: "On the studio computer, open **Stations**. Under **Workstations of this studio**, type who or what the new computer is for, then click **Make an invite**.", shot: "Workstations of this studio with a new invite" },
      { text: "Click **Copy invite**. The invite works once, for 24 hours.", note: "Send it to the other computer any way you like: it's only useful for joining this studio, once." },
      { text: "On the new computer, install MCR | Manager. When Micky asks what the computer is for, choose **Workstation**." },
      { text: "Paste the invite and click **Connect**.", shot: "The workstation's \"Let's join your studio\" step with an invite pasted" },
      { text: "Sign in with your account at the studio (not this computer's)." },
      { text: "Pick the apps you'll use on this computer. Only the apps install here; the studio keeps running the show.", shot: "\"Pick the apps you'll use here\"" },
    ],
    tips: [
      "Using MCR | Link on a studio switch? Click **Add computers on the switch** instead: each new computer joins after you click **Allow** on the studio computer, once its code matches. No invite to copy.",
      "Workstations away from the building join as **Remote seats** (Stations page), over Tailscale or WireGuard.",
    ],
  },
  {
    id: "control-surface",
    group: "start",
    apps: ["streamdeck", "companion", "manager"],
    title: "Pair a Stream Deck or Companion",
    time: "About 5 minutes",
    summary: "Let a Stream Deck or Bitfocus Companion press MCR's buttons, limited to what you allow.",
    needs: [
      "The MCR | Stream Deck plugin or the MCR | Core module for Companion installed (Manager's **Modules** page).",
      "You're signed in to Manager on the studio computer as an Owner or Administrator.",
    ],
    steps: [
      { text: "On the studio computer, open **Stations** and find **Control surfaces**." },
      { text: "Tick what this surface may do, then click **Make a pairing code**.", shot: "Control surfaces with the choices ticked and a pairing code" },
      { text: "Click **Copy pairing code**." },
      { text: "Stream Deck: drag any MCR key onto a button, open its settings and paste the code into **Pairing code**, then click **Pair**. Companion: add the MCR | Core connection and paste the code into its pairing code field.", shot: "The Stream Deck key settings with Pairing code and Pair" },
      { text: "The surface's keys light up when it's connected." },
    ],
    tips: [
      "Keys that start or stop the stream or recording need a second press, so a bump never ends a show.",
      "Remove a surface from **Control surfaces** any time; it stops working straight away.",
    ],
  },
  {
    id: "show-test",
    group: "before",
    apps: ["manager"],
    title: "Grade your computers with the show test",
    time: "Up to 5 minutes per computer",
    summary: "Find out what each computer can handle: hosting the show, streaming, recording, graphics and watching live pictures.",
    needs: [
      "MCR | Omni installed on the computer (the test borrows its video tools).",
      "Your role is Engineer, Technical Director or higher.",
      "No show running. Close OBS and other heavy programs for a fair result.",
    ],
    steps: [
      { text: "In Manager, open **System** and scroll to **Show test** at the bottom.", shot: "The Show test panel on the System page" },
      { text: "Click **Run the show test…**, read the note, then click **Start the show test**. The computer will be very busy for up to 5 minutes.", shot: "The show test running, with its progress" },
      { text: "When it says **Show test finished**, read **Good for** and **Can do**: each job gets a plain grade, such as \"Streams 1080p60 with graphics and plays several pictures.\"", shot: "A finished show test with its grades" },
      { text: "Repeat on each computer. Results are saved at the studio, so **Every computer tested** shows them all side by side on any computer.", shot: "Every computer tested, with two or three computers" },
    ],
    tips: [
      "Run it again after changing hardware or drivers; the studio keeps each computer's last three results.",
      "\"Not tested: install MCR | Omni\" means the video jobs were skipped. Install Omni from **Modules** and run it again.",
    ],
  },
  {
    id: "training",
    group: "before",
    apps: ["core", "manager", "showcontrol"],
    title: "Run a training session with surprise problems",
    time: "30 minutes to 4 hours",
    summary: "Practice a show for real, with cues going to a pretend Program, while you set off problems for the crew to handle.",
    needs: [
      "MCR | Show Control running, and the production in Idle or Setup.",
      "OBS not streaming or recording.",
      "Your role can control MCR | Core (Owners and Administrators can).",
    ],
    steps: [
      { text: "In Manager, open the **Core** page and find **Training**.", shot: "The Training panel before it starts" },
      { text: "Choose how many trainees, their role and how long (**For up to** 30 minutes to 4 hours), then click **Start training**." },
      { text: "Click **Copy sign-ins** and give each trainee theirs (shown only now). They sign in to Manager and open Show Control. Trainee accounts end by themselves at the end time.", shot: "The trainee sign-ins list" },
      { text: "Run the show. Cues, graphics and Omni changes go to the **Pretend Program** only; the real show, stream and recordings aren't touched.", shot: "Training running, with the Pretend Program" },
      { text: "Under **Instructor**, set off a problem now, or pick **When** a cue \"is taken\" and a **Wait after the cue (seconds)** so it goes off by itself mid-show. Planned problems show with a countdown; **Take back** cancels one.", shot: "The Instructor list with a problem planned for a cue" },
      { text: "The crew reports what they notice with **I see a problem** and answers with the show's own tools.", note: "The crew sees the effect, never the list of planned problems." },
      { text: "When you're done, click **End training and put the show back**. Fill in the review notes together: one thing that went well, one thing to change.", shot: "The review after training" },
    ],
    tips: [
      "If it says the rundown couldn't be confirmed back, open Show Control, check the rundown, then end training again.",
    ],
  },
  {
    id: "room-speakers",
    group: "rooms",
    apps: ["omni", "core", "manager"],
    title: "Send the show's sound to another room",
    time: "About 10 minutes",
    summary: "Play the show's sound in a lobby, green room or overflow room on any device with a web browser.",
    needs: [
      "MCR | Omni installed on the studio computer.",
      "A device in the room with a web browser and speakers, on the same network as the studio computer.",
      "Your role can route signals.",
    ],
    steps: [
      { text: "In MCR | Omni, click **+ Destination** and choose **Room speaker (lobby, green room, overflow)**.", shot: "Omni's Add a destination with Room speaker chosen" },
      { text: "Type the room's name, such as Lobby. It becomes the room's page address. Click **Add destination**." },
      { text: "Patch what the room should hear to it, the same as any other Omni destination (Program, a bus, a single microphone).", shot: "The room speaker patched in Omni" },
      { text: "In Manager, open the **Core** page and find **Room speakers**. Click **Copy** next to the room to copy its page address.", shot: "Room speakers on the Core page" },
      { text: "On the room's device, open that address in a web browser and tap **Tap to start the sound**. Leave the page open; it reconnects by itself." },
      { text: "Set **Top volume** for the room. People in the room can turn it down but never above it, and **Mute the room** silences every device there.", shot: "A room with Top volume and Mute the room" },
    ],
    tips: [
      "Several devices can open the same room page; they all play together.",
    ],
  },
  {
    id: "virtual-camera",
    group: "rooms",
    apps: ["omni"],
    title: "Send the show to Zoom, Teams or Meet",
    time: "About 5 minutes",
    summary: "Use any Omni picture as a webcam called \"MCR | Omni camera\" in video-call apps.",
    needs: [
      "Windows 11 (macOS: not yet).",
      "MCR | Omni installed on the computer making the call.",
    ],
    steps: [
      { text: "In MCR | Omni, click **+ Destination** and choose **Virtual camera for Zoom, Teams and Meet (Windows 11)**. Each computer has one.", shot: "Omni's Add a destination with Virtual camera chosen" },
      { text: "Patch the picture the call should see to it, such as Program or a clean feed.", shot: "The virtual camera patched in Omni" },
      { text: "In the call app, open its camera settings and choose **MCR | Omni camera**.", shot: "Zoom or Teams camera settings with MCR | Omni camera chosen" },
    ],
    tips: [
      "The camera shows black whenever nothing is patched to it or Omni isn't running.",
      "Sound for the call comes from the call app's microphone choice, as usual.",
    ],
  },
  {
    id: "go-back",
    group: "fix",
    apps: ["manager"],
    title: "Go back to the version before an update",
    time: "A few minutes",
    summary: "An update broke something? Put Manager, a module or the whole studio back to the version before.",
    needs: [
      "No show live. MCR never changes versions during a show.",
      "You're an Owner or Administrator.",
    ],
    steps: [
      { text: "For a module: open **Modules**, open the module and click **Go back to** and the version before.", shot: "A module's page with Go back to" },
      { text: "For Manager itself: open **Updates** and find **Go back a version**, then click **Go back…**.", shot: "Go back a version on the Updates page" },
      { text: "Tell the team what went wrong (optional, saved in the activity log), such as \"the program sound cut out after the update.\"" },
      { text: "Choose about settings: **Keep today's settings**, or **Put back the ones from before the update** (changes made since are lost).", shot: "The Go back dialog with the settings choice" },
      { text: "To take the whole studio back together, tick **Take every computer in the studio back too**. Each workstation follows, and the studio holds every computer there until it updates again." },
      { text: "Confirm. Manager closes while it installs, then opens again." },
    ],
    tips: [
      "A workstation that missed the studio going back shows **Go back here too** on the module; click it to follow.",
      "Automatic updates carry on once a newer version comes out.",
    ],
  },
  {
    id: "micky-check",
    group: "fix",
    apps: ["manager"],
    title: "Ask Micky what went wrong",
    time: "A minute",
    summary: "Micky reads MCR's messages and logs and explains problems in plain English, with what to do.",
    needs: ["MCR | Manager open on the computer with the problem."],
    steps: [
      { text: "In Manager, open the **Overview** and click **Check for problems**.", shot: "The Overview with Check for problems" },
      { text: "Micky lists anything it found, why it happens, and what to do, in order. Buttons take you to the page that fixes it.", shot: "Micky explaining a problem" },
      { text: "If Micky doesn't recognize a message, click **Copy details** and send them to support." },
    ],
    tips: [
      "Micky works offline: nothing is sent anywhere unless you copy the details yourself.",
    ],
  },
];
