import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFirebaseConfig } from '../js/cloud.js';

test('parseFirebaseConfig: hela kodsnutten från Firebase Console', () => {
  const snippet = `
    // Your web app's Firebase configuration
    const firebaseConfig = {
      apiKey: "abc-123",
      authDomain: "test.firebaseapp.com",
      projectId: "test",
      storageBucket: "test.firebasestorage.app",
      messagingSenderId: "42",
      appId: "1:42:web:ff"
    };
    const app = initializeApp(firebaseConfig);`;
  assert.deepEqual(parseFirebaseConfig(snippet), {
    apiKey: 'abc-123', authDomain: 'test.firebaseapp.com', projectId: 'test',
    storageBucket: 'test.firebasestorage.app', messagingSenderId: '42', appId: '1:42:web:ff',
  });
});

test('parseFirebaseConfig: JSON fungerar också', () => {
  const json = JSON.stringify({ apiKey: 'a', authDomain: 'b', projectId: 'c', appId: 'd' });
  assert.equal(parseFirebaseConfig(json).projectId, 'c');
});

test('parseFirebaseConfig: saknas något obligatoriskt → null', () => {
  assert.equal(parseFirebaseConfig('apiKey: "a", projectId: "c"'), null);
  assert.equal(parseFirebaseConfig(''), null);
  assert.equal(parseFirebaseConfig(null), null);
});
