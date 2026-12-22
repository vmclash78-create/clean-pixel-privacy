import { CorruptFileError, UnsupportedFormatError, stripMetadata, listMetadata, readJpegDimensions, readPngDimensions, type StripResult } from 'metadata-remover';

export const MAX_FILE_SIZE = 50 * 1024 * 1024;
export const MAX_BATCH_FILES = 20;

export type ImageInspection = {
  metadata: ReturnType<typeof listMetadata>;
  result: StripResult | null;
  dimensions: { width: number; height: number } | null;
  provenance: boolean;
};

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
    // C2PA/Content Credentials are provenance records. Never strip or alter a file
    // containing them: keep the original byte-for-byte and explain this in the UI.
    const provenance = metadata.some(segment => /c2pa|cabx|app11/i.test(segment.kind));
    if (provenance) return { metadata, result: null, dimensions: null, provenance: true };

    const result = stripMetadata(bytes);
    const dimensions = result.format === 'jpeg'
      ? readJpegDimensions(bytes)
      : result.format === 'png'
        ? readPngDimensions(bytes)
        : null;
    return { metadata, result, dimensions, provenance: false };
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
