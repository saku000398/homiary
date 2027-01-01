import sharp from 'sharp';

export interface PreprocessedImageVariants {
  primary: Buffer;
  fallback: Buffer;
  isCleanScan: boolean;
}

/**
 * Prepares optimized monochrome receipt buffers for Tesseract LSTM without AI.
 * - Honors smartphone EXIF rotation (.rotate()).
 * - Avoids amplifying scanner speckles on clean bright scans (mean >= 185).
 * - Applies CLAHE local contrast + normalization on dark/shadowed camera photos.
 * - Adds a 24px pure white margin and 300 DPI metadata for reliable line detection.
 */
export async function prepareReceiptImageVariants(
  rawBuffer: Buffer,
): Promise<PreprocessedImageVariants> {
  try {
    const oriented = sharp(rawBuffer).rotate();
    const meta = await oriented.metadata();
    const stats = await sharp(rawBuffer).rotate().grayscale().stats();
    const ch = stats.channels[0];
    const width = meta.width || 1400;

    const isCleanScan =
      ch.mean >= 185 && ch.max >= 242 && ch.stdev >= 24;

    const targetWidth =
      width < 1200 ? 1500 : width > 2100 ? 1800 : width;

    if (isCleanScan) {
      const primary = await sharp(rawBuffer)
        .rotate()
        .resize(
          width < 1200 || width > 2100
            ? { width: targetWidth, withoutEnlargement: false }
            : undefined,
        )
        .grayscale()
        .extend({
          top: 24,
          bottom: 24,
          left: 24,
          right: 24,
          background: '#ffffff',
        })
        .withMetadata({ density: 300 })
        .png()
        .toBuffer();

      const fallback = await sharp(rawBuffer)
        .rotate()
        .resize({ width: Math.max(1600, targetWidth), withoutEnlargement: false })
        .grayscale()
        .normalise({ lower: 2, upper: 96 })
        .sharpen({ sigma: 0.8 })
        .extend({
          top: 24,
          bottom: 24,
          left: 24,
          right: 24,
          background: '#ffffff',
        })
        .withMetadata({ density: 300 })
        .png()
        .toBuffer();

      return { primary, fallback, isCleanScan: true };
    }

    // Camera photo: distinguish normal-light receipts (mean >= 165) from dark/low-contrast thermal paper
    const photoWidth = width < 1400 ? 1700 : width > 2000 ? 1800 : width;

    if (ch.mean >= 165) {
      // Brighter paper on table: normalise + gentle contrast avoids turning paper grain into kanji speckles
      const primary = await sharp(rawBuffer)
        .rotate()
        .resize({ width: photoWidth, withoutEnlargement: false })
        .grayscale()
        .normalise({ lower: 2, upper: 96 })
        .linear(1.15, -15)
        .sharpen({ sigma: 0.7 })
        .extend({
          top: 24,
          bottom: 24,
          left: 24,
          right: 24,
          background: '#ffffff',
        })
        .withMetadata({ density: 300 })
        .png()
        .toBuffer();

      const fallback = await sharp(rawBuffer)
        .rotate()
        .resize({ width: photoWidth, withoutEnlargement: false })
        .grayscale()
        .clahe({ width: 80, height: 80, maxSlope: 2 })
        .normalise({ lower: 2, upper: 96 })
        .extend({
          top: 24,
          bottom: 24,
          left: 24,
          right: 24,
          background: '#ffffff',
        })
        .withMetadata({ density: 300 })
        .png()
        .toBuffer();

      return { primary, fallback, isCleanScan: false };
    }

    // Dark or shadowed thermal photo: CLAHE recovers faded print, with clean normalise fallback
    const primary = await sharp(rawBuffer)
      .rotate()
      .resize({ width: photoWidth, withoutEnlargement: false })
      .grayscale()
      .clahe({ width: 64, height: 64, maxSlope: 3 })
      .normalise({ lower: 2, upper: 96 })
      .extend({
        top: 24,
        bottom: 24,
        left: 24,
        right: 24,
        background: '#ffffff',
      })
      .withMetadata({ density: 300 })
      .png()
      .toBuffer();

    const fallback = await sharp(rawBuffer)
      .rotate()
      .resize({ width: photoWidth, withoutEnlargement: false })
      .grayscale()
      .normalise({ lower: 2, upper: 96 })
      .linear(1.18, -18)
      .sharpen({ sigma: 0.8 })
      .extend({
        top: 24,
        bottom: 24,
        left: 24,
        right: 24,
        background: '#ffffff',
      })
      .withMetadata({ density: 300 })
      .png()
      .toBuffer();

    return { primary, fallback, isCleanScan: false };
  } catch {
    return {
      primary: rawBuffer,
      fallback: rawBuffer,
      isCleanScan: false,
    };
  }
}

export async function prepareSparseReceiptImage(rawBuffer: Buffer): Promise<Buffer> {
  return sharp(rawBuffer)
    .rotate()
    .resize({ width: 1400, withoutEnlargement: true })
    .grayscale()
    .normalise()
    .png()
    .toBuffer();
}

export async function prepareExpirationImage(
  rawBuffer: Buffer,
): Promise<Buffer> {
  try {
    const meta = await sharp(rawBuffer).rotate().metadata();
    const width = meta.width || 1200;
    const targetWidth = width < 1400 ? 1600 : width > 2000 ? 1800 : width;

    return await sharp(rawBuffer)
      .rotate()
      .resize({ width: targetWidth, withoutEnlargement: false })
      .grayscale()
      .clahe({ width: 48, height: 48, maxSlope: 3 })
      .normalise({ lower: 2, upper: 96 })
      .sharpen({ sigma: 0.9 })
      .extend({
        top: 24,
        bottom: 24,
        left: 24,
        right: 24,
        background: '#ffffff',
      })
      .withMetadata({ density: 300 })
      .png()
      .toBuffer();
  } catch {
    return rawBuffer;
  }
}
