# AnonDraw free marketing plan

A practical, zero-budget marketing plan for AnonDraw (#313). The goal is to
bring back a steady trickle of new players and turn existing players into
sharers, without paid ads, paid tools, fake engagement or spam.

This is an execution plan, not a product roadmap. Technical SEO and product
work is tracked in [#450](https://github.com/Squarific/Anondraw/issues/450);
this document focuses on what can be done for free with the app that already
exists. Ready-to-use drafts for the first month are in
[content-pack.md](content-pack.md).

## Goals and constraints

- **Primary goal:** more first-time visitors who open the canvas, make a
  stroke, and return or invite someone.
- **Secondary goals:** more private-room invites, public gallery posts,
  drawing-game rounds and contest entries.
- **Budget:** €0 media spend. Free tools and organic reach only.
- **Time budget:** start with 4-6 hours per week. If the plan works, scale the
  two or three best channels instead of adding every channel at once.
- **Guardrail:** every community gets genuine participation first. Never use
  fake accounts, vote manipulation, automated posting or misleading claims. If
  a community has self-promotion rules, follow them or skip that community.

## Positioning

### One-line pitch

> A free multiplayer drawing canvas in your browser: doodle with strangers,
> start a private room with friends, or play a quick draw-and-guess game.
> No download, and no account needed to start.

### Audiences and hooks

| Audience | Why they care | Hook / entry point |
| --- | --- | --- |
| Friends and groups | Fast, free activity for a call or chat night | `/drawing-game`, `/draw-with-friends` |
| Artists and doodlers | Infinite shared canvas, profiles, gallery and contests | `/draw-online`, `/gallery`, `/contest` |
| Remote teams and classrooms | Shared whiteboard-style canvas without setup | `/guides/online-whiteboard-for-teams`, private rooms |
| Streamers and community hosts | Easy interactive segment or viewer drawing | `/drawing-game`, private room invite links |
| Open-source / developer crowd | Open source, mods, MCP endpoint and self-hostable stack | GitHub repo, `https://www.anondraw.com/mcp` |

Lead with one clear use case per post. "Multiplayer drawing canvas" is the
category; "draw with friends", "draw and guess game" and "free whiteboard
without signup" are the search/community hooks.

## Funnel and activation

```text
Free channel post / search / share
  -> relevant landing page (/draw-online, /draw-with-friends, /drawing-game)
    -> enter canvas and make a first stroke
      -> invite a friend or play a round
        -> create an account / post to gallery / enter contest / return
```

Before driving traffic:

- Use the existing landing pages as campaign destinations instead of sending
  everyone to the home page. Add `utm_source` / `utm_medium` / `utm_campaign`
  parameters to links we control so we can compare channels.
- Make sure the relevant call to action is visible in the first screen of each
  landing page: open the canvas, start a private room, play the game.
- Ask for a small, specific action in every post ("open a room and send the
  link to one friend", "try one round of the drawing game") rather than just
  "check out my app".
- Verify public pages with Google Search Console and Bing Webmaster Tools and
  submit the sitemap if that is not already done. These are free and take only
  a few minutes.

## Measurement (free)

Use a simple weekly scorecard. If privacy-friendly analytics are available, use
a free tier such as Cloudflare Web Analytics or self-hosted Umami; otherwise
Search Console, server logs and UTM-tagged links still show which channels
bring traffic.

| Metric | What it tells us |
| --- | --- |
| Referrals/visits by channel | Which posts and communities actually send people |
| First strokes / new sessions | Whether the landing page and canvas load and encourage play |
| Private rooms created and invites opened | Whether friends actually join each other |
| Drawing-game rounds started/finished | Whether the game hook works |
| Accounts created | Whether people want to stay |
| Gallery posts and contest entries | Whether people are proud enough to share |
| 7-day return rate | Whether the product retains new players |

Review the scorecard every Friday. Keep a channel only if it drives real
first strokes, rooms or posts. If a channel brings visits but no play, fix the
landing page or stop using that channel before increasing volume.

## Channel playbook

Prioritized by expected return for a small zero-budget effort. Start with the
top four.

### 1. Existing community: Discord and in-app sharing

**Effort:** low · **Why:** warmest audience and easiest to turn into a habit.

- Run a weekly community draw-and-guess night in the existing Discord server
  (a fixed 30-45 minute slot). Post the room link, pick a few themes, and
  share the best results afterwards.
- Add a rotating weekly prompt in Discord and on socials. Encourage people to
  post gallery links or screenshots; feature a few in the next recap.
- After a drawing or contest round, make the share action obvious: invite link
  for private rooms, gallery post for finished art, and a "challenge a friend"
  prompt.
- Ask current active players directly for one small favor: share their
  favourite room/gallery post or bring one friend to the next game night.
- Keep announcements useful, not constant. One event reminder, one recap and
  one prompt per week is enough for a small community.

### 2. Short-form video: Shorts, Reels and TikTok

**Effort:** medium · **Why:** drawing and draw-and-guess moments are visual,
and recording the app is free.

Create one video idea per week and repurpose the same vertical clip to YouTube
Shorts, Instagram Reels and TikTok. Keep clips 15-30 seconds, add captions and
end with a clear "link in bio" or pinned comment.

Repeatable formats:

- **Timelapse:** a satisfying drawing build using the animation/export tools,
  ending with the final piece and the free link.
- **Draw-and-guess moment:** a funny or impressive round with chat reactions
  (blur usernames unless you have permission).
- **"Draw with strangers" challenge:** prompt the audience to add one detail
  to a public canvas piece.
- **Before/after or tutorial snippet:** one brush, shape, gradient or symmetry
  trick, pulled from an existing guide.
- **Community showcase:** three gallery or contest entries from the week with
  artist credits.

Aim for 2-3 posts per week for the first month, then keep the best-performing
format. Do not spend money on editing tools: screen recording plus captions is
enough.

### 3. Launch and directory batch

**Effort:** medium one-time · **Why:** backlinks and bursts of curious visitors.

Prepare a reusable launch kit first:

- 3-5 screenshots or a 20-30 second demo clip.
- 1200x630 social preview image and short/long descriptions.
- A first-comment post explaining the story, free/no-signup access and
  what feedback is wanted.
- A short demo room or public gallery link that works for logged-out visitors.

Then submit or post in a controlled batch, tracking each source with UTM tags:

- **Product Hunt:** schedule a launch, prepare gallery assets and reply to
  comments throughout the day. Do not ask for fake upvotes.
- **Hacker News Show HN:** lead with the technical/open-source angle and the
  working app link; answer questions candidly. Only post once.
- **Reddit launch posts:** choose a small number of relevant communities, read
  each community's self-promotion rule first, and post from a real account
  with context. Good fits include web-games, drawing/art, classroom/teacher or
  online-tool communities where a free browser canvas is genuinely useful.
- **Indie Hackers and maker communities:** share the build story, numbers and
  lessons rather than only a link.
- **AlternativeTo, SaaSHub and free tool directories:** list under drawing,
  whiteboard, pictionary and multiplayer categories where free listings exist.
- **Open-source directories and MCP listings:** AnonDraw is open source and has
  a public read-only MCP endpoint at <https://www.anondraw.com/mcp>; submit to
  relevant awesome-lists, MCP directories and open-source showcases only where
  submissions are welcome.

Do not post the same text everywhere on the same day. Space launches over a few
weeks so the audience does not see repeated self-promotion and so each channel
gets a fair measurement window.

### 4. Evergreen content and SEO support

**Effort:** low-medium ongoing · **Why:** existing guides and landing pages can
keep bringing visitors for free.

- Use `/draw-online`, `/draw-with-friends`, `/drawing-game` and the existing
  guides as the landing targets for posts, videos and outreach.
- Turn each guide into a short social post and a 3-5 sentence helpful answer
  in relevant communities when someone asks about drawing with friends,
  online pictionary or shared whiteboards. Link only when it directly answers
  the question.
- Publish one small original resource per month if capacity allows: a
  classroom activity, a team-building game format, a list of drawing prompts
  or a community showcase. Link it from related guides.
- Refresh existing pages with current screenshots and clear links to the
  canvas. Keep `/guides` and `/faq` accurate as features change.
- Check Search Console queries monthly; write or improve one page for the
  queries that already get impressions but few clicks.

### 5. Outreach and partnerships

**Effort:** medium ongoing · **Why:** one warm partner can bring a whole group.

Each week send 5-10 short, personal emails or messages to:

- Teachers and educators who write about classroom icebreakers or online
  whiteboards.
- Team-building bloggers, remote-work newsletters and community managers.
- Small streamers, Discord server owners and art clubs looking for interactive
  activities.
- Open-source maintainers and tech writers who cover browser tools or MCP.

Offer a specific free thing: a private room link for a class/game night, a
short demo call, a guest drawing session or a co-created list of prompts. Do
not ask for a backlink as a condition of using a free tool; make the product
useful first and the coverage follows more naturally.

### 6. Contests, user-generated content and referrals

**Effort:** low-medium · **Why:** AnonDraw already has the social features
needed to turn players into promoters.

- Keep the monthly drawing contest visible: announce the theme, share
  finalists on socials, and post a winner showcase with artist links.
- Turn contest entries and gallery highlights into short-form videos and
  image posts with permission and credit. Add a small badge or profile
  spotlight if it can be done without heavy product work.
- Make invite links easy to share before a session: one link, one sentence
  explaining what it is, and a preview image.
- Encourage friendly group challenges ("finish this sketch", "draw this prompt
  in 60 seconds") that naturally require inviting another person.
- Add a short post-drawing prompt asking happy players to share a gallery link
  or invite a friend. Keep it dismissible and unobtrusive.

### 7. Developer and open-source audience

**Effort:** low · **Why:** AnonDraw's open-source stack, mods and MCP endpoint
are unusual differentiators that cost nothing to highlight.

- Keep the GitHub README current with the live app link, screenshots/GIF,
  feature list, self-hosting steps and good-first-issues.
- Post occasional build notes or "how it works" write-ups on GitHub releases,
  dev communities or a blog. Use real numbers and architecture lessons.
- Share the MCP endpoint with people using AI clients in public showcase lists
  and developer communities where self-promotion is allowed.
- Mention the live app in relevant open-source and browser-game discussions
  when it genuinely answers the topic.

## 90-day schedule

### Week 1-2: foundation

- Confirm Search Console/Bing Webmaster Tools and sitemap submission.
- Build the launch kit: screenshots, 20-30s demo clip, descriptions, UTM links.
- Update the GitHub README with a current GIF/screenshot and live link.
- Set the Discord weekly game night slot and weekly drawing prompt.
- Record two short videos from existing drawings/contest entries.

### Week 3-4: first launch wave

- Post a Show HN, publish a Product Hunt launch and pitch a small set of
  Reddit/Indie Hackers communities over separate days.
- Submit to 5-10 relevant free directories and open-source lists.
- Start the weekly game night and post a recap with winner/art credits.
- Send the first 10 outreach messages to educators, team-building writers and
  small community hosts.

### Weeks 5-8: content and relationships

- Publish 2-3 short videos per week, reusing the same clips across platforms.
- Send 5-10 outreach messages per week; track replies and follow up once.
- Publish one useful resource (prompts, classroom activity or team game guide)
  and link it from related guides.
- Run the monthly contest with a clear theme and share finalists and winners.
- Review the weekly scorecard and drop the weakest channel.

### Weeks 9-12: double down and compound

- Repeat the formats and communities that produced actual strokes, rooms or
  accounts. If launch posts worked, schedule a second angle a month later
  rather than reposting the same message.
- Turn the best contest/gallery art into a showcase video and outreach asset.
- Build a simple referral/sharing prompt into the next contest or game night.
- Review the quarter: top channels, activation rate, best posts, best outreach
  replies and what to automate or delegate next quarter.

## Weekly operating rhythm (about 4-6 hours)

| Day | Task | Time |
| --- | --- | --- |
| Monday | Review last week's metrics; choose the week's prompt/theme | 30 min |
| Tuesday | Record/edit 2 short clips; write captions and UTM links | 60-90 min |
| Wednesday | Community participation and 3-5 outreach messages | 45 min |
| Thursday | Publish/repurpose clips; reply to comments | 45 min |
| Friday | Post a Discord prompt or game-night reminder; check links | 30 min |
| Weekend | Community game night or contest engagement (as scheduled) | 60-90 min |

Batch content so a single recording session produces several posts. Reply to
comments and questions quickly; real conversations convert better than extra
posts.

## Copy templates

### Show HN

> **Show HN: AnonDraw – a free multiplayer drawing canvas that runs in your browser**
>
> AnonDraw is an open-source shared canvas for drawing with other people in
> real time. You can jump onto the public canvas without an account, open a
> private room and share the link with friends, or play a draw-and-guess game.
>
> It has brushes, shapes, text, gradients, layers, animation export, public
> galleries, monthly contests and a read-only MCP endpoint for public artwork.
> I built it because I wanted a frictionless way to draw together without
> installing another app.
>
> It is free, runs in the browser on desktop and mobile, and the code is on
> GitHub. I would love feedback on the drawing tools, the game mode and how to
> make rooms easier to share.

### Reddit / community post (adapt to each community)

> **I built a free browser canvas for drawing with friends and playing quick
> draw-and-guess games**
>
> You can try it without signing up: [link with UTM]. Open a private room and
> share the link to sketch together, join the public canvas, or start a
> drawing game. It works on desktop and mobile.
>
> I am especially looking for feedback on the drawing game and private room
> flow. If you try a round with friends, I would love to know what was
> confusing or fun. (Mods: happy to remove if this is not allowed here.)

### Outreach email

> Subject: Free group drawing room for [class / game night / team activity]
>
> Hi [Name],
>
> I am the maker of AnonDraw, a free browser drawing canvas that lets a group
> sketch together in real time. I saw your [article/resource] on [topic] and
> thought a private shared room might fit your [class / game night / team]
> activity.
>
> You can try it here without an account: [link]. It works on desktop and
> mobile, and I am happy to set up a room or answer questions if useful.
>
> Thanks for your time,
> [Name]

### Discord event announcement

> **This week's draw-and-guess night is [day/time]!**
> Grab a snack, join a private room and play a few rounds. All skill levels
> welcome, no drawing talent required. Room link will be posted here at the
> start. If you make a good drawing, post it in #showcase so we can share it.

### Social captions

> **Timelapse:** Six brushes, one messy idea, zero downloads. Free multiplayer
> drawing on AnonDraw. Link in bio.
>
> **Draw-and-guess:** POV: you have 30 seconds to draw "a confused alien" and
> chat has already guessed everything else. Free browser drawing game.
>
> **Community showcase:** This week's favorite pieces from the AnonDraw gallery
> [artist credits]. Add your drawing or join the next contest via link in bio.

## Free tool stack

- Browser screen recording and the built-in animation/GIF/video export.
- Google Search Console and Bing Webmaster Tools.
- A free analytics option such as Cloudflare Web Analytics or self-hosted
  Umami if available; otherwise UTM links plus Search Console.
- GitHub Releases/README and the existing Discord server.
- Existing AnonDraw landing pages, guides, gallery, public profiles and
  contest pages for destinations.

Do not pay for scheduling tools, design tools, ads or influencers in this
phase. If a free tool adds friction, use fewer tools and focus on posting and
conversations.

## Weekly review checklist

- Which channel sent the most first-time players who made a stroke?
- Did any new players create a room, invite someone or play a round?
- Which two posts/videos got replies or shares? Make one more like them.
- Did we follow every community's rules and respond to all comments?
- What is the one experiment for next week?

When a channel stops producing real play or relationships after 3-4 weeks,
replace it with a new experiment. Keep the plan small enough to sustain.
