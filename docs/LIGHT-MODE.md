# Light mode

Asked for by the owner on 29 Dec 2026: "a portal wide lightmode that does not feel overwhelming to look at ... much cozier". It replaces the 14 Dec 2026 decision that the portal is dark only. Dark stays the default.

- **Look:** warm paper, not white. Oat ground, cream cards, brown-black ink, honey for "do this", sage and soft teal for time and done. Shadows are brown and light. Nothing is pure white or pure black.
- **Choice:** the menu under the member's name swaps light and dark. Profile also has "Match device". It is kept on the device only.
- **Stays dark:** the sign-in page and Focus. The member card keeps its own colours.
- **Volunteer app and donation page:** not changed.

## How it works
- `web/src/lib/theme.ts` holds the choice; `web/public/theme-boot.js` applies it before the first paint. Same key, same rules.
- `web/src/styles/light.css` holds every light colour, loaded last.
- A fixed dark colour in any other style file is written `var(--night-xxxxxx, #xxxxxx)`. Dark mode uses the second value. Light mode gives the name a value. New styles should use the tokens, or this form.
- A part that must stay dark says `data-theme="dark"` on itself.

## Checks
`UI_THEME=light` runs the screen check in light mode, with the same contrast rules.
