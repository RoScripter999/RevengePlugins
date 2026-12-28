/*
 * Adapted from Velocity's NULL string codec.
 * Copyright (c) 2026 RoScripter999 and contributors.
 * Licensed under the GNU General Public License, version 3 or later.
 */

export const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const SYMBOLS = "_,-=+&";
export const NUMBERS = "0123456789";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const PBKDF2_ITERATIONS = 210_000;
const PBKDF2_SALT = encoder.encode("velocity-secretkey-4i9kaoirquyhsifdjorij8fas");
type CryptoKeyValue = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
const masterKeyCache = new Map<string, Promise<CryptoKeyValue>>();

function toBufferSource(data: Uint8Array): ArrayBuffer {
    return data.slice().buffer as ArrayBuffer;
}

function concat(...arrays: Uint8Array[]): Uint8Array {
    const result = new Uint8Array(arrays.reduce((length, array) => length + array.length, 0));
    let offset = 0;

    for (const array of arrays) {
        result.set(array, offset);
        offset += array.length;
    }

    return result;
}

function fromBase52(encoded: string): Uint8Array {
    let value = 0n;

    for (const character of encoded) {
        const digit = LETTERS.indexOf(character);
        if (digit === -1) throw new Error("Invalid encoded character.");
        value = value * 52n + BigInt(digit);
    }

    let hex = value.toString(16);
    if (hex.length % 2) hex = `0${hex}`;
    const pairs = hex.match(/.{2}/g);
    if (!pairs) throw new Error("Invalid encoded payload.");

    const prefixed = new Uint8Array(pairs.map(pair => parseInt(pair, 16)));
    if (prefixed.length < 1 || prefixed[0] !== 1) {
        throw new Error("Invalid encoded payload.");
    }

    return prefixed.subarray(1);
}

export function isEncodedMessage(input: string): boolean {
    return (
        input.length >= 40 &&
        /^[a-zA-Z0-9_,\-=&+]+$/.test(input) &&
        /[0-9]/.test(input) &&
        Array.from(SYMBOLS).some(symbol => input.includes(symbol))
    );
}

async function getMasterKey(secret: string): Promise<CryptoKeyValue> {
    let cached = masterKeyCache.get(secret);
    if (cached) return cached;

    cached = (async () => {
        const secretKey = await crypto.subtle.importKey(
            "raw",
            toBufferSource(encoder.encode(secret)),
            "PBKDF2",
            false,
            ["deriveBits"],
        );

        const derivedBits = await crypto.subtle.deriveBits(
            {
                name: "PBKDF2",
                salt: toBufferSource(PBKDF2_SALT),
                iterations: PBKDF2_ITERATIONS,
                hash: "SHA-256",
            },
            secretKey,
            256,
        );

        return crypto.subtle.importKey("raw", derivedBits, "HKDF", false, ["deriveBits"]);
    })();

    masterKeyCache.set(secret, cached);
    return cached;
}

async function deriveMessageSubkeys(masterKey: CryptoKeyValue, nonce: Uint8Array) {
    const [encryptionBits, authenticationBits, ivBits] = await Promise.all([
        crypto.subtle.deriveBits(
            {
                name: "HKDF",
                hash: "SHA-256",
                salt: toBufferSource(nonce),
                info: encoder.encode("velocity-enc"),
            },
            masterKey,
            256,
        ),
        crypto.subtle.deriveBits(
            {
                name: "HKDF",
                hash: "SHA-256",
                salt: toBufferSource(nonce),
                info: encoder.encode("velocity-mac"),
            },
            masterKey,
            256,
        ),
        crypto.subtle.deriveBits(
            {
                name: "HKDF",
                hash: "SHA-256",
                salt: toBufferSource(nonce),
                info: encoder.encode("velocity-iv"),
            },
            masterKey,
            128,
        ),
    ]);

    const [aesKey, hmacKey] = await Promise.all([
        crypto.subtle.importKey("raw", encryptionBits, { name: "AES-CTR" }, false, ["decrypt"]),
        crypto.subtle.importKey("raw", authenticationBits, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
    ]);

    return { aesKey, hmacKey, iv: new Uint8Array(ivBits) };
}

export async function decodeStringToMessage(
    input: string,
    channelId: string,
    secretValues: string | string[],
): Promise<string> {
    let encodedLetters = "";

    for (const character of input.trim()) {
        if (LETTERS.includes(character)) encodedLetters += character;
        else if (!SYMBOLS.includes(character) && !NUMBERS.includes(character)) {
            throw new Error("String contains invalid characters.");
        }
    }

    if (!encodedLetters) throw new Error("No encoded data found.");

    const payload = fromBase52(encodedLetters);
    if (payload.length < 20) throw new Error("Payload is too short.");

    const nonce = payload.subarray(0, 4);
    const tag = payload.subarray(4, 20);
    const ciphertext = payload.subarray(20);
    const secrets = [...new Set((Array.isArray(secretValues) ? secretValues : [secretValues]).map(value => value.trim()).filter(Boolean))];
    if (secrets.length === 0) throw new Error("No decoder keys are configured.");

    let matchedKey: CryptoKeyValue | undefined;
    let matchedIv: Uint8Array | undefined;

    for (const secret of secrets) {
        const masterKey = await getMasterKey(secret);
        const subkeys = await deriveMessageSubkeys(masterKey, nonce);
        const expectedTag = new Uint8Array(
            await crypto.subtle.sign(
                "HMAC",
                subkeys.hmacKey,
                toBufferSource(concat(nonce, encoder.encode(channelId), ciphertext)),
            ),
        ).subarray(0, 16);

        let difference = 0;
        for (let index = 0; index < 16; index++) {
            difference |= tag[index] ^ expectedTag[index];
        }

        if (difference === 0) {
            matchedKey = subkeys.aesKey;
            matchedIv = subkeys.iv;
            break;
        }
    }

    if (!matchedKey || !matchedIv) throw new Error("Invalid or corrupted string.");

    const plaintext = await crypto.subtle.decrypt(
        { name: "AES-CTR", counter: toBufferSource(matchedIv), length: 128 },
        matchedKey,
        toBufferSource(ciphertext),
    );

    return decoder.decode(plaintext);
}
