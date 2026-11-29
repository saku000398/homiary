const {
  withAndroidManifest,
  withInfoPlist,
  withAppBuildGradle,
  createRunOncePlugin,
} = require('@expo/config-plugins');

const PLUGIN_NAME = 'with-mlkit-text-recognition';
const PLUGIN_VERSION = '1.0.0';

/**
 * Custom Expo Config Plugin for on-device Google ML Kit Text Recognition v2
 * (@react-native-ml-kit/text-recognition) & native PDF page rendering.
 *
 * Why this requires Expo Development Build (and NOT Expo Go):
 * - Expo Go does not bundle @react-native-ml-kit/text-recognition or @dariyd/react-native-pdf-page-image.
 * - Bundled on-device ML Kit models require native Gradle/CocoaPods linking via `expo prebuild` / `expo-dev-client`.
 */
function withMlkitTextRecognition(config, options = {}) {
  const {
    scripts = ['ocr', 'ocr_japanese', 'ocr_chinese', 'ocr_korean', 'ocr_devanagari'],
    cameraPermission = 'レシートや請求書を撮影して端末内でOCR処理するためにカメラを使用します。',
    photoLibraryPermission = '保存済みのレシート画像を選択して端末内でOCR処理するために写真ライブラリへアクセスします。',
  } = options;

  // 1. Ensure iOS Info.plist permission strings are present even when used standalone
  config = withInfoPlist(config, (modConfig) => {
    modConfig.modResults.NSCameraUsageDescription =
      modConfig.modResults.NSCameraUsageDescription || cameraPermission;
    modConfig.modResults.NSPhotoLibraryUsageDescription =
      modConfig.modResults.NSPhotoLibraryUsageDescription || photoLibraryPermission;
    return modConfig;
  });

  // 2. Declare ML Kit on-device vision dependencies metadata in AndroidManifest.xml
  config = withAndroidManifest(config, (modConfig) => {
    const androidManifest = modConfig.modResults;
    const app = androidManifest.manifest.application?.[0];
    if (!app) return modConfig;

    app['meta-data'] = app['meta-data'] || [];
    const metaName = 'com.google.mlkit.vision.DEPENDENCIES';
    const metaValue = Array.isArray(scripts) ? scripts.join(',') : 'ocr,ocr_japanese';

    const existing = app['meta-data'].find(
      (item) => item.$ && item.$['android:name'] === metaName,
    );
    if (existing) {
      existing.$['android:value'] = metaValue;
    } else {
      app['meta-data'].push({
        $: {
          'android:name': metaName,
          'android:value': metaValue,
        },
      });
    }

    return modConfig;
  });

  // 3. Guard Android app/build.gradle packaging & minSdk compatibility for ML Kit native libs
  config = withAppBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language !== 'groovy') {
      return modConfig;
    }
    let contents = modConfig.modResults.contents;
    if (!contents.includes('// [withMlkitTextRecognition]')) {
      const packagingBlock = `
// [withMlkitTextRecognition] Prevent duplicate native ML Kit / libc++_shared collisions
android {
    packagingOptions {
        pickFirst 'lib/**/libc++_shared.so'
    }
}
`;
      contents = `${contents}\n${packagingBlock}`;
      modConfig.modResults.contents = contents;
    }
    return modConfig;
  });

  return config;
}

module.exports = createRunOncePlugin(
  withMlkitTextRecognition,
  PLUGIN_NAME,
  PLUGIN_VERSION,
);
