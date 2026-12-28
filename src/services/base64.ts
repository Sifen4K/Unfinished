interface Base64CapableUint8Array extends Uint8Array {
  toBase64?: () => string;
}

interface Base64CapableUint8ArrayConstructor extends Uint8ArrayConstructor {
  fromBase64?: (value: string) => Uint8Array;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

export function encodeUtf8Base64(text: string): string {
  const bytes = textEncoder.encode(text) as Base64CapableUint8Array;

  if (typeof bytes.toBase64 === "function") {
    return bytes.toBase64();
  }

  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function decodeUtf8Base64(base64: string): string {
  const cleaned = base64.replace(/\s+/g, "");
  if (cleaned.length === 0) return "";

  const ctor = Uint8Array as Base64CapableUint8ArrayConstructor;
  if (typeof ctor.fromBase64 === "function") {
    return textDecoder.decode(ctor.fromBase64(cleaned));
  }

  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return textDecoder.decode(bytes);
}
