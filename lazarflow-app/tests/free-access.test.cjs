const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const source = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');

test('extraction opens the picker and submits local and server jobs without any billing context', async () => {
  const code = ts.transpileModule(source('results/hooks/useAIExtractionAsync.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const calls = [];
  const images = [{ uri: 'test.jpg' }];
  const jobs = {
    activeJobForLobby: () => null,
    saveDeviceResult: () => calls.push('local'),
    startJob: job => calls.push(job.jobId),
  };
  const deps = {
    react: React,
    'expo-image-picker': {
      MediaTypeOptions: { Images: 'images' },
      launchImageLibraryAsync: async () => { calls.push('picker'); return { assets: images }; },
    },
    '../../context/OcrJobContext': { useOcrJobs: () => jobs },
    '../../lib/dataService': {
      submitExtractResultsJob: async () => ({ job_id: 'server' }),
      separateResultScreenshots: async () => ({}),
    },
    '../../lib/AlertService': { CustomAlert: { alert: message => assert.fail(message) } },
    '../../lib/apiClient': { extractApiErrorMessage: e => e.message },
    '../services/scorecardDevice': { scorecardDevice: async () => ({}) },
    '../services/scorecardRuntime': {},
    '../services/scorecardTimings': {},
    '../services/teamCards': {
      prepareScan: async (_, separate) => ({ batch: await separate() }),
      scanCards: async () => [],
    },
  };
  const mod = {};
  new Function('exports', 'require', '__DEV__', code)(mod, name => {
    assert.ok(deps[name], 'Unexpected dependency ' + name);
    return deps[name];
  }, false);
  for (const game of ['freeFire', 'bgmi']) {
    let workflow;
    function Screen() {
      workflow = mod.useAIExtractionAsync({ game, id: 'lobby' }, []);
      return null;
    }
    renderToStaticMarkup(React.createElement(Screen));
    await workflow.handlePickResultImages();
    await workflow.handleAIUpload(images);
  }
  assert.deepEqual(calls, ['picker', 'local', 'picker', 'server']);
});

test('feature screens and navigation have no billing gates or store links', () => {
  for (const file of [
    'shared/navigation/AppNavigator.tsx', 'dashboard/pages/DashboardPage.tsx',
    'dashboard/components/ProfileTab.tsx', 'dashboard/components/HomeTab.tsx',
    'notifications/pages/NotificationsPage.tsx', 'results/hooks/useAIExtraction.ts',
    'results/hooks/useAIExtractionAsync.ts', 'results/hooks/useLobbyMapping.ts',
    'lobby/pages/CreateLobbyPage.tsx', 'lobby/pages/LiveLobbyPage.tsx',
  ]) {
    assert.doesNotMatch(source(file), /useSubscription|flux_balance|SubscriptionPlans|PaymentStatus|PromoOffer|canUseAI|Insufficient Credits/, file);
  }
});
