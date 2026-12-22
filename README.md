# Clean Pixel Privacy

Quero criar um sistema dependendo desse sistema https://github.com/AIFelixAI/metadata-remover.git

Context about the repo: it's the npm package `metadata-remover` (MIT, zero dependencies, pure TypeScript over Uint8Array, works in the browser). It does lossless EXIF/GPS/XMP/IPTC/C2PA metadata stripping for JPEG, PNG and WebP without re-encoding. API: `stripMetadata(bytes)` → `{ cleaned, removed, format, lossless }`, `listMetadata(bytes)`, `hasMetadata(bytes)`, `sniffFormat(bytes)`, `isSupportedFormat(bytes)`, `readJpegDimensions` / `readPngDimensions`, `SUPPORTED_FORMATS`; throws `UnsupportedFormatError` / `CorruptFileError`.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://clean-pixel-privacy.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/adc1a0ff-138c-49fd-82c0-a1cb44fb93c4).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
