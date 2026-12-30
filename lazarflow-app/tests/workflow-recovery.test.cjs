const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(file, mocks = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  new Function('exports', 'require', code)(exports, name => mocks[name]);
  return exports;
}

test('business links open distinct WhatsApp drafts and offer a manual fallback', async () => {
  const urls = [];
  const alerts = [];
  const Linking = { openURL: async url => urls.push(new URL(url)) };
  const { contactBusiness } = load('lib/contactSupport.ts', {
    'react-native': { Linking, Alert: { alert: (...args) => alerts.push(args) } },
  });
  await contactBusiness('design');
  await contactBusiness('collaboration');
  assert.equal(urls.length, 2);
  for (const url of urls) {
    assert.equal(url.origin + url.pathname, 'https://wa.me/919121314837');
    assert.deepEqual([...url.searchParams.keys()], ['text']);
  }
  assert.match(urls[0].searchParams.get('text'), /custom design/);
  assert.match(urls[1].searchParams.get('text'), /collaboration/);
  Linking.openURL = async () => { throw new Error('private device error'); };
  await contactBusiness('design');
  assert.deepEqual(alerts, [['WhatsApp', '+91 9121314837\nsupport@lazarflow.app']]);
});

const { applyJobUpdate, mergeServerJobs, inFlight } = load('lib/ocrJobUpdates.ts');
const row = { id: 'job', job_type: 'process_lobby_v3', lobby_id: 'lobby', status: 'pending' };

test('pending jobs resume, running updates keep polling, late updates cannot undo completion', () => {
  const [queued] = mergeServerJobs([], [row]);
  assert.equal(queued.status, 'queued');
  assert.equal(queued.jobType, 'process_lobby');
  assert.ok(inFlight(queued));
  const running = applyJobUpdate(queued, 'running');
  assert.ok(inFlight(running));
  assert.equal(running.isRead, true);
  const done = applyJobUpdate(running, 'done', { teams: [1] });
  assert.equal(inFlight(done), false);
  assert.equal(done.isRead, false);
  assert.deepEqual(done.result, { teams: [1] });
  assert.equal(applyJobUpdate(done, 'running'), done);
  assert.equal(applyJobUpdate(done, 'failed'), done);
  assert.equal(applyJobUpdate(done, 'done', null), done);
});

test('foreground sync recovers missed completions without restoring dismissed results', () => {
  const extraction = { ...row, id: 'scores', job_type: 'extract_results_v3' };
  const jobs = mergeServerJobs([], [row, extraction, { ...row, id: 'other', job_type: 'extract_teams' }]);
  assert.equal(jobs.length, 2);
  const completed = { ...extraction, status: 'done', result: { teams: [2] } };
  const synced = mergeServerJobs(jobs, [completed, { ...row, status: 'failed' }]);
  assert.deepEqual(synced.map(job => job.status), ['failed', 'done']);
  assert.deepEqual(synced[1].result, { teams: [2] });
  assert.deepEqual(mergeServerJobs([], [completed]), []);
  assert.deepEqual(mergeServerJobs(synced, [extraction]), synced);
});

// Model the current React state with a mapping review or manual result already open.
function review(file, state, repository) {
  const cleared = [];
  const alerts = [];
  const hooks = load('results/hooks/' + file + '.ts', {
    'react-native': { Platform: { OS: 'android' } },
    react: {
      useState: initial => [state.shift() ?? initial, () => {}],
      useEffect: () => {},
      useRef: current => ({ current }),
    },
    '../../context/OcrJobContext': { useOcrJobs: () => ({ clearJob: (...args) => cleared.push(args) }) },
    '../../shared/infrastructure/repositories/LobbyRepository': { lobbyRepository: repository },
    '../../lib/AlertService': { CustomAlert: { alert: title => alerts.push(title) } },
    '../../lib/apiClient': { extractApiErrorMessage: (_, fallback) => fallback },
  });
  return { ...hooks[file]({ id: 'lobby', status: 'active' }, [], () => {}), cleared, alerts };
}

test('a rejected or partial roster save keeps the review until a successful retry', async () => {
  const slots = [{ mappedTeamId: 'a', players: ['Player'] }, { mappedTeamId: 'b', players: [] }];
  const repo = { batchUpdateTeamMembers: async () => { throw new Error(); } };
  const screen = review('useLobbyMapping', [[], 'done', 'done', slots], repo);
  await screen.handleSaveSlotMappings();
  assert.deepEqual(screen.cleared, []);
  repo.batchUpdateTeamMembers = async () => [];
  await screen.handleSaveSlotMappings();
  assert.deepEqual(screen.cleared, []);
  let sent;
  repo.batchUpdateTeamMembers = async (_, updates) => { sent = updates; return [{ id: 'a' }]; };
  await screen.handleSaveSlotMappings();
  assert.deepEqual(sent.map(team => team.id), ['a']);
  assert.deepEqual(screen.cleared, [['lobby', 'process_lobby']]);
});

test('empty or duplicate mappings cannot overwrite a roster', async () => {
  for (const slots of [
    [{ mappedTeamId: 'a', players: [' '] }],
    ['One', 'Two'].map(name => ({ mappedTeamId: 'a', players: [name] })),
  ]) {
    let writes = 0;
    const screen = review('useLobbyMapping', [[], 'done', 'done', slots], {
      batchUpdateTeamMembers: async () => { writes++; },
    });
    await screen.handleSaveSlotMappings();
    assert.equal(writes, 0);
    assert.deepEqual(screen.cleared, []);
    assert.deepEqual(screen.alerts, ['Check mappings']);
  }
});

test('manual submission signals success only after the repository accepts the match', async () => {
  const repo = { submitMatch: async () => { throw new Error(); } };
  const screen = review('useResultsManagement', [[{ position: '1' }]], repo);
  assert.ok(!await screen.handleSubmit());
  repo.submitMatch = async () => {};
  assert.equal(await screen.handleSubmit(), true);
});

test('interstitial uses a test unit, handles rejected displays and cancels retries on unmount', async () => {
  let cleanup;
  let loads = 0;
  const listeners = new Map();
  const ad = {
    load: () => { loads++; },
    show: async () => { throw new Error('ad unavailable'); },
    addAdEventListener: (name, fn) => {
      listeners.set(name, fn);
      return () => listeners.delete(name);
    },
  };
  const previous = global.__DEV__;
  global.__DEV__ = true;
  try {
    const { useInterstitialAd } = load('hooks/useInterstitialAd.ts', {
      react: {
        useEffect: fn => { cleanup = fn(); },
        useRef: current => ({ current }),
        useCallback: fn => fn,
      },
      'react-native': { Platform: { OS: 'android' } },
      'react-native-google-mobile-ads': {
        TestIds: { INTERSTITIAL: 'test' },
        AdEventType: { LOADED: 'loaded', CLOSED: 'closed', ERROR: 'failed' },
        InterstitialAd: { createForAdRequest(unit, options) {
          assert.equal(unit, 'test');
          assert.equal(options.requestNonPersonalizedAdsOnly, true);
          return ad;
        } },
      },
    });
    const { showAdIfReady } = useInterstitialAd('production', { enabled: true, retryDelayMs: 1 });
    listeners.get('loaded')();
    await showAdIfReady();
    listeners.get('closed')();
    assert.equal(loads, 2);
    listeners.get('failed')();
    cleanup();
    assert.equal(listeners.size, 0);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(loads, 2);
  } finally {
    if (previous === undefined) delete global.__DEV__;
    else global.__DEV__ = previous;
  }
});

test('Android lobby scans use local inference and preserve an editable draft before save', async () => {
  const images = [{ uri: 'file:///lobby.png' }];
  const teams = [{ team_number: 5, players: ['Alice', '', '', ''], url: images[0].uri }];
  const saved = [], uploads = [], alerts = [];
  const state = [images];
  const { useLobbyMapping } = load('results/hooks/useLobbyMapping.ts', {
    react: {
      useState: initial => [state.shift() ?? initial, () => {}],
      useEffect: () => {},
      useRef: current => ({ current }),
    },
    'react-native': { Platform: { OS: 'android' } },
    '../../context/OcrJobContext': { useOcrJobs: () => ({ saveLobbyScan: (...args) => saved.push(args) }) },
    '../../lib/dataService': { submitProcessLobbyJob: () => uploads.push(true) },
    '../../lib/AlertService': { CustomAlert: { alert: title => alerts.push(title) } },
    '../services/lobbySeparator': { separateLobbyImages: async input => {
      assert.deepEqual(input, images);
      return ['https://example.org/card.jpg'];
    } },
    '../services/lobbyRuntime': { scanLobbyCards: async input => {
      assert.deepEqual(input, ['https://example.org/card.jpg']);
      return teams;
    } },
  });
  const mapping = useLobbyMapping({ id: 'abc', game: 'Free Fire', name: 'Final' }, [], () => {});
  await mapping.handleProcessLobby();
  assert.deepEqual(uploads, []);
  assert.deepEqual(alerts, []);
  assert.deepEqual(saved, [['abc', 'Final', teams, 4]]);
});

test('lobby uploads use separate multipart requests and retain repeated quadrants across screenshots', async t => {
  const origin = 'https://praneeth4040-freefire-image-separator.hf.space';
  const card = id => origin + '/static/lobbies/' + id + '/lobby_TL.jpg';
  const { separateLobbyImages } = load('results/services/lobbySeparator.ts', {
    '../../lib/privateUploads': { imagePart: image => image.uri },
  });
  const requests = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const id = options.body.get('file');
    requests.push([url, options.method, options.credentials, options.headers, id]);
    return {
      ok: id !== 'failed',
      json: async () => ({ team_cell_urls: {
        TL: card(id), TR: 'https://other.example/crop', unknown: card('ignored'),
      } }),
    };
  });
  const ids = ['first', 'failed', 'last'];
  assert.deepEqual(await separateLobbyImages(ids.map(uri => ({ uri }))), [card('first'), card('last')]);
  assert.deepEqual(requests, ids.map(id => [origin + '/process_lobby', 'POST', 'omit', undefined, id]));
  await assert.rejects(separateLobbyImages([{ uri: 'failed' }]), /No lobby cards/);
});

test('lobby OCR keeps the fullest duplicate, reports partial scans and releases native sessions', async () => {
  const progress = [], released = [];
  const { scanLobbyCards } = load('results/services/lobbyRuntime.ts', {
    'expo-asset': { Asset: { fromModule: id => ({ downloadAsync: async () => ({ localUri: id }) }) } },
    '../../../assets/lobbyOcr/det.onnx': 'det',
    '../../../assets/lobbyOcr/rec.onnx': 'rec',
    'onnxruntime-react-native': {
      InferenceSession: { create: async id => ({ release: () => released.push(id) }) },
    },
    './teamCards': { downloadCard: async url => {
      if (url === 'missing') throw Error('offline');
      return url;
    } },
    './lobbyReader': { readLobbyCard: async (bytes, url) => ({
      url, team_number: 9, players: bytes === 'best' ? ['A', '', 'B', ''] : ['A', '', '', ''],
    }) },
  });
  const teams = await scanLobbyCards(['first', 'missing', 'best', 'last'], n => progress.push(n));
  assert.deepEqual(teams, [{ team_number: 9, players: ['A', '', 'B', ''], url: 'best' }]);
  assert.deepEqual(progress, [25, 50, 75, 100]);
  await assert.rejects(scanLobbyCards(['missing'], () => {}), /No readable lobby/);
  assert.deepEqual(released, ['det', 'rec', 'det', 'rec']);
});

test('lobby recognizer decodes repeated letters and validates its output shape', () => {
  const alphabet = require('../assets/lobbyOcr/chars.json');
  const { decodeName } = load('results/services/lobbyReader.ts', {
    '../../../assets/lobbyOcr/chars.json': { default: alphabet },
  });
  const scores = new Float32Array(40 * alphabet.length);
  ['A', 'A', null, 'A', '7'].forEach((letter, row) => {
    scores[row * alphabet.length + (letter ? alphabet.indexOf(letter) : 0)] = 1;
  });
  assert.equal(decodeName(scores), 'AA7');
  assert.throws(() => decodeName(scores.subarray(1)), /Unexpected/);
});
