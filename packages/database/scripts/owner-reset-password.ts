/**
 * Last-resort recovery of the owner account, run on the server:
 *
 *   pnpm owner:reset-password --email owner@your-domain
 *
 * Asks for the new password twice without echoing it (never as an argument,
 * so it stays out of shell history and process listings). Connects as the
 * table owner: DATABASE_MIGRATION_URL, or DATABASE_URL.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { PrismaClient } from '@prisma/client';
import { resetOwnerPassword } from '../src/reset-owner-password.js';

const rootEnvFile = resolve(import.meta.dirname, '../../../.env');
if (existsSync(rootEnvFile)) process.loadEnvFile(rootEnvFile);

/** Swallows what the terminal would echo while a password is typed. */
const silent = new Writable({
  write(_chunk, _encoding, done) {
    done();
  },
});

/**
 * One reader for both questions. Lines are buffered as they arrive: when
 * input is piped, both lines come at once, before the second question.
 * An input that ends early yields empty answers (refused as different or
 * by the password policy).
 */
const askTwiceHidden = async (first: string, second: string): Promise<[string, string]> => {
  const reader = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY });
  const buffered: string[] = [];
  const waiting: Array<(line: string) => void> = [];
  reader.on('line', (line) => {
    const deliver = waiting.shift();
    if (deliver) deliver(line);
    else buffered.push(line);
  });
  reader.on('close', () => {
    waiting.splice(0).forEach((deliver) => deliver(''));
  });
  const ask = async (prompt: string): Promise<string> => {
    process.stdout.write(prompt);
    const answer = buffered.shift() ?? (await new Promise<string>((resolveLine) => waiting.push(resolveLine)));
    process.stdout.write('\n');
    return answer;
  };
  try {
    const answer = await ask(first);
    return [answer, await ask(second)];
  } finally {
    reader.close();
  }
};

const { values } = parseArgs({ options: { email: { type: 'string' } } });
const url = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;

if (!values.email || !url) {
  console.error('Usage: pnpm owner:reset-password --email <owner e-mail>  (needs DATABASE_MIGRATION_URL or DATABASE_URL)');
  process.exitCode = 1;
} else {
  const [password, confirmation] = await askTwiceHidden('New password: ', 'Repeat it: ');
  if (password !== confirmation) {
    console.error('The two passwords differ. Nothing was changed.');
    process.exitCode = 1;
  } else {
    const owner = new PrismaClient({ datasources: { db: { url } } });
    try {
      const result = await resetOwnerPassword(owner, { email: values.email, newPassword: password });
      console.log(`Password reset; ${result.revokedSessions} session(s) signed out. Sign in with the new password.`);
    } catch (error: unknown) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    } finally {
      await owner.$disconnect();
    }
  }
}
