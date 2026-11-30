# FeedCraft UI/UX research

November 30, 2026

The main design opportunity is to make the recommendation loop understandable at the moment a viewer uses it. A first-time user should be able to find a clip, react, see whether the queue changed, and understand one reason for a recommendation without learning ranking terminology. The catalog’s genre cards, direct playback controls, and rank inspector already provide the ingredients for this flow.

## Method and limits

This review combines a source audit of FeedCraft at `b5f4130`, local desktop and mobile browser checks, and first-party product documentation and research. Product announcements establish what those products offer. The recommendations below are hypotheses for FeedCraft, which uses a small fictional catalog and browser-local sessions. Test results from streaming platforms do not establish an expected effect size here.

## What comparable products do

| Area | Industry evidence | Application to FeedCraft |
| --- | --- | --- |
| Discovery | Netflix’s TV redesign made recurring destinations like Search and My Netflix more prominent and described recommendations that respond to viewing and rating activity. Its mobile Clips announcement describes a feed optimized for quick discovery. [Netflix TV redesign](https://about.netflix.com/en/news/unveiling-our-innovative-new-tv-experience) · [Netflix mobile Clips](https://about.netflix.com/en/news/introducing-exciting-new-ways-to-find-and-enjoy-your-next-favorite-on-mobile) | Keep discovery, recommendations, and saved clips easy to reach. Use the existing queue to guide viewing and give the catalog a dedicated browse role. Place model tools together in a clearly named area. |
| First session | TikTok documents an optional interest-selection step and a starting feed when people skip it. Google PAIR describes how onboarding and feedback form a user’s mental model of a system. [TikTok onboarding and recommendations](https://support.tiktok.com/en/using-tiktok/exploring-videos/how-tiktok-recommends-content/) · [Google PAIR mental models](https://pair.withgoogle.com/guidebook-v2/chapter/mental-models/) | Lead with the ability to watch immediately. Make fictional profiles optional shortcuts and summarize what each changes before selection. Explain that tab activity shapes the demo queue. |
| Item and topic controls | YouTube gives people item-level feedback controls and manages history separately. TikTok exposes topic adjustment and a reason for an individual recommendation. [YouTube recommendation controls](https://support.google.com/youtube/answer/6342839) · [TikTok Manage Topics](https://support.tiktok.com/en/account-and-privacy/account-privacy-settings/manage-topics) · [TikTok recommendation explanations](https://newsroom.tiktok.com/learn-why-a-video-is-recommended-for-you) | Use separate language for skipping, flagging limited interest, and hiding a topic. Keep ranking reasons next to the active clip. Offer a visible route to topic preferences and explain when a setting takes effect. |
| Feedback and personal context | Spotify lets listeners reduce the effect of specific tracks on recommendations. Microsoft’s human–AI guidelines emphasize efficient correction, explanations, and global controls. [Spotify Taste Profile](https://newsroom.spotify.com/2025-10-01/exclude-tracks-taste-profile/) · [Microsoft HAX guidelines](https://www.microsoft.com/en-us/haxtoolkit/ai-guidelines/) | Show immediate confirmation when a reaction is registered and an explicit queue result when it is applied. Clarify whether saving a clip also contributes a preference signal. A future undo should restore the actual underlying state. |
| Accessibility | W3C’s carousel pattern specifies native previous and next controls and focus behavior. WCAG 2.2 defines requirements for keyboard access, focus visibility, and target size. [WAI carousel pattern](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/) | Retain buttons as alternatives to swiping. Keep controls reachable without a pointer, announce outcomes without repeated chatter, and test real focus movement across playback, preferences, and explanations. |
| Ranking comparison | Netflix describes interleaving as a preference-screening step for online experiments. It measures responses between algorithms in a shared experience. [Netflix TechBlog on interleaving](https://netflixtechblog.com/interleaving-in-online-experiments-at-netflix-a04ee392ec55) | Use blinded, counterbalanced A/B queue presentation for the backlog exercise. Interpret a vote as one browser-session preference observation. Keep it separate from interleaving claims, live traffic experiments, and MovieLens evaluation. |

## FeedCraft audit and redesign priorities

### 1. Make the viewing path obvious

The main navigation currently gives viewer routes and evaluation tools similar prominence. Demo profiles appear below tuning controls on the discovery page. On a first visit, both can make the app look like a technical playground before the user understands what to watch.

Create a viewer hierarchy centered on **Discover**, **For You**, and **Catalog**. Give **Control Room** a single entry with its own secondary navigation. Start the viewer on one clearly actionable clip and put optional profiles near the start. Keep saved clips and reset discoverable through the profile area. Adapt placement and text density to mobile while preserving control order. [Current navigation and feed](../apps/web/src/studio.tsx) · [Netflix TV redesign](https://about.netflix.com/en/news/unveiling-our-innovative-new-tv-experience)

### 2. Show the complete feedback loop

A reaction currently increments a pending count, while the feed refresh button is inactive after exactly one event and becomes available after a second event. The result toast reports the number of positions changed. The combination asks a first-time tester to infer what two actions mean and where to check the result.

Show the state progression next to the reaction controls and queue. After the first reaction, give a specific next action and preserve a visible acknowledgement. After refresh, show a short result such as “3 clips moved up” only when the rank comparison supports it. Provide a calm “Same order” outcome and clarify why a refresh can produce one. Keep changed-rank indicators visible long enough to inspect. Revisit the two-event threshold only after comparing comprehension in a usability session. [Current refresh and signals](../apps/web/src/studio.tsx) · [Google PAIR on feedback and control](https://pair.withgoogle.com/guidebook-v2/chapters)

### 3. Put a plain-language reason on the active clip

The inspector already has item titles, genre matches, signals, and score contributions. A score is useful during an audit, while a viewer mainly needs to understand relevance and what they can do about it.

Place a short, trace-backed reason beside the active clip. Use a concrete example only when supported by the current trace, such as “You liked The Blue Hour, and this is also tagged Nature.” For a new session, use a truthful reason that describes the default ranking. Offer score and policy details in a disclosure. If a reason mixes personal preference and a diversity adjustment, show both in understandable terms. [Current rank inspector](../apps/web/src/studio.tsx) · [Microsoft HAX guidelines](https://www.microsoft.com/en-us/haxtoolkit/ai-guidelines/) · [Google PAIR on explanations](https://codelabs.developers.google.com/codelabs/pair-guidebook)

### 4. Make catalog filters legible at a glance

The catalog has a useful visual guide, two genre tags on each clip, and a matching-results count. The same silent pan-and-zoom treatment across genres can still flatten the experience, and a matching related tag can differ from the highlighted main genre.

Keep the visual guide and extend the applicable patterns to the results. Show the active search and genre in a concise summary near the results count, with a direct way to remove each constraint. State that the genre filter matches either tag. Keep a stable path back to the results after playback. For future media batches, plan genre-specific camera composition, pacing, and clip formats to make content categories easier to distinguish visually. [Current catalog](../apps/web/src/clip-catalog.tsx) · [TikTok Manage Topics](https://support.tiktok.com/en/account-and-privacy/account-privacy-settings/manage-topics)

### 5. Make the first release of any redesign usable by keyboard and touch

Prioritize clear button names, predictable focus, and physical target size. Meet WCAG 2.2 AA target sizing of 24 by 24 CSS pixels subject to its listed exceptions, and aim for 44 by 44 CSS pixels for common touch controls where layout allows. Test keyboard and touch independently at 320 and 412 CSS pixels, with 200% zoom and reduced motion. Test video controls, descriptive tracks, focus after selecting a genre, and accessible announcements after a refresh with a real screen reader. Automated axe checks are one layer of this verification. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [WAI carousel pattern](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/)

## How to tell if the redesign helps

Run the same tasks on the released experience and a revised prototype. Use a small set of consenting participants for a formative test. Record completion, time, friction, and the participant’s explanation of what happened. Treat the observations as design input and report sample size.

| Task | What to observe | Proposed pass condition for the design |
| --- | --- | --- |
| Start as a new viewer and watch a clip | Time to first watch, first-click path, and hesitation at profile selection | The participant starts playback without moderator instructions. |
| Find a topic and play a matching clip | Whether the participant can see and clear active filters, including related tags | The participant reaches a matching clip and can explain the active genre filter. |
| React and refresh the queue | Recognition of pending versus applied feedback and changed versus unchanged outcomes | The participant can explain when the feedback will affect the queue. |
| Explain a recommendation and change a preference | Discovery of the reason and interpretation of its evidence | The participant can name one actual reason and reach the relevant preference control. |
| Repeat the flow by keyboard or assistive technology | Focus visibility, announcements, and recovery from an empty result | All core actions are reachable, and the participant can recover without a pointer. |

Track median task times and completion counts in the test notes. Measure initial render and interaction responsiveness on a representative mobile connection before setting improvement targets. The first design iteration should address viewer navigation, the feedback loop, and in-context explanations together because all three affect the same task.

## When the blind comparison is built

Release the browser demo first. Following the weekly plan, freeze the eligible clips, event prefix, and policy values at trial start. Rank the same frozen pool twice and use a replayable seed to assign the two top-five queues to display positions. Hide policy results during voting, offer a tie and restart by keyboard, and reveal reasons and metrics after submission. The browser export can retain the seed, both ranked ID lists, display order, and vote. An identical result is valid and should be disclosed. [Weekly simulator surface](../apps/web/src/laboratory.tsx) · [Netflix interleaving benchmark](https://netflixtechblog.com/interleaving-in-online-experiments-at-netflix-a04ee392ec55)
