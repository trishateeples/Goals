# Daywell — Daily Goals

A private, installable water-goal app with a planner-inspired color palette. The first goal is 72 oz per day, with quick-add buttons, custom amounts, undo, and a seven-day view.

## Included

- Responsive web app with a PWA manifest, service worker, and install icon
- Email magic-link sign-in using Supabase
- Cross-device state sync in a user-owned Supabase row
- Row-level security SQL in `supabase/schema.sql`
- `config.js` placeholders for the browser-safe Supabase URL and publishable key

## Setup order

1. Use the supplied Supabase project (`fxyoqzboyuzxbuhdtqei`) for Daywell.
2. In Supabase **SQL Editor**, run `supabase/schema.sql`.
3. Copy the project's **Project URL** and **publishable key** into `config.js`.
4. In Supabase **Authentication → URL Configuration**, add the GitHub Pages address to the allowed redirect URLs after Pages is enabled.
5. In GitHub, open **Settings → Pages**. Choose **Deploy from a branch**, select `main` and `/ (root)`, and save.
6. Open the Pages URL. Enter your email and follow the sign-in link. Use the same account on your phone and computer.
7. Install from the browser menu. On iPhone/iPad, use Safari's **Share → Add to Home Screen**.

## GitHub Pages and privacy

The source repository and Pages site are public. The app asks users to sign in, and the SQL policies restrict each authenticated user to their own data. The browser only needs a Supabase **publishable** key; never place a `service_role` key in `config.js` or this repository.

## Local preview

Run a local static server from this folder, then open its local URL. PWA installation and service workers require HTTPS or localhost. Email sign-in and cross-device sync require an Internet connection and completed Supabase setup. The **Continue on this device only** option uses browser-local storage and does not sync.
