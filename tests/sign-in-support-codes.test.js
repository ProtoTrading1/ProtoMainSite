import test from 'node:test';
import assert from 'node:assert/strict';
import {createSignInCommitTransport} from '../src/lib/signInRequest.mjs';
import {signInFailureMessage} from '../src/lib/signInGuidance.mjs';

test('session save errors keep safe failure codes without exposing raw provider messages',async()=>{
  for(const [name,expected] of [['SecurityError','SI-COMMIT-STORAGE'],['QuotaExceededError','SI-COMMIT-STORAGE'],['TypeError','SI-COMMIT-TYPE'],['NavigatorLockAcquireTimeoutError','SI-COMMIT-LOCK']]){
    const transport=createSignInCommitTransport(async()=>new Response('{}'));
    const error=Object.assign(new Error('PRIVATE-PROVIDER-TEXT'),{name});
    await assert.rejects(transport.commit({access_token:'inert'},async()=>{throw error;},()=>{}),failure=>{
      assert.equal(failure.code,'SIGN_IN_COMMIT_FAILED');assert.equal(failure.supportCode,expected);
      assert.match(signInFailureMessage(failure),new RegExp(expected));
      assert.ok(!signInFailureMessage(failure).includes('PRIVATE-PROVIDER-TEXT'));return true;
    });
  }
});
test('commit timeout stays a failure with a specific support code',async()=>{
  const transport=createSignInCommitTransport(async()=>new Response('{}'),{timeoutMs:5});
  await assert.rejects(transport.commit({access_token:'inert'},()=>new Promise(()=>{}),()=>{}),failure=>{
    assert.equal(failure.code,'SIGN_IN_COMMIT_FAILED');assert.equal(failure.supportCode,'SI-COMMIT-TIMEOUT');return true;
  });
});
test('unrecognised or injected support strings never reach the sign-in screen',()=>{
  const message=signInFailureMessage({code:'SIGN_IN_COMMIT_FAILED',supportCode:'PRIVATE-INJECTED-TOKEN'});
  assert.ok(!message.includes('PRIVATE-INJECTED-TOKEN'));assert.match(message,/SI-SESSION-CHANGED/);
});
