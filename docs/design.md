# Why it looks the way it does

Impact should feel calm and quick. Each main choice rests on a finding about attention, memory or motivation.

| Choice in the app | What it rests on |
|---|---|
| Blue is the only accent. It marks the next action and progress. Everything else is neutral, so the eye finds the button without searching. | A target that differs by one basic feature, such as colour, can be found in parallel, without checking every item. [Treisman and Gelade, 1980](https://www.cs.princeton.edu/courses/archive/spring08/cos598B/Readings/TreismanGelade1980.pdf) |
| Groups stay small: four sections, four key figures, and at most three cards before the feed. | Short-term memory holds about four chunks. [Cowan, 2001](https://pubmed.ncbi.nlm.nih.gov/11515286/) |
| Home opens with one number inside a ring, and says how many hours are left. | People put in more effort as a goal gets closer. [Kivetz, Urminsky and Zheng, 2006](https://business.columbia.edu/faculty/research/goal-gradient-hypothesis-resurrected-purchase-acceleration-illusionary-goal) |
| *Grazie* and *Book* change the moment you press them. If the server refuses, they change back. | A response within 0.1 seconds feels caused by the person, not the computer. [Nielsen Norman Group](https://www.nngroup.com/articles/response-times-3-important-limits/) |
| A finished shift arrives already filled in. One press opens it and one press sends it. | Recognising is easier than recalling. [Nielsen's usability heuristics, number 6](https://www.nngroup.com/articles/ten-usability-heuristics/) |

## How the menu was chosen

| Principle | What it decides here |
|---|---|
| Few choices. More options take longer to choose from ([Hick's law](https://ixdf.org/literature/topics/hicks-law)). | Four places and one action. Never more than five. |
| Visible, not hidden. People find and use a visible menu more than one behind an icon ([Nielsen Norman Group](https://www.nngroup.com/articles/hamburger-menus/)). | No hamburger menu. Every place has an icon and a word. |
| Frequency earns the place. | Log hours is the main action, so it sits in the middle, within reach of the thumb. |
| Only what this person can use. | Someone who runs an organisation sees Organisation. Everyone else sees their profile there, and can start an organisation from it. |

How features are chosen is in [`roadmap.md`](roadmap.md).

## The visual system

The rules live at the top of `static/style.css`. `tests/test_design.py` fails if spacing or type drifts away from them.

| Rule | How it works here |
|---|---|
| Eight-point grid | Space, control sizes and corners are multiples of 8, with 4 as the half step inside small pieces. |
| Type scale | Ten sizes from 12 to 96 pixels. Each comes with its own line height, a multiple of 4, so text stays on the grid. |
| Hierarchy | One thing leads each screen. On Home: the hours left, then the next action, then everything else. |
| Fluid grid | Four columns on a phone, twelve on a computer. Columns stretch, and margins grow in steps: 16, 24, 40. |
| Glass | Only for what floats: navigation, panels, messages and the cards on the hero. Text people read at length sits on solid cards. |
| Full-bleed hero | Home and sign-in run to every edge of the screen, behind the navigation. |
| Ambient light | The progress ring is the lamp. The same arc, blurred, lights the hero, so more hours means more light. |

Glass turns solid for people who ask their device for less transparency, and in browsers that cannot blur.

## Lines we do not cross

The same findings can be used to pressure people. Impact does not do that.

- The goal is chosen by the person, and can be as small as half an hour a week.
- A streak counts weeks, not days, and an unfinished week does not break it.
- There are no public rankings of volunteers. Only the organisation sees who gave most hours.
- Nobody gets a message that makes them feel guilty.

## Accessibility

- Status is never shown by colour alone. Every state has a word, and most have an icon.
- Buttons are at least 44 pixels high, apart from the 40-pixel tabs.
- Everything works with a keyboard, and panels keep the focus inside.
- Every screen is checked with axe in the tests, on a phone and a computer, in light and dark.
- Movement stops for people who ask their device for less motion.
- Light and dark follow the device.
