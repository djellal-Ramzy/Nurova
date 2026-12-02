import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { ARGON2ID_PARAMS } from '@nuvora/database';

/**
 * Encoded Argon2id hash header, e.g. "$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>".
 * Captures memory, time and parallelism: "$argon2id$v=19$m=19456,t=2,p=1$..." → 19456, 2, 1;
 * rejects "$argon2i$v=19$m=4096,t=3,p=1$...".
 * https://regex101.com/?flavor=javascript&regex=%5E%5C%24argon2id%5C%24v%3D19%5C%24m%3D(%5Cd%2B)%2Ct%3D(%5Cd%2B)%2Cp%3D(%5Cd%2B)%5C%24&testString=%24argon2id%24v%3D19%24m%3D19456%2Ct%3D2%2Cp%3D1%24c2FsdA%24aGFzaA%0A%24argon2i%24v%3D19%24m%3D4096%2Ct%3D3%2Cp%3D1%24c2FsdA%24aGFzaA
 */
const ARGON2ID_HEADER = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$/;

@Injectable()
export class PasswordHasherService {
  private dummyHash: Promise<string> | undefined;

  async hash(password: string): Promise<string> {
    return hash(password, ARGON2ID_PARAMS);
  }

  /** Never throws: a malformed stored hash simply fails verification. */
  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /**
   * Burns the same CPU/memory as a real verification so that "unknown
   * e-mail" and "wrong password" are indistinguishable by response time.
   */
  async verifyAgainstDummy(password: string): Promise<void> {
    this.dummyHash ??= this.hash('nuvora-timing-equalizer');
    await this.verify(await this.dummyHash, password);
  }

  needsRehash(passwordHash: string): boolean {
    const match = ARGON2ID_HEADER.exec(passwordHash);
    if (!match) return true;
    const [, memory, time, parallelism] = match.map(Number);
    return (
      memory !== ARGON2ID_PARAMS.memoryCost ||
      time !== ARGON2ID_PARAMS.timeCost ||
      parallelism !== ARGON2ID_PARAMS.parallelism
    );
  }
}
