import { describe, expect, it } from 'vitest';
import { hasMetadata } from 'metadata-remover';
import { cleanFilename, cleanSelected, metadataGroup, readableFacts, inspectImage, MAX_FILE_SIZE, resultBlob } from '@/lib/metadata';

const concat = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap(part => [...part]));
const ascii = (text: string) => new Uint8Array([...text].map(char => char.charCodeAt(0)));
const jpegSegment = (marker: number, data: Uint8Array) => concat(new Uint8Array([255, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data);
const pngChunk = (kind: string, data: Uint8Array) => {
  const size = new Uint8Array(4); new DataView(size.buffer).setUint32(0, data.length);
  return concat(size, ascii(kind), data, new Uint8Array(4));
};
const webpChunk = (kind: string, data: Uint8Array) => {
  const size = new Uint8Array(4); new DataView(size.buffer).setUint32(0, data.length, true);
  return concat(ascii(kind), size, data, data.length % 2 ? new Uint8Array(1) : new Uint8Array(0));
};
const riff = (...chunks: Uint8Array[]) => {
  const payload = concat(ascii('WEBP'), ...chunks);
  const size = new Uint8Array(4); new DataView(size.buffer).setUint32(0, payload.length, true);
  return concat(ascii('RIFF'), size, payload);
};

describe('local metadata cleaning', () => {
  it('removes JPEG EXIF while keeping the encoded image and ICC bytes unchanged', () => {
    const start = new Uint8Array([255,216]);
    const icc = jpegSegment(226, ascii('ICC_PROFILE'));
    const tail = new Uint8Array([255,218,0,2,10,20,30,255,217]);
    const original = concat(start, icc, jpegSegment(225, ascii('Exif\0\0GPS')), tail);
    const copy = original.slice();
    const { result, metadata } = inspectImage(original);
    expect(metadata[0]?.kind).toBe('APP1 (Exif)');
    expect(result!.cleaned).toEqual(concat(start, icc, tail));
    expect(hasMetadata(result!.cleaned)).toBe(false);
    expect(result!.lossless).toBe(true);
    expect(original).toEqual(copy);
    expect(resultBlob(result!).type).toBe('image/jpeg');
  });
  it('removes C2PA credentials from a PNG while preserving the original bytes', () => {
    const signature = new Uint8Array([137,80,78,71,13,10,26,10]);
    const header = new Uint8Array(13); const view = new DataView(header.buffer); view.setUint32(0, 80); view.setUint32(4, 60); header[8] = 8; header[9] = 2;
    const ihdr = pngChunk('IHDR', header); const pixels = pngChunk('IDAT', new Uint8Array([3,1,4,1,5])); const end = pngChunk('IEND', new Uint8Array());
    const original = concat(signature, ihdr, pngChunk('tEXt', ascii('Author\0Private')), pngChunk('caBX', ascii('provenance')), pixels, end);
    const copy = original.slice();
    const inspected = inspectImage(original);
    expect(inspected.provenance).toBe(true);
    expect(inspected.result).not.toBeNull();
    expect(inspected.metadata.some(segment => /caBX/i.test(segment.kind))).toBe(true);
    expect(inspected.result!.removed.some(segment => /caBX/i.test(segment.kind))).toBe(true);
    expect(hasMetadata(inspected.result!.cleaned)).toBe(false);
    expect(original).toEqual(copy);
  });
  it('removes ordinary PNG text metadata when no provenance credentials are present', () => {
    const signature = new Uint8Array([137,80,78,71,13,10,26,10]);
    const header = new Uint8Array(13); const view = new DataView(header.buffer); view.setUint32(0, 80); view.setUint32(4, 60); header[8] = 8; header[9] = 2;
    const ihdr = pngChunk('IHDR', header); const pixels = pngChunk('IDAT', new Uint8Array([3,1,4,1,5])); const end = pngChunk('IEND', new Uint8Array());
    const original = concat(signature, ihdr, pngChunk('tEXt', ascii('Author\0Private')), pixels, end);
    const { result, dimensions, provenance } = inspectImage(original);
    expect(provenance).toBe(false);
    expect(result?.cleaned).toEqual(concat(signature, ihdr, pixels, end));
    expect(dimensions).toEqual({ width: 80, height: 60 });
    expect(hasMetadata(result!.cleaned)).toBe(false);
  });
  it('removes WebP EXIF and XMP, repairs RIFF size, and keeps VP8 payload unchanged', () => {
    const vp8 = webpChunk('VP8 ', new Uint8Array([1,2,3,4]));
    const original = riff(vp8, webpChunk('EXIF', ascii('GPS')), webpChunk('XMP ', ascii('Author')));
    const { result } = inspectImage(original);
    expect(result!.cleaned).toEqual(riff(vp8));
    expect(result!.removed).toHaveLength(2);
    expect(hasMetadata(result!.cleaned)).toBe(false);
  });
  it('rejects unsupported formats even when the extension claims PNG', () => {
    expect(() => inspectImage(ascii('GIF89a'))).toThrow('formato não suportado');
  });
  it('rejects a file whose bytes do not match a supported image signature', () => {
    const fakePng = concat(ascii('NOTPNG!!'), new Uint8Array(24));
    expect(() => inspectImage(fakePng)).toThrow('Arquivo inválido');
  });
  it('accepts a valid WebP RIFF signature for inspection', () => {
    const validWebp = riff(webpChunk('VP8 ', new Uint8Array([1, 2, 3, 4])));
    expect(() => inspectImage(validWebp)).not.toThrow();
  });
  it('rejects truncated supported files with a readable error', () => {
    expect(() => inspectImage(new Uint8Array([255,216,255,225,0,255]))).toThrow('danificado');
  });
  it('rejects files over 50 MB before processing', () => {
    expect(() => inspectImage(new Uint8Array(), MAX_FILE_SIZE + 1)).toThrow('50 MB');
  });
  it('names the clean copy without changing the original extension', () => {
    expect(cleanFilename('minha.foto.JPG')).toBe('minha.foto-limpa.JPG');
    expect(cleanFilename('imagem')).toBe('imagem-limpa');
  });
});

describe('selective cleaning and readable values', () => {
  it('removes EXIF/GPS together and preserves unselected JPEG authorship and encoded pixels', () => {
    const start = new Uint8Array([255,216]);
    const exif = jpegSegment(225, ascii('Exif\0\0GPS'));
    const author = jpegSegment(237, ascii('Photoshop author'));
    const tail = new Uint8Array([255,218,0,2,10,20,30,255,217]);
    const original = concat(start, exif, author, tail);
    const result = cleanSelected(original, ['exif']);
    expect(result.cleaned).toEqual(concat(start, author, tail));
    expect(result.removed.map(segment => segment.kind)).toEqual(['APP1 (Exif)']);
    expect(metadataGroup(result.removed[0]!.kind)).toBe('exif');
  });
  it('keeps JPEG byte-identical when no groups are selected', () => {
    const original = concat(new Uint8Array([255,216]), jpegSegment(225, ascii('Exif\0\0GPS')), new Uint8Array([255,218,0,2,10,20,30,255,217]));
    expect(cleanSelected(original, []).cleaned).toEqual(original);
    expect(cleanSelected(original, []).removed).toEqual([]);
  });
  it('removes PNG texts without removing EXIF or changing pixel chunks', () => {
    const signature = new Uint8Array([137,80,78,71,13,10,26,10]);
    const exif = pngChunk('eXIf', ascii('GPS'));
    const pixels = pngChunk('IDAT', new Uint8Array([3,1,4,1,5]));
    const original = concat(signature, exif, pngChunk('tEXt', ascii('Author\0Private')), pixels, pngChunk('IEND', new Uint8Array()));
    const result = cleanSelected(original, ['text']);
    expect(result.cleaned).toEqual(concat(signature, exif, pixels, pngChunk('IEND', new Uint8Array())));
    expect(result.removed.map(segment => segment.kind)).toEqual(['tEXt']);
  });
  it('updates WebP flags only for removed groups and repairs RIFF length', () => {
    const vp8x = webpChunk('VP8X', new Uint8Array([12,0,0,0,0,0,0,0,0,0]));
    const pixels = webpChunk('VP8 ', new Uint8Array([1,2,3,4]));
    const xmp = webpChunk('XMP ', ascii('Author'));
    const result = cleanSelected(riff(vp8x, pixels, webpChunk('EXIF', ascii('GPS')), xmp), ['exif']);
    expect(result.cleaned[20]).toBe(4);
    expect(new DataView(result.cleaned.buffer).getUint32(4, true)).toBe(result.cleaned.length - 8);
    expect(result.cleaned.slice(30)).toEqual(concat(pixels, xmp));
  });
  it('preserves provenance unless selected, and matches the original library for all groups', () => {
    const original = concat(new Uint8Array([255,216]), jpegSegment(235, ascii('JPjumbc2pa')), new Uint8Array([255,218,0,2,10,20,30,255,217]));
    expect(cleanSelected(original, ['text']).cleaned).toEqual(original);
    expect(cleanSelected(original, ['exif','text','provenance'])).toEqual(inspectImage(original).result);
  });
  it('shows actual device, date, authorship and valid coordinates without inventing missing fields', () => {
    expect(readableFacts({ Make: 'Apple', Model: 'iPhone 14', DateTimeOriginal: '2025:03:12 10:00:00', Artist: 'Ana', latitude: -23.55, longitude: -46.63 })).toEqual([
      { label: 'Câmera ou celular', value: 'Apple iPhone 14' },
      { label: 'Data registrada', value: '2025:03:12 10:00:00' },
      { label: 'Localização GPS', value: '-23.550000, -46.630000' },
      { label: 'Autoria', value: 'Ana' },
    ]);
    expect(readableFacts(undefined)).toEqual([]);
    expect(readableFacts({ latitude: NaN, longitude: 200 })).toEqual([]);
  });
});
