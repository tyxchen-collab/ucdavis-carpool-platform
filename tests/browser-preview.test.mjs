import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {Buffer: BrowserBuffer}=createRequire(import.meta.url)('./browser-preview/buffer.cjs');
test('preview cursor bridge matches Node UTF-8/base64url for synthetic metadata',()=>{
 for(const input of ['Davis → SFO 同行',JSON.stringify({v:1,kind:'mine',createdAt:'2026-11-24T16:30:00.123456Z',id:'11111111-1111-1111-1111-111111111111'}),String.fromCodePoint(0x10ffff)]){
  const encoded=Buffer.from(input).toString('base64url');
  assert.equal(BrowserBuffer.from(input).toString('base64url'),encoded);
  assert.equal(BrowserBuffer.from(encoded,'base64url').toString('utf8'),input);
 }
});
