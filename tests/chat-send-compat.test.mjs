// Production once exposed geegle_chat_send(uuid, text) while the client sent three
// arguments. The fallback must recognise only that exact PostgREST mismatch, so a
// real failure is never retried silently.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

async function load(entry) {
  const { outputFiles: [{ text }] } = await build({
    stdin: { resolveDir: process.cwd(), contents: entry },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  });
  return import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
}

const chat = await load("export * from './src/lib/chat.ts';");

test('the legacy two-argument send signature is recognised', () => {
  assert.equal(
    chat.isLegacySendSignature({
      code: 'PGRST202',
      message:
        'Could not find the function public.geegle_chat_send(p_body, p_conversation, p_reply_to) in the schema cache',
    }),
    true,
  );
  assert.equal(
    chat.isLegacySendSignature({
      message: 'function public.geegle_chat_send(p_conversation uuid, p_body text) does not exist',
    }),
    true,
  );
});

test('unrelated failures are not treated as a signature mismatch', () => {
  assert.equal(chat.isLegacySendSignature(null), false);
  assert.equal(chat.isLegacySendSignature({ code: '42501', message: 'permission denied' }), false);
  assert.equal(chat.isLegacySendSignature({ code: 'P0001', message: 'message_empty' }), false);
  assert.equal(
    chat.isLegacySendSignature({ code: 'PGRST202', message: 'Could not find the function public.geegle_chat_overview' }),
    false,
  );
});
