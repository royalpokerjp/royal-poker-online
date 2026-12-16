# ROYAL POKER — Native mobile app

This is a native React Native / Expo application. It does not embed or navigate to the GitHub Pages website.

## Configure
1. Install Node.js and Xcode (macOS required for local iOS builds).
2. Copy `.env.example` to `.env`.
3. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
4. Run `npm install`, then `npx expo install --fix`, then `npx expo start`.

Only the Supabase publishable key belongs in the client. Never put service-role keys or database passwords in this app.

## Current scope
Native app shell, secure session persistence, email sign-in/sign-up, profile role display, and initial branded table screen.
The table is a visual placeholder. Real multiplayer, server-authoritative poker engine, atomic chip ledger, admin request processing, audit controls, privacy/consent flows, and store compliance remain to be implemented and tested.

Bundle identifier: jp.royalpoker.app (verify availability before release).
