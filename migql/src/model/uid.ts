import { randomBytes } from 'node:crypto';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A ULID: 48 bits of the time in milliseconds, then 80 random bits, in Crockford's base 32. The uid of a new snippet. */
export function newUid(now = Date.now(), random: (size: number) => Uint8Array = randomBytes): string {
    let time = '';
    for (let rest = now, index = 0; index < 10; index++, rest = Math.floor(rest / 32)) {
        time = CROCKFORD[rest % 32] + time;
    }
    const bits = [...random(10)].map(byte => byte.toString(2).padStart(8, '0')).join('');
    return time + Array.from({ length: 16 }, (_, index) => CROCKFORD[parseInt(bits.slice(index * 5, index * 5 + 5), 2)]).join('');
}
