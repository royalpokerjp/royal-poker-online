# ROYAL POKER — App Store readiness

## Current state
- Existing web client is a visual/demo prototype.
- Supabase authentication is present, but profile RLS permission needs verification/fix.
- Online poker engine, server-authoritative dealing/actions/chip ledger, atomic seat/rebuy transactions, and admin audit flows are not production complete.
- This branch adds a Capacitor iOS packaging foundation; it is not yet an App Store submission build.

## Safety and store review gates
- Keep play chips free, non-transferable, and without cash-out or prizes unless legal review explicitly approves another model.
- Do not launch until the operator and player jurisdictions and applicable gambling laws have been reviewed by qualified counsel.
- Poker / simulated gambling content may be restricted by Apple's regional availability and age-rating rules. Confirm current App Review requirements before submission; approval is not guaranteed.
- Disclose any admin ability to view private hole cards, obtain informed consent, and log each access.
- Add privacy policy, support URL, terms, age rating, data collection disclosures, account deletion, and review/demo account instructions.

## Native build
1. Install Node.js 20+ and Xcode on a Mac.
2. Run `npm install`.
3. Run `npx cap add ios` `(once)`.
4. Run `npm run ios:sync`.
5. Open with `npm run ios:open` and configure signing in Xcode.
6. Test on physical iPhones and TestFlight before App Store submission.

## Release blockers
- Replace client-side random demo cards with a tested server-authoritative Texas Hold'em engine.
- Implement transactional chip ledger, blinds, pots, side pots, timeouts, disconnect/reconnect, and hand history.
- Deploy and secure Edge Functions; never put service-role secrets in the app.
- Fix and verify Supabase grants/RLS policies using a real signed-in session.
- Complete abuse prevention, moderation, privacy, account deletion, and security review.
