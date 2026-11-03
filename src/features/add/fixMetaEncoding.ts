// Meta 내보내기 JSON은 UTF-8 바이트를 Latin-1 문자로 한 번 더 인코딩해 한글이 깨진다.
export function fixMetaEncoding(s: string): string {
  if (![...s].every((c) => c.charCodeAt(0) <= 255)) return s;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0)));
  } catch {
    return s;
  }
}
