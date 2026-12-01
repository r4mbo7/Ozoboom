const CODE_LENGTH = 6;
const PEER_ID_PREFIX = 'ozoboom-';
// The largest multiple of 10 under 256: a byte at or above it is drawn again, so no digit is favored.
const UNBIASED_BYTES = 250;
const CODE_PATTERN = new RegExp(`^\\d{${String(CODE_LENGTH)}}$`);

const JOIN_PARAMETER = 'rejoindre';

export function generateCode(): string {
  let code = '';
  while (code.length < CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH))) {
      if (byte < UNBIASED_BYTES && code.length < CODE_LENGTH) {
        code += String(byte % 10);
      }
    }
  }
  return code;
}

export function normalizeCode(input: string): string | null {
  const code = input.replace(/\s+/g, '');
  return CODE_PATTERN.test(code) ? code : null;
}

export function parseJoinCode(hash: string): string | null {
  const match = new RegExp(`^#?${JOIN_PARAMETER}=(.*)$`, 'i').exec(hash.trim());
  if (match?.[1] === undefined) {
    return null;
  }
  try {
    return normalizeCode(decodeURIComponent(match[1]));
  } catch (error) {
    if (error instanceof URIError) {
      return null;
    }
    throw error;
  }
}

export function joinHash(code: string): string {
  return `#${JOIN_PARAMETER}=${code}`;
}

export function hostPeerId(code: string): string {
  return PEER_ID_PREFIX + code;
}
