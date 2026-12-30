# Dashboard Module (`src/dashboard/`)

This directory implements the central user portal, often presented immediately following a successful login. It wraps multiple application scopes (Lobbies, Layouts, Profiles) inside a unified tabbed navigational surface.

## Key Responsibilities
- Rendering the user's statistics and entry-points.
- Managing horizontal tab navigation (e.g., `DashboardPage.tsx` switching between Profile, Design, and Recent matches).
- Encapsulating the user's specific graphical layout elements like personalized results templates.

## Main Entry Points
- `pages/DashboardPage.tsx`: The primary orchestration layer mapping the dashboard tabs.
- `pages/DesignDetailsPage.tsx`: The display viewer for granular design templates available for the user.

## LazarTrack lobby links

The LazarTrack button opens a bottom sheet explaining how team approval works. Only **Share link**
opens the native share sheet with one link
in the form `https://lazartrack.app/import/lazarflow?lobbyId=<encoded-id>`.
LazarFlow sends no team selection, account credentials, or access token.
The receiving app must preserve the lobby ID through sign-in, verify access,
show eligible teams and request approval before linking the lobby.
