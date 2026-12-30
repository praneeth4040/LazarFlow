const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const locales = ['en', 'hi', 'pt', 'pt-BR', 'th'];
const strings = require('../src/i18n/locales/en.json').results;

// Render the production workflow copy and actions without a device or ad SDK.
const code = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/results/components/WorkflowLoading.tsx'), 'utf8'),
  { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
).outputText;
const mocks = {
  'react/jsx-runtime': require('react/jsx-runtime'),
  'react-native': { StyleSheet: { create: s => s }, ScrollView: ({ children }) => React.createElement('main', {}, children), Text: 'span', TouchableOpacity: ({ children }) => React.createElement('button', {}, children) },
  'lucide-react-native': { ArrowLeft: () => null },
  'react-i18next': { useTranslation: () => ({ t: key => strings[key.split('.')[1]] }) },
  '../../styles/theme': { Theme: { colors: {}, fonts: { inter: {} } } },
  '../../components/AIProcessingBannerAd': { default: () => React.createElement('aside') },
  '../../shared/components/LoadingScreen': {
    LoadingScreen: ({ title, hint, percent, matching, children }) =>
      React.createElement('section', { 'data-team': !!matching }, title, hint, percent == null ? '' : percent + '%', children),
  },
};
const component = {};
new Function('exports', 'require', code)(component, name => mocks[name]);
const render = props => renderToStaticMarkup(React.createElement(component.WorkflowLoading, props));

test('upload and scan keep users on screen and show only measured progress', () => {
  const props = { progress: 54, onLeave: () => {} };
  const upload = render({ ...props, phase: 'uploading', matching: true });
  assert.ok(upload.includes(strings.matchingTeams) && upload.includes(strings.stayHint));
  assert.doesNotMatch(upload, /%|<button/);
  const scan = render({ ...props, phase: 'scanning' });
  assert.ok(scan.includes(strings.preparingResults) && scan.includes('54%'));
  assert.doesNotMatch(scan, /<button/);
  assert.match(render({ phase: 'scanning', progress: 0 }), /0%/);
});

test('background action needs both a queued job and a return destination', () => {
  const queued = render({ phase: 'queued', progress: 54, onLeave: () => {} });
  assert.ok(queued.includes(strings.backgroundHint) && queued.includes(strings.continueBackground));
  assert.doesNotMatch(queued, /%/);
  assert.doesNotMatch(render({ phase: 'queued' }), /<button/);
});

test('all supported languages have the loading messages', () => {
  for (const locale of locales) {
    const copy = require('../src/i18n/locales/' + locale + '.json').results;
    for (const key of ['matchingTeams', 'preparingResults', 'stayHint', 'backgroundHint', 'continueBackground']) {
      assert.ok(copy[key]?.trim(), locale + ' ' + key);
    }
  }
});

test('both workflows keep a single banner outside scrolling content during every phase', () => {
  for (const matching of [true, false]) {
    for (const phase of matching ? ['uploading', 'queued'] : ['uploading', 'scanning', 'queued']) {
      const html = render({ matching, phase, progress: 42 });
      assert.ok(html.includes('data-team="' + matching + '"'));
      assert.match(html, /<\/main><aside><\/aside>$/);
      assert.equal(html.match(/<aside>/g).length, 1);
    }
  }
});

const bannerCode = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/components/AIProcessingBannerAd.tsx'), 'utf8'),
  { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
).outputText;

function banner({ dev = false, sdk = true, focused = true, width = 360, enabled = true } = {}) {
  let failed = false;
  const dependencies = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { memo: fn => fn, useState: () => [failed, value => { failed = value; }] },
    'react-native': {
      StyleSheet: { create: s => s }, View: 'div', Platform: { OS: 'android' },
      useWindowDimensions: () => ({ width }),
    },
    '@react-navigation/native': { useIsFocused: () => focused },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ left: 0, right: 0 }) },
    '../config/adConfig': {
      AD_PLACEMENTS: { AI_PROCESSING_BANNER: { enabled } },
      AD_UNIT_IDS: { AI_PROCESSING_BANNER: 'production' },
    },
    'react-native-google-mobile-ads': {
      TestIds: { BANNER: 'test' }, BannerAdSize: { BANNER: '320x50' }, BannerAd: 'aside',
    },
  };
  const mod = {};
  new Function('exports', 'require', '__DEV__', bannerCode)(mod, name => {
    if (!sdk && name === 'react-native-google-mobile-ads') throw new Error('Unavailable');
    return dependencies[name];
  }, dev);
  return mod.default;
}

test('banner uses test ads in development and collapses after a failed request', () => {
  for (const dev of [true, false]) {
    const renderBanner = banner({ dev });
    const ad = renderBanner().props.children.props;
    assert.equal(ad.unitId, dev ? 'test' : 'production');
    assert.equal(ad.requestOptions.requestNonPersonalizedAdsOnly, true);
    ad.onAdFailedToLoad();
    assert.equal(renderBanner(), null);
  }
});

test('skip banners without the SDK, placement, focus or sufficient room', () => {
  for (const opts of [{ sdk: false }, { enabled: false }, { focused: false }, { width: 319 }]) {
    assert.equal(banner(opts)(), null);
  }
});
