# LazarFlow mobile privacy review

Reviewed on 22 December 2026. The mobile checkout was on `finetunned-model-integration`. The separate backend checkout was on `feature/scorecard-separation`. The server observations below describe local source. Deployment settings, access logs, storage permissions and retention were not verified.

## Before release

1. **Review previous logs and active sessions.** Earlier app versions contained calls that printed login sessions, push tokens, reset email addresses, request paths, server responses and OCR data. The current app removes those calls. This does not erase older logs. If session credentials reached shared logs, restrict access and revoke the affected sessions.
2. **Protect stored credentials.** `src/lib/supabaseClient.js`, `src/auth/services/AuthRepository.ts`, `src/lib/authService.js` and `src/lib/googleAuth.ts` still use AsyncStorage for session data. Plan a migration to platform-protected storage, including cleanup of legacy copies and tests for refresh, recovery and logout. Android backup is disabled in the new configuration. An updated Android binary is required.
3. **Verify screenshot access and retention.** In the backend, `service/routes/ocr.py` sends Free Fire images to the external separator from a temporary folder. Other workflows use `_save_and_upload_images`, which builds public URLs under username and lobby paths. Confirm who can fetch originals and crops, when they expire and how the separator deletes them. Prefer short-lived authorized access for private images. The mobile client also obtains public theme URLs containing a user ID in `src/lib/dataService.js`. Renaming files does not scrub image metadata or personal information visible in screenshots.
4. **Review backend observability and developer pages.** `service/ocr_service/pipeline.py` logs external response text and some player names. `service/database_service/profiles.py` can log email addresses and account IDs. Use fixed event names and safe error categories. Review production access to the visual test page in `service/routes/ocr.py` and the documentation routes in `service/app.py`. No live endpoints were probed.
5. **Align the privacy notice with the shipped app.** The current notice describes a website. Explain mobile screenshot uploads, the external separator, storage, push notifications, ads, payments, any actual training use, and deletion choices. Confirm these details with the operators before publishing.

## Mobile changes and checks

- The results flow shows progress and review instructions. Raw backend, payment and sign-in exceptions are excluded from user messages. Aggregate OCR timing is opt-in in development only.
- OCR history uses an account-specific key. Unattributed legacy history is ignored and remains on disk. This isolates the app view but does not encrypt the stored results.
- Uploads use generated names. The design and collaboration links use the public WhatsApp number in `src/lib/contactSupport.ts`. Their drafts contain only the enquiry topic. General support has a separate email fallback.
- Run `node --test tests/privacy.test.cjs`, `npm run test:scorecards` and `npx tsc --noEmit --incremental false`. Inspect release bundles for local endpoints, credentials and diagnostic strings.
- A device pass is still needed. Sign in as two test accounts in succession, switch during an in-flight request, verify each account sees only its own history, and check sign-out, cold-start notification taps, payment errors and failure screens. Check Android system logs and the lock screen using synthetic data.
