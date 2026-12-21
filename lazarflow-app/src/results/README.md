# Results Module (`src/results/`)

This directory contains the LexiView AI orchestration domain, acting as the bridge between raw screenshot inputs and finalized lobby Leaderboards.

## Key Responsibilities
- Free Fire uploads up to three results screenshots to `POST /api/ai/separate-results`.
  The backend returns cropped team card URLs. No credit check or deduction applies.
- `services/scorecardRuntime.ts` loads the bundled FP32 models once per app process.
  The ONNX Runtime native dependency requires a new Expo development or release build.
- `services/scorecardReader.ts` and `services/scorecardGeometry.ts` decode JPEG and PNG
  panels, prepare BGR tensors, extract text regions and assign names and kills to slots.
  The supported upright layouts are 625 and 775 pixels wide.
- `services/teamCards.ts` reads one card at a time, selects one reading per position
  and retains the crop URLs for review. Check usernames and ranks against the images.
- Lobby slot processing and results for other games use the existing server workflow.
- Run `npm run test:scorecards` for offline parser and card handling tests.
- Providing an interactive UI Wizard for users to map parsed image slots to real registered players (`CalculateResultsPage.tsx`).

## File Highlight
- `pages/CalculateResultsPage.tsx`: Handles complex matrix assignments. The rendered table inside this wizard acts as the exact point where "Staging Results" are actively manipulated and rendered prior to formal submission.
