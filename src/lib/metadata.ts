import { CorruptFileError, UnsupportedFormatError, stripMetadata, listMetadata, readJpegDimensions, readPngDimensions, type StripResult } from 'metadata-remover';

export const MAX_FILE_SIZE = 50 * 1024 * 1024;
export const MAX_BATCH_FILES = 20;

export type ImageInspection = {
  metadata: ReturnType<typeof listMetadata>;
  result: StripResult | null;
  dimensions: { width: number; height: number } | null;
  provenance: boolean;
};

function containsAscii(bytes: Uint8Array, value: string) {
  const needle = new Uint8Array([...value].map(char => char.charCodeAt(0)));
  outer: for (let i = 0; i <= bytes.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

function hasEmbeddedProvenance(bytes: Uint8Array, metadata: ReturnType<typeof listMetadata>) {
  if (metadata.some(segment => /c2pa|cabx|app11|jumbf/i.test(segment.kind))) return true;

  // PNG: C2PA is carried by a caBX chunk.
  const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (pngSignature.every((value, index) => bytes[index] === value)) {
    let offset = 8;
    while (offset + 12 <= bytes.length) {
      const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0);
      const kind = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
      if (kind === 'caBX') return true;
      if (['tEXt', 'zTXt', 'iTXt'].includes(kind)
        && containsAscii(bytes.subarray(offset + 8, Math.min(bytes.length, offset + 8 + length)), 'c2pa')) return true;
      offset += 12 + length;
      if (kind === 'IEND') break;
    }
  }

  // WebP: C2PA uses a RIFF chunk named C2PA.
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') {
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const kind = String.fromCharCode(...bytes.subarray(offset, offset + 4));
      const length = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0, true);
      if (kind === 'C2PA') return true;
      offset += 8 + length + (length % 2);
    }
  }

  // JPEG: C2PA manifests are JUMBF payloads in APP11 segments.
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9) break;
      if (offset + 2 > bytes.length) break;
      const length = (bytes[offset] << 8) | bytes[offset + 1];
      if (length < 2 || offset + length > bytes.length) break;
      if (marker === 0xeb) {
        const payload = bytes.subarray(offset + 2, offset + length);
        if (containsAscii(payload, 'jumb') || containsAscii(payload, 'c2pa')) return true;
      }
      offset += length;
    }
  }
  return false;
}

function validateImageSignature(bytes: Uint8Array) {
  const starts = (signature: number[]) => signature.every((value, index) => bytes[index] === value);
  const isJpeg = starts([0xff, 0xd8, 0xff]);
  const isPng = starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const isWebp = bytes.length >= 12
    && starts([0x52, 0x49, 0x46, 0x46])
    && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) {
    throw new Error('Arquivo inválido ou formato não suportado. Use uma imagem JPG, PNG ou WebP válida.');
  }
}

export function inspectImage(bytes: Uint8Array, size = bytes.byteLength): ImageInspection {
  if (size > MAX_FILE_SIZE) throw new Error('Esta imagem ultrapassa o limite de 50 MB.');
  validateImageSignature(bytes);
  try {
    const metadata = listMetadata(bytes);
    // C2PA/Content Credentials are embedded metadata too. Remove them from the
    // downloadable copy just like EXIF/XMP; the original File is never modified.
    const provenance = hasEmbeddedProvenance(bytes, metadata);
    const result = stripMetadata(bytes);
    const dimensions = result.format === 'jpeg'
      ? readJpegDimensions(bytes)
      : result.format === 'png'
        ? readPngDimensions(bytes)
        : null;
    return { metadata, result, dimensions, provenance };
  } catch (error) {
    if (error instanceof UnsupportedFormatError) throw new Error('Formato não suportado. Escolha uma imagem JPG, PNG ou WebP.');
    if (error instanceof CorruptFileError) throw new Error('Não foi possível ler esta imagem. O arquivo pode estar danificado.');
    throw error;
  }
}

export function cleanFilename(name: string) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)}-limpa${name.slice(dot)}` : `${name}-limpa`;
}

export function resultBlob(result: StripResult) {
  const copy = new Uint8Array(result.cleaned.byteLength);
  copy.set(result.cleaned);
  return new Blob([copy.buffer], { type: `image/${result.format}` });
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function deliverFile(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  if (typeof navigator !== 'undefined' && typeof matchMedia !== 'undefined'
    && matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  downloadBlob(blob, filename);
}
