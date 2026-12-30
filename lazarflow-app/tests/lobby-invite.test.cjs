const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function setup() {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/lobbyInvite.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const shares = [];
  const mod = {};
  new Function('exports', 'require', outputText)(mod, name => {
    assert.equal(name, 'react-native');
    return { Share: { share: async content => shares.push(content) } };
  });
  return { ...mod, shares };
}

test('shares one LazarTrack link with only the selected lobby ID', async () => {
  const { shareLobbyInvite, shares } = setup();
  const id = 'b23a37c5-1b80-4f8e-8248-b7e46327712f';
  await shareLobbyInvite(id);
  assert.equal(shares.length, 1);
  assert.equal(shares[0].url, undefined);
  assert.deepEqual(shares[0].message.match(/https?:\/\/\S+/g), [
    'https://lazartrack.app/import/lazarflow?lobbyId=' + id,
  ]);
});

test('reserved characters cannot add parameters or fragments', () => {
  const { lobbyInviteUrl } = setup();
  const id = 'a/b?c&team=other#token';
  const url = new URL(lobbyInviteUrl(id));
  assert.deepEqual([...url.searchParams], [['lobbyId', id]]);
  assert.equal(url.hash, '');
});

test('missing lobby IDs never open the share sheet', async () => {
  const { shareLobbyInvite, shares } = setup();
  for (const id of [undefined, null, '', '  ']) {
    await assert.rejects(shareLobbyInvite(id), /Missing lobby ID/);
  }
  assert.equal(shares.length, 0);
});

test('the slide-up sheet waits for Share link and allows dismissal without sharing', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/dashboard/components/LobbyShareSheet.tsx'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const { shareLobbyInvite, shares } = setup();
  const mocks = {
    react: { useRef: current => ({ current }), useState: value => [value, () => {}] },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { Modal: 'modal', View: 'div', ScrollView: 'section', Image: 'img', Pressable: 'button', Text: 'span', StyleSheet: { create: s => s } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    'lucide-react-native': { Share2: 'svg', X: 'svg' },
    '../../../assets/lazartrack-demo.png': 'dashboard-preview',
    '../../lib/lobbyInvite': { shareLobbyInvite },
    '../../styles/theme': { Theme: { colors: {}, fonts: { inter: {}, outfit: {} } } },
  };
  const mod = {};
  new Function('exports', 'require', outputText)(mod, name => mocks[name]);
  let closed = 0;
  const open = () => mod.LobbyShareSheet({ lobby: { id: 'lobby-42', name: 'Friday Finals' }, onClose: () => closed++ });
  function find(node, label) {
    if (!node?.props) return;
    if (node.type === 'button' && JSON.stringify(node.props.children)?.includes(label)) return node;
    return [].concat(node.props.children).map(child => find(child, label)).find(Boolean);
  }
  const sheet = open();
  assert.equal(sheet.props.animationType, 'slide');
  assert.match(JSON.stringify(sheet), /Friday Finals.*dashboard-preview.*Share the lobby link.*approve.*rankings/);
  find(sheet, 'Cancel').props.onPress();
  assert.equal(closed, 1);
  assert.equal(shares.length, 0);
  const confirm = find(open(), 'Share link').props.onPress;
  await Promise.all([confirm(), confirm()]);
  assert.equal(shares.length, 1);
  assert.match(shares[0].message, /lobbyId=lobby-42$/);
});
