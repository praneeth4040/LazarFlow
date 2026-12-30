# Results Module (`src/results/`)

This directory contains the LexiView AI orchestration domain, acting as the bridge between raw screenshot inputs and finalized lobby Leaderboards.

## Key Responsibilities
- Free Fire uploads up to three results screenshots to `POST /api/ai/separate-results`.
  The backend returns cropped team card URLs. No credit check or deduction applies.
- `services/scorecardRuntime.ts` loads the bundled FP32 models once per app process.
  The ONNX Runtime native dependency requires a new Expo development or release build.
- `services/scorecardReader.ts` and `services/scorecardGeometry.ts` decode JPEG and PNG
  panels, prepare BGR tensors, extract text regions and assign names and kills to slots.
  The supported upright layouts are 625 and 775 pixels wide. Up to four consecutive
  equal-width crops share one recognition call. A failed batch retries as single
  crops. No additional horizontal resizing is used to fit a batch.
- `services/teamCards.ts` starts reader setup and screenshot separation together.
  Downloads and OCR use separate queues. Every crop is queued immediately, and
  the first available crop can start OCR while other downloads continue. Results
  retain screenshot order, one reading per position and all URLs for review.
- `scorecardDevice.ts` and `scorecardConcurrency.ts` choose limits from device
  RAM, the Android heap ceiling and the CPU count when available. The download
  cap is 4, 8 or 12. Each request reserves 4 MiB until its encoded size is known.
  The buffer budget covers encoded crops only, excluding decoded pixels, network
  internals and native model allocations.
- OCR uses 1–4 concurrent cards. While cards are waiting, the tuner estimates
  throughput from four service times at each setting and keeps a trial if it
  improves the estimate by at least 5%. A sustained drop over 25% reduces the
  worker count. AsyncStorage retains the selected count on this device.
  This does not read live thermal or free-memory data.
- OCR metrics are off by default. Set `EXPO_PUBLIC_OCR_TIMINGS=1` in a development build to log aggregate timings for each attempt. Compare `elapsedMs`
  for the same screenshots and device, measuring the first scan separately from
  later scans that reuse the models. Stage totals overlap across cards, and OCR
  includes detector and recognizer time. Avoid summing these totals. The synchronous
  stages measure image decoding (`decode`), tensor preparation (`resize`), text
  region extraction (`boxes`) and text decoding (`ctc`). The `recognizer.calls`
  count measures runtime calls including retries. `pipeline` includes the download
  limit, initial and peak workers, the count selected for next time, estimated
  cards per second per trial and peak encoded bytes held. Compare `scan.totalMs`
  with the previous version to exclude server separation and reader startup.
- Free Fire Process Lobby on Android and iOS sends each screenshot as multipart
  `file` directly to `https://praneeth4040-freefire-image-separator.hf.space/process_lobby`.
  The separator returns `team_cell_urls` for TL, TR, BL and BR. The app downloads
  these crops without LazarFlow credentials and runs the bundled lobby detector
  and recognizer on each card. Internet access is required for separation.
- Cards are matched by printed team number across screenshots. The most complete
  reading wins for duplicate slots. Review player names and missing slots before
  saving. Other games and web lobby scans retain the server workflow.
- Run `npm run test:scorecards` for offline parser and card handling tests.
- Providing an interactive UI Wizard for users to map parsed image slots to real registered players (`CalculateResultsPage.tsx`).

## File Highlight
- `pages/CalculateResultsPage.tsx`: Handles complex matrix assignments. The rendered table inside this wizard acts as the exact point where "Staging Results" are actively manipulated and rendered prior to formal submission.
