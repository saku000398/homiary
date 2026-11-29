import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type {
  PreprocessedImageDerivative,
  PreprocessingOptions,
} from '../types/ocr';

const ORIGINALS_DIR_NAME = 'ocr_originals';
const DERIVATIVES_DIR_NAME = 'ocr_derivatives';

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function ensureDir(base: Directory, subDir: string): Directory {
  const dir = new Directory(base, subDir);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

/**
 * Copies the user-supplied image to permanent app storage without altering resolution,
 * compression, or EXIF bytes. Even if OCR fails, the original file remains intact.
 */
export async function persistOriginalImage(params: {
  sourceUri: string;
  fileId: string;
  fileName: string;
}): Promise<string> {
  const dir = ensureDir(Paths.document, ORIGINALS_DIR_NAME);
  const safeName = `${params.fileId}_${sanitizeFileName(params.fileName || 'receipt.jpg')}`;
  const dest = new File(dir, safeName);

  if (params.sourceUri === dest.uri) {
    return dest.uri;
  }

  const src = new File(params.sourceUri);
  await src.copy(dest);
  return dest.uri;
}

/**
 * Creates a non-destructive derivative image for OCR comparison.
 *
 * Design notes for thermal receipts:
 * - Preserves original image untouched.
 * - Normalizes EXIF rotation into actual upright pixels so ML Kit frames match UI overlays.
 * - Uses lossless PNG (`compress: 1`) for derivatives and avoids destructive hard binarization
 *   so thin strokes or faint characters do not vanish.
 */
export async function generatePreprocessedDerivative(params: {
  originalImageUri: string;
  recordId: string;
  options: PreprocessingOptions;
  sourceWidth?: number;
  sourceHeight?: number;
}): Promise<PreprocessedImageDerivative | null> {
  const { options } = params;
  if (
    options.profile === 'none' &&
    !options.manualRotationDeg &&
    !options.cropRect
  ) {
    return null;
  }

  const ops: string[] = ['exif_orientation_baked'];
  const ctx = ImageManipulator.manipulate(params.originalImageUri);

  // Applying rotate(0) forces expo-image-manipulator to decode & bake EXIF orientation cleanly.
  const rotDeg: number = options.manualRotationDeg ?? 0;
  ctx.rotate(rotDeg);
  if (rotDeg !== 0) {
    ops.push(`rotate_${rotDeg}deg`);
  }

  if (options.cropRect) {
    ctx.crop(options.cropRect);
    ops.push(
      `crop(${Math.round(options.cropRect.originX)},${Math.round(options.cropRect.originY)},${Math.round(options.cropRect.width)}x${Math.round(options.cropRect.height)})`,
    );
  } else if (
    options.profile === 'receipt_crop_and_normalize' &&
    params.sourceWidth &&
    params.sourceHeight &&
    params.sourceWidth > 400 &&
    params.sourceHeight > 400
  ) {
    // Gentle 3% outer margin trim to reduce dark table edge distractions without cutting text
    const marginX = Math.round(params.sourceWidth * 0.03);
    const marginY = Math.round(params.sourceHeight * 0.02);
    ctx.crop({
      originX: marginX,
      originY: marginY,
      width: params.sourceWidth - marginX * 2,
      height: params.sourceHeight - marginY * 2,
    });
    ops.push('safe_border_trim_3pct');
  }

  const targetMinWidth = options.targetMinWidthPx ?? 1000;
  if (
    params.sourceWidth &&
    params.sourceWidth > 0 &&
    params.sourceWidth < targetMinWidth
  ) {
    const scaleWidth = Math.min(1600, Math.max(targetMinWidth, params.sourceWidth * 1.5));
    ctx.resize({ width: Math.round(scaleWidth) });
    ops.push(`upscale_width_${Math.round(scaleWidth)}px`);
  }

  const imageRef = await ctx.renderAsync();
  const saved = await imageRef.saveAsync({
    format: SaveFormat.PNG,
    compress: 1,
  });

  const derivDir = ensureDir(Paths.cache, DERIVATIVES_DIR_NAME);
  const derivDest = new File(derivDir, `${params.recordId}_${Date.now()}.png`);
  const tmpFile = new File(saved.uri);
  await tmpFile.copy(derivDest);

  return {
    uri: derivDest.uri,
    width: saved.width,
    height: saved.height,
    profile: options.profile,
    operationsApplied: ops,
    rotationAppliedDeg: rotDeg,
    createdAt: new Date().toISOString(),
  };
}
