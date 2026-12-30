const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const app = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(app, file), 'utf8');

// Compile the app's pure helpers without starting React Native or a real session.
function load(file, mocks = {}) {
  const code = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const result = {};
  new Function('exports', 'require', code)(result, name => mocks[name]);
  return result;
}

test('neither backend details nor exception text reach alerts', () => {
  const { extractApiErrorMessage } = load('src/lib/userMessages.js');
  const privateText = 'secret@example.invalid /local/source.js?token=private';
  for (const detail of [privateText, { message: privateText }, [{ msg: privateText }], new ArrayBuffer(5)]) {
    const error = { message: privateText, response: { data: { detail }, status: 500 } };
    assert.equal(extractApiErrorMessage(error, 'Please retry.'), 'Please retry.');
    assert.doesNotMatch(extractApiErrorMessage({ ...error, code: 'ERR_NETWORK' }), /secret|private/);
  }
});

test('multipart names are unique and contain no path, account or query information', () => {
  let id = 0;
  const { imagePart } = load('src/lib/privateUploads.js', {
    'expo-modules-core': { uuid: { v4: () => String(++id) } },
  });
  const asset = { uri: 'file:///private/person@example.invalid.png?token=secret' };
  const upload = imagePart(asset, 'image');
  assert.equal(upload.uri, asset.uri);
  assert.equal(upload.name, 'image_1.png');
  assert.equal(upload.type, 'image/png');
  assert.notEqual(upload.name, imagePart(asset, 'image').name);
  assert.equal(imagePart({ uri: 'content://private/1', mimeType: 'image/jpeg' }, 'logo').name, 'logo_3.jpg');
});

test('OCR history cannot fall back to an anonymous or shared key', () => {
  const { ocrStorageKey } = load('src/lib/ocrStorage.ts');
  assert.equal(ocrStorageKey(null), null);
  assert.equal(ocrStorageKey(''), null);
  assert.notEqual(ocrStorageKey('first'), ocrStorageKey('second'));
  assert.notEqual(ocrStorageKey('first'), '@ocr_jobs_v1');
});

test('app source has no console calls outside opt-in OCR metrics', () => {
  const files = fs.readdirSync(path.join(app, 'src'), { recursive: true })
    .filter(f => /\.[jt]sx?$/.test(f)).map(f => 'src/' + f);
  for (const file of ['App.js', 'index.js', ...files]) {
    if (file.endsWith('scorecardTimings.ts')) continue;
    assert.doesNotMatch(read(file), /\bconsole\s*\.\s*\w+\s*\(/, file);
  }
  const code = read('src/results/services/scorecardTimings.ts');
  assert.match(code, /if \(!__DEV__ \|\| process\.env\.EXPO_PUBLIC_OCR_TIMINGS !== '1'\) return;/);
});
